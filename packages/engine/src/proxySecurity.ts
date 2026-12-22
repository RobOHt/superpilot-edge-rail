/**
 * Exact HEAD (@superpilot/pages@0.0.1-alpha.5) vs Patched reverse-proxy security
 * and runtime-parity verifier. Pure Web APIs — zero Node builtins.
 */

export const HEAD_BLOCKED_RESPONSE_HEADERS: readonly string[] = [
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

export const PATCHED_BLOCKED_RESPONSE_HEADERS: readonly string[] = [
  ...HEAD_BLOCKED_RESPONSE_HEADERS,
  'content-location',
];

export const SFCC_EXTRA_BLOCKED_HEADERS: readonly string[] = [
  'cache-control',
  'expires',
  'pragma',
  'date',
];

export interface ProxyUrlAuditResult {
  inputPath: string;
  origin: string;
  originValidHead: boolean;
  originValidPatched: boolean;
  headUrl: string | null;
  headEscapedOrigin: boolean;
  headError: string | null;
  patchedUrl: string | null;
  patchedEscapedOrigin: boolean;
  patchedError: string | null;
  secretExfiltratedHead: boolean;
  secretExfiltratedPatched: boolean;
  severity: 'critical' | 'high' | 'ok';
}

export function assertHttpsOriginHead(origin: string): string {
  if (!origin.startsWith('https://')) {
    throw new Error('SUPERPILOT_ORIGIN must be an https:// URL');
  }
  return origin;
}

export function assertHttpsOriginPatched(origin: string): string {
  let parsed: URL;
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

/**
 * Exact reproduction of @superpilot/pages@0.0.1-alpha.5 `src/core.ts` buildProxyUrl.
 */
export function buildProxyUrlHead(remotePath: string, origin: string): string {
  const parsed = new URL(remotePath, 'http://n');
  return new URL(parsed.pathname + parsed.search, origin).href;
}

/**
 * Patched buildProxyUrl: neutralizes backslashes, resolves dot-segments, collapses
 * leading slashes so scheme-relative host override is impossible, and asserts origin lock.
 */
export function buildProxyUrlPatched(remotePath: string, origin: string): string {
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

export function auditProxyUrl(remotePath: string, origin: string, hasCustomSecret = true): ProxyUrlAuditResult {
  let originValidHead = false;
  try {
    assertHttpsOriginHead(origin);
    originValidHead = true;
  } catch {
    originValidHead = false;
  }

  let originValidPatched = false;
  let expectedOrigin: string | null = null;
  try {
    expectedOrigin = assertHttpsOriginPatched(origin);
    originValidPatched = true;
  } catch {
    originValidPatched = false;
  }

  let headUrl: string | null = null;
  let headError: string | null = null;
  let headEscapedOrigin = false;
  if (originValidHead) {
    try {
      headUrl = buildProxyUrlHead(remotePath, origin);
      if (expectedOrigin) {
        headEscapedOrigin = new URL(headUrl).origin !== expectedOrigin;
      }
    } catch (err) {
      headError = err instanceof TypeError ? 'Invalid URL' : err instanceof Error ? err.message : String(err);
    }
  } else {
    headError = 'SUPERPILOT_ORIGIN must be an https:// URL';
  }

  let patchedUrl: string | null = null;
  let patchedError: string | null = null;
  let patchedEscapedOrigin = false;
  try {
    patchedUrl = buildProxyUrlPatched(remotePath, origin);
    if (expectedOrigin) {
      patchedEscapedOrigin = new URL(patchedUrl).origin !== expectedOrigin;
    }
  } catch (err) {
    patchedError = err instanceof Error ? err.message : String(err);
  }

  const secretExfiltratedHead = hasCustomSecret && headEscapedOrigin;
  const secretExfiltratedPatched = hasCustomSecret && patchedEscapedOrigin;

  let severity: 'critical' | 'high' | 'ok' = 'ok';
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

export interface HeaderAuditInput {
  headers: Record<string, string>;
  runtime: 'npm' | 'sfcc';
}

export interface HeaderAuditResult {
  runtime: 'npm' | 'sfcc';
  headForwarded: string[];
  headBlocked: string[];
  patchedForwarded: string[];
  patchedBlocked: string[];
  leakedInHead: string[];
}

export function auditResponseHeaders(input: HeaderAuditInput): HeaderAuditResult {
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

export interface HydrogenCloneSimulationInput {
  method: string;
  pathname: string;
  prefix?: string;
  sitemapPath?: string;
  hasBody: boolean;
}

export interface HydrogenCloneSimulationResult {
  matchedTarget: string | null;
  headClonedRequestBody: boolean;
  patchedClonedRequestBody: boolean;
  wastedCloneInHead: boolean;
}

export function normalizePrefix(prefix = '/landing/'): string {
  return `/${prefix.replace(/^\/+/, '').replace(/\/+$/, '')}/`;
}

export function simulateHydrogenClone(input: HydrogenCloneSimulationInput): HydrogenCloneSimulationResult {
  const prefix = normalizePrefix(input.prefix ?? '/landing/');
  const sitemapPath = input.sitemapPath ?? '/sitemap-pages.xml';
  let matchedTarget: string | null = null;
  if (input.pathname === sitemapPath) {
    matchedTarget = '/sitemap.xml';
  } else if (input.pathname.startsWith(prefix)) {
    matchedTarget = input.pathname;
  }

  // HEAD (@superpilot/pages@0.0.1-alpha.5 fetch.ts:270): clones whenever request.body !== null BEFORE resolveTarget
  const headClonedRequestBody = input.hasBody;
  // Patched: checks resolveTarget first; only clones if matchedTarget !== null && request.body !== null
  const patchedClonedRequestBody = matchedTarget !== null && input.hasBody;
  return {
    matchedTarget,
    headClonedRequestBody,
    patchedClonedRequestBody,
    wastedCloneInHead: headClonedRequestBody && !patchedClonedRequestBody,
  };
}

export interface RuntimeParityInput {
  incomingUrl: string;
  targetPath?: string;
  upstreamStatus: number;
  upstreamLocation?: string;
  origin: string;
  cliTimeoutEnv?: string;
}

export interface RuntimeParityResult {
  expressHeadPath: string;
  expressPatchedPath: string;
  fetchPath: string;
  queryStringDriftInHead: boolean;
  queryStringDriftInPatched: boolean;
  expressHeadRedirectAction: 'follow-silently-as-200' | 'pass-through-3xx' | 'pass-through-2xx' | 'error';
  expressPatchedRedirectAction: 'follow-silently-as-200' | 'pass-through-3xx' | 'pass-through-2xx' | 'error';
  fetchRedirectAction: 'follow-silently-as-200' | 'pass-through-3xx' | 'pass-through-2xx' | 'error';
  redirectDriftInHead: boolean;
  redirectDriftInPatched: boolean;
  cliTimeoutHeadMs: number;
  cliTimeoutPatchedMs: number;
  cliTimeoutIgnoredInHead: boolean;
}

export function simulateRuntimeParity(input: RuntimeParityInput): RuntimeParityResult {
  const parsed = new URL(input.incomingUrl, 'https://shop.example.com');
  const rawRel = parsed.pathname + parsed.search;

  const expressHeadPath = input.targetPath ? input.targetPath : rawRel;
  const expressPatchedPath = input.targetPath
    ? parsed.search && !input.targetPath.includes('?')
      ? input.targetPath + parsed.search
      : input.targetPath
    : rawRel;
  const fetchPath = (input.targetPath ?? parsed.pathname) + parsed.search;

  const is3xx = input.upstreamStatus >= 300 && input.upstreamStatus < 400;
  const is2xx = input.upstreamStatus >= 200 && input.upstreamStatus < 300;

  const expressHeadRedirectAction = is3xx ? 'follow-silently-as-200' : is2xx ? 'pass-through-2xx' : 'error';
  const expressPatchedRedirectAction = is3xx ? 'pass-through-3xx' : is2xx ? 'pass-through-2xx' : 'error';
  const fetchRedirectAction = is3xx ? 'pass-through-3xx' : is2xx ? 'pass-through-2xx' : 'error';

  const parsedTimeout = input.cliTimeoutEnv ? parseInt(input.cliTimeoutEnv, 10) : NaN;
  const validTimeout = Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 5000;
  const cliTimeoutHeadMs = 5000;
  const cliTimeoutPatchedMs = validTimeout;

  return {
    expressHeadPath,
    expressPatchedPath,
    fetchPath,
    queryStringDriftInHead: expressHeadPath !== fetchPath,
    queryStringDriftInPatched: expressPatchedPath !== fetchPath,
    expressHeadRedirectAction,
    expressPatchedRedirectAction,
    fetchRedirectAction,
    redirectDriftInHead: expressHeadRedirectAction !== fetchRedirectAction,
    redirectDriftInPatched: expressPatchedRedirectAction !== fetchRedirectAction,
    cliTimeoutHeadMs,
    cliTimeoutPatchedMs,
    cliTimeoutIgnoredInHead: Boolean(input.cliTimeoutEnv) && validTimeout !== 5000,
  };
}
