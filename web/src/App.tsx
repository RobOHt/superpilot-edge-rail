import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  Activity,
  CheckCircle2,
  ExternalLink,
  FileDiff,
  FileSearch,
  Globe,
  Server,
  ShieldAlert,
  Terminal,
} from 'lucide-react';
import { runAllEvalCases } from './engine';
import EdgeSecurityTab from './components/EdgeSecurityTab';
import SfccCartridgeTab from './components/SfccCartridgeTab';
import StorefrontAuditTab from './components/StorefrontAuditTab';
import ProofReaderTab from './components/ProofReaderTab';
import AeoStatsTab from './components/AeoStatsTab';
import ParityPatchesTab from './components/ParityPatchesTab';

type TabId = 'security' | 'sfcc' | 'storefront' | 'proofreader' | 'aeo' | 'parity';

interface TabDefinition {
  id: TabId;
  label: string;
  badge: string;
  icon: typeof ShieldAlert;
}

const TABS: TabDefinition[] = [
  { id: 'security', label: 'Edge Security X-Ray', badge: '@superpilot/pages', icon: ShieldAlert },
  { id: 'sfcc', label: 'SFCC Cartridge Verifier', badge: 'plugin_superpilot', icon: Server },
  { id: 'storefront', label: 'Live Storefront Audit', badge: '3 Live Captures', icon: Globe },
  { id: 'proofreader', label: 'MCP Proof Reader', badge: 'Publish Gate', icon: FileSearch },
  { id: 'aeo', label: 'AEO & terms_checkStats', badge: '4 Engines', icon: Activity },
  { id: 'parity', label: 'Parity, Patches & MCP', badge: '60/60 + 2 Diffs', icon: FileDiff },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('security');
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Run all 60 deterministic evaluation cases live in-browser via @engine
  const evalRun = useMemo(() => runAllEvalCases(), []);

  const jumpToParitySection = (sectionId?: string) => {
    setActiveTab('parity');
    if (sectionId) {
      requestAnimationFrame(() => {
        setTimeout(() => {
          document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 30);
      });
    }
  };

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (index + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (index - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TABS.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      setActiveTab(TABS[nextIdx].id);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div className="app-shell">
      {/* Sticky Compact Header */}
      <header className="site-header">
        <div className="header-inner">
          <div className="brand-lockup">
            <div className="brand-mark" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                <path
                  d="M4.5 17.5L11.5 5.5L14.5 11.2L19.5 6.8L12.5 18.8L9.5 13.1L4.5 17.5Z"
                  fill="#27addf"
                />
                <circle cx="19.2" cy="17.2" r="1.8" fill="#faf9f6" />
              </svg>
            </div>
            <div className="brand-text">
              <h1 className="brand-title">Superpilot Edge &amp; AEO Preflight Rail</h1>
              <p className="brand-subtitle">
                HEAD-vs-Patched reverse-proxy security, SFCC cartridge verification, live storefront audit, and MCP
                Proof Reader preflight for Superpilot Labs
              </p>
            </div>
          </div>

          <div className="header-pills">
            <button
              type="button"
              className="metric-pill metric-pill--emerald tabular"
              onClick={() => jumpToParitySection('parity-cases-section')}
              title="Run & inspect all 60 deterministic SHA-256 parity cases"
            >
              <CheckCircle2 size={13} />
              {evalRun.passed}/{evalRun.total} Eval Cases
            </button>

            <button
              type="button"
              className="metric-pill metric-pill--cyan"
              onClick={() => jumpToParitySection('patches-section')}
              title="Inspect & download both git-apply verified unified patches"
            >
              <FileDiff size={13} />
              2 git-apply Patches
            </button>

            <button
              type="button"
              className="metric-pill"
              onClick={() => jumpToParitySection('mcp-section')}
              title="View all 7 read-only stdio MCP server tools"
            >
              <Terminal size={13} />
              7 MCP Tools
            </button>

            <a
              className="metric-pill"
              href="https://github.com/RobOHt/superpilot-edge-rail"
              target="_blank"
              rel="noreferrer"
            >
              <span>github.com/RobOHt/superpilot-edge-rail</span>
              <ExternalLink size={12} />
            </a>
          </div>
        </div>
      </header>

      {/* Honest One-Line Scope Note Banner */}
      <div className="scope-banner" role="note" aria-label="Audit scope note">
        <div className="scope-banner-inner">
          <span className="scope-tag">Scope · 2026-12-22</span>
          <span>
            All findings come from live 2026-12-22 audits of <code>@superpilot/pages@0.0.1-alpha.5</code>,{' '}
            <code>superpilotlabs/plugin_superpilot@71cd8ff</code>, <code>laurastar.co.uk</code>,{' '}
            <code>aliceandolivia.com</code>, <code>shopify.superpilot.ai</code>, and <code>superpilot.com/mcp</code>.
            This preflight rail covers the edge-delivery &amp; deterministic verification layer rather than
            Superpilot&apos;s internal LLM page writer or DAM embeddings.
          </span>
        </div>
      </div>

      {/* 6-Tab Accessible Navigation Rail */}
      <nav className="tab-nav-wrap" aria-label="Workbench sections">
        <div className="tab-nav" role="tablist" aria-label="Superpilot Preflight Rail Tabs">
          {TABS.map((tab, idx) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                id={`tab-${tab.id}`}
                role="tab"
                type="button"
                aria-selected={selected}
                aria-controls={`panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                className="tab-btn"
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
                <span className="tab-btn-badge">{tab.badge}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Active Tab Panel */}
      <main className="main-content">
        <section
          id={`panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`tab-${activeTab}`}
        >
          {activeTab === 'security' && <EdgeSecurityTab />}
          {activeTab === 'sfcc' && <SfccCartridgeTab />}
          {activeTab === 'storefront' && <StorefrontAuditTab />}
          {activeTab === 'proofreader' && <ProofReaderTab />}
          {activeTab === 'aeo' && <AeoStatsTab />}
          {activeTab === 'parity' && <ParityPatchesTab evalRun={evalRun} />}
        </section>
      </main>

      {/* Editorial Footer */}
      <footer className="site-footer">
        <div className="site-footer-inner">
          <div>
            <strong>Superpilot Edge &amp; AEO Preflight Rail</strong> · Deterministic Browser / Node / Python Engine
          </div>
          <div className="mono tabular" style={{ fontSize: 11.5 }}>
            Bundle SHA-256: <code className="code-chip">{evalRun.bundleSha256.slice(0, 16)}…</code> · {evalRun.passed}/
            {evalRun.total} passing
          </div>
        </div>
      </footer>
    </div>
  );
}
