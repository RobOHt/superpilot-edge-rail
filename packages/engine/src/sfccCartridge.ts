/**
 * Exact HEAD (superpilotlabs/plugin_superpilot@0.0.3, commit 71cd8ff) vs Patched
 * Salesforce B2C Commerce (SFCC) cartridge verifier.
 */

export interface SfccSitePreferences {
  siteId: string;
  superpilotEnabled?: boolean;
  superpilotPathPrefix?: string;
  /** Official attribute-id in data/meta/site-preferences.xml (capital M) */
  superpilotSiteMapSuffix?: string;
  /** Legacy/mismatched lowercase spelling read by HEAD config.js:58 */
  superpilotSitemapSuffix?: string;
  superpilotCacheTime?: number | null;
  serviceCredentialUrl?: string;
}

export interface SfccSimulationInput {
  /** First site that required config.js in a multi-site job or worker */
  firstLoadedSite: SfccSitePreferences;
  /** Active site handling the current request or job step */
  activeSite: SfccSitePreferences;
  requestPath: string;
  upstreamHeaders?: Record<string, string>;
}

export interface SfccModeOutcome {
  enabled: boolean;
  pathPrefix: string;
  sitemapSuffix: string;
  sitemapRoutePath: string;
  matchedPageRoute: boolean;
  matchedSitemapRoute: boolean;
  upstreamUrl: string | null;
  hasDoubleSlashBug: boolean;
  forwardedHeaders: Record<string, string>;
  contentTypeApplied: string | null;
}

export interface SfccSimulationResult {
  siteId: string;
  requestPath: string;
  head: SfccModeOutcome;
  patched: SfccModeOutcome;
  bugsTriggeredInHead: string[];
}

const SFCC_SETTABLE_HEADERS: Record<string, string> = {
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
  'content-location',
  'cache-control',
  'expires',
  'pragma',
  'date',
]);

function stripQuery(path: string): string {
  const q = path.indexOf('?');
  const h = path.indexOf('#');
  const cut = q === -1 ? h : h === -1 ? q : Math.min(q, h);
  return cut === -1 ? path : path.slice(0, cut);
}

function hasDotTraversal(pathname: string): boolean {
  return /(^|\/)(?:\.\.|%2e%2e|%2e\.|\.%2e)(\/|$)/i.test(pathname) || pathname.includes('\\');
}

function withCharset(contentType: string): string {
  return /^text\//i.test(contentType) && !/charset=/i.test(contentType)
    ? `${contentType};charset=utf-8`
    : contentType;
}

function applySfccHeaders(upstreamHeaders?: Record<string, string>): {
  forwardedHeaders: Record<string, string>;
  contentTypeApplied: string | null;
} {
  const forwardedHeaders: Record<string, string> = {};
  let contentTypeApplied: string | null = null;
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

function matchesPrefixHead(prefixRaw: string, path: string): boolean {
  if (prefixRaw.startsWith('regex:')) {
    try {
      return new RegExp(prefixRaw.slice(6)).test(path);
    } catch {
      return false;
    }
  }
  return path.indexOf(prefixRaw) === 0;
}

function matchesPrefixPatched(prefixRaw: string, path: string): boolean {
  const pathname = stripQuery(path);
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

export function simulateSfccCartridge(input: SfccSimulationInput): SfccSimulationResult {
  const credBase = input.activeSite.serviceCredentialUrl ?? 'https://brand-prd.pages.superpilot.net';

  // --- HEAD: evaluates Site.getCurrent() ONCE on firstLoadedSite and reads lowercase superpilotSitemapSuffix ---
  const headEnabled = input.firstLoadedSite.superpilotEnabled !== false;
  const headPrefix = input.firstLoadedSite.superpilotPathPrefix || '/landing';
  const headSuffix = input.firstLoadedSite.superpilotSitemapSuffix || 'pages';
  const headSitemapRoutePath = `/sitemap-${headSuffix}.xml`;
  const headMatchedSitemap = headEnabled && input.requestPath.indexOf(headSitemapRoutePath) === 0;
  const headMatchedPage = headEnabled && !headMatchedSitemap && matchesPrefixHead(headPrefix, input.requestPath);
  const headUpstreamUrl = headMatchedSitemap
    ? `${credBase}/sitemap.xml`
    : headMatchedPage
      ? `${credBase}${input.requestPath}`
      : null;
  const headDoubleSlash = headUpstreamUrl ? /^https?:\/\/[^/]+\/\//.test(headUpstreamUrl) : false;

  // --- PATCHED: dynamically reads activeSite, prefers superpilotSiteMapSuffix (capital M), exact boundary checks ---
  const patchedEnabled = input.activeSite.superpilotEnabled !== false;
  const patchedPrefix = input.activeSite.superpilotPathPrefix || '/landing';
  const patchedSuffix =
    input.activeSite.superpilotSiteMapSuffix || input.activeSite.superpilotSitemapSuffix || 'pages';
  const patchedSitemapRoutePath = `/sitemap-${patchedSuffix}.xml`;
  const cleanPathname = stripQuery(input.requestPath);
  const patchedMatchedSitemap = patchedEnabled && cleanPathname === patchedSitemapRoutePath;
  const patchedMatchedPage =
    patchedEnabled && !patchedMatchedSitemap && matchesPrefixPatched(patchedPrefix, input.requestPath);

  const normalizedCredBase = credBase.replace(/\/+$/, '');
  const normalizedSafePath = '/' + input.requestPath.replace(/^\/+/, '');
  const patchedUpstreamUrl = patchedMatchedSitemap
    ? `${normalizedCredBase}/sitemap.xml`
    : patchedMatchedPage
      ? `${normalizedCredBase}${normalizedSafePath}`
      : null;
  const patchedDoubleSlash = patchedUpstreamUrl ? /^https?:\/\/[^/]+\/\//.test(patchedUpstreamUrl) : false;

  const { forwardedHeaders, contentTypeApplied } = applySfccHeaders(input.upstreamHeaders);

  const bugsTriggeredInHead: string[] = [];
  if (
    input.activeSite.superpilotSiteMapSuffix &&
    !input.firstLoadedSite.superpilotSitemapSuffix &&
    headSuffix !== patchedSuffix
  ) {
    bugsTriggeredInHead.push('SITEMAP_SUFFIX_CASE_MISMATCH');
  }
  if (input.firstLoadedSite.siteId !== input.activeSite.siteId) {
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
    siteId: input.activeSite.siteId,
    requestPath: input.requestPath,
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
