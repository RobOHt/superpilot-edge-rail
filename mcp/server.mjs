#!/usr/bin/env node
/**
 * Zero-dependency stdio MCP server (JSON-RPC 2.0 over newline-delimited stdin/stdout)
 * exposing 7 read-only preflight verification tools for Superpilot Labs.
 * Runs directly on plain Node.js ESM (`node mcp/server.mjs`).
 */

import crypto from 'node:crypto';
import readline from 'node:readline';

// ---------------------------------------------------------------------------
// Canonical JSON + SHA-256 (mirrors packages/engine/src/canonical.ts)
// ---------------------------------------------------------------------------

function canonicalize(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    return Object.is(value, -0) ? 0 : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => canonicalize(item));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) {
        out[key] = canonicalize(value[key]);
      }
    }
    return out;
  }
  return String(value);
}

function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

function hashCanonical(value) {
  return crypto.createHash('sha256').update(canonicalJson(value), 'utf-8').digest('hex');
}

// ---------------------------------------------------------------------------
// Proxy Security & Header Audit (mirrors packages/engine/src/proxySecurity.ts)
// ---------------------------------------------------------------------------

const HEAD_BLOCKED_RESPONSE_HEADERS = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-encoding',
  'content-length',
  'set-cookie',
  'clear-site-data',
  'strict-transport-security',
  'alt-svc',
  'referrer-policy',
  'access-control-allow-origin',
  'access-control-allow-methods',
  'access-control-allow-headers',
  'access-control-allow-credentials',
  'access-control-expose-headers',
  'access-control-max-age',
  'nel',
  'report-to',
  'reporting-endpoints',
  'server',
  'server-timing',
  'via',
  'age',
  'x-cache',
  'x-amz-cf-id',
  'x-amz-cf-pop',
  'x-amzn-trace-id',
  'x-powered-by',
];

const PATCHED_BLOCKED_RESPONSE_HEADERS = [
  ...HEAD_BLOCKED_RESPONSE_HEADERS,
  'content-location',
];

const SFCC_EXTRA_BLOCKED_HEADERS = [
  'cache-control',
  'expires',
  'pragma',
  'date',
];

function assertHttpsOriginHead(origin) {
  if (!origin.startsWith('https://')) {
    throw new Error('SUPERPILOT_ORIGIN must be an https:// URL');
  }
  return origin;
}

function assertHttpsOriginPatched(origin) {
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    throw new Error('SUPERPILOT_ORIGIN must be a valid https:// URL');
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
    throw new Error('SUPERPILOT_ORIGIN must be an https:// URL without credentials');
  }
  return parsed.origin;
}

function buildProxyUrlHead(remotePath, origin) {
  const parsed = new URL(remotePath, 'http://n');
  return new URL(parsed.pathname + parsed.search, origin).href;
}

function buildProxyUrlPatched(remotePath, origin) {
  const trusted = new URL(assertHttpsOriginPatched(origin));
  const sanitized = remotePath.replace(/\\/g, '/');
  const parsed = new URL(sanitized, 'http://n');
  const safePath = parsed.pathname.replace(/^\/+/, '/');
  const target = new URL(trusted.origin);
  target.pathname = safePath;
  target.search = parsed.search;
  if (target.origin !== trusted.origin) {
    throw new Error(`Resolved proxy URL escaped trusted origin: ${trusted.origin}`);
  }
  return target.href;
}

function auditProxyUrl(remotePath, origin, hasCustomSecret = true) {
  let originValidHead = false;
  try {
    assertHttpsOriginHead(origin);
    originValidHead = true;
  } catch {
    originValidHead = false;
  }

  let originValidPatched = false;
  let expectedOrigin = null;
  try {
    expectedOrigin = assertHttpsOriginPatched(origin);
    originValidPatched = true;
  } catch {
    originValidPatched = false;
  }

  let headUrl = null;
  let headError = null;
  let headEscapedOrigin = false;
  if (originValidHead) {
    try {
      headUrl = buildProxyUrlHead(remotePath, origin);
      if (expectedOrigin) {
        headEscapedOrigin = new URL(headUrl).origin !== expectedOrigin;
      }
    } catch (err) {
      headError = err instanceof Error ? err.message : String(err);
    }
  } else {
    headError = 'SUPERPILOT_ORIGIN must be an https:// URL';
  }

  let patchedUrl = null;
  let patchedError = null;
  let patchedEscapedOrigin = false;
  try {
    patchedUrl = buildProxyUrlPatched(remotePath, origin);
    if (expectedOrigin) {
      patchedEscapedOrigin = new URL(patchedUrl).origin !== expectedOrigin;
    }
  } catch (err) {
    patchedError = err instanceof Error ? err.message : String(err);
  }

  const secretExfiltratedHead = Boolean(hasCustomSecret) && headEscapedOrigin;
  const secretExfiltratedPatched = Boolean(hasCustomSecret) && patchedEscapedOrigin;

  let severity = 'ok';
  if (headEscapedOrigin) {
    severity = 'critical';
  } else if (originValidHead && !originValidPatched) {
    severity = 'high';
  }

  return {
    inputPath: remotePath,
    origin,
    originValidHead,
    originValidPatched,
    headUrl,
    headEscapedOrigin,
    headError,
    patchedUrl,
    patchedEscapedOrigin,
    patchedError,
    secretExfiltratedHead,
    secretExfiltratedPatched,
    severity,
  };
}

function auditResponseHeaders(input) {
  const headList =
    input.runtime === 'sfcc'
      ? [...HEAD_BLOCKED_RESPONSE_HEADERS, 'content-location', ...SFCC_EXTRA_BLOCKED_HEADERS]
      : [...HEAD_BLOCKED_RESPONSE_HEADERS];
  const patchedList =
    input.runtime === 'sfcc'
      ? [...PATCHED_BLOCKED_RESPONSE_HEADERS, ...SFCC_EXTRA_BLOCKED_HEADERS]
      : [...PATCHED_BLOCKED_RESPONSE_HEADERS];

  const keys = Object.keys(input.headers).map((k) => k.toLowerCase()).sort();
  const headBlocked = keys.filter((k) => headList.includes(k));
  const headForwarded = keys.filter((k) => !headList.includes(k));
  const patchedBlocked = keys.filter((k) => patchedList.includes(k));
  const patchedForwarded = keys.filter((k) => !patchedList.includes(k));
  const leakedInHead = headForwarded.filter((k) => !patchedForwarded.includes(k));

  return {
    runtime: input.runtime,
    headForwarded,
    headBlocked,
    patchedForwarded,
    patchedBlocked,
    leakedInHead,
  };
}

// ---------------------------------------------------------------------------
// SFCC Cartridge Verifier (mirrors packages/engine/src/sfccCartridge.ts)
// ---------------------------------------------------------------------------

const SFCC_SETTABLE_HEADERS = {
  'allow': 'Allow',
  'content-disposition': 'Content-Disposition',
  'content-language': 'Content-Language',
  'content-md5': 'Content-MD5',
  'content-security-policy': 'Content-Security-Policy',
  'content-security-policy-report-only': 'Content-Security-Policy-Report-Only',
  'cross-origin-embedder-policy': 'Cross-Origin-Embedder-Policy',
  'cross-origin-embedder-policy-report-only': 'Cross-Origin-Embedder-Policy-Report-Only',
  'cross-origin-opener-policy': 'Cross-Origin-Opener-Policy',
  'cross-origin-opener-policy-report-only': 'Cross-Origin-Opener-Policy-Report-Only',
  'cross-origin-resource-policy': 'Cross-Origin-Resource-Policy',
  'link': 'Link',
  'location': 'Location',
  'permissions-policy': 'Permissions-Policy',
  'refresh': 'Refresh',
  'retry-after': 'Retry-After',
  'service-worker-allowed': 'Service-Worker-Allowed',
  'vary': 'Vary',
  'x-content-type-options': 'X-Content-Type-Options',
  'x-frame-options': 'X-Frame-Options',
  'x-robots-tag': 'X-Robots-Tag',
  'x-xss-protection': 'X-XSS-Protection',
};

const SFCC_BLOCKED_HEADERS = new Set([
  ...PATCHED_BLOCKED_RESPONSE_HEADERS,
  ...SFCC_EXTRA_BLOCKED_HEADERS,
]);

function stripQuery(p) {
  const q = p.indexOf('?');
  const h = p.indexOf('#');
  const cut = q === -1 ? h : h === -1 ? q : Math.min(q, h);
  return cut === -1 ? p : p.slice(0, cut);
}

function hasDotTraversal(pathname) {
  return /(^|\/)(?:\.\.|%2e%2e|%2e\.|\.%2e)(\/|$)/i.test(pathname) || pathname.includes('\\');
}

function withCharset(contentType) {
  return /^text\//i.test(contentType) && !/charset=/i.test(contentType)
    ? `${contentType};charset=utf-8`
    : contentType;
}

function applySfccHeaders(upstreamHeaders) {
  const forwardedHeaders = {};
  let contentTypeApplied = null;
  if (!upstreamHeaders) return { forwardedHeaders, contentTypeApplied };

  for (const rawKey of Object.keys(upstreamHeaders).sort()) {
    const name = rawKey.toLowerCase();
    const value = upstreamHeaders[rawKey];
    if (SFCC_BLOCKED_HEADERS.has(name)) continue;
    if (name === 'content-type') {
      contentTypeApplied = withCharset(value);
      continue;
    }
    if (/^x-sf-cc-[a-z0-9_-]+$/.test(name)) {
      forwardedHeaders['X-SF-CC-' + name.slice('x-sf-cc-'.length)] = value;
      continue;
    }
    const settable = SFCC_SETTABLE_HEADERS[name];
    if (settable) {
      forwardedHeaders[settable] = value;
    }
  }
  return { forwardedHeaders, contentTypeApplied };
}

function matchesPrefixHead(prefixRaw, p) {
  if (prefixRaw.startsWith('regex:')) {
    try {
      return new RegExp(prefixRaw.slice(6)).test(p);
    } catch {
      return false;
    }
  }
  return p.indexOf(prefixRaw) === 0;
}

function matchesPrefixPatched(prefixRaw, p) {
  const pathname = stripQuery(p);
  if (!pathname || hasDotTraversal(pathname)) return false;
  if (prefixRaw.startsWith('regex:')) {
    try {
      return new RegExp(prefixRaw.slice(6)).test(pathname);
    } catch {
      return false;
    }
  }
  const normalized = prefixRaw.replace(/\/+$/, '') || '/';
  if (normalized === '/') return pathname.startsWith('/');
  return pathname === normalized || pathname.startsWith(normalized + '/');
}

function simulateSfccCartridge(input) {
  const activeSite = input.activeSite;
  const firstLoadedSite = input.firstLoadedSite ?? activeSite;
  const requestPath = input.requestPath;
  const credBase = activeSite.serviceCredentialUrl ?? 'https://brand-prd.pages.superpilot.net';

  const headEnabled = firstLoadedSite.superpilotEnabled !== false;
  const headPrefix = firstLoadedSite.superpilotPathPrefix || '/landing';
  const headSuffix = firstLoadedSite.superpilotSitemapSuffix || 'pages';
  const headSitemapRoutePath = `/sitemap-${headSuffix}.xml`;
  const headMatchedSitemap = headEnabled && requestPath.indexOf(headSitemapRoutePath) === 0;
  const headMatchedPage = headEnabled && !headMatchedSitemap && matchesPrefixHead(headPrefix, requestPath);
  const headUpstreamUrl = headMatchedSitemap
    ? `${credBase}/sitemap.xml`
    : headMatchedPage
      ? `${credBase}${requestPath}`
      : null;
  const headDoubleSlash = headUpstreamUrl ? /^https?:\/\/[^/]+\/\//.test(headUpstreamUrl) : false;

  const patchedEnabled = activeSite.superpilotEnabled !== false;
  const patchedPrefix = activeSite.superpilotPathPrefix || '/landing';
  const patchedSuffix =
    activeSite.superpilotSiteMapSuffix || activeSite.superpilotSitemapSuffix || 'pages';
  const patchedSitemapRoutePath = `/sitemap-${patchedSuffix}.xml`;
  const cleanPathname = stripQuery(requestPath);
  const patchedMatchedSitemap = patchedEnabled && cleanPathname === patchedSitemapRoutePath;
  const patchedMatchedPage =
    patchedEnabled && !patchedMatchedSitemap && matchesPrefixPatched(patchedPrefix, requestPath);

  const normalizedCredBase = credBase.replace(/\/+$/, '');
  const normalizedSafePath = '/' + requestPath.replace(/^\/+/, '');
  const patchedUpstreamUrl = patchedMatchedSitemap
    ? `${normalizedCredBase}/sitemap.xml`
    : patchedMatchedPage
      ? `${normalizedCredBase}${normalizedSafePath}`
      : null;
  const patchedDoubleSlash = patchedUpstreamUrl ? /^https?:\/\/[^/]+\/\//.test(patchedUpstreamUrl) : false;

  const { forwardedHeaders, contentTypeApplied } = applySfccHeaders(input.upstreamHeaders);

  const bugsTriggeredInHead = [];
  if (
    activeSite.superpilotSiteMapSuffix &&
    !firstLoadedSite.superpilotSitemapSuffix &&
    headSuffix !== patchedSuffix
  ) {
    bugsTriggeredInHead.push('SITEMAP_SUFFIX_CASE_MISMATCH');
  }
  if (firstLoadedSite.siteId !== activeSite.siteId) {
    if (headEnabled !== patchedEnabled || headPrefix !== patchedPrefix || headSuffix !== patchedSuffix) {
      bugsTriggeredInHead.push('MULTISITE_STALE_MODULE_CONFIG');
    }
  }
  if (headMatchedPage && !patchedMatchedPage) {
    if (hasDotTraversal(cleanPathname)) {
      bugsTriggeredInHead.push('DOT_TRAVERSAL_FORWARDED');
    } else {
      bugsTriggeredInHead.push('PREFIX_BOUNDARY_OVERMATCH');
    }
  }
  if (headMatchedSitemap && !patchedMatchedSitemap) {
    bugsTriggeredInHead.push('SITEMAP_PREFIX_OVERMATCH');
  }
  if (headDoubleSlash && !patchedDoubleSlash) {
    bugsTriggeredInHead.push('DOUBLE_SLASH_ORIGIN_URL');
  }

  return {
    siteId: activeSite.siteId,
    requestPath,
    head: {
      enabled: headEnabled,
      pathPrefix: headPrefix,
      sitemapSuffix: headSuffix,
      sitemapRoutePath: headSitemapRoutePath,
      matchedPageRoute: headMatchedPage,
      matchedSitemapRoute: headMatchedSitemap,
      upstreamUrl: headUpstreamUrl,
      hasDoubleSlashBug: headDoubleSlash,
      forwardedHeaders,
      contentTypeApplied,
    },
    patched: {
      enabled: patchedEnabled,
      pathPrefix: patchedPrefix,
      sitemapSuffix: patchedSuffix,
      sitemapRoutePath: patchedSitemapRoutePath,
      matchedPageRoute: patchedMatchedPage,
      matchedSitemapRoute: patchedMatchedSitemap,
      upstreamUrl: patchedUpstreamUrl,
      hasDoubleSlashBug: patchedDoubleSlash,
      forwardedHeaders,
      contentTypeApplied,
    },
    bugsTriggeredInHead: bugsTriggeredInHead.sort(),
  };
}

// ---------------------------------------------------------------------------
// Storefront Delivery Audit, JSON-LD Linter, Proof Reader & AEO Readiness
// (mirrors packages/engine/src/storefrontAudit.ts)
// ---------------------------------------------------------------------------

function extractYears(text) {
  const matches = text.match(/\b(202[0-9])\b/g) ?? [];
  return Array.from(new Set(matches.map((m) => parseInt(m, 10)))).sort((a, b) => a - b);
}

function currencySymbolFor(code) {
  switch (code) {
    case 'GBP':
      return '£';
    case 'EUR':
      return '€';
    case 'CAD':
      return 'CA$';
    default:
      return '$';
  }
}

function deepClone(v) {
  return JSON.parse(JSON.stringify(v));
}

function patchCurrencies(node, expectedCurrency, mismatched) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) patchCurrencies(item, expectedCurrency, mismatched);
    return;
  }
  if (typeof node.priceCurrency === 'string' && node.priceCurrency !== expectedCurrency) {
    mismatched.push(node.priceCurrency);
    node.priceCurrency = expectedCurrency;
  }
  for (const key of Object.keys(node)) {
    patchCurrencies(node[key], expectedCurrency, mismatched);
  }
}

function lintJsonLd(input) {
  const jsonLdBlocks = input.jsonLdBlocks ?? [];
  const expectedCurrency = input.expectedCurrency;
  const pageUrl = input.pageUrl ?? '';
  const pageTitle = input.pageTitle ?? '';

  const findings = [];
  const passedChecks = [];
  const patchedJsonLdBlocks = deepClone(jsonLdBlocks);
  const schemaTypes = jsonLdBlocks.map((b) => String(b['@type'] ?? 'Unknown'));

  if (jsonLdBlocks.length === 0) {
    findings.push({
      code: 'JSONLD_MISSING',
      severity: 'high',
      category: 'jsonld',
      message: 'Page emits 0 application/ld+json blocks, weakening entity and offer grounding for AI engines.',
      fix: 'Emit validated Organization, Product/ItemList, and FAQPage JSON-LD synced to catalog metadata.',
    });
  } else {
    passedChecks.push('JSONLD_PRESENT');
    const hasProductOrItemList = schemaTypes.includes('Product') || schemaTypes.includes('ItemList');
    if (!hasProductOrItemList && schemaTypes.includes('FAQPage')) {
      findings.push({
        code: 'JSONLD_MISSING_PRODUCT_OFFER',
        severity: 'medium',
        category: 'jsonld',
        message: 'Commerce landing page emits FAQPage/Organization JSON-LD without Product or ItemList Offer schema.',
        fix: 'Add ItemList/Product JSON-LD with canonical SKU, URL, availability, and locale-matched priceCurrency.',
      });
    } else if (hasProductOrItemList) {
      passedChecks.push('JSONLD_PRODUCT_SCHEMA_PRESENT');
    }

    const mismatchedCurrencies = [];
    for (const block of patchedJsonLdBlocks) {
      patchCurrencies(block, expectedCurrency, mismatchedCurrencies);
    }
    if (mismatchedCurrencies.length > 0) {
      const uniqueWrong = Array.from(new Set(mismatchedCurrencies)).sort();
      const sym = currencySymbolFor(expectedCurrency);
      findings.push({
        code: 'JSONLD_CURRENCY_LOCALE_MISMATCH',
        severity: 'high',
        category: 'jsonld',
        message: `JSON-LD Offer emits priceCurrency ${uniqueWrong.join(', ')} (${mismatchedCurrencies.length} offer(s)) on a ${expectedCurrency} (${sym}) storefront page.`,
        fix: `Bind Offer.priceCurrency to the storefront locale currency (${expectedCurrency}) rather than default catalog currency.`,
      });
    } else {
      passedChecks.push('JSONLD_CURRENCY_MATCHES_LOCALE');
    }

    const headlineYears = extractYears(`${pageUrl} ${pageTitle}`);
    if (headlineYears.length > 0) {
      const targetYear = Math.max(...headlineYears);
      const priorYear = targetYear - 1;
      const jsonText = JSON.stringify(jsonLdBlocks);
      const priorRegex = new RegExp(
        `(?:NYFW|Fashion Week|Black Friday|Collection|Spring|Fall|Winter|Summer)\\s+${priorYear}\\b`,
        'i'
      );
      if (priorRegex.test(jsonText) && !jsonText.includes(String(targetYear))) {
        findings.push({
          code: 'JSONLD_TEMPORAL_CONTRADICTION',
          severity: 'high',
          category: 'proofreader',
          message: `URL/title targets ${targetYear}, but JSON-LD answer references ${priorYear} with zero mentions of ${targetYear}.`,
          fix: `Add a deterministic Proof Reader temporal check ensuring event years in FAQ/body match canonical URL and title (${targetYear}).`,
        });
        for (const block of patchedJsonLdBlocks) {
          const replaced = JSON.stringify(block).replace(
            new RegExp(`(NYFW|Fashion Week|Black Friday|Collection)\\s+${priorYear}\\b`, 'gi'),
            `$1 ${targetYear}`
          );
          Object.assign(block, JSON.parse(replaced));
        }
      } else {
        passedChecks.push('JSONLD_TEMPORAL_CONSISTENT');
      }
    }
  }

  return {
    valid: findings.length === 0,
    blockCount: jsonLdBlocks.length,
    schemaTypes,
    findings,
    passedChecks: passedChecks.sort(),
    patchedJsonLdBlocks,
    patchedSha256: hashCanonical(patchedJsonLdBlocks),
  };
}

function auditStorefrontSnapshot(input) {
  const findings = [];
  const passedChecks = [];

  if (input.hasAlternateMarkdownLink) {
    const isMdContentType = /^text\/markdown/i.test(input.mdCompanionContentType ?? '');
    const hasNoindex = Boolean(input.mdCompanionXRobotsTag && /noindex/i.test(input.mdCompanionXRobotsTag));
    if (input.mdCompanionStatus !== 200) {
      findings.push({
        code: 'MD_COMPANION_UNREACHABLE',
        severity: 'high',
        category: 'delivery',
        message: `HTML advertises rel="alternate" type="text/markdown" but .md route returned HTTP ${input.mdCompanionStatus}.`,
        fix: 'Verify proxy prefix rules allow .md companion requests through to Superpilot origin.',
      });
    } else {
      if (!isMdContentType) {
        findings.push({
          code: 'MD_WRONG_CONTENT_TYPE',
          severity: 'high',
          category: 'delivery',
          message: `Markdown companion served as "${input.mdCompanionContentType}" instead of text/markdown; charset=utf-8.`,
          fix: 'Upgrade plugin_superpilot to >= 0.0.3 (or apply header forwarding) so Content-Type passes through.',
        });
      } else {
        passedChecks.push('MD_CONTENT_TYPE_OK');
      }

      if (!hasNoindex) {
        findings.push({
          code: 'MD_MISSING_NOINDEX',
          severity: 'high',
          category: 'delivery',
          message: 'Markdown companion is missing X-Robots-Tag: noindex, risking duplicate-content indexation.',
          fix: 'Forward Superpilot X-Robots-Tag header through SFCC/edge proxy (X-Robots-Tag: noindex).',
        });
      } else {
        passedChecks.push('MD_NOINDEX_OK');
      }
    }
  } else {
    findings.push({
      code: 'MD_ALTERNATE_LINK_MISSING',
      severity: 'low',
      category: 'delivery',
      message: 'No <link rel="alternate" type="text/markdown"> tag advertised for LLM/crawler retrieval.',
      fix: 'Emit a relative .md alternate link alongside X-Robots-Tag: noindex on the companion response.',
    });
  }

  if (input.cacheControl && /no-store/i.test(input.cacheControl)) {
    findings.push({
      code: 'PAGE_CACHE_DISABLED',
      severity: 'medium',
      category: 'delivery',
      message: `Landing page returned "${input.cacheControl}" (caching disabled, forcing origin fetches per crawl).`,
      fix: 'Configure superpilotCacheTime (SFCC) or stale-while-revalidate edge caching (e.g., max-age=60).',
    });
  } else if (input.cacheControl) {
    passedChecks.push('EDGE_CACHE_ENABLED');
  }

  if (input.sitemapUrlCount === 0) {
    findings.push({
      code: 'EMPTY_SUPERPILOT_SITEMAP',
      severity: 'high',
      category: 'sitemap',
      message: `Advertised Superpilot sitemap (${input.sitemapUrl}) contains 0 <loc> entries.`,
      fix: 'Publish at least one landing page into the mapped environment or verify the sitemap proxy target.',
    });
  } else {
    passedChecks.push('SITEMAP_POPULATED');
  }

  const assetHostsObserved = input.assetHostsObserved ?? [];
  const documentedCspHosts = input.documentedCspHosts ?? [];
  const missingCspHosts = assetHostsObserved
    .filter((h) => !documentedCspHosts.includes(h))
    .sort();
  if (missingCspHosts.length > 0) {
    findings.push({
      code: 'CSP_MISSING_SUPERPILOT_ASSET_HOST',
      severity: 'medium',
      category: 'csp',
      message: `Live page loads assets from ${missingCspHosts.join(', ')}, missing from documented CSP allowlist (${documentedCspHosts.join(', ')}).`,
      fix: `Add ${missingCspHosts.join(' and ')} to img-src, script-src, style-src, and font-src.`,
    });
  } else if (assetHostsObserved.length > 0) {
    passedChecks.push('CSP_HOSTS_COMPLETE');
  }

  const ld = lintJsonLd({
    pageUrl: input.pageUrl,
    pageTitle: input.pageTitle,
    expectedCurrency: input.expectedCurrency,
    jsonLdBlocks: input.jsonLdBlocks ?? [],
  });
  findings.push(...ld.findings);
  passedChecks.push(...ld.passedChecks);

  const concatHeadings = (input.headingTextSamples ?? []).filter((h) => /[a-z][A-Z]|,[A-Za-z]/.test(h));
  if (concatHeadings.length > 0) {
    findings.push({
      code: 'DOM_HEADING_CONCATENATION',
      severity: 'low',
      category: 'a11y',
      message: `Split <span> headings extract without whitespace for crawlers and screen readers: ${concatHeadings.join(' | ')}.`,
      fix: 'Insert literal spaces between inline heading spans so HTML-to-text extractors keep words separated.',
    });
  }

  const allHosts = Array.from(new Set([...documentedCspHosts, ...assetHostsObserved])).sort();
  const hostTokens = allHosts.length > 0 ? allHosts.join(' ') : 'assets.pages.superpilot.net assets.pages.superpilot.ai';
  const recommendedCsp = {
    'img-src': `'self' data: ${hostTokens}`,
    'script-src': `'self' ${hostTokens}`,
    'style-src': `'self' 'unsafe-inline' ${hostTokens}`,
    'font-src': `'self' ${hostTokens}`,
  };

  let score = 100;
  for (const f of findings) {
    if (f.severity === 'critical') score -= 30;
    else if (f.severity === 'high') score -= 18;
    else if (f.severity === 'medium') score -= 10;
    else score -= 4;
  }
  score = Math.max(0, Math.min(100, score));

  return {
    id: input.id ?? 'audit-snapshot',
    brand: input.brand ?? 'Storefront',
    pageUrl: input.pageUrl,
    findings,
    passedChecks: passedChecks.sort(),
    readinessScore: score,
    recommendedCsp,
    patchedJsonLdBlocks: ld.patchedJsonLdBlocks,
  };
}

function runProofReaderPreflight(input) {
  const issues = [];
  const rules = input.rules ?? [];
  const catalog = input.catalog ?? [];
  const nodes = input.nodes ?? [];
  const titleYears = extractYears(`${input.slug} ${input.title}`);
  const expectedYear = titleYears.length > 0 ? Math.max(...titleYears) : null;
  const expectedSym = currencySymbolFor(input.localeCurrency);

  for (const node of nodes) {
    const lower = node.text.toLowerCase();

    for (const rule of rules) {
      if (rule.kind === 'ban_phrase' && lower.includes(rule.value.toLowerCase())) {
        issues.push({
          spKey: node.spKey,
          rule: `copy/${rule.name}`,
          severity: 'error',
          message: `Contains prohibited phrase "${rule.value}".`,
        });
      } else if (rule.kind === 'max_words') {
        const limit = parseInt(rule.value, 10);
        const words = node.text.trim().split(/\s+/).filter(Boolean).length;
        if (Number.isFinite(limit) && words > limit) {
          issues.push({
            spKey: node.spKey,
            rule: `copy/${rule.name}`,
            severity: 'warning',
            message: `Section has ${words} words, exceeding max_words=${limit}.`,
          });
        }
      } else if (rule.kind === 'prohibit_unverified_claim') {
        if (rule.value === 'free_shipping' && /\bfree\s+(?:express\s+)?shipping\b/i.test(node.text)) {
          const allVerified = catalog.length > 0 && catalog.every((c) => c.verifiedFreeShipping === true);
          if (!allVerified) {
            issues.push({
              spKey: node.spKey,
              rule: `fact/${rule.name}`,
              severity: 'error',
              message: 'Claims free shipping without verified free-shipping catalog metadata.',
            });
          }
        }
        if (rule.value === 'lifetime_warranty' && /\blifetime\s+warranty\b/i.test(node.text)) {
          issues.push({
            spKey: node.spKey,
            rule: `fact/${rule.name}`,
            severity: 'error',
            message: 'Claims lifetime warranty which is not backed by catalog warranty metadata.',
          });
        }
      }
    }

    if (input.localeCurrency === 'GBP' && /€\s*\d/.test(node.text)) {
      issues.push({
        spKey: node.spKey,
        rule: 'fact/locale-currency',
        severity: 'error',
        message: `Uses € price in a GBP (${expectedSym}) locale draft.`,
      });
    }
    if (input.localeCurrency === 'USD' && /(?:£|€)\s*\d/.test(node.text)) {
      issues.push({
        spKey: node.spKey,
        rule: 'fact/locale-currency',
        severity: 'error',
        message: `Uses non-USD currency symbol in a USD (${expectedSym}) locale draft.`,
      });
    }

    for (const item of catalog) {
      if (lower.includes(item.name.toLowerCase())) {
        const priceMatches = Array.from(node.text.matchAll(/(?:£|\$|€)\s*(\d+(?:\.\d{1,2})?)/g));
        for (const m of priceMatches) {
          const found = parseFloat(m[1]);
          if (Math.abs(found - item.price) > 0.01) {
            issues.push({
              spKey: node.spKey,
              rule: 'fact/catalog-price',
              severity: 'error',
              message: `Mentions ${item.name} with price ${m[0]}, but catalog truth for SKU ${item.sku} is ${currencySymbolFor(item.currency)}${item.price}.`,
            });
          }
        }
      }
    }

    if (expectedYear !== null) {
      const priorYear = expectedYear - 1;
      const re = new RegExp(`(?:NYFW|Fashion Week|Black Friday|Collection)\\s+${priorYear}\\b`, 'i');
      if (re.test(node.text)) {
        issues.push({
          spKey: node.spKey,
          rule: 'fact/temporal-consistency',
          severity: 'error',
          message: `Node cites ${priorYear} event while page slug/title targets ${expectedYear}.`,
        });
      }
    }
  }

  const fullText = nodes.map((n) => n.text).join('\n').toLowerCase();
  for (const rule of rules) {
    if (rule.kind === 'require_term' && !fullText.includes(rule.value.toLowerCase())) {
      issues.push({
        spKey: 'metaData',
        rule: `copy/${rule.name}`,
        severity: 'warning',
        message: `Required brand term "${rule.value}" does not appear anywhere in the draft.`,
      });
    }
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;

  const mdLines = [
    '---',
    `title: "${input.title.replace(/"/g, '\\"')}"`,
    `slug: "${input.slug}"`,
    'x_robots_tag: "noindex"',
    '---',
    '',
    ...nodes.flatMap((n) => [`[${n.componentType}](sp-key://${n.spKey})`, '', n.text, '']),
  ];

  return {
    canPublish: errorCount === 0,
    issueCount: issues.length,
    errorCount,
    warningCount,
    issues,
    markdownPreview: mdLines.join('\n').trim(),
  };
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function scoreAeoReadiness(signals) {
  const weights = [
    ['hasMarkdownCompanionNoindex', 'Markdown companion (.md) with text/markdown + X-Robots-Tag: noindex', { ChatGPT: 22, Claude: 25, Perplexity: 24, Gemini: 16 }],
    ['hasLocaleMatchedProductJsonLd', 'Locale-matched Product / ItemList Offer JSON-LD', { ChatGPT: 24, Claude: 18, Perplexity: 20, Gemini: 28 }],
    ['hasFaqJsonLdWithoutContradictions', 'Fact-verified FAQPage JSON-LD with zero temporal contradictions', { ChatGPT: 20, Claude: 22, Perplexity: 22, Gemini: 20 }],
    ['hasPopulatedSitemapInRobots', 'Populated Superpilot sitemap linked in robots.txt / sitemap_index.xml', { ChatGPT: 16, Claude: 15, Perplexity: 16, Gemini: 18 }],
    ['hasFastEdgeCaching', 'Edge caching enabled (non-no-store Cache-Control / superpilotCacheTime)', { ChatGPT: 10, Claude: 12, Perplexity: 10, Gemini: 10 }],
    ['hasDualHostCspAllowlist', 'CSP allowlists both assets.pages.superpilot.net and assets.pages.superpilot.ai', { ChatGPT: 8, Claude: 8, Perplexity: 8, Gemini: 8 }],
  ];

  const engineScores = { ChatGPT: 0, Claude: 0, Perplexity: 0, Gemini: 0 };
  const missingSignals = [];

  for (const [key, label, w] of weights) {
    if (signals[key]) {
      engineScores.ChatGPT += w.ChatGPT;
      engineScores.Claude += w.Claude;
      engineScores.Perplexity += w.Perplexity;
      engineScores.Gemini += w.Gemini;
    } else {
      missingSignals.push(label);
    }
  }

  const overallScore = round1(
    (engineScores.ChatGPT + engineScores.Claude + engineScores.Perplexity + engineScores.Gemini) / 4
  );

  return { overallScore, engineScores, missingSignals };
}

// ---------------------------------------------------------------------------
// MCP Tool Definitions (7 Read-Only Preflight Tools)
// ---------------------------------------------------------------------------

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const TOOLS = [
  {
    name: 'superpilot_check_proxy_url',
    description:
      'Audit a reverse-proxy path and SUPERPILOT_ORIGIN against @superpilot/pages HEAD vs Patched URL resolution, detecting SSRF origin-escape vectors and x-superpilot-secret exfiltration.',
    inputSchema: {
      type: 'object',
      properties: {
        remotePath: { type: 'string', description: 'Incoming storefront path or payload (e.g. /landing/%2e%2e//evil.com/phish).' },
        origin: { type: 'string', description: 'Configured SUPERPILOT_ORIGIN URL (must be https:// without credentials).' },
        hasCustomSecret: { type: 'boolean', description: 'Whether a custom x-superpilot-secret header is attached to upstream fetches.', default: true },
      },
      required: ['remotePath', 'origin'],
    },
    annotations: { ...READ_ONLY_ANNOTATIONS },
  },
  {
    name: 'superpilot_audit_headers',
    description:
      'Compare HEAD vs Patched upstream response header blocklists for @superpilot/pages (npm) or plugin_superpilot (sfcc), highlighting leaked headers such as content-location.',
    inputSchema: {
      type: 'object',
      properties: {
        runtime: { type: 'string', enum: ['npm', 'sfcc'], description: 'Target delivery runtime.' },
        headers: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'Map of upstream response headers.',
        },
      },
      required: ['runtime', 'headers'],
    },
    annotations: { ...READ_ONLY_ANNOTATIONS },
  },
  {
    name: 'superpilot_validate_sfcc_config',
    description:
      'Simulate Salesforce B2C Commerce plugin_superpilot HEAD vs Patched site preferences, sitemap suffix matching, multi-site caching, prefix boundaries, dot-traversal checks, and header forwarding.',
    inputSchema: {
      type: 'object',
      properties: {
        firstLoadedSite: {
          type: 'object',
          description: 'First site that required config.js in a multi-site worker/job (defaults to activeSite when omitted).',
          properties: {
            siteId: { type: 'string' },
            superpilotEnabled: { type: 'boolean' },
            superpilotPathPrefix: { type: 'string' },
            superpilotSiteMapSuffix: { type: 'string' },
            superpilotSitemapSuffix: { type: 'string' },
            superpilotCacheTime: { type: ['number', 'null'] },
            serviceCredentialUrl: { type: 'string' },
          },
        },
        activeSite: {
          type: 'object',
          description: 'Active site preferences handling the current storefront request.',
          properties: {
            siteId: { type: 'string' },
            superpilotEnabled: { type: 'boolean' },
            superpilotPathPrefix: { type: 'string' },
            superpilotSiteMapSuffix: { type: 'string' },
            superpilotSitemapSuffix: { type: 'string' },
            superpilotCacheTime: { type: ['number', 'null'] },
            serviceCredentialUrl: { type: 'string' },
          },
          required: ['siteId'],
        },
        requestPath: { type: 'string', description: 'Incoming storefront request path.' },
        upstreamHeaders: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'Optional upstream Superpilot headers to evaluate against SFCC applyHeaders.',
        },
      },
      required: ['activeSite', 'requestPath'],
    },
    annotations: { ...READ_ONLY_ANNOTATIONS },
  },
  {
    name: 'superpilot_audit_storefront_delivery',
    description:
      'Audit a live storefront snapshot for .md companion Content-Type and X-Robots-Tag parity, Cache-Control, sitemap population, dual-host CSP allowlist (.net + .ai), JSON-LD consistency, and heading extraction.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        brand: { type: 'string' },
        platform: { type: 'string', enum: ['shopify-app-proxy', 'sfcc-cartridge', 'edge-middleware'] },
        pageUrl: { type: 'string' },
        expectedCurrency: { type: 'string', enum: ['GBP', 'USD', 'EUR', 'CAD'] },
        pageTitle: { type: 'string' },
        visibleCurrencySymbols: { type: 'array', items: { type: 'string' } },
        hasAlternateMarkdownLink: { type: 'boolean' },
        mdCompanionStatus: { type: 'number' },
        mdCompanionContentType: { type: 'string' },
        mdCompanionXRobotsTag: { type: ['string', 'null'] },
        cacheControl: { type: ['string', 'null'] },
        sitemapUrl: { type: 'string' },
        sitemapUrlCount: { type: 'number' },
        assetHostsObserved: { type: 'array', items: { type: 'string' } },
        documentedCspHosts: { type: 'array', items: { type: 'string' } },
        jsonLdBlocks: { type: 'array', items: { type: 'object' } },
        headingTextSamples: { type: 'array', items: { type: 'string' } },
        observedOn: { type: 'string' },
      },
      required: ['pageUrl', 'expectedCurrency', 'jsonLdBlocks'],
    },
    annotations: { ...READ_ONLY_ANNOTATIONS },
  },
  {
    name: 'superpilot_lint_jsonld',
    description:
      'Lint application/ld+json blocks for missing Product/ItemList offers, locale priceCurrency mismatches, and temporal contradictions against canonical URL/title, emitting auto-patched JSON-LD.',
    inputSchema: {
      type: 'object',
      properties: {
        pageUrl: { type: 'string', description: 'Canonical storefront landing page URL.' },
        pageTitle: { type: 'string', description: 'Page <title> or H1 used for temporal consistency checks.' },
        expectedCurrency: { type: 'string', enum: ['GBP', 'USD', 'EUR', 'CAD'], description: 'Expected ISO-4217 storefront currency.' },
        jsonLdBlocks: { type: 'array', items: { type: 'object' }, description: 'Extracted application/ld+json objects.' },
      },
      required: ['pageUrl', 'expectedCurrency', 'jsonLdBlocks'],
    },
    annotations: { ...READ_ONLY_ANNOTATIONS },
  },
  {
    name: 'superpilot_proofread_draft',
    description:
      'Run the deterministic MCP Proof Reader preflight gate over spKey draft nodes, copy rules, and catalog SKU truth before publishing, returning blocking errors, warnings, and sp-key markdown preview.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string' },
        title: { type: 'string' },
        localeCurrency: { type: 'string', enum: ['GBP', 'USD', 'EUR', 'CAD'] },
        nodes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              spKey: { type: 'string' },
              componentType: { type: 'string' },
              text: { type: 'string' },
            },
            required: ['spKey', 'componentType', 'text'],
          },
        },
        rules: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              kind: { type: 'string', enum: ['ban_phrase', 'require_term', 'max_words', 'prohibit_unverified_claim'] },
              value: { type: 'string' },
            },
            required: ['name', 'kind', 'value'],
          },
        },
        catalog: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              sku: { type: 'string' },
              name: { type: 'string' },
              price: { type: 'number' },
              currency: { type: 'string', enum: ['GBP', 'USD', 'EUR', 'CAD'] },
              inStock: { type: 'boolean' },
              verifiedWarrantyYears: { type: 'number' },
              verifiedFreeShipping: { type: 'boolean' },
            },
            required: ['sku', 'name', 'price', 'currency', 'inStock'],
          },
        },
      },
      required: ['slug', 'title', 'localeCurrency', 'nodes'],
    },
    annotations: { ...READ_ONLY_ANNOTATIONS },
  },
  {
    name: 'superpilot_score_aeo_readiness',
    description:
      'Score multi-engine AEO citation readiness (ChatGPT, Claude, Perplexity, Gemini) across 6 technical delivery signals and list remediation gaps.',
    inputSchema: {
      type: 'object',
      properties: {
        hasMarkdownCompanionNoindex: { type: 'boolean' },
        hasLocaleMatchedProductJsonLd: { type: 'boolean' },
        hasFaqJsonLdWithoutContradictions: { type: 'boolean' },
        hasPopulatedSitemapInRobots: { type: 'boolean' },
        hasFastEdgeCaching: { type: 'boolean' },
        hasDualHostCspAllowlist: { type: 'boolean' },
      },
      required: [
        'hasMarkdownCompanionNoindex',
        'hasLocaleMatchedProductJsonLd',
        'hasFaqJsonLdWithoutContradictions',
        'hasPopulatedSitemapInRobots',
        'hasFastEdgeCaching',
        'hasDualHostCspAllowlist',
      ],
    },
    annotations: { ...READ_ONLY_ANNOTATIONS },
  },
];

function executeTool(name, args) {
  const safeArgs = args && typeof args === 'object' ? args : {};
  switch (name) {
    case 'superpilot_check_proxy_url':
      if (typeof safeArgs.remotePath !== 'string' || typeof safeArgs.origin !== 'string') {
        throw new Error('remotePath and origin must be strings');
      }
      return auditProxyUrl(
        safeArgs.remotePath,
        safeArgs.origin,
        safeArgs.hasCustomSecret === undefined ? true : Boolean(safeArgs.hasCustomSecret)
      );

    case 'superpilot_audit_headers':
      if ((safeArgs.runtime !== 'npm' && safeArgs.runtime !== 'sfcc') || !safeArgs.headers || typeof safeArgs.headers !== 'object') {
        throw new Error('runtime ("npm" | "sfcc") and headers object are required');
      }
      return auditResponseHeaders({ runtime: safeArgs.runtime, headers: safeArgs.headers });

    case 'superpilot_validate_sfcc_config':
      if (!safeArgs.activeSite || typeof safeArgs.activeSite !== 'object' || typeof safeArgs.requestPath !== 'string') {
        throw new Error('activeSite object and requestPath string are required');
      }
      return simulateSfccCartridge(safeArgs);

    case 'superpilot_audit_storefront_delivery':
      if (typeof safeArgs.pageUrl !== 'string' || typeof safeArgs.expectedCurrency !== 'string' || !Array.isArray(safeArgs.jsonLdBlocks)) {
        throw new Error('pageUrl, expectedCurrency, and jsonLdBlocks array are required');
      }
      return auditStorefrontSnapshot({
        id: safeArgs.id ?? 'live-audit',
        brand: safeArgs.brand ?? 'Storefront',
        platform: safeArgs.platform ?? 'edge-middleware',
        pageUrl: safeArgs.pageUrl,
        expectedCurrency: safeArgs.expectedCurrency,
        pageTitle: safeArgs.pageTitle ?? '',
        visibleCurrencySymbols: safeArgs.visibleCurrencySymbols ?? [],
        hasAlternateMarkdownLink: Boolean(safeArgs.hasAlternateMarkdownLink),
        mdCompanionStatus: safeArgs.mdCompanionStatus ?? 404,
        mdCompanionContentType: safeArgs.mdCompanionContentType ?? '',
        mdCompanionXRobotsTag: safeArgs.mdCompanionXRobotsTag ?? null,
        cacheControl: safeArgs.cacheControl ?? null,
        sitemapUrl: safeArgs.sitemapUrl ?? '',
        sitemapUrlCount: safeArgs.sitemapUrlCount ?? 0,
        assetHostsObserved: safeArgs.assetHostsObserved ?? [],
        documentedCspHosts: safeArgs.documentedCspHosts ?? [],
        jsonLdBlocks: safeArgs.jsonLdBlocks,
        headingTextSamples: safeArgs.headingTextSamples,
        observedOn: safeArgs.observedOn,
      });

    case 'superpilot_lint_jsonld':
      if (typeof safeArgs.pageUrl !== 'string' || typeof safeArgs.expectedCurrency !== 'string' || !Array.isArray(safeArgs.jsonLdBlocks)) {
        throw new Error('pageUrl, expectedCurrency, and jsonLdBlocks array are required');
      }
      return lintJsonLd(safeArgs);

    case 'superpilot_proofread_draft':
      if (
        typeof safeArgs.slug !== 'string' ||
        typeof safeArgs.title !== 'string' ||
        typeof safeArgs.localeCurrency !== 'string' ||
        !Array.isArray(safeArgs.nodes)
      ) {
        throw new Error('slug, title, localeCurrency, and nodes array are required');
      }
      return runProofReaderPreflight(safeArgs);

    case 'superpilot_score_aeo_readiness':
      return scoreAeoReadiness({
        hasMarkdownCompanionNoindex: Boolean(safeArgs.hasMarkdownCompanionNoindex),
        hasLocaleMatchedProductJsonLd: Boolean(safeArgs.hasLocaleMatchedProductJsonLd),
        hasFaqJsonLdWithoutContradictions: Boolean(safeArgs.hasFaqJsonLdWithoutContradictions),
        hasPopulatedSitemapInRobots: Boolean(safeArgs.hasPopulatedSitemapInRobots),
        hasFastEdgeCaching: Boolean(safeArgs.hasFastEdgeCaching),
        hasDualHostCspAllowlist: Boolean(safeArgs.hasDualHostCspAllowlist),
      });

    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// JSON-RPC 2.0 Stdio Transport
// ---------------------------------------------------------------------------

function sendMessage(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function sendResult(id, result) {
  sendMessage({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message) {
  sendMessage({ jsonrpc: '2.0', id, error: { code, message } });
}

function handleMessage(msg) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    if (msg && Object.prototype.hasOwnProperty.call(msg, 'id')) {
      sendError(msg.id, -32600, 'Invalid Request');
    }
    return;
  }

  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined;
  const { id, method, params } = msg;

  // Notifications have no id and MUST NOT produce a response
  if (!hasId) {
    return;
  }

  switch (method) {
    case 'initialize':
      sendResult(id, {
        protocolVersion: params?.protocolVersion ?? '2025-03-26',
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: {
          name: 'superpilot-edge-rail',
          version: '1.0.0',
        },
      });
      return;

    case 'ping':
      sendResult(id, {});
      return;

    case 'tools/list':
      sendResult(id, { tools: TOOLS });
      return;

    case 'tools/call': {
      const toolName = params?.name;
      const toolArgs = params?.arguments;
      if (typeof toolName !== 'string') {
        sendError(id, -32602, 'Missing tool name');
        return;
      }
      const known = TOOLS.some((t) => t.name === toolName);
      if (!known) {
        sendError(id, -32602, `Unknown tool: ${toolName}`);
        return;
      }
      try {
        const result = executeTool(toolName, toolArgs);
        sendResult(id, {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          structuredContent: result,
          isError: false,
        });
      } catch (err) {
        sendResult(id, {
          content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
          isError: true,
        });
      }
      return;
    }

    default:
      sendError(id, -32601, `Method not found: ${method}`);
  }
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const parsed = JSON.parse(trimmed);
    handleMessage(parsed);
  } catch {
    sendError(null, -32700, 'Parse error');
  }
});

rl.on('close', () => {
  process.exit(0);
});
