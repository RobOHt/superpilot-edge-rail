import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileDiff,
  Hash,
  Search,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { EVAL_CASES, type EvalCaseResult } from '../engine';
import pagesPatchRaw from '@patches/superpilot-pages/0001-fix-ssrf-origin-escape-hydrogen-clone-and-parity.patch?raw';
import sfccPatchRaw from '@patches/plugin_superpilot/0001-fix-sitemap-suffix-multisite-config-and-routing.patch?raw';

interface ParityPatchesTabProps {
  evalRun: {
    total: number;
    passed: number;
    bundleSha256: string;
    results: EvalCaseResult[];
  };
}

const SUITES = [
  { id: 'all', label: 'all' },
  { id: 'proxy-ssrf', label: 'proxy-ssrf' },
  { id: 'runtime-parity', label: 'runtime-parity' },
  { id: 'sfcc-cartridge', label: 'sfcc-cartridge' },
  { id: 'storefront-audit', label: 'storefront-audit' },
  { id: 'proof-reader', label: 'proof-reader' },
  { id: 'aeo-stats', label: 'aeo-stats' },
] as const;

interface PatchSpec {
  id: 'pages' | 'sfcc';
  filename: string;
  target: string;
  summary: string;
  raw: string;
  applyCmd: string;
}

const PATCHES: PatchSpec[] = [
  {
    id: 'pages',
    filename: '0001-fix-ssrf-origin-escape-hydrogen-clone-and-parity.patch',
    target: '@superpilot/pages@0.0.1-alpha.5',
    summary:
      'Locks buildProxyUrl() to trusted origin, validates HTTPS origin without userinfo, moves Hydrogen request.clone() after resolveTarget(), aligns Express 3xx manual redirects + proxyTo query strings + CLI timeout, blocks content-location, and adds assets.pages.superpilot.ai to README CSP.',
    raw: pagesPatchRaw,
    applyCmd: 'git apply --check patches/superpilot-pages/0001-fix-ssrf-origin-escape-hydrogen-clone-and-parity.patch',
  },
  {
    id: 'sfcc',
    filename: '0001-fix-sitemap-suffix-multisite-config-and-routing.patch',
    target: 'superpilotlabs/plugin_superpilot@0.0.3 (71cd8ff)',
    summary:
      'Reads Site.getCurrent() dynamically via getters for multi-site safety, honors superpilotSiteMapSuffix (capital M), enforces path-segment boundaries & dot-traversal rejection, uses exact sitemap pathname matching, normalizes credential trailing slashes, and fixes importSitemap.js log placeholder.',
    raw: sfccPatchRaw,
    applyCmd: 'git apply --check patches/plugin_superpilot/0001-fix-sitemap-suffix-multisite-config-and-routing.patch',
  },
];

const MCP_TOOLS = [
  {
    name: 'superpilot_check_proxy_url',
    area: '@superpilot/pages',
    description:
      'Audit a reverse-proxy path and SUPERPILOT_ORIGIN against @superpilot/pages HEAD vs Patched URL resolution, detecting SSRF origin-escape vectors and x-superpilot-secret exfiltration.',
  },
  {
    name: 'superpilot_audit_headers',
    area: 'Header Parity',
    description:
      'Compare HEAD vs Patched upstream response header blocklists for @superpilot/pages (npm) or plugin_superpilot (sfcc), highlighting leaked headers such as content-location.',
  },
  {
    name: 'superpilot_validate_sfcc_config',
    area: 'plugin_superpilot',
    description:
      'Simulate Salesforce B2C Commerce plugin_superpilot HEAD vs Patched site preferences, sitemap suffix matching, multi-site caching, prefix boundaries, dot-traversal checks, and header forwarding.',
  },
  {
    name: 'superpilot_audit_storefront_delivery',
    area: 'Live Storefront',
    description:
      'Audit a live storefront snapshot for .md companion Content-Type and X-Robots-Tag parity, Cache-Control, sitemap population, dual-host CSP allowlist (.net + .ai), JSON-LD consistency, and heading extraction.',
  },
  {
    name: 'superpilot_lint_jsonld',
    area: 'JSON-LD Linter',
    description:
      'Lint application/ld+json blocks for missing Product/ItemList offers, locale priceCurrency mismatches, and temporal contradictions against canonical URL/title, emitting auto-patched JSON-LD.',
  },
  {
    name: 'superpilot_proofread_draft',
    area: 'MCP Proof Reader',
    description:
      'Run the deterministic MCP Proof Reader preflight gate over spKey draft nodes, copy rules, and catalog SKU truth before publishing, returning blocking errors, warnings, and sp-key markdown preview.',
  },
  {
    name: 'superpilot_score_aeo_readiness',
    area: 'AEO Readiness',
    description:
      'Score multi-engine AEO citation readiness (ChatGPT, Claude, Perplexity, Gemini) across 6 technical delivery signals and list remediation gaps.',
  },
];

const CLAUDE_MCP_CMD = 'claude mcp add superpilot-edge-rail -- node mcp/server.mjs';

function countDiffStats(raw: string): { additions: number; deletions: number; files: number } {
  const lines = raw.split(/\r?\n/);
  let additions = 0;
  let deletions = 0;
  let files = 0;
  for (const line of lines) {
    if (line.startsWith('diff --git ')) files += 1;
    else if (line.startsWith('+') && !line.startsWith('+++')) additions += 1;
    else if (line.startsWith('-') && !line.startsWith('---')) deletions += 1;
  }
  return { additions, deletions, files };
}

function classifyDiffLine(line: string): string {
  if (
    line.startsWith('diff --git ') ||
    line.startsWith('index ') ||
    line.startsWith('--- ') ||
    line.startsWith('+++ ')
  ) {
    return 'diff-line--meta';
  }
  if (line.startsWith('@@')) return 'diff-line--hunk';
  if (line.startsWith('+')) return 'diff-line--add';
  if (line.startsWith('-')) return 'diff-line--del';
  return '';
}

export default function ParityPatchesTab({ evalRun }: ParityPatchesTabProps) {
  const [activeSuite, setActiveSuite] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [copiedBundle, setCopiedBundle] = useState<boolean>(false);
  const [copiedPatchId, setCopiedPatchId] = useState<string | null>(null);
  const [copiedMcpCmd, setCopiedMcpCmd] = useState<boolean>(false);
  const [selectedPatchId, setSelectedPatchId] = useState<'pages' | 'sfcc'>('pages');

  const caseInputById = useMemo(
    () => Object.fromEntries(EVAL_CASES.map((c) => [c.id, c])),
    []
  );

  const suiteCounts = useMemo(() => {
    const counts: Record<string, number> = { all: evalRun.results.length };
    for (const r of evalRun.results) {
      counts[r.suite] = (counts[r.suite] ?? 0) + 1;
    }
    return counts;
  }, [evalRun.results]);

  const filteredResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return evalRun.results.filter((r) => {
      if (activeSuite !== 'all' && r.suite !== activeSuite) return false;
      if (!q) return true;
      return (
        r.id.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.suite.toLowerCase().includes(q) ||
        r.operation.toLowerCase().includes(q) ||
        r.sha256.toLowerCase().includes(q)
      );
    });
  }, [evalRun.results, activeSuite, searchQuery]);

  const activePatch = useMemo(
    () => PATCHES.find((p) => p.id === selectedPatchId) ?? PATCHES[0],
    [selectedPatchId]
  );

  const activePatchStats = useMemo(() => countDiffStats(activePatch.raw), [activePatch.raw]);
  const activePatchLines = useMemo(() => activePatch.raw.replace(/\r\n/g, '\n').split('\n'), [activePatch.raw]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const copyText = async (text: string, onSuccess: () => void) => {
    try {
      await navigator.clipboard.writeText(text);
      onSuccess();
    } catch {
      // Fallback ignored in restricted clipboard contexts
    }
  };

  const downloadPatch = (patch: PatchSpec) => {
    const blob = new Blob([patch.raw], { type: 'text/x-patch;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = patch.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="tab-panel">
      {/* Section 1: 60-Case Live Parity Suite */}
      <div id="parity-cases-section" className="section-header">
        <div>
          <p className="section-kicker">Deterministic Cross-Runtime Verification · Browser / Node.js / Python</p>
          <h2 className="section-title">60-Case SHA-256 Parity, Unified Patches &amp; MCP Tools</h2>
          <p className="section-desc">
            Executes <code className="code-chip">runAllEvalCases()</code> live in your browser with pure-JS canonical
            JSON + SHA-256, embeds both <code className="code-chip">git apply --check</code>-verified upstream patches,
            and documents the 7 read-only <code className="code-chip">mcp/server.mjs</code> tools.
          </p>
        </div>
        <span className="pill pill--emerald tabular" style={{ fontSize: 13, padding: '5px 12px' }}>
          <CheckCircle2 size={14} /> {evalRun.passed} / {evalRun.total} PASSED
        </span>
      </div>

      {/* KPI Strip */}
      <div className="grid-4">
        <div className="kpi-box">
          <div className="kpi-label">Live Browser Suite</div>
          <div className="kpi-value tabular" style={{ color: 'var(--emerald)' }}>
            {evalRun.passed} / {evalRun.total}
          </div>
          <div className="kpi-sub">All assertions verified synchronously</div>
        </div>
        <div className="kpi-box kpi-box--wide">
          <div
            className="kpi-label"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Hash size={12} /> Canonical bundleSha256
            </span>
            <button
              type="button"
              className="btn btn--sm"
              style={{ padding: '2px 8px', fontSize: 11 }}
              onClick={() =>
                copyText(evalRun.bundleSha256, () => {
                  setCopiedBundle(true);
                  setTimeout(() => setCopiedBundle(false), 1800);
                })
              }
            >
              {copiedBundle ? <Check size={11} color="#047857" /> : <Copy size={11} />}
              {copiedBundle ? 'Copied' : 'Copy SHA-256'}
            </button>
          </div>
          <div className="mono" style={{ marginTop: 8, fontSize: 12, wordBreak: 'break-all', fontWeight: 600 }}>
            {evalRun.bundleSha256}
          </div>
          <div className="kpi-sub">Bit-for-bit parity across Browser, Node.js, and Python</div>
        </div>
        <div className="kpi-box">
          <div className="kpi-label">Upstream Patches</div>
          <div className="kpi-value tabular">2 Diffs</div>
          <div className="kpi-sub">Verified with git apply --check</div>
        </div>
      </div>

      {/* Suite Filter Pills + Expandable 60-Case Table */}
      <div className="card">
        <div className="card-header">
          <div className="preset-row">
            {SUITES.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`preset-btn ${activeSuite === s.id ? 'preset-btn--active' : ''}`}
                onClick={() => setActiveSuite(s.id)}
              >
                <span className="mono">{s.label}</span>
                <span className="pill pill--neutral tabular" style={{ padding: '0 6px', fontSize: 10.5 }}>
                  {suiteCounts[s.id] ?? 0}
                </span>
              </button>
            ))}
          </div>

          <div style={{ position: 'relative', minWidth: 220 }}>
            <Search
              size={13}
              style={{
                position: 'absolute',
                left: 9,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--ink-muted)',
              }}
            />
            <input
              type="text"
              className="input"
              style={{ paddingLeft: 28, paddingTop: 6, paddingBottom: 6, fontSize: 12 }}
              placeholder="Filter cases by ID, title, hash..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Filter evaluation cases"
            />
          </div>
        </div>

        <div className="table-wrap" style={{ maxHeight: 440, overflowY: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: 28 }}></th>
                <th>Case</th>
                <th>Suite</th>
                <th>Verification Title</th>
                <th>Status</th>
                <th>SHA-256 (short)</th>
              </tr>
            </thead>
            <tbody>
              {filteredResults.map((row) => {
                const expanded = Boolean(expandedIds[row.id]);
                const spec = caseInputById[row.id];
                return (
                  <CaseTableRows
                    key={row.id}
                    row={row}
                    expanded={expanded}
                    onToggle={() => toggleExpand(row.id)}
                    inputJson={spec ? JSON.stringify(spec.input, null, 2) : '{}'}
                    expectSummary={
                      spec ? `${spec.expectCheck.field} === ${JSON.stringify(spec.expectCheck.equals)}` : ''
                    }
                  />
                );
              })}
              {filteredResults.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', color: 'var(--ink-muted)', padding: 24 }}>
                    No evaluation cases match your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Section 2: Both git apply --check Verified Unified Patches */}
      <div id="patches-section" className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">
              <FileDiff size={16} color="#0b84b5" /> Upstream Unified Patches (git apply --check verified)
            </h3>
            <p className="card-subtitle">
              Imported directly from <code className="code-chip">@patches/</code> via Vite <code className="code-chip">?raw</code> —
              ready to apply cleanly onto upstream repositories
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn--sm"
              onClick={() =>
                copyText(activePatch.raw, () => {
                  setCopiedPatchId(activePatch.id);
                  setTimeout(() => setCopiedPatchId(null), 1800);
                })
              }
            >
              {copiedPatchId === activePatch.id ? <Check size={13} color="#047857" /> : <Copy size={13} />}
              {copiedPatchId === activePatch.id ? 'Copied Patch' : 'Copy patch'}
            </button>
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={() => downloadPatch(activePatch)}
            >
              <Download size={13} /> Download .patch
            </button>
          </div>
        </div>

        {/* Patch Selector Cards */}
        <div className="grid-2" style={{ marginBottom: 14 }}>
          {PATCHES.map((p) => {
            const st = countDiffStats(p.raw);
            const active = p.id === selectedPatchId;
            return (
              <button
                key={p.id}
                type="button"
                className={`selector-card ${active ? 'selector-card--active' : ''}`}
                onClick={() => setSelectedPatchId(p.id)}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="pill pill--emerald" style={{ fontSize: 10.5 }}>
                    <ShieldCheck size={11} /> git apply --check OK
                  </span>
                  <span className="mono tabular" style={{ fontSize: 11.5 }}>
                    <span style={{ color: 'var(--emerald)', fontWeight: 700 }}>+{st.additions}</span>{' '}
                    <span style={{ color: 'var(--crimson)', fontWeight: 700 }}>-{st.deletions}</span>{' '}
                    <span style={{ color: 'var(--ink-muted)' }}>({st.files} files)</span>
                  </span>
                </div>
                <div className="mono" style={{ fontWeight: 700, fontSize: 12.5, marginTop: 8, wordBreak: 'break-all' }}>
                  {p.filename}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--cyan)', fontWeight: 600, marginTop: 3 }}>{p.target}</div>
                <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 6, lineHeight: 1.45 }}>
                  {p.summary}
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Patch Metadata Bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            marginBottom: 10,
            padding: '8px 12px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-well)',
            border: '1px solid var(--border)',
            fontSize: 11.5,
          }}
        >
          <span className="mono" style={{ color: 'var(--ink)' }}>
            $ {activePatch.applyCmd}
          </span>
          <span className="mono tabular" style={{ color: 'var(--ink-secondary)' }}>
            {activePatchStats.files} files · +{activePatchStats.additions} / -{activePatchStats.deletions} lines
          </span>
        </div>

        {/* Syntax-Colored Unified Diff Viewer */}
        <div className="diff-viewer" role="region" aria-label={`Unified diff for ${activePatch.filename}`}>
          {activePatchLines.map((line, i) => (
            <div key={i} className={`diff-line ${classifyDiffLine(line)}`}>
              <span className="diff-ln tabular">{i + 1}</span>
              <span>{line || ' '}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Section 3: 7 Read-Only Stdio MCP Server Tools */}
      <div id="mcp-section" className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">
              <Terminal size={16} color="#0b84b5" /> Local Stdio MCP Server (mcp/server.mjs · 7 Read-Only Tools)
            </h3>
            <p className="card-subtitle">
              Zero-write diagnostic companion server exposing every deterministic verification primitive over MCP stdio
            </p>
          </div>
          <span className="pill pill--cyan">Read-Only · Zero Side Effects</span>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
            padding: '10px 14px',
            borderRadius: 'var(--radius-sm)',
            background: '#141413',
            color: '#faf9f6',
            marginBottom: 16,
          }}
        >
          <div className="mono" style={{ fontSize: 12, wordBreak: 'break-all' }}>
            <span style={{ color: '#27addf' }}>$</span> {CLAUDE_MCP_CMD}
            <span style={{ color: '#9a9890', marginLeft: 14 }}># or: npm run mcp · npm run test:mcp</span>
          </div>
          <button
            type="button"
            className="btn btn--sm"
            style={{ background: '#262624', borderColor: '#3f3f3c', color: '#faf9f6' }}
            onClick={() =>
              copyText(CLAUDE_MCP_CMD, () => {
                setCopiedMcpCmd(true);
                setTimeout(() => setCopiedMcpCmd(false), 1800);
              })
            }
          >
            {copiedMcpCmd ? <Check size={12} color="#34d399" /> : <Copy size={12} />}
            {copiedMcpCmd ? 'Copied CLI' : 'Copy command'}
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Tool Name</th>
                <th>Domain</th>
                <th>Mode</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              {MCP_TOOLS.map((tool, i) => (
                <tr key={tool.name}>
                  <td className="mono tabular" style={{ color: 'var(--ink-muted)' }}>
                    0{i + 1}
                  </td>
                  <td className="mono" style={{ fontWeight: 700, color: 'var(--cyan)' }}>
                    {tool.name}
                  </td>
                  <td>
                    <span className="code-chip">{tool.area}</span>
                  </td>
                  <td>
                    <span className="pill pill--emerald">readOnly</span>
                  </td>
                  <td style={{ color: 'var(--ink-secondary)' }}>{tool.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

interface CaseTableRowsProps {
  row: EvalCaseResult;
  expanded: boolean;
  onToggle: () => void;
  inputJson: string;
  expectSummary: string;
}

function CaseTableRows({ row, expanded, onToggle, inputJson, expectSummary }: CaseTableRowsProps) {
  return (
    <>
      <tr className="clickable-row" onClick={onToggle}>
        <td>{expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</td>
        <td className="mono" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
          {row.id}
        </td>
        <td>
          <span className="code-chip">{row.suite}</span>
        </td>
        <td>{row.title}</td>
        <td>
          <span className={`pill ${row.passed ? 'pill--emerald' : 'pill--crimson'}`}>
            {row.passed ? 'PASS' : 'FAIL'}
          </span>
        </td>
        <td className="mono tabular" style={{ color: 'var(--ink-secondary)', whiteSpace: 'nowrap' }}>
          {row.sha256.slice(0, 12)}
        </td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={6} style={{ background: 'var(--bg-well)', padding: '12px 16px' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
                marginBottom: 10,
                fontSize: 11.5,
              }}
            >
              <div>
                <strong>Assertion:</strong> <code className="code-chip">{expectSummary}</code>
              </div>
              <div className="mono" style={{ color: 'var(--ink-secondary)', wordBreak: 'break-all' }}>
                <strong>SHA-256:</strong> {row.sha256}
              </div>
            </div>
            <div className="grid-2">
              <div>
                <div className="field-label" style={{ marginBottom: 4 }}>
                  Input ({row.operation})
                </div>
                <pre className="code-block" style={{ maxHeight: 210, overflowY: 'auto' }}>
                  {inputJson}
                </pre>
              </div>
              <div>
                <div className="field-label" style={{ marginBottom: 4 }}>
                  Deterministic Output
                </div>
                <pre className="code-block" style={{ maxHeight: 210, overflowY: 'auto' }}>
                  {JSON.stringify(row.output, null, 2)}
                </pre>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
