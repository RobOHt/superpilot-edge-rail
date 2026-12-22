#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const serverPath = path.join(repoRoot, 'mcp', 'server.mjs');

const EXPECTED_TOOLS = [
  'superpilot_check_proxy_url',
  'superpilot_audit_headers',
  'superpilot_validate_sfcc_config',
  'superpilot_audit_storefront_delivery',
  'superpilot_lint_jsonld',
  'superpilot_proofread_draft',
  'superpilot_score_aeo_readiness',
];

const LAURASTAR_JSONLD = [
  { '@context': 'https://schema.org', '@type': 'Organization', name: 'Laurastar', url: 'https://www.laurastar.co.uk/' },
  {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: 'Which steam generator gives the best value over its lifetime?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'The one with the lowest cost per year: its price plus descaling, spare parts and repairs, divided by the years you use it.',
        },
      },
    ],
  },
  {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        item: {
          '@type': 'Product',
          name: 'Laurastar Lift Xtra Titan',
          sku: '000-0325-540',
          url: 'https://www.laurastar.co.uk/000-0325-540.html',
          offers: {
            '@type': 'Offer',
            url: 'https://www.laurastar.co.uk/000-0325-540.html',
            priceCurrency: 'EUR',
            availability: 'https://schema.org/InStock',
            price: 599,
          },
        },
      },
      {
        '@type': 'ListItem',
        position: 2,
        item: {
          '@type': 'Product',
          name: 'Laurastar Smart U',
          sku: '000-0324-540',
          url: 'https://www.laurastar.co.uk/000-0324-540.html',
          offers: {
            '@type': 'Offer',
            priceCurrency: 'EUR',
            availability: 'https://schema.org/InStock',
            price: 2199,
          },
        },
      },
      {
        '@type': 'ListItem',
        position: 3,
        item: {
          '@type': 'Product',
          name: 'Laurastar IGGI',
          sku: '000-0330-540',
          url: 'https://www.laurastar.co.uk/000-0330-540.html',
          offers: {
            '@type': 'Offer',
            priceCurrency: 'EUR',
            availability: 'https://schema.org/InStock',
            price: 229,
          },
        },
      },
    ],
  },
];

async function runMcpIntegrationTest() {
  const child = spawn(process.execPath, [serverPath], {
    cwd: repoRoot,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let stderrData = '';
  child.stderr.on('data', (chunk) => {
    stderrData += chunk.toString('utf-8');
  });

  const pending = new Map();
  let nextId = 1;

  const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const msg = JSON.parse(trimmed);
    if (msg.id !== undefined && pending.has(msg.id)) {
      const { resolve } = pending.get(msg.id);
      pending.delete(msg.id);
      resolve(msg);
    }
  });

  function sendRequest(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Timeout waiting for response to ${method} (id=${id})`));
      }, 5000);
      pending.set(id, {
        resolve: (msg) => {
          clearTimeout(timer);
          resolve(msg);
        },
      });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  function sendNotification(method, params) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  async function callTool(name, args) {
    const resp = await sendRequest('tools/call', { name, arguments: args });
    assert.equal(resp.jsonrpc, '2.0');
    assert.equal(resp.error, undefined, `Tool ${name} returned JSON-RPC error: ${JSON.stringify(resp.error)}`);
    assert.equal(resp.result.isError, false, `Tool ${name} returned isError=true: ${JSON.stringify(resp.result)}`);
    assert.ok(Array.isArray(resp.result.content) && resp.result.content.length > 0);
    assert.equal(resp.result.content[0].type, 'text');
    const parsed = JSON.parse(resp.result.content[0].text);
    assert.deepEqual(parsed, resp.result.structuredContent);
    return parsed;
  }

  try {
    // 1. Initialize handshake
    const initResp = await sendRequest('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'superpilot-mcp-test', version: '1.0.0' },
    });
    assert.equal(initResp.jsonrpc, '2.0');
    assert.equal(initResp.result.protocolVersion, '2025-03-26');
    assert.equal(initResp.result.serverInfo.name, 'superpilot-edge-rail');
    assert.ok(initResp.result.capabilities.tools);

    // 2. Notification + ping
    sendNotification('notifications/initialized', {});
    const pingResp = await sendRequest('ping', {});
    assert.deepEqual(pingResp.result, {});

    // 3. tools/list — assert all 7 tools with read-only annotations
    const listResp = await sendRequest('tools/list', {});
    const tools = listResp.result.tools;
    assert.equal(tools.length, 7);
    assert.deepEqual(
      tools.map((t) => t.name),
      EXPECTED_TOOLS
    );
    for (const tool of tools) {
      assert.equal(typeof tool.description, 'string');
      assert.ok(tool.description.length > 10);
      assert.equal(tool.inputSchema.type, 'object');
      assert.deepEqual(tool.annotations, {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      });
    }

    // 4. Tool 1: superpilot_check_proxy_url
    const proxyRes = await callTool('superpilot_check_proxy_url', {
      remotePath: '/landing/%2e%2e//evil.com/phish',
      origin: 'https://acme-prd.pages.superpilot.net',
      hasCustomSecret: true,
    });
    assert.equal(proxyRes.headEscapedOrigin, true);
    assert.equal(proxyRes.patchedEscapedOrigin, false);
    assert.equal(proxyRes.secretExfiltratedHead, true);
    assert.equal(proxyRes.secretExfiltratedPatched, false);
    assert.equal(proxyRes.headUrl, 'https://evil.com/phish');
    assert.equal(proxyRes.patchedUrl, 'https://acme-prd.pages.superpilot.net/evil.com/phish');
    assert.equal(proxyRes.severity, 'critical');

    // 5. Tool 2: superpilot_audit_headers
    const headersRes = await callTool('superpilot_audit_headers', {
      runtime: 'npm',
      headers: {
        'content-type': 'text/markdown; charset=utf-8',
        'x-robots-tag': 'noindex',
        'content-location': '/internal/s3/page-42.md',
        'set-cookie': 'sid=1',
      },
    });
    assert.deepEqual(headersRes.leakedInHead, ['content-location']);
    assert.deepEqual(headersRes.patchedForwarded, ['content-type', 'x-robots-tag']);

    // 6. Tool 3: superpilot_validate_sfcc_config
    const sfccRes = await callTool('superpilot_validate_sfcc_config', {
      firstLoadedSite: { siteId: 'LaurastarUK', superpilotSiteMapSuffix: 'brand-pages' },
      activeSite: { siteId: 'LaurastarUK', superpilotSiteMapSuffix: 'brand-pages' },
      requestPath: '/sitemap-brand-pages.xml',
    });
    assert.deepEqual(sfccRes.bugsTriggeredInHead, ['SITEMAP_SUFFIX_CASE_MISMATCH']);
    assert.equal(sfccRes.head.matchedSitemapRoute, false);
    assert.equal(sfccRes.patched.matchedSitemapRoute, true);
    assert.equal(sfccRes.patched.sitemapSuffix, 'brand-pages');

    // 7. Tool 4: superpilot_audit_storefront_delivery
    const storefrontRes = await callTool('superpilot_audit_storefront_delivery', {
      id: 'laurastar-uk-live',
      brand: 'Laurastar UK',
      platform: 'sfcc-cartridge',
      pageUrl: 'https://www.laurastar.co.uk/landing/magazine/steam-generator-lifetime-value-black-friday-uk',
      expectedCurrency: 'GBP',
      pageTitle: 'Steam Generator Lifetime Value: Black Friday Comparison UK',
      visibleCurrencySymbols: ['£150', '£37.50', '£450'],
      hasAlternateMarkdownLink: true,
      mdCompanionStatus: 200,
      mdCompanionContentType: 'text/html;charset=UTF-8',
      mdCompanionXRobotsTag: null,
      cacheControl: 'no-cache, no-store, must-revalidate',
      sitemapUrl: 'https://www.laurastar.co.uk/sitemap-pages.xml',
      sitemapUrlCount: 25,
      assetHostsObserved: ['assets.pages.superpilot.ai', 'assets.pages.superpilot.net'],
      documentedCspHosts: ['assets.pages.superpilot.net'],
      jsonLdBlocks: LAURASTAR_JSONLD,
    });
    assert.equal(storefrontRes.readinessScore, 26);
    assert.equal(
      storefrontRes.patchedJsonLdBlocks[2].itemListElement[0].item.offers.priceCurrency,
      'GBP'
    );
    assert.equal(
      storefrontRes.recommendedCsp['font-src'],
      "'self' assets.pages.superpilot.ai assets.pages.superpilot.net"
    );

    // 8. Tool 5: superpilot_lint_jsonld
    const lintRes = await callTool('superpilot_lint_jsonld', {
      pageUrl: 'https://www.laurastar.co.uk/landing/magazine/steam-generator-lifetime-value-black-friday-uk',
      pageTitle: 'Steam Generator Lifetime Value: Black Friday Comparison UK',
      expectedCurrency: 'GBP',
      jsonLdBlocks: LAURASTAR_JSONLD,
    });
    assert.equal(lintRes.valid, false);
    assert.equal(lintRes.blockCount, 3);
    assert.ok(lintRes.findings.some((f) => f.code === 'JSONLD_CURRENCY_LOCALE_MISMATCH'));
    for (const entry of lintRes.patchedJsonLdBlocks[2].itemListElement) {
      assert.equal(entry.item.offers.priceCurrency, 'GBP');
    }
    assert.match(lintRes.patchedSha256, /^[a-f0-9]{64}$/);

    // 9. Tool 6: superpilot_proofread_draft
    const proofRes = await callTool('superpilot_proofread_draft', {
      slug: 'nyfw-2026-lookbook',
      title: 'NYFW 2026 Lookbook',
      localeCurrency: 'USD',
      nodes: [
        { spKey: 'components.1.title', componentType: 'Hero', text: 'Cheap luxury dress from NYFW 2025.' },
        { spKey: 'components.2.price', componentType: 'ProductCard', text: 'Sarika Slip Dress for £495 with free shipping.' },
      ],
      rules: [
        { name: 'no-cheap', kind: 'ban_phrase', value: 'cheap' },
        { name: 'no-shipping', kind: 'prohibit_unverified_claim', value: 'free_shipping' },
      ],
      catalog: [
        { sku: 'AO-01', name: 'Sarika Slip Dress', price: 595, currency: 'USD', inStock: true, verifiedFreeShipping: false },
      ],
    });
    assert.equal(proofRes.canPublish, false);
    assert.equal(proofRes.errorCount, 5);
    assert.ok(proofRes.markdownPreview.includes('[Hero](sp-key://components.1.title)'));

    // 10. Tool 7: superpilot_score_aeo_readiness
    const aeoRes = await callTool('superpilot_score_aeo_readiness', {
      hasMarkdownCompanionNoindex: false,
      hasLocaleMatchedProductJsonLd: false,
      hasFaqJsonLdWithoutContradictions: true,
      hasPopulatedSitemapInRobots: true,
      hasFastEdgeCaching: false,
      hasDualHostCspAllowlist: false,
    });
    assert.equal(aeoRes.overallScore, 37.3);
    assert.equal(aeoRes.missingSignals.length, 4);

    // 11. Error handling check for unknown method & unknown tool
    const unknownMethodResp = await sendRequest('nonexistent/method', {});
    assert.equal(unknownMethodResp.error.code, -32601);

    const unknownToolResp = await sendRequest('tools/call', { name: 'superpilot_does_not_exist', arguments: {} });
    assert.equal(unknownToolResp.error.code, -32602);

    // Close stdin and ensure clean exit 0
    child.stdin.end();
    const exitCode = await new Promise((resolve) => {
      child.on('close', (code) => resolve(code));
    });

    assert.equal(exitCode, 0, `MCP server exited with code ${exitCode}. stderr: ${stderrData}`);
    assert.equal(stderrData, '', `Unexpected stderr output: ${stderrData}`);

    console.log('MCP stdio test passed: initialize, ping, tools/list (7/7 read-only), tools/call (7/7 verified), clean exit 0.');
  } finally {
    rl.close();
    if (!child.killed) {
      child.kill();
    }
  }
}

runMcpIntegrationTest().catch((err) => {
  console.error('MCP stdio test FAILED:', err);
  process.exit(1);
});
