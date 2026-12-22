import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, Layers, Server, ShieldCheck } from 'lucide-react';
import { simulateSfccCartridge, type SfccSitePreferences } from '../engine';

const DEFAULT_CRED_URL = 'https://brand-prd.pages.superpilot.net';

const MD_SAMPLE_HEADERS: Record<string, string> = {
  'content-type': 'text/markdown',
  'x-robots-tag': 'noindex',
  'vary': 'Accept-Encoding',
  'x-sf-cc-edge-tag': 'v3',
  'x-amz-cf-id': 'cf-999',
  'cache-control': 'public, max-age=60',
  'content-location': '/internal/s3/hello-superpilot.md',
  'server': 'CloudFront',
};

const BUG_DESCRIPTIONS: Record<string, string> = {
  SITEMAP_SUFFIX_CASE_MISMATCH:
    'site-preferences.xml defines superpilotSiteMapSuffix (capital M), but HEAD config.js:58 reads lowercase superpilotSitemapSuffix and falls back to "pages".',
  MULTISITE_STALE_MODULE_CONFIG:
    'HEAD calls Site.getCurrent() once at module require() time, leaking Site A preferences into Site B during multi-site jobs/workers.',
  PREFIX_BOUNDARY_OVERMATCH:
    'HEAD uses path.indexOf(prefix) === 0 without segment boundary checks, hijacking sibling paths like /landing-shoes.',
  SITEMAP_PREFIX_OVERMATCH:
    'HEAD SiteMap.js matches path.indexOf(sitemapPath) === 0 instead of exact pathname equality, over-matching /sitemap-pages.xml.bak.',
  DOT_TRAVERSAL_FORWARDED:
    'HEAD forwards dot-traversal payloads (e.g. /landing/../admin) directly to the Superpilot HTTP service.',
  DOUBLE_SLASH_ORIGIN_URL:
    'HEAD concatenates serviceCredentials.getURL() + path raw, emitting https://host//landing/... when the BM credential has a trailing slash.',
};

interface SfccPreset {
  id: string;
  label: string;
  firstLoadedSite: SfccSitePreferences;
  activeSite: SfccSitePreferences;
  requestPath: string;
  includeMdHeaders: boolean;
}

const SFCC_PRESETS: SfccPreset[] = [
  {
    id: 'laurastar-suffix',
    label: 'Laurastar UK superpilotSiteMapSuffix',
    firstLoadedSite: {
      siteId: 'LaurastarUK',
      superpilotEnabled: true,
      superpilotPathPrefix: '/landing',
      superpilotSiteMapSuffix: 'brand-pages',
      serviceCredentialUrl: DEFAULT_CRED_URL,
    },
    activeSite: {
      siteId: 'LaurastarUK',
      superpilotEnabled: true,
      superpilotPathPrefix: '/landing',
      superpilotSiteMapSuffix: 'brand-pages',
      serviceCredentialUrl: DEFAULT_CRED_URL,
    },
    requestPath: '/sitemap-brand-pages.xml',
    includeMdHeaders: false,
  },
  {
    id: 'multisite-job',
    label: 'Multi-site Job Site A -> Site B',
    firstLoadedSite: {
      siteId: 'SiteA_US',
      superpilotEnabled: false,
      superpilotPathPrefix: '/landing',
      superpilotSiteMapSuffix: 'us',
      serviceCredentialUrl: DEFAULT_CRED_URL,
    },
    activeSite: {
      siteId: 'SiteB_UK',
      superpilotEnabled: true,
      superpilotPathPrefix: '/landing',
      superpilotSiteMapSuffix: 'uk',
      serviceCredentialUrl: DEFAULT_CRED_URL,
    },
    requestPath: '/sitemap-uk.xml',
    includeMdHeaders: false,
  },
  {
    id: 'sibling-overmatch',
    label: 'Sibling /landing-shoes Over-Match',
    firstLoadedSite: {
      siteId: 'RefArch',
      superpilotEnabled: true,
      superpilotPathPrefix: '/landing',
      superpilotSiteMapSuffix: 'pages',
      serviceCredentialUrl: DEFAULT_CRED_URL,
    },
    activeSite: {
      siteId: 'RefArch',
      superpilotEnabled: true,
      superpilotPathPrefix: '/landing',
      superpilotSiteMapSuffix: 'pages',
      serviceCredentialUrl: DEFAULT_CRED_URL,
    },
    requestPath: '/landing-shoes',
    includeMdHeaders: false,
  },
  {
    id: 'dot-traversal',
    label: 'Dot-Traversal /landing/../admin',
    firstLoadedSite: {
      siteId: 'RefArch',
      superpilotEnabled: true,
      superpilotPathPrefix: '/landing',
      superpilotSiteMapSuffix: 'pages',
      serviceCredentialUrl: DEFAULT_CRED_URL,
    },
    activeSite: {
      siteId: 'RefArch',
      superpilotEnabled: true,
      superpilotPathPrefix: '/landing',
      superpilotSiteMapSuffix: 'pages',
      serviceCredentialUrl: DEFAULT_CRED_URL,
    },
    requestPath: '/landing/../admin',
    includeMdHeaders: false,
  },
  {
    id: 'trailing-slash',
    label: 'Trailing-Slash Origin URL',
    firstLoadedSite: {
      siteId: 'RefArch',
      superpilotEnabled: true,
      superpilotPathPrefix: '/landing',
      superpilotSiteMapSuffix: 'pages',
      serviceCredentialUrl: 'https://brand-prd.pages.superpilot.net/',
    },
    activeSite: {
      siteId: 'RefArch',
      superpilotEnabled: true,
      superpilotPathPrefix: '/landing',
      superpilotSiteMapSuffix: 'pages',
      serviceCredentialUrl: 'https://brand-prd.pages.superpilot.net/',
    },
    requestPath: '/landing/hello-superpilot',
    includeMdHeaders: false,
  },
  {
    id: 'md-headers',
    label: 'Markdown .md Companion Headers',
    firstLoadedSite: {
      siteId: 'LaurastarUK',
      superpilotEnabled: true,
      superpilotPathPrefix: '/landing',
      superpilotSiteMapSuffix: 'pages',
      serviceCredentialUrl: DEFAULT_CRED_URL,
    },
    activeSite: {
      siteId: 'LaurastarUK',
      superpilotEnabled: true,
      superpilotPathPrefix: '/landing',
      superpilotSiteMapSuffix: 'pages',
      serviceCredentialUrl: DEFAULT_CRED_URL,
    },
    requestPath: '/landing/hello-superpilot.md',
    includeMdHeaders: true,
  },
];

export default function SfccCartridgeTab() {
  const [activePreset, setActivePreset] = useState<string>('laurastar-suffix');
  const [firstSite, setFirstSite] = useState<SfccSitePreferences>(SFCC_PRESETS[0].firstLoadedSite);
  const [activeSite, setActiveSite] = useState<SfccSitePreferences>(SFCC_PRESETS[0].activeSite);
  const [requestPath, setRequestPath] = useState<string>(SFCC_PRESETS[0].requestPath);
  const [includeMdHeaders, setIncludeMdHeaders] = useState<boolean>(true);

  const sim = useMemo(
    () =>
      simulateSfccCartridge({
        firstLoadedSite: firstSite,
        activeSite,
        requestPath,
        upstreamHeaders: includeMdHeaders ? MD_SAMPLE_HEADERS : undefined,
      }),
    [firstSite, activeSite, requestPath, includeMdHeaders]
  );

  const applyPreset = (p: SfccPreset) => {
    setActivePreset(p.id);
    setFirstSite({ ...p.firstLoadedSite });
    setActiveSite({ ...p.activeSite });
    setRequestPath(p.requestPath);
    setIncludeMdHeaders(p.includeMdHeaders || p.requestPath.endsWith('.md'));
  };

  const syncFirstToActive = () => {
    setActivePreset('');
    setFirstSite({ ...activeSite });
  };

  const renderRouteBadge = (matchedSitemap: boolean, matchedPage: boolean, enabled: boolean) => {
    if (!enabled) return <span className="pill pill--neutral">Cartridge Disabled → SFRA</span>;
    if (matchedSitemap) return <span className="pill pill--cyan">Matched SiteMap.js → /sitemap.xml</span>;
    if (matchedPage) return <span className="pill pill--emerald">Matched RedirectURL.js → Proxy</span>;
    return <span className="pill pill--neutral">Pass-through to SFRA</span>;
  };

  return (
    <div className="tab-panel">
      <div className="section-header">
        <div>
          <p className="section-kicker">superpilotlabs/plugin_superpilot@0.0.3 · commit 71cd8ff</p>
          <h2 className="section-title">Salesforce B2C Commerce (SFCC) Cartridge Verifier</h2>
          <p className="section-desc">
            Business Manager preference simulator exposing the <code className="code-chip">superpilotSiteMapSuffix</code>{' '}
            capital-M mismatch, multi-site module-load caching, prefix boundary over-matches, dot-traversal forwarding, and
            B2C <code className="code-chip">applyHeaders()</code> behavior.
          </p>
        </div>
        <div>
          {sim.bugsTriggeredInHead.length > 0 ? (
            <span className="pill pill--crimson">
              <AlertTriangle size={13} /> {sim.bugsTriggeredInHead.length} HEAD Defect
              {sim.bugsTriggeredInHead.length > 1 ? 's' : ''} Triggered
            </span>
          ) : (
            <span className="pill pill--emerald">
              <ShieldCheck size={13} /> 0 HEAD Defects Triggered
            </span>
          )}
        </div>
      </div>

      {/* Presets & Request Path */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">SFCC Reproduction Presets</h3>
          <button type="button" className="btn btn--sm" onClick={syncFirstToActive}>
            <Copy size={12} /> Sync First-Loaded = Active Site
          </button>
        </div>

        <div className="preset-row" style={{ marginBottom: 16 }}>
          {SFCC_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`preset-btn ${activePreset === p.id ? 'preset-btn--active' : ''}`}
              onClick={() => applyPreset(p)}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="grid-2" style={{ marginBottom: 14 }}>
          <label className="field">
            <span className="field-label">
              <span>Storefront Request Path</span>
              <span className="field-hint mono">URLRedirectMgr.getRedirectOrigin()</span>
            </span>
            <input
              type="text"
              className="input mono"
              value={requestPath}
              onChange={(e) => {
                setActivePreset('');
                setRequestPath(e.target.value);
              }}
            />
          </label>

          <label className="field">
            <span className="field-label">
              <span>Service Credential Origin URL</span>
              <span className="field-hint mono">serviceCredentials.getURL()</span>
            </span>
            <input
              type="text"
              className="input mono"
              value={activeSite.serviceCredentialUrl ?? DEFAULT_CRED_URL}
              onChange={(e) => {
                setActivePreset('');
                setActiveSite({ ...activeSite, serviceCredentialUrl: e.target.value });
              }}
            />
          </label>
        </div>

        {/* Two BM Site Config Panes */}
        <div className="grid-2">
          <div className="card card--subtle" style={{ padding: 14 }}>
            <div className="card-header" style={{ marginBottom: 10 }}>
              <h4 className="card-title" style={{ fontSize: 13 }}>
                <Layers size={14} /> First-Loaded Site (cached at require() in HEAD)
              </h4>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={firstSite.superpilotEnabled !== false}
                  onChange={(e) => {
                    setActivePreset('');
                    setFirstSite({ ...firstSite, superpilotEnabled: e.target.checked });
                  }}
                />
                <span className="mono" style={{ fontSize: 11.5 }}>
                  superpilotEnabled
                </span>
              </label>
            </div>
            <div className="grid-3" style={{ gap: 10 }}>
              <label className="field">
                <span className="field-label">Site ID</span>
                <input
                  type="text"
                  className="input mono"
                  value={firstSite.siteId}
                  onChange={(e) => {
                    setActivePreset('');
                    setFirstSite({ ...firstSite, siteId: e.target.value });
                  }}
                />
              </label>
              <label className="field">
                <span className="field-label">superpilotSiteMapSuffix (M)</span>
                <input
                  type="text"
                  className="input mono"
                  value={firstSite.superpilotSiteMapSuffix ?? ''}
                  onChange={(e) => {
                    setActivePreset('');
                    setFirstSite({ ...firstSite, superpilotSiteMapSuffix: e.target.value || undefined });
                  }}
                  placeholder="pages"
                />
              </label>
              <label className="field">
                <span className="field-label">superpilotPathPrefix</span>
                <input
                  type="text"
                  className="input mono"
                  value={firstSite.superpilotPathPrefix ?? '/landing'}
                  onChange={(e) => {
                    setActivePreset('');
                    setFirstSite({ ...firstSite, superpilotPathPrefix: e.target.value });
                  }}
                />
              </label>
            </div>
          </div>

          <div className="card card--subtle" style={{ padding: 14 }}>
            <div className="card-header" style={{ marginBottom: 10 }}>
              <h4 className="card-title" style={{ fontSize: 13 }}>
                <Server size={14} color="#0b84b5" /> Active Request Site (Site.getCurrent())
              </h4>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={activeSite.superpilotEnabled !== false}
                  onChange={(e) => {
                    setActivePreset('');
                    setActiveSite({ ...activeSite, superpilotEnabled: e.target.checked });
                  }}
                />
                <span className="mono" style={{ fontSize: 11.5 }}>
                  superpilotEnabled
                </span>
              </label>
            </div>
            <div className="grid-3" style={{ gap: 10 }}>
              <label className="field">
                <span className="field-label">Site ID</span>
                <input
                  type="text"
                  className="input mono"
                  value={activeSite.siteId}
                  onChange={(e) => {
                    setActivePreset('');
                    setActiveSite({ ...activeSite, siteId: e.target.value });
                  }}
                />
              </label>
              <label className="field">
                <span className="field-label">superpilotSiteMapSuffix (M)</span>
                <input
                  type="text"
                  className="input mono"
                  value={activeSite.superpilotSiteMapSuffix ?? ''}
                  onChange={(e) => {
                    setActivePreset('');
                    setActiveSite({ ...activeSite, superpilotSiteMapSuffix: e.target.value || undefined });
                  }}
                  placeholder="pages"
                />
              </label>
              <label className="field">
                <span className="field-label">superpilotPathPrefix</span>
                <input
                  type="text"
                  className="input mono"
                  value={activeSite.superpilotPathPrefix ?? '/landing'}
                  onChange={(e) => {
                    setActivePreset('');
                    setActiveSite({ ...activeSite, superpilotPathPrefix: e.target.value });
                  }}
                />
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* Triggered HEAD Bugs Banner */}
      {sim.bugsTriggeredInHead.length > 0 ? (
        <div className="callout callout--crimson" style={{ flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <AlertTriangle size={16} />
            <strong>bugsTriggeredInHead:</strong>
            {sim.bugsTriggeredInHead.map((bug) => (
              <span key={bug} className="pill pill--crimson mono">
                {bug}
              </span>
            ))}
          </div>
          <ul style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {sim.bugsTriggeredInHead.map((bug) => (
              <li key={bug} style={{ fontSize: 12 }}>
                <strong className="mono">{bug}:</strong> {BUG_DESCRIPTIONS[bug] ?? 'HEAD regression detected.'}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="callout callout--emerald">
          <CheckCircle2 size={16} className="callout-icon" />
          <div>
            <strong>Zero HEAD routing defects triggered for this exact input.</strong> Try switching presets above to
            trigger <code className="code-chip">SITEMAP_SUFFIX_CASE_MISMATCH</code>,{' '}
            <code className="code-chip">MULTISITE_STALE_MODULE_CONFIG</code>, or{' '}
            <code className="code-chip">PREFIX_BOUNDARY_OVERMATCH</code>.
          </div>
        </div>
      )}

      {/* HEAD vs Patched Routing Outcome */}
      <div className="grid-2">
        <div className={`card ${sim.bugsTriggeredInHead.length > 0 ? 'card--crimson' : ''}`}>
          <div className="card-header">
            <div>
              <h3 className="card-title">HEAD · plugin_superpilot@71cd8ff</h3>
              <p className="card-subtitle">Static require() preferences + indexOf matching</p>
            </div>
            {renderRouteBadge(sim.head.matchedSitemapRoute, sim.head.matchedPageRoute, sim.head.enabled)}
          </div>

          <div
            className={`url-box ${
              sim.head.hasDoubleSlashBug
                ? 'url-box--crimson'
                : sim.head.upstreamUrl
                  ? 'url-box--amber'
                  : ''
            }`}
            style={{ marginBottom: 14 }}
          >
            {sim.head.upstreamUrl ?? 'No upstream call — falls through to SFRA storefront'}
          </div>

          <div className="kv-list">
            <div className="kv-row">
              <span className="kv-key">Effective ENABLED</span>
              <span className="kv-val mono">{String(sim.head.enabled)}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Effective SITEMAP_SUFFIX</span>
              <span className="kv-val mono">
                {sim.head.sitemapSuffix} ({sim.head.sitemapRoutePath})
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Effective PATH_PREFIX</span>
              <span className="kv-val mono">{sim.head.pathPrefix}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Double-Slash Origin Bug</span>
              <span className="kv-val">
                {sim.head.hasDoubleSlashBug ? (
                  <span className="pill pill--crimson">YES — Malformed // URL</span>
                ) : (
                  <span className="pill pill--emerald">No</span>
                )}
              </span>
            </div>
          </div>
        </div>

        <div className="card card--emerald">
          <div className="card-header">
            <div>
              <h3 className="card-title">Patched · Dynamic Site Config &amp; Safe Routing</h3>
              <p className="card-subtitle">Object.defineProperties getters + segment boundaries + traversal guard</p>
            </div>
            {renderRouteBadge(sim.patched.matchedSitemapRoute, sim.patched.matchedPageRoute, sim.patched.enabled)}
          </div>

          <div className="url-box url-box--emerald" style={{ marginBottom: 14 }}>
            {sim.patched.upstreamUrl ?? 'Clean SFRA pass-through (not proxied to Superpilot)'}
          </div>

          <div className="kv-list">
            <div className="kv-row">
              <span className="kv-key">Effective ENABLED (activeSite)</span>
              <span className="kv-val mono">{String(sim.patched.enabled)}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Effective SITEMAP_SUFFIX (capital M)</span>
              <span className="kv-val mono">
                {sim.patched.sitemapSuffix} ({sim.patched.sitemapRoutePath})
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Effective PATH_PREFIX</span>
              <span className="kv-val mono">{sim.patched.pathPrefix}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Double-Slash Origin Bug</span>
              <span className="kv-val">
                <span className="pill pill--emerald">Normalized</span>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* B2C applyHeaders Preview */}
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">B2C proxy.js applyHeaders() Preview</h3>
            <p className="card-subtitle">
              Verifies <code className="code-chip">text/markdown;charset=utf-8</code> auto-charset injection,{' '}
              <code className="code-chip">X-Robots-Tag: noindex</code> forwarding, and{' '}
              <code className="code-chip">X-SF-CC-*</code> normalization
            </p>
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={includeMdHeaders}
              onChange={(e) => setIncludeMdHeaders(e.target.checked)}
            />
            <span>Simulate Markdown (.md) upstream response headers</span>
          </label>
        </div>

        {includeMdHeaders ? (
          <div className="grid-2">
            <div>
              <p className="field-label" style={{ marginBottom: 8 }}>
                Upstream Superpilot Response Headers
              </p>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Header</th>
                      <th>Value</th>
                      <th>Disposition</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(MD_SAMPLE_HEADERS).map(([k, v]) => {
                      const isCt = k === 'content-type';
                      const isForwarded = Object.keys(sim.patched.forwardedHeaders).some(
                        (fk) => fk.toLowerCase() === k.toLowerCase()
                      );
                      return (
                        <tr key={k}>
                          <td className="mono">{k}</td>
                          <td className="mono">{v}</td>
                          <td>
                            {isCt ? (
                              <span className="pill pill--cyan">setContentType()</span>
                            ) : isForwarded ? (
                              <span className="pill pill--emerald">Forwarded</span>
                            ) : (
                              <span className="pill pill--neutral">Blocked</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <p className="field-label" style={{ marginBottom: 8 }}>
                SFCC Storefront Response Emitted by applyHeaders()
              </p>
              <div className="kv-list card card--subtle" style={{ padding: 14 }}>
                <div className="kv-row">
                  <span className="kv-key mono">Content-Type</span>
                  <span className="kv-val">
                    <span className="pill pill--emerald mono">{sim.patched.contentTypeApplied ?? '—'}</span>
                  </span>
                </div>
                {Object.entries(sim.patched.forwardedHeaders).map(([k, v]) => (
                  <div className="kv-row" key={k}>
                    <span className="kv-key mono">{k}</span>
                    <span className="kv-val mono">{v}</span>
                  </div>
                ))}
              </div>
              <p className="field-hint" style={{ marginTop: 8 }}>
                Note: Live <code className="code-chip">laurastar.co.uk</code> served <code className="code-chip">.md</code>{' '}
                companions as <code className="code-chip">text/html;charset=UTF-8</code> without{' '}
                <code className="code-chip">X-Robots-Tag: noindex</code> (pre-0.0.3 cartridge). Upgrading + patching
                restores proper Markdown delivery.
              </p>
            </div>
          </div>
        ) : (
          <p className="field-hint" style={{ margin: 0 }}>
            Enable the checkbox above (or choose the <strong>Markdown .md Companion Headers</strong> preset) to inspect
            B2C <code className="code-chip">applyHeaders()</code> output.
          </p>
        )}
      </div>
    </div>
  );
}
