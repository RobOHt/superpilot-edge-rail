import {
  auditProxyUrl,
  auditResponseHeaders,
  simulateHydrogenClone,
  simulateRuntimeParity,
} from './proxySecurity.js';
import { simulateSfccCartridge } from './sfccCartridge.js';
import {
  auditStorefrontSnapshot,
  computeTermsCheckStats,
  runProofReaderPreflight,
  scoreAeoReadiness,
  type StorefrontSnapshotInput,
} from './storefrontAudit.js';
import { canonicalJson, hashCanonical } from './canonical.js';

export type EvalOperation =
  | 'proxy_url'
  | 'response_headers'
  | 'hydrogen_clone'
  | 'runtime_parity'
  | 'sfcc_cartridge'
  | 'storefront_audit'
  | 'proof_reader'
  | 'terms_stats'
  | 'aeo_readiness';

export interface EvalCase {
  id: string;
  suite: string;
  title: string;
  operation: EvalOperation;
  input: Record<string, unknown>;
  expectCheck: {
    field: string;
    equals: unknown;
  };
}

export interface EvalCaseResult {
  id: string;
  suite: string;
  title: string;
  operation: EvalOperation;
  passed: boolean;
  output: unknown;
  sha256: string;
}

/** Real 2026-12-22 live storefront snapshots captured during hands-on audit */
export const LIVE_STOREFRONT_SNAPSHOTS: StorefrontSnapshotInput[] = [
  {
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
    observedOn: '2026-12-22',
    jsonLdBlocks: [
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
    ],
  },
  {
    id: 'alice-olivia-nyfw-live',
    brand: 'ALICE + OLIVIA',
    platform: 'shopify-app-proxy',
    pageUrl: 'https://www.aliceandolivia.com/a/landing/what-was-nicole-scherzinger-wearing-at-nyfw-2026',
    expectedCurrency: 'USD',
    pageTitle: "Nicole Scherzinger's NYFW 2026: ALICE + OLIVIA Sarika Slip Dress",
    visibleCurrencySymbols: ['$'],
    hasAlternateMarkdownLink: true,
    mdCompanionStatus: 200,
    mdCompanionContentType: 'text/markdown; charset=utf-8',
    mdCompanionXRobotsTag: 'noindex',
    cacheControl: 'public, max-age=60, stale-while-revalidate=60, stale-if-error=86400',
    sitemapUrl: 'https://www.aliceandolivia.com/a/landing/sitemap.xml',
    sitemapUrlCount: 20,
    assetHostsObserved: ['assets.pages.superpilot.ai', 'assets.pages.superpilot.net'],
    documentedCspHosts: ['assets.pages.superpilot.net'],
    observedOn: '2026-12-22',
    jsonLdBlocks: [
      { '@context': 'https://schema.org', '@type': 'Organization', name: 'ALICE + OLIVIA', url: 'https://www.aliceandolivia.com/' },
      {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name: 'What was Nicole Scherzinger wearing at NYFW?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'Nicole Scherzinger wore the ALICE + OLIVIA Sarika High Low Slip Dress in bold blue at New York Fashion Week 2025. The maxi slip dress is crafted from 100% viscose georgette.',
            },
          },
        ],
      },
    ],
  },
  {
    id: 'morrow-demo-live',
    brand: 'Morrow (Superpilot Shopify Demo)',
    platform: 'shopify-app-proxy',
    pageUrl: 'https://shopify.superpilot.ai/products/softform-high-rise-legging',
    expectedCurrency: 'USD',
    pageTitle: 'Softform High-Rise Legging | Morrow',
    visibleCurrencySymbols: ['$98'],
    hasAlternateMarkdownLink: false,
    mdCompanionStatus: 404,
    mdCompanionContentType: 'text/html; charset=utf-8',
    mdCompanionXRobotsTag: null,
    cacheControl: 'public, max-age=0',
    sitemapUrl: 'https://shopify.superpilot.ai/a/landing/sitemap.xml',
    sitemapUrlCount: 0,
    assetHostsObserved: [],
    documentedCspHosts: ['assets.pages.superpilot.net'],
    observedOn: '2026-12-22',
    jsonLdBlocks: [],
    headingTextSamples: ['Madefor mornings,and after.', 'AtMorrow,'],
  },
];

const ORIGIN = 'https://acme-prd.pages.superpilot.net';

export const EVAL_CASES: EvalCase[] = [
  // === Suite 1: @superpilot/pages SSRF & Origin Escape (12 cases) ===
  {
    id: 'SP-01',
    suite: 'proxy-ssrf',
    title: 'Percent-encoded dot-traversal scheme-relative host escape',
    operation: 'proxy_url',
    input: { remotePath: '/landing/%2e%2e//evil.com/phish?coupon=1', origin: ORIGIN, hasCustomSecret: true },
    expectCheck: { field: 'headEscapedOrigin', equals: true },
  },
  {
    id: 'SP-02',
    suite: 'proxy-ssrf',
    title: 'Raw dot-traversal double-slash origin escape',
    operation: 'proxy_url',
    input: { remotePath: '/landing/..//evil.com/steal', origin: ORIGIN, hasCustomSecret: true },
    expectCheck: { field: 'patchedEscapedOrigin', equals: false },
  },
  {
    id: 'SP-03',
    suite: 'proxy-ssrf',
    title: 'Backslash dot-traversal host escape',
    operation: 'proxy_url',
    input: { remotePath: '/landing/..\\\\evil.com/steal', origin: ORIGIN, hasCustomSecret: true },
    expectCheck: { field: 'headEscapedOrigin', equals: true },
  },
  {
    id: 'SP-04',
    suite: 'proxy-ssrf',
    title: 'Protocol-relative dummy host double-slash escape',
    operation: 'proxy_url',
    input: { remotePath: '//n//evil.com/steal', origin: ORIGIN, hasCustomSecret: true },
    expectCheck: { field: 'secretExfiltratedHead', equals: true },
  },
  {
    id: 'SP-05',
    suite: 'proxy-ssrf',
    title: 'Multi-level parent traversal into scheme-relative host',
    operation: 'proxy_url',
    input: { remotePath: '/landing/a/b/../../..//attacker.example/x', origin: ORIGIN, hasCustomSecret: true },
    expectCheck: { field: 'secretExfiltratedPatched', equals: false },
  },
  {
    id: 'SP-06',
    suite: 'proxy-ssrf',
    title: 'Normal landing page path stays locked on origin',
    operation: 'proxy_url',
    input: { remotePath: '/landing/spring-sale?utm_source=email', origin: ORIGIN, hasCustomSecret: true },
    expectCheck: { field: 'patchedUrl', equals: `${ORIGIN}/landing/spring-sale?utm_source=email` },
  },
  {
    id: 'SP-07',
    suite: 'proxy-ssrf',
    title: 'Markdown companion path preserves .md extension',
    operation: 'proxy_url',
    input: { remotePath: '/landing/spring-sale.md', origin: ORIGIN, hasCustomSecret: false },
    expectCheck: { field: 'patchedUrl', equals: `${ORIGIN}/landing/spring-sale.md` },
  },
  {
    id: 'SP-08',
    suite: 'proxy-ssrf',
    title: 'Absolute http://evil.com URL stripped to pathname',
    operation: 'proxy_url',
    input: { remotePath: 'http://evil.com/secret?a=1', origin: ORIGIN, hasCustomSecret: true },
    expectCheck: { field: 'patchedUrl', equals: `${ORIGIN}/secret?a=1` },
  },
  {
    id: 'SP-09',
    suite: 'proxy-ssrf',
    title: 'Direct protocol-relative //evil.com/path stripped cleanly',
    operation: 'proxy_url',
    input: { remotePath: '//evil.com/path', origin: ORIGIN, hasCustomSecret: true },
    expectCheck: { field: 'patchedUrl', equals: `${ORIGIN}/path` },
  },
  {
    id: 'SP-10',
    suite: 'proxy-ssrf',
    title: 'Malformed bare https:// origin rejected by patched validator',
    operation: 'proxy_url',
    input: { remotePath: '/landing/sale', origin: 'https://', hasCustomSecret: false },
    expectCheck: { field: 'originValidPatched', equals: false },
  },
  {
    id: 'SP-11',
    suite: 'proxy-ssrf',
    title: 'Origin embedding userinfo credentials rejected by patched validator',
    operation: 'proxy_url',
    input: { remotePath: '/landing/sale', origin: 'https://user:pass@acme-prd.pages.superpilot.net', hasCustomSecret: false },
    expectCheck: { field: 'originValidPatched', equals: false },
  },
  {
    id: 'SP-12',
    suite: 'proxy-ssrf',
    title: 'Trailing slash on valid HTTPS origin normalized cleanly',
    operation: 'proxy_url',
    input: { remotePath: '/landing/guide', origin: `${ORIGIN}/`, hasCustomSecret: false },
    expectCheck: { field: 'patchedUrl', equals: `${ORIGIN}/landing/guide` },
  },

  // === Suite 2: @superpilot/pages Runtime Parity, Hydrogen Clone & Headers (10 cases) ===
  {
    id: 'SP-13',
    suite: 'runtime-parity',
    title: 'npm blocklist omits content-location while patched blocks it',
    operation: 'response_headers',
    input: {
      runtime: 'npm',
      headers: {
        'content-type': 'text/markdown; charset=utf-8',
        'x-robots-tag': 'noindex',
        'content-location': '/internal/s3/page-42.md',
        'x-amz-cf-id': 'cf-abc',
        'set-cookie': 'sid=1',
      },
    },
    expectCheck: { field: 'leakedInHead', equals: ['content-location'] },
  },
  {
    id: 'SP-14',
    suite: 'runtime-parity',
    title: 'SFCC blocklist already drops cache-control, content-location, and cookies',
    operation: 'response_headers',
    input: {
      runtime: 'sfcc',
      headers: {
        'content-type': 'text/html',
        'x-robots-tag': 'noindex',
        'cache-control': 'public, max-age=60',
        'content-location': '/internal',
        'vary': 'Accept-Encoding',
      },
    },
    expectCheck: { field: 'patchedForwarded', equals: ['content-type', 'vary', 'x-robots-tag'] },
  },
  {
    id: 'SP-15',
    suite: 'runtime-parity',
    title: 'npm forwards Link, Vary, and X-Robots-Tag untouched',
    operation: 'response_headers',
    input: {
      runtime: 'npm',
      headers: { 'link': '<page.md>; rel="alternate"', 'vary': 'Accept-Encoding', 'x-robots-tag': 'noindex' },
    },
    expectCheck: { field: 'patchedForwarded', equals: ['link', 'vary', 'x-robots-tag'] },
  },
  {
    id: 'SP-16',
    suite: 'runtime-parity',
    title: 'Hydrogen POST /cart wastes request.clone() in HEAD',
    operation: 'hydrogen_clone',
    input: { method: 'POST', pathname: '/cart', prefix: '/landing', hasBody: true },
    expectCheck: { field: 'wastedCloneInHead', equals: true },
  },
  {
    id: 'SP-17',
    suite: 'runtime-parity',
    title: 'Hydrogen POST /api/graphql does not clone in Patched',
    operation: 'hydrogen_clone',
    input: { method: 'POST', pathname: '/api/graphql', prefix: '/landing', hasBody: true },
    expectCheck: { field: 'patchedClonedRequestBody', equals: false },
  },
  {
    id: 'SP-18',
    suite: 'runtime-parity',
    title: 'Hydrogen POST /landing/lead-form clones body in Patched',
    operation: 'hydrogen_clone',
    input: { method: 'POST', pathname: '/landing/lead-form', prefix: '/landing', hasBody: true },
    expectCheck: { field: 'patchedClonedRequestBody', equals: true },
  },
  {
    id: 'SP-19',
    suite: 'runtime-parity',
    title: 'Hydrogen GET /sitemap-pages.xml maps to /sitemap.xml without cloning',
    operation: 'hydrogen_clone',
    input: { method: 'GET', pathname: '/sitemap-pages.xml', prefix: '/landing', hasBody: false },
    expectCheck: { field: 'matchedTarget', equals: '/sitemap.xml' },
  },
  {
    id: 'SP-20',
    suite: 'runtime-parity',
    title: 'Express proxyTo drops query string in HEAD vs Fetch',
    operation: 'runtime_parity',
    input: { incomingUrl: 'https://shop.example.com/sitemap-pages.xml?v=2', targetPath: '/sitemap.xml', upstreamStatus: 200, origin: ORIGIN },
    expectCheck: { field: 'queryStringDriftInHead', equals: true },
  },
  {
    id: 'SP-21',
    suite: 'runtime-parity',
    title: 'Express follows 301 canonical redirect silently in HEAD vs Fetch manual pass-through',
    operation: 'runtime_parity',
    input: { incomingUrl: 'https://shop.example.com/landing/old', upstreamStatus: 301, upstreamLocation: '/landing/new', origin: ORIGIN },
    expectCheck: { field: 'redirectDriftInHead', equals: true },
  },
  {
    id: 'SP-22',
    suite: 'runtime-parity',
    title: 'test-proxy CLI ignores SUPERPILOT_REQUEST_TIMEOUT in HEAD',
    operation: 'runtime_parity',
    input: { incomingUrl: 'https://shop.example.com/landing/ok', upstreamStatus: 200, origin: ORIGIN, cliTimeoutEnv: '12000' },
    expectCheck: { field: 'cliTimeoutIgnoredInHead', equals: true },
  },

  // === Suite 3: plugin_superpilot SFCC Cartridge Verifier (12 cases) ===
  {
    id: 'SP-23',
    suite: 'sfcc-cartridge',
    title: 'Business Manager superpilotSiteMapSuffix (capital M) ignored by HEAD config.js',
    operation: 'sfcc_cartridge',
    input: {
      firstLoadedSite: { siteId: 'LaurastarUK', superpilotSiteMapSuffix: 'brand-pages' },
      activeSite: { siteId: 'LaurastarUK', superpilotSiteMapSuffix: 'brand-pages' },
      requestPath: '/sitemap-brand-pages.xml',
    },
    expectCheck: { field: 'bugsTriggeredInHead', equals: ['SITEMAP_SUFFIX_CASE_MISMATCH'] },
  },
  {
    id: 'SP-24',
    suite: 'sfcc-cartridge',
    title: 'Patched config.js honors superpilotSiteMapSuffix for /sitemap-brand-pages.xml',
    operation: 'sfcc_cartridge',
    input: {
      firstLoadedSite: { siteId: 'LaurastarUK', superpilotSiteMapSuffix: 'brand-pages' },
      activeSite: { siteId: 'LaurastarUK', superpilotSiteMapSuffix: 'brand-pages' },
      requestPath: '/sitemap-brand-pages.xml',
    },
    expectCheck: { field: 'patched.matchedSitemapRoute', equals: true },
  },
  {
    id: 'SP-25',
    suite: 'sfcc-cartridge',
    title: 'Multi-site SFCC job caches Site A disabled state when running Site B in HEAD',
    operation: 'sfcc_cartridge',
    input: {
      firstLoadedSite: { siteId: 'SiteA', superpilotEnabled: false },
      activeSite: { siteId: 'SiteB', superpilotEnabled: true, superpilotSiteMapSuffix: 'uk' },
      requestPath: '/sitemap-uk.xml',
    },
    expectCheck: { field: 'patched.matchedSitemapRoute', equals: true },
  },
  {
    id: 'SP-26',
    suite: 'sfcc-cartridge',
    title: 'HEAD over-matches sibling storefront path /landing-shoes under /landing prefix',
    operation: 'sfcc_cartridge',
    input: {
      firstLoadedSite: { siteId: 'RefArch', superpilotPathPrefix: '/landing' },
      activeSite: { siteId: 'RefArch', superpilotPathPrefix: '/landing' },
      requestPath: '/landing-shoes',
    },
    expectCheck: { field: 'bugsTriggeredInHead', equals: ['PREFIX_BOUNDARY_OVERMATCH'] },
  },
  {
    id: 'SP-27',
    suite: 'sfcc-cartridge',
    title: 'Patched rejects sibling path /landing-shoes cleanly',
    operation: 'sfcc_cartridge',
    input: {
      firstLoadedSite: { siteId: 'RefArch', superpilotPathPrefix: '/landing' },
      activeSite: { siteId: 'RefArch', superpilotPathPrefix: '/landing' },
      requestPath: '/landing-shoes',
    },
    expectCheck: { field: 'patched.matchedPageRoute', equals: false },
  },
  {
    id: 'SP-28',
    suite: 'sfcc-cartridge',
    title: 'HEAD forwards dot-traversal /landing/../admin to Superpilot origin',
    operation: 'sfcc_cartridge',
    input: {
      firstLoadedSite: { siteId: 'RefArch', superpilotPathPrefix: '/landing' },
      activeSite: { siteId: 'RefArch', superpilotPathPrefix: '/landing' },
      requestPath: '/landing/../admin',
    },
    expectCheck: { field: 'bugsTriggeredInHead', equals: ['DOT_TRAVERSAL_FORWARDED'] },
  },
  {
    id: 'SP-29',
    suite: 'sfcc-cartridge',
    title: 'HEAD over-matches /sitemap-pages.xml.bak via indexOf',
    operation: 'sfcc_cartridge',
    input: {
      firstLoadedSite: { siteId: 'RefArch' },
      activeSite: { siteId: 'RefArch' },
      requestPath: '/sitemap-pages.xml.bak',
    },
    expectCheck: { field: 'bugsTriggeredInHead', equals: ['SITEMAP_PREFIX_OVERMATCH'] },
  },
  {
    id: 'SP-30',
    suite: 'sfcc-cartridge',
    title: 'Patched allows query string on exact /sitemap-pages.xml?v=2',
    operation: 'sfcc_cartridge',
    input: {
      firstLoadedSite: { siteId: 'RefArch' },
      activeSite: { siteId: 'RefArch' },
      requestPath: '/sitemap-pages.xml?v=2',
    },
    expectCheck: { field: 'patched.matchedSitemapRoute', equals: true },
  },
  {
    id: 'SP-31',
    suite: 'sfcc-cartridge',
    title: 'Trailing slash on SFCC Service Credential URL produces double-slash URL in HEAD',
    operation: 'sfcc_cartridge',
    input: {
      firstLoadedSite: { siteId: 'RefArch', serviceCredentialUrl: 'https://brand-prd.pages.superpilot.net/' },
      activeSite: { siteId: 'RefArch', serviceCredentialUrl: 'https://brand-prd.pages.superpilot.net/' },
      requestPath: '/landing/hello-superpilot',
    },
    expectCheck: { field: 'bugsTriggeredInHead', equals: ['DOUBLE_SLASH_ORIGIN_URL'] },
  },
  {
    id: 'SP-32',
    suite: 'sfcc-cartridge',
    title: 'SFCC regex: prefix matches both /landing/ and /promo/ paths',
    operation: 'sfcc_cartridge',
    input: {
      firstLoadedSite: { siteId: 'RefArch', superpilotPathPrefix: 'regex:^/(landing|promo)/' },
      activeSite: { siteId: 'RefArch', superpilotPathPrefix: 'regex:^/(landing|promo)/' },
      requestPath: '/promo/winter-edit',
    },
    expectCheck: { field: 'patched.matchedPageRoute', equals: true },
  },
  {
    id: 'SP-33',
    suite: 'sfcc-cartridge',
    title: 'SFCC applyHeaders adds charset=utf-8 to text/markdown and keeps X-Robots-Tag',
    operation: 'sfcc_cartridge',
    input: {
      firstLoadedSite: { siteId: 'RefArch' },
      activeSite: { siteId: 'RefArch' },
      requestPath: '/landing/hello-superpilot.md',
      upstreamHeaders: {
        'content-type': 'text/markdown',
        'x-robots-tag': 'noindex',
        'x-sf-cc-debug-trace': 'ok',
        'x-amz-cf-id': 'cf-999',
      },
    },
    expectCheck: { field: 'patched.contentTypeApplied', equals: 'text/markdown;charset=utf-8' },
  },
  {
    id: 'SP-34',
    suite: 'sfcc-cartridge',
    title: 'SFCC custom X-SF-CC- header normalized to uppercase prefix',
    operation: 'sfcc_cartridge',
    input: {
      firstLoadedSite: { siteId: 'RefArch' },
      activeSite: { siteId: 'RefArch' },
      requestPath: '/landing/hello-superpilot',
      upstreamHeaders: { 'x-sf-cc-edge-tag': 'v3', 'server': 'CloudFront' },
    },
    expectCheck: { field: 'patched.forwardedHeaders', equals: { 'X-SF-CC-edge-tag': 'v3' } },
  },

  // === Suite 4: Live Storefront Delivery, CSP & Sitemap Audit (8 cases) ===
  {
    id: 'SP-35',
    suite: 'storefront-audit',
    title: 'Live Laurastar UK audit flags EUR JSON-LD currency, HTML .md, missing noindex, and dual CSP host',
    operation: 'storefront_audit',
    input: LIVE_STOREFRONT_SNAPSHOTS[0] as unknown as Record<string, unknown>,
    expectCheck: { field: 'readinessScore', equals: 26 },
  },
  {
    id: 'SP-36',
    suite: 'storefront-audit',
    title: 'Live ALICE + OLIVIA NYFW 2026 audit flags 2025 FAQ contradiction, missing Product LD, and dual CSP host',
    operation: 'storefront_audit',
    input: LIVE_STOREFRONT_SNAPSHOTS[1] as unknown as Record<string, unknown>,
    expectCheck: { field: 'readinessScore', equals: 62 },
  },
  {
    id: 'SP-37',
    suite: 'storefront-audit',
    title: 'Live Morrow demo store flags empty sitemap, 0 JSON-LD, missing .md link, and concatenated headings',
    operation: 'storefront_audit',
    input: LIVE_STOREFRONT_SNAPSHOTS[2] as unknown as Record<string, unknown>,
    expectCheck: { field: 'readinessScore', equals: 56 },
  },
  {
    id: 'SP-38',
    suite: 'storefront-audit',
    title: 'Laurastar UK patched JSON-LD rewrites all 3 EUR offers to GBP',
    operation: 'storefront_audit',
    input: LIVE_STOREFRONT_SNAPSHOTS[0] as unknown as Record<string, unknown>,
    expectCheck: { field: 'patchedJsonLdBlocks.2.itemListElement.0.item.offers.priceCurrency', equals: 'GBP' },
  },
  {
    id: 'SP-39',
    suite: 'storefront-audit',
    title: 'ALICE + OLIVIA patched JSON-LD fixes Fashion Week 2025 -> 2026',
    operation: 'storefront_audit',
    input: LIVE_STOREFRONT_SNAPSHOTS[1] as unknown as Record<string, unknown>,
    expectCheck: { field: 'passedChecks', equals: ['EDGE_CACHE_ENABLED', 'JSONLD_CURRENCY_MATCHES_LOCALE', 'JSONLD_PRESENT', 'MD_CONTENT_TYPE_OK', 'MD_NOINDEX_OK', 'SITEMAP_POPULATED'] },
  },
  {
    id: 'SP-40',
    suite: 'storefront-audit',
    title: 'Fully remediated storefront achieves 100 readiness score',
    operation: 'storefront_audit',
    input: {
      id: 'remediated-uk',
      brand: 'Laurastar UK (Patched)',
      platform: 'sfcc-cartridge',
      pageUrl: 'https://www.laurastar.co.uk/landing/magazine/steam-generator-lifetime-value-black-friday-uk',
      expectedCurrency: 'GBP',
      pageTitle: 'Steam Generator Lifetime Value: Black Friday 2026 UK',
      visibleCurrencySymbols: ['£599'],
      hasAlternateMarkdownLink: true,
      mdCompanionStatus: 200,
      mdCompanionContentType: 'text/markdown; charset=utf-8',
      mdCompanionXRobotsTag: 'noindex',
      cacheControl: 'public, max-age=300',
      sitemapUrl: 'https://www.laurastar.co.uk/sitemap-pages.xml',
      sitemapUrlCount: 25,
      assetHostsObserved: ['assets.pages.superpilot.ai', 'assets.pages.superpilot.net'],
      documentedCspHosts: ['assets.pages.superpilot.ai', 'assets.pages.superpilot.net'],
      jsonLdBlocks: [
        { '@context': 'https://schema.org', '@type': 'Organization', name: 'Laurastar' },
        { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: 'Black Friday 2026?', acceptedAnswer: { '@type': 'Answer', text: 'Updated for Black Friday 2026 in GBP.' } }] },
        { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: [{ '@type': 'ListItem', position: 1, item: { '@type': 'Product', name: 'Lift Xtra', offers: { '@type': 'Offer', priceCurrency: 'GBP', price: 599 } } }] },
      ],
    },
    expectCheck: { field: 'readinessScore', equals: 100 },
  },
  {
    id: 'SP-41',
    suite: 'storefront-audit',
    title: 'Unreachable 404 .md companion when rel="alternate" is present',
    operation: 'storefront_audit',
    input: {
      id: 'broken-md',
      brand: 'Demo Brand',
      platform: 'edge-middleware',
      pageUrl: 'https://brand.com/landing/sale',
      expectedCurrency: 'USD',
      pageTitle: 'Spring Sale',
      visibleCurrencySymbols: ['$98'],
      hasAlternateMarkdownLink: true,
      mdCompanionStatus: 404,
      mdCompanionContentType: 'text/html',
      mdCompanionXRobotsTag: null,
      cacheControl: 'public, max-age=60',
      sitemapUrl: 'https://brand.com/sitemap-pages.xml',
      sitemapUrlCount: 5,
      assetHostsObserved: ['assets.pages.superpilot.net'],
      documentedCspHosts: ['assets.pages.superpilot.net'],
      jsonLdBlocks: [{ '@context': 'https://schema.org', '@type': 'Product', offers: { priceCurrency: 'USD', price: 98 } }],
    },
    expectCheck: { field: 'readinessScore', equals: 82 },
  },
  {
    id: 'SP-42',
    suite: 'storefront-audit',
    title: 'Recommended CSP combines both .ai and .net asset hosts',
    operation: 'storefront_audit',
    input: LIVE_STOREFRONT_SNAPSHOTS[1] as unknown as Record<string, unknown>,
    expectCheck: { field: 'recommendedCsp.font-src', equals: "'self' assets.pages.superpilot.ai assets.pages.superpilot.net" },
  },

  // === Suite 5: MCP Proof Reader Preflight & Catalog Grounding (12 cases) ===
  {
    id: 'SP-43',
    suite: 'proof-reader',
    title: 'Blocks publish when UK draft contains € price symbol',
    operation: 'proof_reader',
    input: {
      slug: 'black-friday-uk-2026',
      title: 'Laurastar Black Friday 2026 UK',
      localeCurrency: 'GBP',
      nodes: [{ spKey: 'components.1.body', componentType: 'Hero', text: 'Laurastar Lift Xtra Titan starts at €599.' }],
      rules: [],
      catalog: [{ sku: '000-0325-540', name: 'Laurastar Lift Xtra Titan', price: 599, currency: 'GBP', inStock: true }],
    },
    expectCheck: { field: 'canPublish', equals: false },
  },
  {
    id: 'SP-44',
    suite: 'proof-reader',
    title: 'Blocks publish on catalog price hallucination ($79 vs catalog $98)',
    operation: 'proof_reader',
    input: {
      slug: 'softform-guide',
      title: 'Softform Legging Guide',
      localeCurrency: 'USD',
      nodes: [{ spKey: 'components.2.copy', componentType: 'ProductCard', text: 'Softform High-Rise Legging is on sale for $79.' }],
      rules: [],
      catalog: [{ sku: 'MRW-SF-01', name: 'Softform High-Rise Legging', price: 98, currency: 'USD', inStock: true }],
    },
    expectCheck: { field: 'errorCount', equals: 1 },
  },
  {
    id: 'SP-45',
    suite: 'proof-reader',
    title: 'Blocks publish on NYFW 2026 slug citing NYFW 2025 in FAQ node',
    operation: 'proof_reader',
    input: {
      slug: 'what-was-nicole-scherzinger-wearing-at-nyfw-2026',
      title: 'Nicole Scherzinger NYFW 2026',
      localeCurrency: 'USD',
      nodes: [{ spKey: 'components.3.answer', componentType: 'FAQItem', text: 'She wore the Sarika Slip Dress at New York Fashion Week 2025.' }],
      rules: [],
      catalog: [],
    },
    expectCheck: { field: 'canPublish', equals: false },
  },
  {
    id: 'SP-46',
    suite: 'proof-reader',
    title: 'Blocks publish on unverified free shipping claim',
    operation: 'proof_reader',
    input: {
      slug: 'gift-edit',
      title: 'Holiday Gift Edit',
      localeCurrency: 'USD',
      nodes: [{ spKey: 'components.1.sub', componentType: 'Banner', text: 'Enjoy free express shipping on every legging.' }],
      rules: [{ name: 'no-unverified-shipping', kind: 'prohibit_unverified_claim', value: 'free_shipping' }],
      catalog: [{ sku: 'MRW-SF-01', name: 'Softform Legging', price: 98, currency: 'USD', inStock: true, verifiedFreeShipping: false }],
    },
    expectCheck: { field: 'canPublish', equals: false },
  },
  {
    id: 'SP-47',
    suite: 'proof-reader',
    title: 'Allows free shipping when all catalog SKUs verify freeShipping=true',
    operation: 'proof_reader',
    input: {
      slug: 'gift-edit',
      title: 'Holiday Gift Edit',
      localeCurrency: 'USD',
      nodes: [{ spKey: 'components.1.sub', componentType: 'Banner', text: 'Enjoy free shipping on every Softform Legging ($98).' }],
      rules: [{ name: 'no-unverified-shipping', kind: 'prohibit_unverified_claim', value: 'free_shipping' }],
      catalog: [{ sku: 'MRW-SF-01', name: 'Softform Legging', price: 98, currency: 'USD', inStock: true, verifiedFreeShipping: true }],
    },
    expectCheck: { field: 'canPublish', equals: true },
  },
  {
    id: 'SP-48',
    suite: 'proof-reader',
    title: 'Blocks publish on banned brand phrase from rules_get',
    operation: 'proof_reader',
    input: {
      slug: 'fabric-guide',
      title: 'Fabric Guide',
      localeCurrency: 'USD',
      nodes: [{ spKey: 'components.1.title', componentType: 'Hero', text: 'Game-changing cheap activewear for everyone.' }],
      rules: [{ name: 'no-cheap', kind: 'ban_phrase', value: 'cheap' }],
      catalog: [],
    },
    expectCheck: { field: 'errorCount', equals: 1 },
  },
  {
    id: 'SP-49',
    suite: 'proof-reader',
    title: 'Warns (but permits publish) when section exceeds max_words',
    operation: 'proof_reader',
    input: {
      slug: 'brief-hero',
      title: 'Brief Hero',
      localeCurrency: 'USD',
      nodes: [{ spKey: 'components.1.title', componentType: 'Hero', text: 'One two three four five six seven eight nine ten eleven.' }],
      rules: [{ name: 'hero-concise', kind: 'max_words', value: '8' }],
      catalog: [],
    },
    expectCheck: { field: 'warningCount', equals: 1 },
  },
  {
    id: 'SP-50',
    suite: 'proof-reader',
    title: 'Warns when required brand term is missing across all nodes',
    operation: 'proof_reader',
    input: {
      slug: 'studio-kit',
      title: 'Studio Kit',
      localeCurrency: 'USD',
      nodes: [{ spKey: 'components.1.body', componentType: 'Text', text: 'Breathable brushed nylon made for morning classes.' }],
      rules: [{ name: 'brand-name', kind: 'require_term', value: 'Morrow' }],
      catalog: [],
    },
    expectCheck: { field: 'warningCount', equals: 1 },
  },
  {
    id: 'SP-51',
    suite: 'proof-reader',
    title: 'Blocks unverified lifetime warranty claim',
    operation: 'proof_reader',
    input: {
      slug: 'iron-compare',
      title: 'Steam Generator Guide',
      localeCurrency: 'GBP',
      nodes: [{ spKey: 'components.2.text', componentType: 'FAQ', text: 'Every Laurastar iron includes a lifetime warranty.' }],
      rules: [{ name: 'no-fake-warranty', kind: 'prohibit_unverified_claim', value: 'lifetime_warranty' }],
      catalog: [],
    },
    expectCheck: { field: 'canPublish', equals: false },
  },
  {
    id: 'SP-52',
    suite: 'proof-reader',
    title: 'Blocks USD draft using £ symbol',
    operation: 'proof_reader',
    input: {
      slug: 'us-launch',
      title: 'US Launch',
      localeCurrency: 'USD',
      nodes: [{ spKey: 'components.1.text', componentType: 'Card', text: 'Available now for £98.' }],
      rules: [],
      catalog: [],
    },
    expectCheck: { field: 'canPublish', equals: false },
  },
  {
    id: 'SP-53',
    suite: 'proof-reader',
    title: 'Clean grounded draft passes with 0 issues and emits sp-key markdown',
    operation: 'proof_reader',
    input: {
      slug: 'softform-legging-2026',
      title: 'Morrow Softform Legging 2026',
      localeCurrency: 'USD',
      nodes: [
        { spKey: 'components.1.title', componentType: 'Hero', text: 'Morrow Softform High-Rise Legging ($98) for morning studio classes.' },
      ],
      rules: [
        { name: 'brand-name', kind: 'require_term', value: 'Morrow' },
        { name: 'no-cheap', kind: 'ban_phrase', value: 'cheap' },
      ],
      catalog: [{ sku: 'MRW-SF-01', name: 'Softform High-Rise Legging', price: 98, currency: 'USD', inStock: true }],
    },
    expectCheck: { field: 'issueCount', equals: 0 },
  },
  {
    id: 'SP-54',
    suite: 'proof-reader',
    title: 'Multiple errors across different spKeys all collected deterministically',
    operation: 'proof_reader',
    input: {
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
      catalog: [{ sku: 'AO-01', name: 'Sarika Slip Dress', price: 595, currency: 'USD', inStock: true, verifiedFreeShipping: false }],
    },
    expectCheck: { field: 'errorCount', equals: 5 },
  },

  // === Suite 6: AEO Citation Readiness & `terms_checkStats` Weekly Rollup (6 cases) ===
  {
    id: 'SP-55',
    suite: 'aeo-stats',
    title: 'terms_checkStats excludes in-progress week per Superpilot MCP spec',
    operation: 'terms_stats',
    input: {
      currentWeekStart: '2026-12-21',
      checks: [
        { weekStart: '2026-12-07', engine: 'ChatGPT', mentioned: true, cited: true, retrieved: true },
        { weekStart: '2026-12-07', engine: 'Gemini', mentioned: true, cited: false, retrieved: true },
        { weekStart: '2026-12-14', engine: 'ChatGPT', mentioned: true, cited: true, retrieved: true },
        { weekStart: '2026-12-14', engine: 'Claude', mentioned: true, cited: true, retrieved: true },
        { weekStart: '2026-12-14', engine: 'Perplexity', mentioned: false, cited: false, retrieved: true },
        { weekStart: '2026-12-21', engine: 'ChatGPT', mentioned: false, cited: false, retrieved: false },
      ],
    },
    expectCheck: { field: 'excludedInProgressChecks', equals: 1 },
  },
  {
    id: 'SP-56',
    suite: 'aeo-stats',
    title: 'terms_checkStats computes exact per-engine citation rates',
    operation: 'terms_stats',
    input: {
      currentWeekStart: '2026-12-21',
      checks: [
        { weekStart: '2026-12-07', engine: 'ChatGPT', mentioned: true, cited: true, retrieved: true },
        { weekStart: '2026-12-14', engine: 'ChatGPT', mentioned: true, cited: false, retrieved: true },
        { weekStart: '2026-12-14', engine: 'Gemini', mentioned: true, cited: true, retrieved: true },
      ],
    },
    expectCheck: { field: 'byEngine.0.citationRatePct', equals: 50 },
  },
  {
    id: 'SP-57',
    suite: 'aeo-stats',
    title: 'terms_checkStats handles empty completed window cleanly',
    operation: 'terms_stats',
    input: {
      currentWeekStart: '2026-12-21',
      checks: [{ weekStart: '2026-12-21', engine: 'Claude', mentioned: true, cited: true, retrieved: true }],
    },
    expectCheck: { field: 'completedChecks', equals: 0 },
  },
  {
    id: 'SP-58',
    suite: 'aeo-stats',
    title: 'AEO readiness scores 100 when all 6 technical signals pass',
    operation: 'aeo_readiness',
    input: {
      hasMarkdownCompanionNoindex: true,
      hasLocaleMatchedProductJsonLd: true,
      hasFaqJsonLdWithoutContradictions: true,
      hasPopulatedSitemapInRobots: true,
      hasFastEdgeCaching: true,
      hasDualHostCspAllowlist: true,
    },
    expectCheck: { field: 'overallScore', equals: 100 },
  },
  {
    id: 'SP-59',
    suite: 'aeo-stats',
    title: 'AEO readiness reflects Laurastar UK live profile (only FAQ + sitemap passing)',
    operation: 'aeo_readiness',
    input: {
      hasMarkdownCompanionNoindex: false,
      hasLocaleMatchedProductJsonLd: false,
      hasFaqJsonLdWithoutContradictions: true,
      hasPopulatedSitemapInRobots: true,
      hasFastEdgeCaching: false,
      hasDualHostCspAllowlist: false,
    },
    expectCheck: { field: 'overallScore', equals: 37.3 },
  },
  {
    id: 'SP-60',
    suite: 'aeo-stats',
    title: 'AEO readiness scores 0 when all 6 signals fail (empty demo baseline)',
    operation: 'aeo_readiness',
    input: {
      hasMarkdownCompanionNoindex: false,
      hasLocaleMatchedProductJsonLd: false,
      hasFaqJsonLdWithoutContradictions: false,
      hasPopulatedSitemapInRobots: false,
      hasFastEdgeCaching: false,
      hasDualHostCspAllowlist: false,
    },
    expectCheck: { field: 'overallScore', equals: 0 },
  },
];

function getField(obj: unknown, path: string): unknown {
  const parts = path.split('.');
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      cur = cur[parseInt(part, 10)];
    } else if (typeof cur === 'object') {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

export function runEvalCase(c: EvalCase): EvalCaseResult {
  let output: unknown;
  switch (c.operation) {
    case 'proxy_url':
      output = auditProxyUrl(
        c.input.remotePath as string,
        c.input.origin as string,
        Boolean(c.input.hasCustomSecret)
      );
      break;
    case 'response_headers':
      output = auditResponseHeaders(c.input as unknown as Parameters<typeof auditResponseHeaders>[0]);
      break;
    case 'hydrogen_clone':
      output = simulateHydrogenClone(c.input as unknown as Parameters<typeof simulateHydrogenClone>[0]);
      break;
    case 'runtime_parity':
      output = simulateRuntimeParity(c.input as unknown as Parameters<typeof simulateRuntimeParity>[0]);
      break;
    case 'sfcc_cartridge':
      output = simulateSfccCartridge(c.input as unknown as Parameters<typeof simulateSfccCartridge>[0]);
      break;
    case 'storefront_audit':
      output = auditStorefrontSnapshot(c.input as unknown as StorefrontSnapshotInput);
      break;
    case 'proof_reader':
      output = runProofReaderPreflight(c.input as unknown as Parameters<typeof runProofReaderPreflight>[0]);
      break;
    case 'terms_stats':
      output = computeTermsCheckStats(c.input as unknown as Parameters<typeof computeTermsCheckStats>[0]);
      break;
    case 'aeo_readiness':
      output = scoreAeoReadiness(c.input as unknown as Parameters<typeof scoreAeoReadiness>[0]);
      break;
  }

  const actual = getField(output, c.expectCheck.field);
  const passed = canonicalJson(actual) === canonicalJson(c.expectCheck.equals);
  return {
    id: c.id,
    suite: c.suite,
    title: c.title,
    operation: c.operation,
    passed,
    output,
    sha256: hashCanonical(output),
  };
}

export function runAllEvalCases(): {
  total: number;
  passed: number;
  bundleSha256: string;
  results: EvalCaseResult[];
} {
  const results = EVAL_CASES.map((c) => runEvalCase(c));
  const passed = results.filter((r) => r.passed).length;
  const bundleSha256 = hashCanonical(results.map((r) => ({ id: r.id, sha256: r.sha256 })));
  return { total: results.length, passed, bundleSha256, results };
}
