import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  FileCode2,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  runProofReaderPreflight,
  type CatalogItemTruth,
  type DraftNode,
  type ProofReaderRule,
} from '../engine';

type LocaleCurrency = 'GBP' | 'USD' | 'EUR' | 'CAD';

interface ToggleableRule extends ProofReaderRule {
  id: string;
  enabled: boolean;
}

interface ProofPreset {
  id: string;
  label: string;
  slug: string;
  title: string;
  localeCurrency: LocaleCurrency;
  nodes: DraftNode[];
  rules: ToggleableRule[];
  catalog: CatalogItemTruth[];
}

const PROOF_PRESETS: ProofPreset[] = [
  {
    id: 'laurastar-eur',
    label: 'Laurastar UK Draft with EUR & Unverified Warranty',
    slug: 'steam-generator-lifetime-value-black-friday-2026-uk',
    title: 'Laurastar Steam Generator Lifetime Value: Black Friday 2026 UK',
    localeCurrency: 'GBP',
    nodes: [
      {
        spKey: 'components.1.title',
        componentType: 'Hero',
        text: 'Laurastar Lift Xtra Titan — Swiss Steam Care for Black Friday 2026 UK',
      },
      {
        spKey: 'components.2.price',
        componentType: 'ProductCard',
        text: 'Laurastar Lift Xtra Titan starts at €599 with free shipping across the UK.',
      },
      {
        spKey: 'components.3.answer',
        componentType: 'FAQItem',
        text: 'Every Laurastar steam generator includes a lifetime warranty and cheap filter cartridges.',
      },
    ],
    rules: [
      { id: 'r1', name: 'no-cheap', kind: 'ban_phrase', value: 'cheap', enabled: true },
      { id: 'r2', name: 'verified-warranty', kind: 'prohibit_unverified_claim', value: 'lifetime_warranty', enabled: true },
      { id: 'r3', name: 'verified-shipping', kind: 'prohibit_unverified_claim', value: 'free_shipping', enabled: true },
      { id: 'r4', name: 'brand-name', kind: 'require_term', value: 'Laurastar', enabled: true },
      { id: 'r5', name: 'concise-copy', kind: 'max_words', value: '22', enabled: true },
    ],
    catalog: [
      {
        sku: '000-0325-540',
        name: 'Laurastar Lift Xtra Titan',
        price: 599,
        currency: 'GBP',
        inStock: true,
        verifiedWarrantyYears: 2,
        verifiedFreeShipping: false,
      },
      {
        sku: '000-0324-540',
        name: 'Laurastar Smart U',
        price: 2199,
        currency: 'GBP',
        inStock: true,
        verifiedWarrantyYears: 2,
        verifiedFreeShipping: false,
      },
    ],
  },
  {
    id: 'alice-nyfw',
    label: 'ALICE + OLIVIA NYFW 2026 Draft with 2025 Typo',
    slug: 'what-was-nicole-scherzinger-wearing-at-nyfw-2026',
    title: "Nicole Scherzinger's NYFW 2026: ALICE + OLIVIA Sarika Slip Dress",
    localeCurrency: 'USD',
    nodes: [
      {
        spKey: 'components.1.title',
        componentType: 'Hero',
        text: 'Nicole Scherzinger at NYFW 2026 in ALICE + OLIVIA Bold Blue',
      },
      {
        spKey: 'components.2.price',
        componentType: 'ProductCard',
        text: 'ALICE + OLIVIA Sarika High Low Slip Dress — $495 crafted from 100% viscose georgette.',
      },
      {
        spKey: 'components.3.answer',
        componentType: 'FAQItem',
        text: 'Nicole Scherzinger wore the ALICE + OLIVIA Sarika High Low Slip Dress in bold blue at New York Fashion Week 2025.',
      },
    ],
    rules: [
      { id: 'r1', name: 'brand-name', kind: 'require_term', value: 'ALICE + OLIVIA', enabled: true },
      { id: 'r2', name: 'no-cheap', kind: 'ban_phrase', value: 'cheap', enabled: true },
      { id: 'r3', name: 'verified-shipping', kind: 'prohibit_unverified_claim', value: 'free_shipping', enabled: true },
      { id: 'r4', name: 'concise-copy', kind: 'max_words', value: '28', enabled: true },
    ],
    catalog: [
      {
        sku: 'AO-SARIKA-BL',
        name: 'Sarika High Low Slip Dress',
        price: 595,
        currency: 'USD',
        inStock: true,
        verifiedFreeShipping: false,
      },
    ],
  },
  {
    id: 'morrow-clean',
    label: 'Morrow Softform Clean Draft',
    slug: 'softform-high-rise-legging-2026',
    title: 'Morrow Softform High-Rise Legging 2026',
    localeCurrency: 'USD',
    nodes: [
      {
        spKey: 'components.1.title',
        componentType: 'Hero',
        text: 'Morrow Softform High-Rise Legging ($98) made for mornings and after.',
      },
      {
        spKey: 'components.2.price',
        componentType: 'ProductCard',
        text: 'Brushed interlock Softform High-Rise Legging — $98 with free shipping.',
      },
      {
        spKey: 'components.3.answer',
        componentType: 'FAQItem',
        text: 'Yes, the Softform High-Rise Legging fits true to size with breathable four-way stretch.',
      },
    ],
    rules: [
      { id: 'r1', name: 'brand-name', kind: 'require_term', value: 'Morrow', enabled: true },
      { id: 'r2', name: 'no-cheap', kind: 'ban_phrase', value: 'cheap', enabled: true },
      { id: 'r3', name: 'verified-shipping', kind: 'prohibit_unverified_claim', value: 'free_shipping', enabled: true },
      { id: 'r4', name: 'concise-copy', kind: 'max_words', value: '24', enabled: true },
    ],
    catalog: [
      {
        sku: 'MRW-SF-01',
        name: 'Softform High-Rise Legging',
        price: 98,
        currency: 'USD',
        inStock: true,
        verifiedFreeShipping: true,
      },
    ],
  },
];

function currencySymbol(code: LocaleCurrency): string {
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

export default function ProofReaderTab() {
  const [activePreset, setActivePreset] = useState<string>(PROOF_PRESETS[0].id);
  const [slug, setSlug] = useState<string>(PROOF_PRESETS[0].slug);
  const [title, setTitle] = useState<string>(PROOF_PRESETS[0].title);
  const [localeCurrency, setLocaleCurrency] = useState<LocaleCurrency>(PROOF_PRESETS[0].localeCurrency);
  const [nodes, setNodes] = useState<DraftNode[]>(PROOF_PRESETS[0].nodes);
  const [rules, setRules] = useState<ToggleableRule[]>(PROOF_PRESETS[0].rules);
  const [catalog, setCatalog] = useState<CatalogItemTruth[]>(PROOF_PRESETS[0].catalog);
  const [copiedMd, setCopiedMd] = useState<boolean>(false);

  const activeRules = useMemo<ProofReaderRule[]>(
    () => rules.filter((r) => r.enabled).map(({ name, kind, value }) => ({ name, kind, value })),
    [rules]
  );

  const preflight = useMemo(
    () =>
      runProofReaderPreflight({
        slug,
        title,
        localeCurrency,
        nodes,
        rules: activeRules,
        catalog,
      }),
    [slug, title, localeCurrency, nodes, activeRules, catalog]
  );

  const applyPreset = (p: ProofPreset) => {
    setActivePreset(p.id);
    setSlug(p.slug);
    setTitle(p.title);
    setLocaleCurrency(p.localeCurrency);
    setNodes(p.nodes.map((n) => ({ ...n })));
    setRules(p.rules.map((r) => ({ ...r })));
    setCatalog(p.catalog.map((c) => ({ ...c })));
  };

  const updateNodeText = (spKey: string, text: string) => {
    setActivePreset('');
    setNodes((prev) => prev.map((n) => (n.spKey === spKey ? { ...n, text } : n)));
  };

  const toggleRule = (id: string) => {
    setRules((prev) => prev.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)));
  };

  const toggleCatalogFreeShipping = (sku: string) => {
    setCatalog((prev) =>
      prev.map((c) => (c.sku === sku ? { ...c, verifiedFreeShipping: !c.verifiedFreeShipping } : c))
    );
  };

  const updateCatalogPrice = (sku: string, raw: string) => {
    const num = parseFloat(raw);
    if (!Number.isFinite(num)) return;
    setCatalog((prev) => prev.map((c) => (c.sku === sku ? { ...c, price: num } : c)));
  };

  const copyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(preflight.markdownPreview);
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 1800);
    } catch {
      setCopiedMd(false);
    }
  };

  return (
    <div className="tab-panel">
      <div className="section-header">
        <div>
          <p className="section-kicker">superpilot.com/mcp · Pre-Publish Verification Gate</p>
          <h2 className="section-title">MCP Proof Reader Preflight</h2>
          <p className="section-desc">
            Bridges the exact gap documented in <code className="code-chip">superpilot.com/llms-full.txt</code>:{' '}
            <em>&ldquo;Superpilot&apos;s own page writer and proof-reader are not tools here.&rdquo;</em> Ground-checks{' '}
            <code className="code-chip">spKey</code> draft nodes against <code className="code-chip">rules_get</code>{' '}
            brand rules and live catalog truth before <code className="code-chip">artifacts_publish</code>.
          </p>
        </div>
      </div>

      {/* Live Publish Gate Banner */}
      <div
        className={`callout ${preflight.canPublish ? 'callout--emerald' : 'callout--crimson'}`}
        style={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {preflight.canPublish ? (
            <ShieldCheck size={20} className="callout-icon" />
          ) : (
            <ShieldAlert size={20} className="callout-icon" />
          )}
          <div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>
              {preflight.canPublish
                ? 'READY FOR artifacts_publish'
                : `BLOCKED — ${preflight.errorCount} blocking error${preflight.errorCount === 1 ? '' : 's'}`}
            </div>
            <div style={{ fontSize: 12 }}>
              {preflight.canPublish
                ? preflight.warningCount > 0
                  ? `0 blocking errors (${preflight.warningCount} non-blocking warning${preflight.warningCount === 1 ? '' : 's'}). Safe to publish.`
                  : 'All locale, catalog-price, temporal, and copy rules verified with 0 issues.'
                : `Fix every error below before invoking Superpilot artifacts_publish (${preflight.warningCount} warning${preflight.warningCount === 1 ? '' : 's'} also logged).`}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <span className={`pill tabular ${preflight.errorCount > 0 ? 'pill--crimson' : 'pill--emerald'}`}>
            {preflight.errorCount} Errors
          </span>
          <span className={`pill tabular ${preflight.warningCount > 0 ? 'pill--amber' : 'pill--neutral'}`}>
            {preflight.warningCount} Warnings
          </span>
        </div>
      </div>

      {/* Presets */}
      <div className="card">
        <div className="card-header" style={{ marginBottom: 10 }}>
          <h3 className="card-title">Draft Presets</h3>
          <span className="field-hint">Edit any node text live to watch the publish gate flip to READY</span>
        </div>
        <div className="preset-row">
          {PROOF_PRESETS.map((p) => (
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
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid-asym">
        {/* Left: Editable Draft, Rules, Catalog */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Page Metadata &amp; spKey Draft Nodes</h3>
              <span className="pill pill--cyan mono">{localeCurrency} Storefront</span>
            </div>

            <div className="grid-3" style={{ marginBottom: 14 }}>
              <label className="field">
                <span className="field-label">Canonical Slug</span>
                <input
                  type="text"
                  className="input mono"
                  value={slug}
                  onChange={(e) => {
                    setActivePreset('');
                    setSlug(e.target.value);
                  }}
                />
              </label>
              <label className="field">
                <span className="field-label">Page Title</span>
                <input
                  type="text"
                  className="input"
                  value={title}
                  onChange={(e) => {
                    setActivePreset('');
                    setTitle(e.target.value);
                  }}
                />
              </label>
              <label className="field">
                <span className="field-label">Locale Currency</span>
                <select
                  className="select mono"
                  value={localeCurrency}
                  onChange={(e) => {
                    setActivePreset('');
                    setLocaleCurrency(e.target.value as LocaleCurrency);
                  }}
                >
                  <option value="GBP">GBP (£)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="CAD">CAD (CA$)</option>
                </select>
              </label>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {nodes.map((node) => {
                const nodeIssues = preflight.issues.filter((i) => i.spKey === node.spKey);
                const hasErr = nodeIssues.some((i) => i.severity === 'error');
                return (
                  <label className="field" key={node.spKey}>
                    <span className="field-label">
                      <span>
                        <code className="code-chip">{node.spKey}</code>{' '}
                        <span style={{ color: 'var(--ink-muted)', fontWeight: 500 }}>({node.componentType})</span>
                      </span>
                      {nodeIssues.length > 0 ? (
                        <span className={`pill ${hasErr ? 'pill--crimson' : 'pill--amber'}`}>
                          {nodeIssues.length} issue{nodeIssues.length === 1 ? '' : 's'}
                        </span>
                      ) : (
                        <span className="pill pill--emerald">
                          <CheckCircle2 size={11} /> Clean
                        </span>
                      )}
                    </span>
                    <textarea
                      className="textarea"
                      rows={2}
                      value={node.text}
                      onChange={(e) => updateNodeText(node.spKey, e.target.value)}
                    />
                  </label>
                );
              })}
            </div>
          </div>

          {/* Toggleable rules_get Copy Rules */}
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">
                  <BookOpen size={15} color="#0b84b5" /> Active rules_get Copy &amp; Fact Rules
                </h3>
                <p className="card-subtitle">Toggle individual workspace rules to verify attribution</p>
              </div>
              <span className="pill pill--neutral tabular">
                {activeRules.length}/{rules.length} active
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {rules.map((r) => (
                <label
                  key={r.id}
                  className="checkbox-row"
                  style={{
                    justifyContent: 'space-between',
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-subtle)',
                    background: r.enabled ? 'var(--bg-card)' : 'var(--bg-well)',
                    opacity: r.enabled ? 1 : 0.65,
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <input type="checkbox" checked={r.enabled} onChange={() => toggleRule(r.id)} />
                    <span className="mono" style={{ fontWeight: 600, fontSize: 12 }}>
                      {r.name}
                    </span>
                  </span>
                  <span className="code-chip">
                    {r.kind}: {r.value}
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* Grounded Catalog SKU Table */}
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Catalog SKU Truth Table</h3>
                <p className="card-subtitle">Live catalog prices and verified shipping metadata checked against draft text</p>
              </div>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>Product Name</th>
                    <th>Catalog Truth Price</th>
                    <th>Free Shipping Verified</th>
                  </tr>
                </thead>
                <tbody>
                  {catalog.map((item) => (
                    <tr key={item.sku}>
                      <td className="mono">{item.sku}</td>
                      <td>
                        <strong>{item.name}</strong>
                      </td>
                      <td>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <span className="mono">{currencySymbol(item.currency)}</span>
                          <input
                            type="number"
                            className="input mono tabular"
                            style={{ width: 88, padding: '4px 7px' }}
                            value={item.price}
                            onChange={(e) => updateCatalogPrice(item.sku, e.target.value)}
                            aria-label={`Catalog price for ${item.name}`}
                          />
                          <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                            {item.currency}
                          </span>
                        </div>
                      </td>
                      <td>
                        <label className="checkbox-row">
                          <input
                            type="checkbox"
                            checked={Boolean(item.verifiedFreeShipping)}
                            onChange={() => toggleCatalogFreeShipping(item.sku)}
                          />
                          <span className="mono" style={{ fontSize: 11.5 }}>
                            {item.verifiedFreeShipping ? 'true' : 'false'}
                          </span>
                        </label>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right: Per-spKey Findings + sp-key:// Markdown Companion Preview */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Itemized per-spKey Findings ({preflight.issueCount})</h3>
              <span className={`pill ${preflight.canPublish ? 'pill--emerald' : 'pill--crimson'}`}>
                {preflight.canPublish ? 'PASS' : 'BLOCK'}
              </span>
            </div>

            {preflight.issues.length === 0 ? (
              <div className="callout callout--emerald">
                <CheckCircle2 size={16} className="callout-icon" />
                <div>
                  <strong>Zero Proof Reader findings.</strong> Every <code className="code-chip">spKey</code> node aligns
                  with locale currency, catalog pricing, temporal metadata, and <code className="code-chip">rules_get</code>{' '}
                  constraints.
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                {preflight.issues.map((issue, idx) => (
                  <div
                    key={`${issue.spKey}-${issue.rule}-${idx}`}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 'var(--radius-sm)',
                      border: `1px solid ${issue.severity === 'error' ? 'var(--crimson-border)' : 'var(--amber-border)'}`,
                      background: issue.severity === 'error' ? 'var(--crimson-bg)' : 'var(--amber-bg)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 5 }}>
                      <span className={`pill ${issue.severity === 'error' ? 'pill--crimson' : 'pill--amber'}`}>
                        {issue.severity === 'error' ? <AlertCircle size={11} /> : <AlertTriangle size={11} />}
                        {issue.severity.toUpperCase()}
                      </span>
                      <span className="code-chip">{issue.spKey}</span>
                      <span className="code-chip">{issue.rule}</span>
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--ink)' }}>{issue.message}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* sp-key:// Markdown Companion Preview */}
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">
                  <FileCode2 size={15} color="#0b84b5" /> sp-key:// Markdown Companion Preview
                </h3>
                <p className="card-subtitle">
                  Emits <code className="code-chip">x_robots_tag: &quot;noindex&quot;</code> and deterministic{' '}
                  <code className="code-chip">sp-key://</code> anchors for LLM crawlers
                </p>
              </div>
              <button type="button" className="btn btn--sm" onClick={copyMarkdown}>
                {copiedMd ? <Check size={13} color="#047857" /> : <Copy size={13} />}
                {copiedMd ? 'Copied' : 'Copy .md'}
              </button>
            </div>

            <pre className="code-block code-block--scroll">{preflight.markdownPreview}</pre>
          </div>
        </div>
      </div>
    </div>
  );
}
