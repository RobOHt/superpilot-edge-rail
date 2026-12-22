import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  EVAL_CASES,
  LIVE_STOREFRONT_SNAPSHOTS,
  auditProxyUrl,
  auditResponseHeaders,
  auditStorefrontSnapshot,
  canonicalJson,
  computeTermsCheckStats,
  hashCanonical,
  runAllEvalCases,
  runProofReaderPreflight,
  scoreAeoReadiness,
  sha256Hex,
  simulateHydrogenClone,
  simulateRuntimeParity,
  simulateSfccCartridge,
} from '../packages/engine/src/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

describe('Superpilot Edge Rail — 60-Case Canonical Evaluation Harness', () => {
  it('passes all 60 EVAL_CASES deterministically with valid SHA-256 digests', () => {
    const first = runAllEvalCases();
    const second = runAllEvalCases();

    expect(EVAL_CASES).toHaveLength(60);
    expect(first.total).toBe(60);
    expect(first.passed).toBe(60);
    expect(first.bundleSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(first.bundleSha256).toBe(second.bundleSha256);

    for (const result of first.results) {
      expect(result.passed, `${result.id} (${result.title}) failed`).toBe(true);
      expect(result.sha256).toMatch(/^[a-f0-9]{64}$/);
      // Cross-check pure-JS SHA-256 implementation against Node crypto
      const nodeDigest = crypto
        .createHash('sha256')
        .update(canonicalJson(result.output), 'utf-8')
        .digest('hex');
      expect(result.sha256).toBe(nodeDigest);
    }
  });

  it('produces identical SHA-256 via sha256Hex and Node crypto across Unicode payloads', () => {
    const sample = { price: '£599', alt: '€599', z: 1, a: [true, null, -0] };
    const canon = canonicalJson(sample);
    expect(canon).toBe('{"a":[true,null,0],"alt":"€599","price":"£599","z":1}');
    const expected = crypto.createHash('sha256').update(canon, 'utf-8').digest('hex');
    expect(sha256Hex(canon)).toBe(expected);
    expect(hashCanonical(sample)).toBe(expected);
  });
});

describe('@superpilot/pages SSRF Origin-Escape & Secret Exfiltration', () => {
  const ORIGIN = 'https://acme-prd.pages.superpilot.net';

  it.each([
    ['/landing/%2e%2e//evil.com/phish', 'https://evil.com/phish', `${ORIGIN}/evil.com/phish`],
    ['/landing/..//evil.com', 'https://evil.com/', `${ORIGIN}/evil.com`],
    ['/landing/..\\\\evil.com', 'https://evil.com/', `${ORIGIN}/evil.com`],
    ['//n//evil.com', 'https://evil.com/', `${ORIGIN}/evil.com`],
  ])('detects HEAD SSRF escape and locks patched origin for %s', (payload, expectedHead, expectedPatched) => {
    const res = auditProxyUrl(payload, ORIGIN, true);
    expect(res.originValidHead).toBe(true);
    expect(res.originValidPatched).toBe(true);
    expect(res.headUrl).toBe(expectedHead);
    expect(res.headEscapedOrigin).toBe(true);
    expect(res.secretExfiltratedHead).toBe(true);
    expect(res.patchedUrl).toBe(expectedPatched);
    expect(res.patchedEscapedOrigin).toBe(false);
    expect(res.secretExfiltratedPatched).toBe(false);
    expect(res.severity).toBe('critical');
  });

  it('does not flag x-superpilot-secret exfiltration when no custom secret is configured', () => {
    const res = auditProxyUrl('/landing/%2e%2e//evil.com/phish', ORIGIN, false);
    expect(res.headEscapedOrigin).toBe(true);
    expect(res.secretExfiltratedHead).toBe(false);
    expect(res.secretExfiltratedPatched).toBe(false);
  });

  it('rejects bare https:// and userinfo origins in patched validator', () => {
    const bare = auditProxyUrl('/landing/sale', 'https://', false);
    expect(bare.originValidHead).toBe(true);
    expect(bare.originValidPatched).toBe(false);
    expect(bare.severity).toBe('high');

    const creds = auditProxyUrl('/landing/sale', 'https://user:pass@acme-prd.pages.superpilot.net', false);
    expect(creds.originValidHead).toBe(true);
    expect(creds.originValidPatched).toBe(false);
    expect(creds.patchedError).toContain('without credentials');
  });
});

describe('@superpilot/pages Header Drift, Hydrogen Clone & Runtime Parity', () => {
  it('flags content-location leak in npm HEAD while blocking it in Patched and SFCC', () => {
    const npmAudit = auditResponseHeaders({
      runtime: 'npm',
      headers: {
        'Content-Location': '/internal/s3/landing.md',
        'X-Robots-Tag': 'noindex',
        'Set-Cookie': 'sid=abc',
        'X-Amz-Cf-Id': 'cf-1',
      },
    });
    expect(npmAudit.leakedInHead).toEqual(['content-location']);
    expect(npmAudit.headForwarded).toContain('content-location');
    expect(npmAudit.patchedForwarded).toEqual(['x-robots-tag']);

    const sfccAudit = auditResponseHeaders({
      runtime: 'sfcc',
      headers: {
        'Content-Location': '/internal/s3/landing.md',
        'Cache-Control': 'public, max-age=60',
        'X-Robots-Tag': 'noindex',
      },
    });
    expect(sfccAudit.leakedInHead).toEqual([]);
    expect(sfccAudit.patchedForwarded).toEqual(['x-robots-tag']);
  });

  it('eliminates wasted request.clone() on Hydrogen POST /cart while keeping clone on /landing POST', () => {
    const cart = simulateHydrogenClone({ method: 'POST', pathname: '/cart', prefix: '/landing', hasBody: true });
    expect(cart.matchedTarget).toBeNull();
    expect(cart.headClonedRequestBody).toBe(true);
    expect(cart.patchedClonedRequestBody).toBe(false);
    expect(cart.wastedCloneInHead).toBe(true);

    const lead = simulateHydrogenClone({ method: 'POST', pathname: '/landing/lead', prefix: '/landing', hasBody: true });
    expect(lead.matchedTarget).toBe('/landing/lead');
    expect(lead.patchedClonedRequestBody).toBe(true);
    expect(lead.wastedCloneInHead).toBe(false);
  });

  it('catches Express vs Fetch query-string, redirect, and CLI timeout parity drifts', () => {
    const res = simulateRuntimeParity({
      incomingUrl: 'https://shop.example.com/sitemap-pages.xml?v=2',
      targetPath: '/sitemap.xml',
      upstreamStatus: 301,
      upstreamLocation: '/landing/new',
      origin: 'https://acme-prd.pages.superpilot.net',
      cliTimeoutEnv: '15000',
    });
    expect(res.queryStringDriftInHead).toBe(true);
    expect(res.queryStringDriftInPatched).toBe(false);
    expect(res.redirectDriftInHead).toBe(true);
    expect(res.redirectDriftInPatched).toBe(false);
    expect(res.cliTimeoutIgnoredInHead).toBe(true);
    expect(res.cliTimeoutHeadMs).toBe(5000);
    expect(res.cliTimeoutPatchedMs).toBe(15000);
  });
});

describe('plugin_superpilot SFCC Cartridge Regression Suite', () => {
  it('flags superpilotSiteMapSuffix (capital M) case mismatch in HEAD and fixes it in Patched', () => {
    const res = simulateSfccCartridge({
      firstLoadedSite: { siteId: 'LaurastarUK', superpilotSiteMapSuffix: 'brand-pages' },
      activeSite: { siteId: 'LaurastarUK', superpilotSiteMapSuffix: 'brand-pages' },
      requestPath: '/sitemap-brand-pages.xml',
    });
    expect(res.bugsTriggeredInHead).toEqual(['SITEMAP_SUFFIX_CASE_MISMATCH']);
    expect(res.head.sitemapSuffix).toBe('pages');
    expect(res.head.matchedSitemapRoute).toBe(false);
    expect(res.patched.sitemapSuffix).toBe('brand-pages');
    expect(res.patched.matchedSitemapRoute).toBe(true);
    expect(res.patched.upstreamUrl).toBe('https://brand-prd.pages.superpilot.net/sitemap.xml');
  });

  it('detects multi-site stale module config across SiteA and SiteB', () => {
    const res = simulateSfccCartridge({
      firstLoadedSite: { siteId: 'SiteA', superpilotEnabled: false },
      activeSite: { siteId: 'SiteB', superpilotEnabled: true, superpilotSiteMapSuffix: 'uk' },
      requestPath: '/sitemap-uk.xml',
    });
    expect(res.bugsTriggeredInHead).toContain('MULTISITE_STALE_MODULE_CONFIG');
    expect(res.bugsTriggeredInHead).toContain('SITEMAP_SUFFIX_CASE_MISMATCH');
    expect(res.head.enabled).toBe(false);
    expect(res.patched.enabled).toBe(true);
    expect(res.patched.matchedSitemapRoute).toBe(true);
  });

  it('rejects /landing-shoes prefix over-match, /sitemap-pages.xml.bak, and double-slash credential URLs', () => {
    const sibling = simulateSfccCartridge({
      firstLoadedSite: { siteId: 'RefArch', superpilotPathPrefix: '/landing' },
      activeSite: { siteId: 'RefArch', superpilotPathPrefix: '/landing' },
      requestPath: '/landing-shoes',
    });
    expect(sibling.bugsTriggeredInHead).toEqual(['PREFIX_BOUNDARY_OVERMATCH']);
    expect(sibling.head.matchedPageRoute).toBe(true);
    expect(sibling.patched.matchedPageRoute).toBe(false);

    const bak = simulateSfccCartridge({
      firstLoadedSite: { siteId: 'RefArch' },
      activeSite: { siteId: 'RefArch' },
      requestPath: '/sitemap-pages.xml.bak',
    });
    expect(bak.bugsTriggeredInHead).toEqual(['SITEMAP_PREFIX_OVERMATCH']);
    expect(bak.head.matchedSitemapRoute).toBe(true);
    expect(bak.patched.matchedSitemapRoute).toBe(false);

    const doubleSlash = simulateSfccCartridge({
      firstLoadedSite: { siteId: 'RefArch', serviceCredentialUrl: 'https://brand-prd.pages.superpilot.net/' },
      activeSite: { siteId: 'RefArch', serviceCredentialUrl: 'https://brand-prd.pages.superpilot.net/' },
      requestPath: '/landing/hello-superpilot',
    });
    expect(doubleSlash.bugsTriggeredInHead).toEqual(['DOUBLE_SLASH_ORIGIN_URL']);
    expect(doubleSlash.head.hasDoubleSlashBug).toBe(true);
    expect(doubleSlash.patched.hasDoubleSlashBug).toBe(false);
    expect(doubleSlash.patched.upstreamUrl).toBe('https://brand-prd.pages.superpilot.net/landing/hello-superpilot');

    const dotTraversal = simulateSfccCartridge({
      firstLoadedSite: { siteId: 'RefArch', superpilotPathPrefix: '/landing' },
      activeSite: { siteId: 'RefArch', superpilotPathPrefix: '/landing' },
      requestPath: '/landing/../admin',
    });
    expect(dotTraversal.bugsTriggeredInHead).toEqual(['DOT_TRAVERSAL_FORWARDED']);
    expect(dotTraversal.head.matchedPageRoute).toBe(true);
    expect(dotTraversal.patched.matchedPageRoute).toBe(false);

    const sitemapWithQuery = simulateSfccCartridge({
      firstLoadedSite: { siteId: 'RefArch' },
      activeSite: { siteId: 'RefArch' },
      requestPath: '/sitemap-pages.xml?v=2',
      upstreamHeaders: { 'content-type': 'text/markdown', 'x-sf-cc-trace': 'ok', 'x-robots-tag': 'noindex' },
    });
    expect(sitemapWithQuery.patched.matchedSitemapRoute).toBe(true);
    expect(sitemapWithQuery.patched.contentTypeApplied).toBe('text/markdown;charset=utf-8');
    expect(sitemapWithQuery.patched.forwardedHeaders).toEqual({
      'X-Robots-Tag': 'noindex',
      'X-SF-CC-trace': 'ok',
    });
  });
});

describe('Live Storefront Snapshot Audits (Laurastar UK, ALICE + OLIVIA, Morrow)', () => {
  it('audits Laurastar UK live snapshot and auto-patches EUR -> GBP JSON-LD + dual-host CSP', () => {
    const audit = auditStorefrontSnapshot(LIVE_STOREFRONT_SNAPSHOTS[0]);
    expect(audit.readinessScore).toBe(26);
    const codes = audit.findings.map((f) => f.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'MD_WRONG_CONTENT_TYPE',
        'MD_MISSING_NOINDEX',
        'PAGE_CACHE_DISABLED',
        'CSP_MISSING_SUPERPILOT_ASSET_HOST',
        'JSONLD_CURRENCY_LOCALE_MISMATCH',
      ])
    );

    const itemList = audit.patchedJsonLdBlocks[2] as {
      itemListElement: Array<{ item: { offers: { priceCurrency: string } } }>;
    };
    expect(itemList.itemListElement).toHaveLength(3);
    for (const entry of itemList.itemListElement) {
      expect(entry.item.offers.priceCurrency).toBe('GBP');
    }

    expect(audit.recommendedCsp['img-src']).toContain('assets.pages.superpilot.ai');
    expect(audit.recommendedCsp['img-src']).toContain('assets.pages.superpilot.net');
    expect(audit.recommendedCsp['script-src']).toBe("'self' assets.pages.superpilot.ai assets.pages.superpilot.net");
  });

  it('audits ALICE + OLIVIA NYFW 2026 snapshot and patches 2025 FAQ contradiction + dual-host CSP', () => {
    const audit = auditStorefrontSnapshot(LIVE_STOREFRONT_SNAPSHOTS[1]);
    expect(audit.readinessScore).toBe(62);
    const codes = audit.findings.map((f) => f.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'CSP_MISSING_SUPERPILOT_ASSET_HOST',
        'JSONLD_MISSING_PRODUCT_OFFER',
        'JSONLD_TEMPORAL_CONTRADICTION',
      ])
    );

    const patchedFaq = JSON.stringify(audit.patchedJsonLdBlocks[1]);
    expect(patchedFaq).toContain('Fashion Week 2026');
    expect(patchedFaq).not.toContain('Fashion Week 2025');
    expect(audit.recommendedCsp['font-src']).toBe("'self' assets.pages.superpilot.ai assets.pages.superpilot.net");
  });

  it('audits Morrow demo snapshot for empty sitemap, missing JSON-LD, and concatenated headings', () => {
    const audit = auditStorefrontSnapshot(LIVE_STOREFRONT_SNAPSHOTS[2]);
    expect(audit.readinessScore).toBe(56);
    const codes = audit.findings.map((f) => f.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'MD_ALTERNATE_LINK_MISSING',
        'EMPTY_SUPERPILOT_SITEMAP',
        'JSONLD_MISSING',
        'DOM_HEADING_CONCATENATION',
      ])
    );
  });
});

describe('MCP Proof Reader Preflight, terms_checkStats & AEO Readiness', () => {
  it('enforces copy rules, catalog price grounding, locale currency, temporal checks, and emits sp-key markdown', () => {
    const blocked = runProofReaderPreflight({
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
        { name: 'brand-required', kind: 'require_term', value: 'ALICE + OLIVIA' },
      ],
      catalog: [
        { sku: 'AO-01', name: 'Sarika Slip Dress', price: 595, currency: 'USD', inStock: true, verifiedFreeShipping: false },
      ],
    });
    expect(blocked.canPublish).toBe(false);
    expect(blocked.errorCount).toBe(5);
    expect(blocked.warningCount).toBe(1);
    expect(blocked.markdownPreview).toContain('[Hero](sp-key://components.1.title)');
    expect(blocked.markdownPreview).toContain('x_robots_tag: "noindex"');

    const clean = runProofReaderPreflight({
      slug: 'softform-legging-2026',
      title: 'Morrow Softform Legging 2026',
      localeCurrency: 'USD',
      nodes: [
        { spKey: 'components.1.title', componentType: 'Hero', text: 'Morrow Softform High-Rise Legging ($98) with free shipping.' },
      ],
      rules: [
        { name: 'brand-name', kind: 'require_term', value: 'Morrow' },
        { name: 'hero-concise', kind: 'max_words', value: '12' },
        { name: 'shipping-truth', kind: 'prohibit_unverified_claim', value: 'free_shipping' },
      ],
      catalog: [
        { sku: 'MRW-SF-01', name: 'Softform High-Rise Legging', price: 98, currency: 'USD', inStock: true, verifiedFreeShipping: true },
      ],
    });
    expect(clean.canPublish).toBe(true);
    expect(clean.issueCount).toBe(0);
  });

  it('excludes in-progress week in terms_checkStats per Superpilot MCP spec', () => {
    const stats = computeTermsCheckStats({
      currentWeekStart: '2026-12-21',
      checks: [
        { weekStart: '2026-12-07', engine: 'ChatGPT', mentioned: true, cited: true, retrieved: true },
        { weekStart: '2026-12-14', engine: 'ChatGPT', mentioned: true, cited: false, retrieved: true },
        { weekStart: '2026-12-14', engine: 'Gemini', mentioned: true, cited: true, retrieved: true },
        { weekStart: '2026-12-21', engine: 'ChatGPT', mentioned: false, cited: false, retrieved: false },
        { weekStart: '2026-12-28', engine: 'Claude', mentioned: false, cited: false, retrieved: false },
      ],
    });
    expect(stats.excludedInProgressChecks).toBe(2);
    expect(stats.completedChecks).toBe(3);
    expect(stats.weeklySeries.map((w) => w.weekStart)).toEqual(['2026-12-07', '2026-12-14']);
    expect(stats.byEngine.find((e) => e.engine === 'ChatGPT')?.citationRatePct).toBe(50);
    expect(stats.byEngine.find((e) => e.engine === 'Gemini')?.citationRatePct).toBe(100);
  });

  it('scores AEO readiness accurately for Laurastar UK baseline (37.3)', () => {
    const res = scoreAeoReadiness({
      hasMarkdownCompanionNoindex: false,
      hasLocaleMatchedProductJsonLd: false,
      hasFaqJsonLdWithoutContradictions: true,
      hasPopulatedSitemapInRobots: true,
      hasFastEdgeCaching: false,
      hasDualHostCspAllowlist: false,
    });
    expect(res.overallScore).toBe(37.3);
    expect(res.missingSignals).toHaveLength(4);
  });
});

describe('Upstream Unified Patch Artifacts', () => {
  it.each([
    'patches/superpilot-pages/0001-fix-ssrf-origin-escape-hydrogen-clone-and-parity.patch',
    'patches/plugin_superpilot/0001-fix-sitemap-suffix-multisite-config-and-routing.patch',
  ])('verifies %s exists and is a non-empty unified diff', (relPath) => {
    const fullPath = path.join(repoRoot, relPath);
    expect(fs.existsSync(fullPath), `Missing patch file: ${fullPath}`).toBe(true);
    const content = fs.readFileSync(fullPath, 'utf-8');
    expect(content.trim().length).toBeGreaterThan(0);
    expect(content).toContain('diff --git ');
    expect(content).toContain('--- a/');
    expect(content).toContain('+++ b/');
    expect(content).toContain('@@ ');
  });
});
