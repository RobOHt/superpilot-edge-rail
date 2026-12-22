import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  RotateCcw,
  Sparkles,
  Wrench,
} from 'lucide-react';
import {
  LIVE_STOREFRONT_SNAPSHOTS,
  auditStorefrontSnapshot,
  type StorefrontSnapshotInput,
} from '../engine';

interface FixToggles {
  fixMarkdown: boolean;
  fixCurrencyAndProduct: boolean;
  fixTemporal: boolean;
  fixCsp: boolean;
  fixCache: boolean;
  fixSitemapAndHeadings: boolean;
}

const DEFAULT_FIXES: FixToggles = {
  fixMarkdown: false,
  fixCurrencyAndProduct: false,
  fixTemporal: false,
  fixCsp: false,
  fixCache: false,
  fixSitemapAndHeadings: false,
};

const ALL_FIXES_ON: FixToggles = {
  fixMarkdown: true,
  fixCurrencyAndProduct: true,
  fixTemporal: true,
  fixCsp: true,
  fixCache: true,
  fixSitemapAndHeadings: true,
};

function applySimulatedFixes(base: StorefrontSnapshotInput, fixes: FixToggles): StorefrontSnapshotInput {
  const next: StorefrontSnapshotInput = JSON.parse(JSON.stringify(base)) as StorefrontSnapshotInput;

  if (fixes.fixMarkdown) {
    next.hasAlternateMarkdownLink = true;
    next.mdCompanionStatus = 200;
    next.mdCompanionContentType = 'text/markdown; charset=utf-8';
    next.mdCompanionXRobotsTag = 'noindex';
  }

  if (fixes.fixCsp) {
    next.documentedCspHosts = Array.from(
      new Set([...next.documentedCspHosts, ...next.assetHostsObserved, 'assets.pages.superpilot.ai', 'assets.pages.superpilot.net'])
    ).sort();
  }

  if (fixes.fixCache) {
    next.cacheControl = 'public, max-age=300, stale-while-revalidate=60';
  }

  if (fixes.fixSitemapAndHeadings) {
    if (next.sitemapUrlCount === 0) next.sitemapUrlCount = 12;
    next.headingTextSamples = (next.headingTextSamples ?? []).map((h) =>
      h.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/,([A-Za-z])/g, ', $1')
    );
  }

  if (fixes.fixCurrencyAndProduct) {
    // Rewrite any wrong priceCurrency in JSON-LD blocks
    const rewriteCurrency = (node: unknown) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        node.forEach(rewriteCurrency);
        return;
      }
      const obj = node as Record<string, unknown>;
      if (typeof obj.priceCurrency === 'string') {
        obj.priceCurrency = next.expectedCurrency;
      }
      Object.values(obj).forEach(rewriteCurrency);
    };
    next.jsonLdBlocks.forEach(rewriteCurrency);

    const hasProduct = next.jsonLdBlocks.some(
      (b) => b['@type'] === 'Product' || b['@type'] === 'ItemList'
    );
    if (!hasProduct) {
      if (next.id === 'alice-olivia-nyfw-live') {
        next.jsonLdBlocks.push({
          '@context': 'https://schema.org',
          '@type': 'Product',
          name: 'ALICE + OLIVIA Sarika High Low Slip Dress',
          sku: 'AO-SARIKA-BLUE',
          offers: {
            '@type': 'Offer',
            priceCurrency: 'USD',
            price: 595,
            availability: 'https://schema.org/InStock',
          },
        });
      } else if (next.id === 'morrow-demo-live') {
        next.jsonLdBlocks.push(
          { '@context': 'https://schema.org', '@type': 'Organization', name: 'Morrow', url: 'https://shopify.superpilot.ai/' },
          {
            '@context': 'https://schema.org',
            '@type': 'Product',
            name: 'Softform High-Rise Legging',
            sku: 'MRW-SF-01',
            offers: {
              '@type': 'Offer',
              priceCurrency: 'USD',
              price: 98,
              availability: 'https://schema.org/InStock',
            },
          }
        );
      }
    }
  }

  if (fixes.fixTemporal) {
    next.jsonLdBlocks = next.jsonLdBlocks.map((b) =>
      JSON.parse(
        JSON.stringify(b).replace(/(NYFW|Fashion Week|Black Friday|Collection)\s+2025\b/gi, '$1 2026')
      ) as Record<string, unknown>
    );
  }

  return next;
}

function scoreColorClass(score: number): string {
  if (score >= 90) return 'score-bar-fill--emerald';
  if (score >= 60) return 'score-bar-fill--amber';
  return 'score-bar-fill--crimson';
}

function severityPillClass(severity: string): string {
  if (severity === 'critical' || severity === 'high') return 'pill--crimson';
  if (severity === 'medium') return 'pill--amber';
  return 'pill--neutral';
}

export default function StorefrontAuditTab() {
  const [selectedId, setSelectedId] = useState<string>(LIVE_STOREFRONT_SNAPSHOTS[0].id);
  const [fixes, setFixes] = useState<FixToggles>(DEFAULT_FIXES);
  const [copiedCsp, setCopiedCsp] = useState<boolean>(false);
  const [copiedJsonLd, setCopiedJsonLd] = useState<boolean>(false);

  const baselineAudits = useMemo(
    () =>
      Object.fromEntries(
        LIVE_STOREFRONT_SNAPSHOTS.map((snap) => [snap.id, auditStorefrontSnapshot(snap)])
      ),
    []
  );

  const rawSnapshot = useMemo(
    () => LIVE_STOREFRONT_SNAPSHOTS.find((s) => s.id === selectedId) ?? LIVE_STOREFRONT_SNAPSHOTS[0],
    [selectedId]
  );

  const rawAudit = baselineAudits[rawSnapshot.id];

  const simulatedSnapshot = useMemo(
    () => applySimulatedFixes(rawSnapshot, fixes),
    [rawSnapshot, fixes]
  );

  const liveAudit = useMemo(
    () => auditStorefrontSnapshot(simulatedSnapshot),
    [simulatedSnapshot]
  );

  const cspHeaderString = useMemo(
    () =>
      Object.entries(liveAudit.recommendedCsp)
        .map(([k, v]) => `${k} ${v};`)
        .join('\n'),
    [liveAudit.recommendedCsp]
  );

  const observedJsonStr = useMemo(
    () => JSON.stringify(rawSnapshot.jsonLdBlocks, null, 2),
    [rawSnapshot.jsonLdBlocks]
  );

  const patchedJsonStr = useMemo(
    () => JSON.stringify(rawAudit.patchedJsonLdBlocks, null, 2),
    [rawAudit.patchedJsonLdBlocks]
  );

  const copyText = async (text: string, onDone: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      onDone(true);
      setTimeout(() => onDone(false), 1800);
    } catch {
      onDone(false);
    }
  };

  const toggleFix = (key: keyof FixToggles) => {
    setFixes((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const anyFixEnabled = Object.values(fixes).some(Boolean);

  return (
    <div className="tab-panel">
      <div className="section-header">
        <div>
          <p className="section-kicker">Live 2026-12-22 Storefront Captures · JSON-LD, .md Companion, Dual-Host CSP</p>
          <h2 className="section-title">Live Storefront Delivery &amp; Structured-Data Auditor</h2>
          <p className="section-desc">
            Inspects real captured responses from <code className="code-chip">laurastar.co.uk</code>,{' '}
            <code className="code-chip">aliceandolivia.com</code>, and <code className="code-chip">shopify.superpilot.ai</code>.
            Toggle remediation fixes below to watch findings clear and the Readiness Score climb live to 100/100.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span
            className={`pill tabular ${
              liveAudit.readinessScore === 100
                ? 'pill--emerald'
                : liveAudit.readinessScore >= 60
                  ? 'pill--amber'
                  : 'pill--crimson'
            }`}
            style={{ fontSize: 13, padding: '5px 12px' }}
          >
            Readiness: {liveAudit.readinessScore}/100
          </span>
        </div>
      </div>

      {/* 3 Live Storefront Selector Cards */}
      <div className="grid-3">
        {LIVE_STOREFRONT_SNAPSHOTS.map((snap) => {
          const base = baselineAudits[snap.id];
          const isSelected = snap.id === selectedId;
          const displayScore = isSelected ? liveAudit.readinessScore : base.readinessScore;
          const displayFindings = isSelected ? liveAudit.findings.length : base.findings.length;
          return (
            <button
              key={snap.id}
              type="button"
              className={`selector-card ${isSelected ? 'selector-card--active' : ''}`}
              onClick={() => {
                setSelectedId(snap.id);
                setFixes(DEFAULT_FIXES);
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14.5, color: 'var(--ink)' }}>{snap.brand}</div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 2 }}>
                    {snap.platform} · {snap.observedOn ?? '2026-12-22'}
                  </div>
                </div>
                <span
                  className={`pill tabular ${
                    displayScore === 100
                      ? 'pill--emerald'
                      : displayScore >= 60
                        ? 'pill--amber'
                        : 'pill--crimson'
                  }`}
                >
                  {displayScore}/100
                </span>
              </div>

              <div className="score-bar-track" style={{ marginTop: 12, marginBottom: 8 }}>
                <div
                  className={`score-bar-fill ${scoreColorClass(displayScore)}`}
                  style={{ width: `${displayScore}%` }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                <span>
                  {displayFindings} finding{displayFindings === 1 ? '' : 's'}
                </span>
                <span className="mono">Locale: {snap.expectedCurrency}</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Remediation Simulator Bar */}
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">
              <Wrench size={15} color="#0b84b5" /> Simulate Remediation Fixes ({rawSnapshot.brand})
            </h3>
            <p className="card-subtitle">
              Live baseline: <strong className="tabular">{rawAudit.readinessScore}/100</strong> → Simulated:{' '}
              <strong className="tabular" style={{ color: liveAudit.readinessScore === 100 ? 'var(--emerald)' : 'var(--ink)' }}>
                {liveAudit.readinessScore}/100
              </strong>{' '}
              ·{' '}
              <a href={rawSnapshot.pageUrl} target="_blank" rel="noreferrer" className="mono" style={{ fontSize: 11 }}>
                {rawSnapshot.pageUrl} <ExternalLink size={10} style={{ verticalAlign: 'middle' }} />
              </a>
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={() => setFixes(ALL_FIXES_ON)}
            >
              <Sparkles size={13} /> Apply All Fixes → 100/100
            </button>
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => setFixes(DEFAULT_FIXES)}
              disabled={!anyFixEnabled}
            >
              <RotateCcw size={13} /> Reset to Live
            </button>
          </div>
        </div>

        <div className="grid-3">
          {(
            [
              [
                'fixMarkdown',
                'Upgrade .md Companion Headers',
                'Serve text/markdown; charset=utf-8 + X-Robots-Tag: noindex + rel="alternate"',
              ],
              [
                'fixCurrencyAndProduct',
                'Fix Locale Currency & Product JSON-LD',
                'Bind Offer.priceCurrency to storefront locale (EUR → GBP) & emit Product schema',
              ],
              [
                'fixTemporal',
                'Fix Temporal Year Contradiction',
                'Align FAQPage answer event year with canonical slug (NYFW 2025 → 2026)',
              ],
              [
                'fixCsp',
                'Allowlist Dual-Host Superpilot CSP',
                'Add assets.pages.superpilot.ai alongside assets.pages.superpilot.net',
              ],
              [
                'fixCache',
                'Enable Edge / SFCC Caching',
                'Replace Cache-Control: no-store with public, max-age=300',
              ],
              [
                'fixSitemapAndHeadings',
                'Populate Sitemap & Heading Spacing',
                'Publish landing URLs into sitemap.xml & insert whitespace between heading spans',
              ],
            ] as Array<[keyof FixToggles, string, string]>
          ).map(([key, title, sub]) => {
            const on = fixes[key];
            return (
              <div
                key={key}
                role="switch"
                aria-checked={on}
                tabIndex={0}
                className={`toggle-item ${on ? 'toggle-item--on' : ''}`}
                onClick={() => toggleFix(key)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleFix(key);
                  }
                }}
              >
                <div>
                  <div className="toggle-title">{title}</div>
                  <div className="toggle-sub">{sub}</div>
                </div>
                <div className={`switch-track ${on ? 'switch-track--on' : ''}`}>
                  <div className="switch-thumb" />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Findings & Passed Checks */}
      <div className="grid-asym">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">
              Audit Findings ({liveAudit.findings.length})
            </h3>
            {liveAudit.findings.length === 0 && (
              <span className="pill pill--emerald">
                <CheckCircle2 size={12} /> All Storefront Checks Passing
              </span>
            )}
          </div>

          {liveAudit.findings.length === 0 ? (
            <div className="callout callout--emerald">
              <CheckCircle2 size={16} className="callout-icon" />
              <div>
                <strong>100/100 Readiness Reached!</strong> Every delivery, JSON-LD, CSP, sitemap, and accessibility check
                passes for <strong>{rawSnapshot.brand}</strong>.
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {liveAudit.findings.map((f) => (
                <div
                  key={f.code}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '11px 13px',
                    background: 'var(--bg-canvas)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                    <span className={`pill ${severityPillClass(f.severity)}`}>
                      <AlertTriangle size={11} /> {f.severity.toUpperCase()}
                    </span>
                    <span className="code-chip">{f.code}</span>
                    <span className="pill pill--neutral">{f.category}</span>
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--ink)', marginBottom: 6 }}>{f.message}</div>
                  <div style={{ fontSize: 12, color: 'var(--emerald)' }}>
                    <strong>Fix:</strong> {f.fix}
                  </div>
                </div>
              ))}
            </div>
          )}

          {liveAudit.passedChecks.length > 0 && (
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border-subtle)' }}>
              <div className="field-label" style={{ marginBottom: 8 }}>
                Passed Checks ({liveAudit.passedChecks.length})
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {liveAudit.passedChecks.map((pc) => (
                  <span key={pc} className="pill pill--emerald mono" style={{ fontSize: 11 }}>
                    <CheckCircle2 size={11} /> {pc}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Copyable Dual-Host CSP Block */}
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Recommended Dual-Host CSP</h3>
              <p className="card-subtitle">Covers both .net (documented) and .ai (live CDN assets)</p>
            </div>
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => copyText(cspHeaderString, setCopiedCsp)}
            >
              {copiedCsp ? <Check size={13} color="#047857" /> : <Copy size={13} />}
              {copiedCsp ? 'Copied CSP' : 'Copy CSP'}
            </button>
          </div>

          <pre className="code-block" style={{ marginBottom: 14 }}>
            {cspHeaderString}
          </pre>

          <div className="kv-list">
            <div className="kv-row">
              <span className="kv-key">Observed Asset Hosts</span>
              <span className="kv-val mono">
                {simulatedSnapshot.assetHostsObserved.length > 0
                  ? simulatedSnapshot.assetHostsObserved.join(', ')
                  : 'None observed on product route'}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Markdown Companion</span>
              <span className="kv-val mono">
                HTTP {simulatedSnapshot.mdCompanionStatus} · {simulatedSnapshot.mdCompanionContentType}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">X-Robots-Tag (.md)</span>
              <span className="kv-val mono">
                {simulatedSnapshot.mdCompanionXRobotsTag ?? '(missing — indexation risk)'}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Cache-Control</span>
              <span className="kv-val mono">{simulatedSnapshot.cacheControl ?? '—'}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Sitemap URLs</span>
              <span className="kv-val mono tabular">{simulatedSnapshot.sitemapUrlCount} &lt;loc&gt; entries</span>
            </div>
          </div>
        </div>
      </div>

      {/* Observed Live JSON-LD vs Patched JSON-LD Viewer */}
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Observed Live JSON-LD vs Auto-Patched JSON-LD</h3>
            <p className="card-subtitle">
              Side-by-side comparison computed directly by <code className="code-chip">auditStorefrontSnapshot()</code>
            </p>
          </div>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => copyText(patchedJsonStr, setCopiedJsonLd)}
          >
            {copiedJsonLd ? <Check size={13} color="#047857" /> : <Copy size={13} />}
            {copiedJsonLd ? 'Copied Patched JSON-LD' : 'Copy Patched JSON-LD'}
          </button>
        </div>

        <div className="grid-2">
          <div>
            <div className="field-label" style={{ marginBottom: 6 }}>
              <span>Observed Live Capture ({rawSnapshot.observedOn})</span>
              <span className="pill pill--neutral">{rawSnapshot.jsonLdBlocks.length} blocks</span>
            </div>
            <pre className="code-block code-block--scroll">
              {observedJsonStr.split('\n').map((line, i) => {
                const isBad =
                  (rawSnapshot.expectedCurrency === 'GBP' && line.includes('"priceCurrency": "EUR"')) ||
                  line.includes('Fashion Week 2025');
                return (
                  <span key={i} className={`json-line ${isBad ? 'json-line--bad' : ''}`}>
                    {line}
                  </span>
                );
              })}
            </pre>
          </div>

          <div>
            <div className="field-label" style={{ marginBottom: 6 }}>
              <span>Patched Output (auditResult.patchedJsonLdBlocks)</span>
              <span className="pill pill--emerald">Locale &amp; Temporal Fixed</span>
            </div>
            <pre className="code-block code-block--scroll">
              {patchedJsonStr.split('\n').map((line, i) => {
                const isGood =
                  (rawSnapshot.expectedCurrency === 'GBP' && line.includes('"priceCurrency": "GBP"')) ||
                  line.includes('Fashion Week 2026');
                return (
                  <span key={i} className={`json-line ${isGood ? 'json-line--good' : ''}`}>
                    {line}
                  </span>
                );
              })}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
