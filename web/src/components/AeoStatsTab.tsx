import { useMemo, useState } from 'react';
import { BarChart3, CalendarClock, Info, Plus, RotateCcw } from 'lucide-react';
import {
  computeTermsCheckStats,
  scoreAeoReadiness,
  type AeoReadinessSignals,
  type VisibilityCheckRecord,
} from '../engine';

const SIGNAL_META: Array<{
  key: keyof AeoReadinessSignals;
  title: string;
  weights: string;
}> = [
  {
    key: 'hasMarkdownCompanionNoindex',
    title: 'Markdown companion (.md) with text/markdown + X-Robots-Tag: noindex',
    weights: 'ChatGPT +22 · Claude +25 · Perplexity +24 · Gemini +16',
  },
  {
    key: 'hasLocaleMatchedProductJsonLd',
    title: 'Locale-matched Product / ItemList Offer JSON-LD',
    weights: 'ChatGPT +24 · Claude +18 · Perplexity +20 · Gemini +28',
  },
  {
    key: 'hasFaqJsonLdWithoutContradictions',
    title: 'Fact-verified FAQPage JSON-LD with zero temporal contradictions',
    weights: 'ChatGPT +20 · Claude +22 · Perplexity +22 · Gemini +20',
  },
  {
    key: 'hasPopulatedSitemapInRobots',
    title: 'Populated Superpilot sitemap linked in robots.txt / sitemap_index.xml',
    weights: 'ChatGPT +16 · Claude +15 · Perplexity +16 · Gemini +18',
  },
  {
    key: 'hasFastEdgeCaching',
    title: 'Edge caching enabled (non-no-store Cache-Control / superpilotCacheTime)',
    weights: 'ChatGPT +10 · Claude +12 · Perplexity +10 · Gemini +10',
  },
  {
    key: 'hasDualHostCspAllowlist',
    title: 'CSP allowlists both assets.pages.superpilot.net and assets.pages.superpilot.ai',
    weights: 'ChatGPT +8 · Claude +8 · Perplexity +8 · Gemini +8',
  },
];

const PROFILE_PRESETS: Array<{ id: string; label: string; signals: AeoReadinessSignals }> = [
  {
    id: 'laurastar',
    label: 'Laurastar UK Live',
    signals: {
      hasMarkdownCompanionNoindex: false,
      hasLocaleMatchedProductJsonLd: false,
      hasFaqJsonLdWithoutContradictions: true,
      hasPopulatedSitemapInRobots: true,
      hasFastEdgeCaching: false,
      hasDualHostCspAllowlist: false,
    },
  },
  {
    id: 'alice',
    label: 'ALICE + OLIVIA Live',
    signals: {
      hasMarkdownCompanionNoindex: true,
      hasLocaleMatchedProductJsonLd: false,
      hasFaqJsonLdWithoutContradictions: false,
      hasPopulatedSitemapInRobots: true,
      hasFastEdgeCaching: true,
      hasDualHostCspAllowlist: false,
    },
  },
  {
    id: 'morrow',
    label: 'Morrow Demo Live',
    signals: {
      hasMarkdownCompanionNoindex: false,
      hasLocaleMatchedProductJsonLd: false,
      hasFaqJsonLdWithoutContradictions: false,
      hasPopulatedSitemapInRobots: false,
      hasFastEdgeCaching: false,
      hasDualHostCspAllowlist: false,
    },
  },
  {
    id: 'remediated',
    label: 'Fully Remediated',
    signals: {
      hasMarkdownCompanionNoindex: true,
      hasLocaleMatchedProductJsonLd: true,
      hasFaqJsonLdWithoutContradictions: true,
      hasPopulatedSitemapInRobots: true,
      hasFastEdgeCaching: true,
      hasDualHostCspAllowlist: true,
    },
  },
];

const INITIAL_CHECKS: VisibilityCheckRecord[] = [
  // Week 1: 2026-11-23 (pre-remediation baseline)
  { weekStart: '2026-11-23', engine: 'ChatGPT', mentioned: true, cited: false, retrieved: true },
  { weekStart: '2026-11-23', engine: 'ChatGPT', mentioned: false, cited: false, retrieved: true },
  { weekStart: '2026-11-23', engine: 'Claude', mentioned: false, cited: false, retrieved: true },
  { weekStart: '2026-11-23', engine: 'Perplexity', mentioned: true, cited: true, retrieved: true },
  { weekStart: '2026-11-23', engine: 'Gemini', mentioned: true, cited: false, retrieved: true },
  // Week 2: 2026-11-30 (sitemap + edge cache shipped)
  { weekStart: '2026-11-30', engine: 'ChatGPT', mentioned: true, cited: true, retrieved: true },
  { weekStart: '2026-11-30', engine: 'ChatGPT', mentioned: true, cited: false, retrieved: true },
  { weekStart: '2026-11-30', engine: 'Claude', mentioned: true, cited: false, retrieved: true },
  { weekStart: '2026-11-30', engine: 'Perplexity', mentioned: true, cited: true, retrieved: true },
  { weekStart: '2026-11-30', engine: 'Gemini', mentioned: true, cited: false, retrieved: true },
  // Week 3: 2026-12-07 (.md companion + GBP JSON-LD fixed)
  { weekStart: '2026-12-07', engine: 'ChatGPT', mentioned: true, cited: true, retrieved: true },
  { weekStart: '2026-12-07', engine: 'ChatGPT', mentioned: true, cited: true, retrieved: true },
  { weekStart: '2026-12-07', engine: 'Claude', mentioned: true, cited: true, retrieved: true },
  { weekStart: '2026-12-07', engine: 'Perplexity', mentioned: true, cited: true, retrieved: true },
  { weekStart: '2026-12-07', engine: 'Gemini', mentioned: true, cited: false, retrieved: true },
  // Week 4: 2026-12-14 (Proof Reader preflight + dual-host CSP active)
  { weekStart: '2026-12-14', engine: 'ChatGPT', mentioned: true, cited: true, retrieved: true },
  { weekStart: '2026-12-14', engine: 'ChatGPT', mentioned: true, cited: true, retrieved: true },
  { weekStart: '2026-12-14', engine: 'Claude', mentioned: true, cited: true, retrieved: true },
  { weekStart: '2026-12-14', engine: 'Perplexity', mentioned: true, cited: true, retrieved: true },
  { weekStart: '2026-12-14', engine: 'Gemini', mentioned: true, cited: true, retrieved: true },
  // In-progress week: 2026-12-21 (MUST be excluded per Superpilot terms_checkStats spec!)
  { weekStart: '2026-12-21', engine: 'ChatGPT', mentioned: false, cited: false, retrieved: false },
  { weekStart: '2026-12-21', engine: 'Claude', mentioned: false, cited: false, retrieved: false },
  { weekStart: '2026-12-21', engine: 'Gemini', mentioned: true, cited: false, retrieved: true },
];

const ENGINES: Array<'ChatGPT' | 'Claude' | 'Perplexity' | 'Gemini'> = [
  'ChatGPT',
  'Claude',
  'Perplexity',
  'Gemini',
];

export default function AeoStatsTab() {
  const [activeProfile, setActiveProfile] = useState<string>('laurastar');
  const [signals, setSignals] = useState<AeoReadinessSignals>(PROFILE_PRESETS[0].signals);

  const [currentWeekStart, setCurrentWeekStart] = useState<string>('2026-12-21');
  const [checks, setChecks] = useState<VisibilityCheckRecord[]>(INITIAL_CHECKS);

  const readiness = useMemo(() => scoreAeoReadiness(signals), [signals]);
  const stats = useMemo(
    () => computeTermsCheckStats({ currentWeekStart, checks }),
    [currentWeekStart, checks]
  );

  const toggleSignal = (key: keyof AeoReadinessSignals) => {
    setActiveProfile('');
    setSignals((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const applyProfile = (p: (typeof PROFILE_PRESETS)[number]) => {
    setActiveProfile(p.id);
    setSignals({ ...p.signals });
  };

  const addInProgressCheck = () => {
    setChecks((prev) => [
      ...prev,
      { weekStart: currentWeekStart, engine: 'Perplexity', mentioned: true, cited: true, retrieved: true },
    ]);
  };

  const addCompletedCitation = () => {
    setChecks((prev) => [
      ...prev,
      { weekStart: '2026-12-14', engine: 'Gemini', mentioned: true, cited: true, retrieved: true },
    ]);
  };

  // SVG Weekly Trend Chart coordinates
  const chartW = 540;
  const chartH = 210;
  const padL = 42;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const series = stats.weeklySeries;
  const xFor = (idx: number) =>
    series.length <= 1 ? padL + innerW / 2 : padL + (idx / (series.length - 1)) * innerW;
  const yFor = (pct: number) => padT + innerH - (Math.max(0, Math.min(100, pct)) / 100) * innerH;

  const citationPolyline = series.map((pt, i) => `${xFor(i).toFixed(1)},${yFor(pt.citationRatePct).toFixed(1)}`).join(' ');
  const mentionPolyline = series.map((pt, i) => `${xFor(i).toFixed(1)},${yFor(pt.mentionRatePct).toFixed(1)}`).join(' ');

  return (
    <div className="tab-panel">
      <div className="section-header">
        <div>
          <p className="section-kicker">Answer Engine Optimization · Deterministic Rubric + MCP Weekly Rollup</p>
          <h2 className="section-title">AEO Readiness &amp; terms_checkStats Lab</h2>
          <p className="section-desc">
            Score storefront technical crawlability per AI engine and inspect <code className="code-chip">terms_checkStats</code>{' '}
            weekly rollups with strict in-progress week exclusion.
          </p>
        </div>
        <span className="pill pill--cyan tabular" style={{ fontSize: 13, padding: '5px 12px' }}>
          Overall Technical Readiness: {readiness.overallScore.toFixed(1)} / 100
        </span>
      </div>

      {/* Honest Rubric Scope Label */}
      <div className="callout callout--cyan">
        <Info size={16} className="callout-icon" />
        <div>
          <strong>Deterministic Technical Readiness Rubric</strong> — modeled alongside Superpilot&apos;s Jan/Mar 2026
          84-brand AEO study. Scores measure verifiable edge-delivery &amp; structured-data signals (Markdown companion,
          locale JSON-LD, FAQ consistency, sitemap, caching, dual-host CSP) rather than synthetic citation guarantees.
        </div>
      </div>

      {/* Top: 6 Technical Switches + 4 Engine Progress Bars */}
      <div className="grid-asym">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">6 Technical Readiness Signals</h3>
            <div className="preset-row">
              {PROFILE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`preset-btn ${activeProfile === p.id ? 'preset-btn--active' : ''}`}
                  style={{ padding: '4px 9px', fontSize: 11.5 }}
                  onClick={() => applyProfile(p)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="toggle-list">
            {SIGNAL_META.map((s) => {
              const on = signals[s.key];
              return (
                <div
                  key={s.key}
                  role="switch"
                  aria-checked={on}
                  tabIndex={0}
                  className={`toggle-item ${on ? 'toggle-item--on' : ''}`}
                  onClick={() => toggleSignal(s.key)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleSignal(s.key);
                    }
                  }}
                >
                  <div>
                    <div className="toggle-title">{s.title}</div>
                    <div className="toggle-sub mono" style={{ fontSize: 10.8 }}>
                      {s.weights}
                    </div>
                  </div>
                  <div className={`switch-track ${on ? 'switch-track--on' : ''}`}>
                    <div className="switch-thumb" />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 16 }}>
          <div>
            <div className="card-header">
              <div>
                <h3 className="card-title">
                  <BarChart3 size={15} color="#0b84b5" /> Per-Engine Technical Readiness
                </h3>
                <p className="card-subtitle">Computed live by scoreAeoReadiness()</p>
              </div>
              <div className="tabular" style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.02em' }}>
                {readiness.overallScore.toFixed(1)}
                <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--ink-muted)' }}>/100</span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {ENGINES.map((engine) => {
                const score = readiness.engineScores[engine];
                const fillCls =
                  score >= 85
                    ? 'score-bar-fill--emerald'
                    : score >= 50
                      ? 'score-bar-fill--cyan'
                      : score >= 25
                        ? 'score-bar-fill--amber'
                        : 'score-bar-fill--crimson';
                return (
                  <div key={engine}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        marginBottom: 5,
                        fontSize: 13,
                        fontWeight: 600,
                      }}
                    >
                      <span>{engine}</span>
                      <span className="mono tabular">{score} / 100</span>
                    </div>
                    <div className="score-bar-track" style={{ height: 10 }}>
                      <div className={`score-bar-fill ${fillCls}`} style={{ width: `${score}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div
            style={{
              borderTop: '1px solid var(--border-subtle)',
              paddingTop: 12,
            }}
          >
            <div className="field-label" style={{ marginBottom: 6 }}>
              Missing Signals ({readiness.missingSignals.length})
            </div>
            {readiness.missingSignals.length === 0 ? (
              <span className="pill pill--emerald">All 6 technical AEO signals active</span>
            ) : (
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: 'var(--ink-secondary)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                {readiness.missingSignals.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* Bottom: Interactive terms_checkStats Weekly Rollup */}
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">
              <CalendarClock size={15} color="#0b84b5" /> terms_checkStats Weekly Rollup (computeTermsCheckStats)
            </h3>
            <p className="card-subtitle">
              Replicates Superpilot MCP&apos;s weekly visibility rollup across ChatGPT, Claude, Perplexity, and Gemini
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <span style={{ color: 'var(--ink-secondary)', fontWeight: 600 }}>currentWeekStart:</span>
              <select
                className="select mono"
                style={{ width: 132, padding: '4px 8px' }}
                value={currentWeekStart}
                onChange={(e) => setCurrentWeekStart(e.target.value)}
              >
                <option value="2026-12-21">2026-12-21</option>
                <option value="2026-12-14">2026-12-14</option>
                <option value="2026-12-28">2026-12-28</option>
              </select>
            </label>
            <button type="button" className="btn btn--sm" onClick={addInProgressCheck}>
              <Plus size={12} /> Log In-Progress Check
            </button>
            <button type="button" className="btn btn--sm" onClick={addCompletedCitation}>
              <Plus size={12} /> Log 2026-12-14 Citation
            </button>
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => {
                setCurrentWeekStart('2026-12-21');
                setChecks(INITIAL_CHECKS);
              }}
            >
              <RotateCcw size={12} /> Reset
            </button>
          </div>
        </div>

        {/* Highlighted In-Progress Week Exclusion Callout */}
        <div className="callout callout--amber" style={{ marginBottom: 16 }}>
          <CalendarClock size={16} className="callout-icon" />
          <div>
            <strong>In-Progress Week Excluded per Superpilot MCP Spec:</strong>{' '}
            <span className="pill pill--amber tabular" style={{ margin: '0 4px' }}>
              {stats.excludedInProgressChecks} check{stats.excludedInProgressChecks === 1 ? '' : 's'} excluded
            </span>{' '}
            from <code className="code-chip">&gt;= {currentWeekStart}</code> (&ldquo;leaving out the week in
            progress&rdquo;). Completed window aggregates{' '}
            <strong className="tabular">{stats.completedChecks}</strong> checks across{' '}
            <strong className="tabular">{stats.weeklySeries.length}</strong> closed Monday weeks. Try clicking{' '}
            <em>Log In-Progress Check</em> above — the excluded counter increments while completed charts stay
            deterministic.
          </div>
        </div>

        <div className="grid-2">
          {/* Per-Engine Rollup Table */}
          <div>
            <div className="field-label" style={{ marginBottom: 8 }}>
              Per-Engine Completed Window Rates (byEngine)
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Engine</th>
                    <th>Checks</th>
                    <th>Retrieval</th>
                    <th>Mention</th>
                    <th>Citation</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.byEngine.map((row) => (
                    <tr key={row.engine}>
                      <td>
                        <strong>{row.engine}</strong>
                      </td>
                      <td className="mono tabular">{row.totalChecks}</td>
                      <td className="mono tabular">{row.retrievalRatePct.toFixed(1)}%</td>
                      <td className="mono tabular">{row.mentionRatePct.toFixed(1)}%</td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <div className="score-bar-track" style={{ width: 64, height: 6 }}>
                            <div
                              className="score-bar-fill score-bar-fill--cyan"
                              style={{ width: `${row.citationRatePct}%` }}
                            />
                          </div>
                          <span className="mono tabular" style={{ fontWeight: 600 }}>
                            {row.citationRatePct.toFixed(1)}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Crisp SVG Weekly Trend Chart */}
          <div>
            <div
              className="field-label"
              style={{ marginBottom: 8, display: 'flex', justifyContent: 'space-between' }}
            >
              <span>Weekly Mention vs Citation Trend (weeklySeries)</span>
              <span style={{ display: 'inline-flex', gap: 12, fontSize: 11, fontWeight: 600 }}>
                <span style={{ color: '#0b84b5' }}>● Citation %</span>
                <span style={{ color: '#5a5955' }}>--- Mention %</span>
              </span>
            </div>

            <div
              style={{
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-md)',
                background: '#fcfbf9',
                padding: '10px 8px 4px',
              }}
            >
              {series.length === 0 ? (
                <div style={{ padding: 48, textAlign: 'center', color: 'var(--ink-muted)', fontSize: 12.5 }}>
                  No completed weeks prior to {currentWeekStart}.
                </div>
              ) : (
                <svg
                  viewBox={`0 0 ${chartW} ${chartH}`}
                  style={{ width: '100%', height: 'auto', display: 'block' }}
                  role="img"
                  aria-label="Weekly mention rate and citation rate chart across completed Monday weeks"
                >
                  {[0, 25, 50, 75, 100].map((tick) => {
                    const y = yFor(tick);
                    return (
                      <g key={tick}>
                        <line
                          x1={padL}
                          x2={chartW - padR}
                          y1={y}
                          y2={y}
                          stroke={tick === 0 ? '#cfc9bc' : '#ece9e0'}
                          strokeWidth="1"
                        />
                        <text
                          x={padL - 8}
                          y={y + 4}
                          textAnchor="end"
                          fontSize="10"
                          fill="#7a7871"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {tick}%
                        </text>
                      </g>
                    );
                  })}

                  {/* Mention Rate line (slate dashed) */}
                  {series.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#5a5955"
                      strokeWidth="2"
                      strokeDasharray="5 4"
                      points={mentionPolyline}
                    />
                  )}

                  {/* Citation Rate line (Superpilot cyan solid) */}
                  {series.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#0b84b5"
                      strokeWidth="2.5"
                      points={citationPolyline}
                    />
                  )}

                  {/* Points & X-axis labels */}
                  {series.map((pt, i) => {
                    const cx = xFor(i);
                    const cyCite = yFor(pt.citationRatePct);
                    const cyMention = yFor(pt.mentionRatePct);
                    return (
                      <g key={pt.weekStart}>
                        <circle cx={cx} cy={cyMention} r="3.5" fill="#ffffff" stroke="#5a5955" strokeWidth="2">
                          <title>{`${pt.weekStart} · Mention Rate: ${pt.mentionRatePct}% (${pt.totalChecks} checks)`}</title>
                        </circle>
                        <circle cx={cx} cy={cyCite} r="4.5" fill="#0b84b5" stroke="#ffffff" strokeWidth="1.5">
                          <title>{`${pt.weekStart} · Citation Rate: ${pt.citationRatePct}% (${pt.totalChecks} checks)`}</title>
                        </circle>
                        <text
                          x={cx}
                          y={cyCite - 9}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight="600"
                          fill="#0b84b5"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {pt.citationRatePct}%
                        </text>
                        <text
                          x={cx}
                          y={chartH - 10}
                          textAnchor="middle"
                          fontSize="10"
                          fill="#5a5955"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {pt.weekStart}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
