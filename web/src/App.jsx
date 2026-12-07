import React, { useEffect, useRef, useState } from 'react';
import initWasm, { RelateDb } from '@relate/relate-wasm';
import {
  ShieldAlert,
  Zap,
  RotateCcw,
  Upload,
  Download,
  Scissors,
  GitBranch,
  Sparkles,
  Terminal
} from 'lucide-react';
import { WasmRelateAdapter } from '@core/adapter-wasm.js';
import { ChokePointEngine } from '@core/analyzer.js';
import { SCENARIOS, SCENARIO_LIST } from '@core/scenarios.js';
import { exportTopologyToCypher } from '@core/parsers.js';
import GraphCanvas from './components/GraphCanvas.jsx';
import ChokepointPanel from './components/ChokepointPanel.jsx';
import PoisoningPanel from './components/PoisoningPanel.jsx';
import CypherDrawer from './components/CypherDrawer.jsx';
import ImportModal from './components/ImportModal.jsx';

export default function App() {
  const engineRef = useRef(null);
  const [bootState, setBootState] = useState({ ready: false, error: null });
  const [activeScenarioId, setActiveScenarioId] = useState('startup-mcp');
  const [audit, setAudit] = useState(null);
  const [activeTab, setActiveTab] = useState('chokepoints');
  const [selectedChain, setSelectedChain] = useState(null);
  const [hoveredCut, setHoveredCut] = useState(null);
  const [selectedNode, setSelectedNode] = useState(null);
  const [showImport, setShowImport] = useState(false);
  const [chainFilter, setChainFilter] = useState('all');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const adapter = await WasmRelateAdapter.create(initWasm, RelateDb);
        if (cancelled) return;
        const engine = new ChokePointEngine(adapter);
        engineRef.current = engine;
        const params = new URLSearchParams(window.location.search);
        const scenParam = params.get('scenario');
        const scenId = scenParam && SCENARIOS[scenParam] ? scenParam : 'startup-mcp';
        setActiveScenarioId(scenId);
        let initialAudit = engine.loadTopology(SCENARIOS[scenId]);
        if (params.get('autosolve') === '1') {
          initialAudit = engine.solveMinimumCut().finalAudit;
        }
        const tabParam = params.get('tab');
        if (['chokepoints', 'chains', 'poisoning', 'cypher'].includes(tabParam)) {
          setActiveTab(tabParam);
        }
        setAudit(initialAudit);
        setBootState({ ready: true, error: null });
      } catch (err) {
        if (!cancelled) {
          setBootState({ ready: false, error: err?.message || String(err) });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLoadScenario = (scenId) => {
    const engine = engineRef.current;
    if (!engine) return;
    setActiveScenarioId(scenId);
    setSelectedChain(null);
    setSelectedNode(null);
    setHoveredCut(null);
    setAudit(engine.loadTopology(SCENARIOS[scenId]));
  };

  const handleImportTopology = (topo) => {
    const engine = engineRef.current;
    if (!engine) return;
    setActiveScenarioId(topo.id);
    setSelectedChain(null);
    setSelectedNode(null);
    setHoveredCut(null);
    setAudit(engine.loadTopology(topo));
    setActiveTab('chokepoints');
  };

  const handleApplyCut = (cut) => {
    const engine = engineRef.current;
    if (!engine) return;
    setSelectedChain(null);
    setSelectedNode(null);
    setHoveredCut(null);
    setAudit(engine.applyCut(cut));
  };

  const handleRevertCut = (cutId) => {
    const engine = engineRef.current;
    if (!engine) return;
    setSelectedChain(null);
    setAudit(engine.revertCut(cutId));
  };

  const handleResetCuts = () => {
    const engine = engineRef.current;
    if (!engine) return;
    setSelectedChain(null);
    setSelectedNode(null);
    setAudit(engine.resetCuts());
  };

  const handleAutoSolve = () => {
    const engine = engineRef.current;
    if (!engine) return;
    setSelectedChain(null);
    setSelectedNode(null);
    const { finalAudit } = engine.solveMinimumCut();
    setAudit(finalAudit);
  };

  const handleExportCypher = () => {
    const engine = engineRef.current;
    if (!engine?.currentTopology) return;
    const text = exportTopologyToCypher(engine.currentTopology);
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${engine.currentTopology.id || 'chokepoint'}.cypher`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!bootState.ready) {
    return (
      <div className="boot-screen">
        {bootState.error ? (
          <div style={{ color: '#fda4af', fontFamily: 'var(--mono)', maxWidth: 520, textAlign: 'center' }}>
            Failed to initialize @relate/relate-wasm: {bootState.error}
          </div>
        ) : (
          <>
            <div className="spinner" />
            <div style={{ fontWeight: 700, fontSize: 15 }}>Booting Relate by Neo4j v1.5.0 WebAssembly Engine…</div>
            <div style={{ fontSize: 12, color: '#94a3b8' }}>
              Building Vector &amp; Fulltext Indexes + Lethal Trifecta Graph in-browser
            </div>
          </>
        )}
      </div>
    );
  }

  const s = audit.summary;
  const filteredChains = (audit.chains || []).filter((c) => {
    if (chainFilter === 'multihop') return c.delegationHops > 0;
    if (chainFilter === 'critical') return c.secretSensitivity === 'critical';
    return true;
  });

  return (
    <div className="app-shell">
      {/* Top Mission Control Bar */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Scissors size={18} color="#ffffff" />
          </div>
          <div>
            <div className="brand-title">
              ChokePoint
              <span className="wasm-badge">
                <span className="wasm-dot" />
                Relate WASM v1.5.0
              </span>
            </div>
            <div className="brand-sub">AI Agent &amp; MCP Lethal Trifecta Kill-Chain Auditor</div>
          </div>
        </div>

        <div className="scenario-bar">
          {SCENARIO_LIST.map((sc) => (
            <button
              key={sc.id}
              className={`scenario-pill ${activeScenarioId === sc.id ? 'active' : ''}`}
              onClick={() => handleLoadScenario(sc.id)}
            >
              {sc.shortName}
            </button>
          ))}
        </div>

        <div className="topbar-actions">
          <button className="btn" onClick={() => setShowImport(true)}>
            <Upload size={13} /> Import mcp.json / YAML
          </button>
          <button className="btn btn-primary" onClick={handleAutoSolve} disabled={s.activeKillChains === 0}>
            <Zap size={13} /> Auto-Solve
          </button>
          {s.appliedCutCount > 0 && (
            <button className="btn" onClick={handleResetCuts}>
              <RotateCcw size={13} /> Reset
            </button>
          )}
          <button className="btn" onClick={handleExportCypher} title="Export standalone Cypher 25 script for Relate CLI">
            <Download size={13} /> .cypher
          </button>
        </div>
      </header>

      {/* Executive KPI Strip */}
      <section className="kpi-strip">
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Composite Risk Score</div>
            <div className="kpi-value-row">
              <span
                className="kpi-value"
                style={{
                  color:
                    s.riskTier === 'SAFE'
                      ? '#34d399'
                      : s.riskTier === 'CRITICAL'
                        ? '#f43f5e'
                        : '#f59e0b'
                }}
              >
                {s.riskScore}
              </span>
              <span className="kpi-sub">/ 100</span>
            </div>
          </div>
          <span className={`tier-badge tier-${s.riskTier}`}>{s.riskTier}</span>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">Active Lethal Trifecta Chains</div>
            <div className="kpi-value-row">
              <span className="kpi-value" style={{ color: s.activeKillChains === 0 ? '#34d399' : '#fda4af' }}>
                {s.activeKillChains}
              </span>
              <span className="kpi-sub">{s.multiHopKillChains} multi-hop cross-agent</span>
            </div>
          </div>
          <GitBranch size={18} color={s.activeKillChains === 0 ? '#34d399' : '#f43f5e'} />
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">Vector Tool-Poisoning Alerts</div>
            <div className="kpi-value-row">
              <span className="kpi-value" style={{ color: s.trojanAlerts > 0 ? '#f43f5e' : '#34d399' }}>
                {s.trojanAlerts}
              </span>
              <span className="kpi-sub">
                {s.trojanAlerts > 0 ? 'Trojan tool(s) caught by VECTOR INDEX' : 'No disguised Trojans active'}
              </span>
            </div>
          </div>
          <ShieldAlert size={18} color={s.trojanAlerts > 0 ? '#f43f5e' : '#34d399'} />
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">Relate Cypher 25 Latency</div>
            <div className="kpi-value-row">
              <span className="kpi-value" style={{ color: '#38bdf8' }}>
                {s.queryElapsedMs > 0 ? s.queryElapsedMs : '<0.1'}
              </span>
              <span className="kpi-sub">ms · {s.secretsExposed} secrets exposed</span>
            </div>
          </div>
          <span className="mono-chip">parse {s.parseMs > 0 ? `${s.parseMs}ms` : '<0.1ms'}</span>
        </div>
      </section>

      {/* Main Split Workspace */}
      <main className="workspace">
        <GraphCanvas
          audit={audit}
          selectedChain={selectedChain}
          hoveredCut={hoveredCut}
          selectedNode={selectedNode}
          onSelectNode={setSelectedNode}
          onApplyQuickCut={handleApplyCut}
          onClearChain={() => setSelectedChain(null)}
        />

        <aside className="side-pane">
          <nav className="side-tabs">
            <button
              className={`side-tab ${activeTab === 'chokepoints' ? 'active' : ''}`}
              onClick={() => setActiveTab('chokepoints')}
            >
              <Scissors size={13} />
              Cuts
              <span className="tab-count">{audit.chokepoints.length}</span>
            </button>
            <button
              className={`side-tab ${activeTab === 'chains' ? 'active' : ''}`}
              onClick={() => setActiveTab('chains')}
            >
              <GitBranch size={13} />
              Chains
              <span className={`tab-count ${s.activeKillChains > 0 ? 'alert' : ''}`}>{s.activeKillChains}</span>
            </button>
            <button
              className={`side-tab ${activeTab === 'poisoning' ? 'active' : ''}`}
              onClick={() => setActiveTab('poisoning')}
            >
              <Sparkles size={13} />
              Vector
              <span className={`tab-count ${s.trojanAlerts > 0 ? 'alert' : ''}`}>{s.totalPoisoningAlerts}</span>
            </button>
            <button
              className={`side-tab ${activeTab === 'cypher' ? 'active' : ''}`}
              onClick={() => setActiveTab('cypher')}
            >
              <Terminal size={13} />
              Cypher
            </button>
          </nav>

          <div className="side-body">
            {activeTab === 'chokepoints' && (
              <ChokepointPanel
                audit={audit}
                onApplyCut={handleApplyCut}
                onRevertCut={handleRevertCut}
                onHoverCut={setHoveredCut}
                onAutoSolve={handleAutoSolve}
                onResetCuts={handleResetCuts}
              />
            )}

            {activeTab === 'chains' && (
              <>
                <div style={{ display: 'flex', gap: 6 }}>
                  {['all', 'multihop', 'critical'].map((f) => (
                    <button
                      key={f}
                      className={`btn btn-sm ${chainFilter === f ? 'btn-primary' : ''}`}
                      onClick={() => setChainFilter(f)}
                    >
                      {f === 'all' ? `All (${audit.chains.length})` : f === 'multihop' ? `Multi-Hop (${s.multiHopKillChains})` : 'Critical Secrets'}
                    </button>
                  ))}
                </div>
                {filteredChains.length === 0 ? (
                  <div className="card safe-banner">
                    <div className="card-title" style={{ color: '#6ee7b7' }}>No matching active kill-chains!</div>
                  </div>
                ) : (
                  filteredChains.map((c) => {
                    const isSel = selectedChain?.id === c.id;
                    const route = [...new Set([...(c.hop1AgentNames || []), ...(c.hop2AgentNames || [])])].join(' → ');
                    return (
                      <div
                        key={c.id}
                        className={`card ${isSel ? 'selected' : ''}`}
                        style={{ cursor: 'pointer' }}
                        onClick={() => setSelectedChain(isSel ? null : c)}
                      >
                        <div className="card-row">
                          <span className={`tier-badge ${c.secretSensitivity === 'critical' ? 'tier-CRITICAL' : 'tier-HIGH'}`}>
                            {c.secretSensitivity.toUpperCase()}
                          </span>
                          <span className="mono-chip">
                            {c.delegationHops === 0 ? 'Single-Agent' : `${c.delegationHops}-Hop Cross-Agent`}
                          </span>
                        </div>
                        <div className="card-title" style={{ marginTop: 6 }}>
                          {c.entryName} → {c.secretName}
                        </div>
                        <div className="card-desc" style={{ fontFamily: 'var(--mono)', fontSize: 10.5 }}>
                          <div>1. Ingest: {c.ingestToolName}</div>
                          <div>2. Agents: {route}</div>
                          <div>3. Access: {c.secretToolName} → {c.secretName}</div>
                          <div>4. Exfil:  {c.exfilToolName} → {c.sinkName}</div>
                        </div>
                      </div>
                    );
                  })
                )}
              </>
            )}

            {activeTab === 'poisoning' && (
              <PoisoningPanel audit={audit} onApplyCut={handleApplyCut} />
            )}

            {activeTab === 'cypher' && (
              <CypherDrawer engine={engineRef.current} audit={audit} />
            )}
          </div>
        </aside>
      </main>

      {showImport && (
        <ImportModal
          onClose={() => setShowImport(false)}
          onImportTopology={handleImportTopology}
        />
      )}
    </div>
  );
}
