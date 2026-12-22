import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  GitCompare,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  auditProxyUrl,
  auditResponseHeaders,
  simulateHydrogenClone,
  simulateRuntimeParity,
} from '../engine';

const DEFAULT_ORIGIN = 'https://acme-prd.pages.superpilot.net';

interface SecurityPreset {
  id: string;
  label: string;
  path: string;
  origin: string;
  withSecret: boolean;
  tag: 'critical' | 'high' | 'ok';
}

const SECURITY_PRESETS: SecurityPreset[] = [
  {
    id: 'pct-ssrf',
    label: 'Percent-encoded SSRF',
    path: '/landing/%2e%2e//evil.com/phish?coupon=1',
    origin: DEFAULT_ORIGIN,
    withSecret: true,
    tag: 'critical',
  },
  {
    id: 'dot-traversal',
    label: 'Dot-traversal',
    path: '/landing/..//evil.com/steal',
    origin: DEFAULT_ORIGIN,
    withSecret: true,
    tag: 'critical',
  },
  {
    id: 'backslash',
    label: 'Backslash escape',
    path: '/landing/..\\\\evil.com/steal',
    origin: DEFAULT_ORIGIN,
    withSecret: true,
    tag: 'critical',
  },
  {
    id: 'proto-rel',
    label: 'Protocol-relative',
    path: '//n//evil.com/steal',
    origin: DEFAULT_ORIGIN,
    withSecret: true,
    tag: 'critical',
  },
  {
    id: 'normal',
    label: 'Normal page',
    path: '/landing/spring-sale?utm_source=email',
    origin: DEFAULT_ORIGIN,
    withSecret: true,
    tag: 'ok',
  },
  {
    id: 'invalid-origin',
    label: 'Invalid origin (https://)',
    path: '/landing/sale',
    origin: 'https://',
    withSecret: false,
    tag: 'high',
  },
];

interface HydrogenPreset {
  id: string;
  label: string;
  method: string;
  pathname: string;
  hasBody: boolean;
}

const HYDROGEN_PRESETS: HydrogenPreset[] = [
  { id: 'cart', label: 'POST /cart', method: 'POST', pathname: '/cart', hasBody: true },
  { id: 'graphql', label: 'POST /api/graphql', method: 'POST', pathname: '/api/graphql', hasBody: true },
  { id: 'lead', label: 'POST /landing/lead', method: 'POST', pathname: '/landing/lead', hasBody: true },
  { id: 'sitemap', label: 'GET /sitemap-pages.xml', method: 'GET', pathname: '/sitemap-pages.xml', hasBody: false },
];

const SAMPLE_UPSTREAM_HEADERS: Record<string, string> = {
  'content-type': 'text/markdown; charset=utf-8',
  'x-robots-tag': 'noindex',
  'link': '<spring-sale.md>; rel="alternate"; type="text/markdown"',
  'vary': 'Accept-Encoding',
  'content-location': '/internal/s3-bucket/tenant-42/spring-sale.md',
  'x-amz-cf-id': 'cf-trace-84a1',
  'set-cookie': 'sp_session=secret; HttpOnly',
  'cache-control': 'public, max-age=60',
};

export default function EdgeSecurityTab() {
  const [activePreset, setActivePreset] = useState<string>('pct-ssrf');
  const [remotePath, setRemotePath] = useState<string>(SECURITY_PRESETS[0].path);
  const [origin, setOrigin] = useState<string>(SECURITY_PRESETS[0].origin);
  const [hasCustomSecret, setHasCustomSecret] = useState<boolean>(true);

  // Hydrogen stream-clone state
  const [hydroMethod, setHydroMethod] = useState<string>('POST');
  const [hydroPathname, setHydroPathname] = useState<string>('/cart');
  const [hydroHasBody, setHydroHasBody] = useState<boolean>(true);

  // Express vs Fetch parity state
  const [parityIncomingUrl, setParityIncomingUrl] = useState<string>(
    'https://shop.example.com/sitemap-pages.xml?v=2&locale=en-gb'
  );
  const [parityUseTargetPath, setParityUseTargetPath] = useState<boolean>(true);
  const [parityTargetPath, setParityTargetPath] = useState<string>('/sitemap.xml');
  const [parityUpstreamStatus, setParityUpstreamStatus] = useState<number>(301);
  const [parityCliTimeout, setParityCliTimeout] = useState<string>('12000');
  const [headerRuntime, setHeaderRuntime] = useState<'npm' | 'sfcc'>('npm');

  const urlAudit = useMemo(
    () => auditProxyUrl(remotePath, origin, hasCustomSecret),
    [remotePath, origin, hasCustomSecret]
  );

  // Compute Step-1 WHATWG intermediate pathname for transparent trace
  const step1Trace = useMemo(() => {
    try {
      const parsed = new URL(remotePath, 'http://n');
      return {
        pathname: parsed.pathname,
        search: parsed.search,
        startsWithDoubleSlash: parsed.pathname.startsWith('//'),
      };
    } catch {
      return null;
    }
  }, [remotePath]);

  const hydroResult = useMemo(
    () =>
      simulateHydrogenClone({
        method: hydroMethod,
        pathname: hydroPathname,
        prefix: '/landing/',
        sitemapPath: '/sitemap-pages.xml',
        hasBody: hydroHasBody,
      }),
    [hydroMethod, hydroPathname, hydroHasBody]
  );

  const parityResult = useMemo(
    () =>
      simulateRuntimeParity({
        incomingUrl: parityIncomingUrl,
        targetPath: parityUseTargetPath ? parityTargetPath : undefined,
        upstreamStatus: parityUpstreamStatus,
        upstreamLocation: parityUpstreamStatus >= 300 && parityUpstreamStatus < 400 ? '/landing/canonical-slug' : undefined,
        origin: DEFAULT_ORIGIN,
        cliTimeoutEnv: parityCliTimeout,
      }),
    [parityIncomingUrl, parityUseTargetPath, parityTargetPath, parityUpstreamStatus, parityCliTimeout]
  );

  const headerAudit = useMemo(
    () => auditResponseHeaders({ runtime: headerRuntime, headers: SAMPLE_UPSTREAM_HEADERS }),
    [headerRuntime]
  );

  const applyPreset = (p: SecurityPreset) => {
    setActivePreset(p.id);
    setRemotePath(p.path);
    setOrigin(p.origin);
    setHasCustomSecret(p.withSecret);
  };

  return (
    <div className="tab-panel">
      <div className="section-header">
        <div>
          <p className="section-kicker">@superpilot/pages@0.0.1-alpha.5 · src/core.ts &amp; src/fetch.ts</p>
          <h2 className="section-title">Edge Reverse-Proxy Security X-Ray</h2>
          <p className="section-desc">
            Reproduces the WHATWG double-parse origin escape in <code className="code-chip">buildProxyUrl()</code>,
            verifies <code className="code-chip">x-superpilot-secret</code> exfiltration, and compares Express vs Fetch
            &amp; Hydrogen stream-cloning parity.
          </p>
        </div>
        <div>
          {urlAudit.severity === 'critical' ? (
            <span className="pill pill--crimson">
              <ShieldAlert size={13} /> CRITICAL · SSRF Origin Escape in HEAD
            </span>
          ) : urlAudit.severity === 'high' ? (
            <span className="pill pill--amber">
              <AlertTriangle size={13} /> HIGH · Invalid Origin Accepted in HEAD
            </span>
          ) : (
            <span className="pill pill--emerald">
              <ShieldCheck size={13} /> Origin Locked
            </span>
          )}
        </div>
      </div>

      {/* Presets & Inputs */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Reproduced Attack &amp; Validation Vectors</h3>
          <span className="field-hint">Click any vector or edit inputs live</span>
        </div>

        <div className="preset-row" style={{ marginBottom: 16 }}>
          {SECURITY_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`preset-btn ${activePreset === p.id ? 'preset-btn--active' : ''}`}
              onClick={() => applyPreset(p)}
            >
              <span>{p.label}</span>
              <span
                className={`pill ${
                  p.tag === 'critical' ? 'pill--crimson' : p.tag === 'high' ? 'pill--amber' : 'pill--emerald'
                }`}
                style={{ padding: '1px 6px', fontSize: 10 }}
              >
                {p.tag === 'critical' ? 'SSRF' : p.tag === 'high' ? 'ORIGIN' : 'SAFE'}
              </span>
            </button>
          ))}
        </div>

        <div className="grid-2" style={{ marginBottom: 14 }}>
          <label className="field">
            <span className="field-label">
              <span>Incoming Request Path</span>
              <span className="field-hint mono">remotePath</span>
            </span>
            <input
              type="text"
              className="input mono"
              value={remotePath}
              onChange={(e) => {
                setActivePreset('');
                setRemotePath(e.target.value);
              }}
              aria-label="Incoming request path"
            />
          </label>

          <label className="field">
            <span className="field-label">
              <span>Trusted Superpilot Origin</span>
              <span className="field-hint mono">SUPERPILOT_ORIGIN</span>
            </span>
            <input
              type="text"
              className="input mono"
              value={origin}
              onChange={(e) => {
                setActivePreset('');
                setOrigin(e.target.value);
              }}
              aria-label="Trusted Superpilot origin"
            />
          </label>
        </div>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={hasCustomSecret}
            onChange={(e) => setHasCustomSecret(e.target.checked)}
          />
          <span>
            <code className="code-chip">fetchWithSecret</code> enabled — attaches{' '}
            <code className="code-chip">x-superpilot-secret</code> header on outbound upstream fetch
          </span>
        </label>
      </div>

      {/* HEAD vs Patched Side-by-Side */}
      <div className="grid-2">
        {/* HEAD */}
        <div
          className={`card ${
            urlAudit.headEscapedOrigin ? 'card--crimson' : !urlAudit.originValidPatched && urlAudit.originValidHead ? 'card--amber' : ''
          }`}
        >
          <div className="card-header">
            <div>
              <h3 className="card-title">HEAD · @superpilot/pages@0.0.1-alpha.5</h3>
              <p className="card-subtitle mono">new URL(new URL(path, &apos;http://n&apos;).pathname + search, origin)</p>
            </div>
            {urlAudit.headEscapedOrigin ? (
              <span className="pill pill--crimson">
                <ShieldAlert size={13} /> ORIGIN ESCAPED
              </span>
            ) : urlAudit.headError ? (
              <span className="pill pill--amber">ERROR THROWN</span>
            ) : (
              <span className="pill pill--emerald">
                <Lock size={12} /> LOCKED
              </span>
            )}
          </div>

          <div
            className={`url-box ${
              urlAudit.headEscapedOrigin
                ? 'url-box--crimson'
                : urlAudit.headError
                  ? 'url-box--amber'
                  : 'url-box--emerald'
            }`}
            style={{ marginBottom: 14 }}
          >
            {urlAudit.headUrl ?? `Error: ${urlAudit.headError}`}
          </div>

          <div className="kv-list">
            <div className="kv-row">
              <span className="kv-key">Origin Validator (startsWith)</span>
              <span className="kv-val">
                {urlAudit.originValidHead ? (
                  urlAudit.originValidPatched ? (
                    <span className="pill pill--emerald">Accepted</span>
                  ) : (
                    <span className="pill pill--amber">Weakly accepted invalid origin</span>
                  )
                ) : (
                  <span className="pill pill--neutral">Rejected</span>
                )}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Origin Lock</span>
              <span className="kv-val">
                {urlAudit.headEscapedOrigin ? (
                  <span className="pill pill--crimson">BROKEN — Host swapped</span>
                ) : urlAudit.headError ? (
                  <span className="pill pill--amber">Failed at runtime</span>
                ) : (
                  <span className="pill pill--emerald">Matches trusted origin</span>
                )}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">x-superpilot-secret Status</span>
              <span className="kv-val">
                {urlAudit.secretExfiltratedHead ? (
                  <span className="pill pill--crimson">EXFILTRATED TO ATTACKER HOST</span>
                ) : hasCustomSecret ? (
                  <span className="pill pill--emerald">Sent only to trusted origin</span>
                ) : (
                  <span className="pill pill--neutral">Header disabled</span>
                )}
              </span>
            </div>
          </div>
        </div>

        {/* Patched */}
        <div className="card card--emerald">
          <div className="card-header">
            <div>
              <h3 className="card-title">Patched · Origin-Locked buildProxyUrl()</h3>
              <p className="card-subtitle mono">sanitize &apos;\\&apos;, collapse ^/+ → &apos;/&apos;, assert target.origin === trusted.origin</p>
            </div>
            {urlAudit.patchedError ? (
              <span className="pill pill--emerald">
                <ShieldCheck size={13} /> INVALID ORIGIN REJECTED
              </span>
            ) : (
              <span className="pill pill--emerald">
                <Lock size={12} /> ORIGIN LOCKED
              </span>
            )}
          </div>

          <div className="url-box url-box--emerald" style={{ marginBottom: 14 }}>
            {urlAudit.patchedUrl ?? `Blocked cleanly: ${urlAudit.patchedError}`}
          </div>

          <div className="kv-list">
            <div className="kv-row">
              <span className="kv-key">Origin Validator (WHATWG URL + no userinfo)</span>
              <span className="kv-val">
                {urlAudit.originValidPatched ? (
                  <span className="pill pill--emerald">Valid HTTPS Origin</span>
                ) : (
                  <span className="pill pill--emerald">Rejected before fetch</span>
                )}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Origin Lock</span>
              <span className="kv-val">
                <span className="pill pill--emerald">
                  {urlAudit.patchedError ? 'No outbound request' : 'Enforced (target.origin === trusted)'}
                </span>
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">x-superpilot-secret Status</span>
              <span className="kv-val">
                <span className="pill pill--emerald">
                  {urlAudit.secretExfiltratedPatched ? 'Exfiltrated' : 'Protected — zero leak'}
                </span>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Live WHATWG Double-Parse Explainer */}
      <div className={`callout ${urlAudit.headEscapedOrigin ? 'callout--crimson' : 'callout--cyan'}`}>
        <Terminal size={16} className="callout-icon" />
        <div style={{ flex: 1 }}>
          <strong>WHATWG Double-Parse Execution Trace:</strong>{' '}
          {step1Trace ? (
            <>
              Step 1 evaluates <code className="code-chip">new URL({JSON.stringify(remotePath)}, &apos;http://n&apos;).pathname</code>{' '}
              <ArrowRight size={12} style={{ verticalAlign: 'middle' }} />{' '}
              <code className="code-chip">{step1Trace.pathname}</code>
              {step1Trace.search ? (
                <>
                  {' '}
                  + search <code className="code-chip">{step1Trace.search}</code>
                </>
              ) : null}
              .{' '}
              {step1Trace.startsWithDoubleSlash ? (
                <>
                  Because the intermediate pathname begins with <code className="code-chip">//</code>, Step 2 (
                  <code className="code-chip">new URL(pathname + search, origin)</code>) treats it as a{' '}
                  <strong>scheme-relative URL</strong>, discarding <code className="code-chip">{origin}</code> and routing
                  the outbound request (including <code className="code-chip">x-superpilot-secret</code>) to an attacker
                  host. Patched collapses leading slashes via <code className="code-chip">.replace(/^\/+/, &apos;/&apos;)</code>{' '}
                  and assigns <code className="code-chip">target.pathname</code> directly on the trusted origin.
                </>
              ) : (
                <>
                  Intermediate pathname starts with a single slash, so Step 2 remains on the trusted origin. Try any SSRF
                  preset above to watch the double-slash bypass trigger live.
                </>
              )}
            </>
          ) : (
            <>Input path failed initial WHATWG parsing.</>
          )}
        </div>
      </div>

      {/* Bottom: Runtime Parity & Hydrogen Stream-Clone Panel */}
      <div className="grid-2">
        {/* Hydrogen Stream-Clone Simulator */}
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">
                <GitCompare size={15} color="#0b84b5" /> Hydrogen withSuperpilotPages() Stream-Clone
              </h3>
              <p className="card-subtitle">src/fetch.ts:270 clones request.body BEFORE resolveTarget() in HEAD</p>
            </div>
            {hydroResult.wastedCloneInHead ? (
              <span className="pill pill--amber">WASTED CLONE IN HEAD</span>
            ) : (
              <span className="pill pill--emerald">OPTIMAL</span>
            )}
          </div>

          <div className="preset-row" style={{ marginBottom: 14 }}>
            {HYDROGEN_PRESETS.map((hp) => {
              const active = hydroMethod === hp.method && hydroPathname === hp.pathname && hydroHasBody === hp.hasBody;
              return (
                <button
                  key={hp.id}
                  type="button"
                  className={`preset-btn ${active ? 'preset-btn--active' : ''}`}
                  onClick={() => {
                    setHydroMethod(hp.method);
                    setHydroPathname(hp.pathname);
                    setHydroHasBody(hp.hasBody);
                  }}
                >
                  <span className="mono">{hp.label}</span>
                </button>
              );
            })}
          </div>

          <div className="grid-2" style={{ marginBottom: 12 }}>
            <label className="field">
              <span className="field-label">HTTP Method</span>
              <select
                className="select mono"
                value={hydroMethod}
                onChange={(e) => {
                  const m = e.target.value;
                  setHydroMethod(m);
                  if (m === 'GET' || m === 'HEAD') setHydroHasBody(false);
                }}
              >
                <option value="POST">POST</option>
                <option value="PUT">PUT</option>
                <option value="GET">GET</option>
              </select>
            </label>
            <label className="field">
              <span className="field-label">Storefront Pathname</span>
              <input
                type="text"
                className="input mono"
                value={hydroPathname}
                onChange={(e) => setHydroPathname(e.target.value)}
              />
            </label>
          </div>

          <label className="checkbox-row" style={{ marginBottom: 14 }}>
            <input
              type="checkbox"
              checked={hydroHasBody}
              onChange={(e) => setHydroHasBody(e.target.checked)}
            />
            <span>
              <code className="code-chip">request.body !== null</code> (streaming cart / GraphQL / form payload)
            </span>
          </label>

          <div className="kv-list">
            <div className="kv-row">
              <span className="kv-key">resolveTarget() Match</span>
              <span className="kv-val mono">
                {hydroResult.matchedTarget ? (
                  <span className="pill pill--cyan">{hydroResult.matchedTarget}</span>
                ) : (
                  <span className="pill pill--neutral">null (pass to storefront)</span>
                )}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">HEAD (0.0.1-alpha.5)</span>
              <span className="kv-val">
                {hydroResult.headClonedRequestBody ? (
                  hydroResult.wastedCloneInHead ? (
                    <span className="pill pill--crimson">request.clone() — Wasted ReadableStream tee</span>
                  ) : (
                    <span className="pill pill--cyan">request.clone() (needed for fallback)</span>
                  )
                ) : (
                  <span className="pill pill--emerald">No clone</span>
                )}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Patched (resolveTarget first)</span>
              <span className="kv-val">
                {hydroResult.patchedClonedRequestBody ? (
                  <span className="pill pill--cyan">request.clone() (Superpilot-bound only)</span>
                ) : (
                  <span className="pill pill--emerald">Zero clone — direct pass-through</span>
                )}
              </span>
            </div>
          </div>
        </div>

        {/* Express vs Fetch Parity + Response Header Blocklist */}
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Express vs Fetch Runtime Parity &amp; Headers</h3>
              <p className="card-subtitle">3xx redirects, proxyTo query drop, CLI timeout, content-location blocklist</p>
            </div>
            {parityResult.redirectDriftInHead ||
            parityResult.queryStringDriftInHead ||
            parityResult.cliTimeoutIgnoredInHead ? (
              <span className="pill pill--amber">DRIFT DETECTED IN HEAD</span>
            ) : (
              <span className="pill pill--emerald">IN PARITY</span>
            )}
          </div>

          <div className="grid-2" style={{ marginBottom: 12 }}>
            <label className="field">
              <span className="field-label">Incoming Storefront URL</span>
              <input
                type="text"
                className="input mono"
                value={parityIncomingUrl}
                onChange={(e) => setParityIncomingUrl(e.target.value)}
              />
            </label>
            <div className="grid-2" style={{ gap: 8 }}>
              <label className="field">
                <span className="field-label">Upstream HTTP</span>
                <select
                  className="select mono"
                  value={parityUpstreamStatus}
                  onChange={(e) => setParityUpstreamStatus(Number(e.target.value))}
                >
                  <option value={301}>301 Redirect</option>
                  <option value={302}>302 Found</option>
                  <option value={200}>200 OK</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">CLI Timeout Env</span>
                <input
                  type="text"
                  className="input mono"
                  value={parityCliTimeout}
                  onChange={(e) => setParityCliTimeout(e.target.value)}
                  placeholder="12000"
                />
              </label>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={parityUseTargetPath}
                onChange={(e) => setParityUseTargetPath(e.target.checked)}
              />
              <span>
                Explicit <code className="code-chip">proxyTo(targetPath)</code>
              </span>
            </label>
            {parityUseTargetPath && (
              <input
                type="text"
                className="input mono"
                style={{ width: 170, padding: '4px 8px' }}
                value={parityTargetPath}
                onChange={(e) => setParityTargetPath(e.target.value)}
                aria-label="proxyTo targetPath"
              />
            )}
          </div>

          <div className="table-wrap" style={{ marginBottom: 14 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Behavior</th>
                  <th>Express HEAD</th>
                  <th>Express Patched</th>
                  <th>Fetch Runtime</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <strong>3xx Redirect</strong>
                  </td>
                  <td>
                    <span
                      className={`pill ${
                        parityResult.redirectDriftInHead ? 'pill--crimson' : 'pill--emerald'
                      }`}
                    >
                      {parityResult.expressHeadRedirectAction}
                    </span>
                  </td>
                  <td>
                    <span className="pill pill--emerald">{parityResult.expressPatchedRedirectAction}</span>
                  </td>
                  <td>
                    <span className="pill pill--cyan">{parityResult.fetchRedirectAction}</span>
                  </td>
                </tr>
                <tr>
                  <td>
                    <strong>proxyTo Query</strong>
                  </td>
                  <td className="mono">
                    {parityResult.expressHeadPath}{' '}
                    {parityResult.queryStringDriftInHead && (
                      <span className="pill pill--crimson" style={{ marginLeft: 4 }}>
                        dropped
                      </span>
                    )}
                  </td>
                  <td className="mono">{parityResult.expressPatchedPath}</td>
                  <td className="mono">{parityResult.fetchPath}</td>
                </tr>
                <tr>
                  <td>
                    <strong>CLI Timeout</strong>
                  </td>
                  <td className="mono tabular">
                    {parityResult.cliTimeoutHeadMs}ms{' '}
                    {parityResult.cliTimeoutIgnoredInHead && (
                      <span className="pill pill--amber" style={{ marginLeft: 4 }}>
                        env ignored
                      </span>
                    )}
                  </td>
                  <td className="mono tabular">{parityResult.cliTimeoutPatchedMs}ms</td>
                  <td className="mono tabular">config.timeout</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Header Blocklist Diff */}
          <div
            style={{
              borderTop: '1px solid var(--border-subtle)',
              paddingTop: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 12.5, fontWeight: 700 }}>
                Response Header Blocklist Diff (<code className="code-chip">auditResponseHeaders</code>)
              </span>
              <div className="preset-row">
                <button
                  type="button"
                  className={`preset-btn ${headerRuntime === 'npm' ? 'preset-btn--active' : ''}`}
                  style={{ padding: '3px 9px', fontSize: 11.5 }}
                  onClick={() => setHeaderRuntime('npm')}
                >
                  npm (@superpilot/pages)
                </button>
                <button
                  type="button"
                  className={`preset-btn ${headerRuntime === 'sfcc' ? 'preset-btn--active' : ''}`}
                  style={{ padding: '3px 9px', fontSize: 11.5 }}
                  onClick={() => setHeaderRuntime('sfcc')}
                >
                  SFCC Cartridge
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 }}>
              <span style={{ color: 'var(--ink-secondary)', fontWeight: 600 }}>Leaked in HEAD:</span>
              {headerAudit.leakedInHead.length > 0 ? (
                headerAudit.leakedInHead.map((h) => (
                  <span key={h} className="pill pill--crimson mono">
                    {h}
                  </span>
                ))
              ) : (
                <span className="pill pill--emerald">
                  <CheckCircle2 size={12} /> None (SFCC already blocks content-location)
                </span>
              )}
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 11.5 }}>
              <span style={{ color: 'var(--ink-secondary)', fontWeight: 600 }}>Patched Forwarded:</span>
              {headerAudit.patchedForwarded.map((h) => (
                <span key={h} className="code-chip">
                  {h}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
