import React from 'react';
import { Scissors, ShieldCheck, Zap, RotateCcw, X } from 'lucide-react';

export default function ChokepointPanel({
  audit,
  onApplyCut,
  onRevertCut,
  onHoverCut,
  onAutoSolve,
  onResetCuts
}) {
  const { chokepoints = [], appliedCuts = [], summary } = audit;

  return (
    <>
      {appliedCuts.length > 0 && (
        <div className="applied-tray">
          <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: '#6ee7b7' }}>
              APPLIED POLICY CUTS ({appliedCuts.length}) — click to revert
            </span>
            <button className="btn btn-sm" onClick={onResetCuts}>
              <RotateCcw size={11} /> Reset All
            </button>
          </div>
          {appliedCuts.map((c) => (
            <span key={c.id} className="applied-chip" onClick={() => onRevertCut(c.id)} title="Click to revert this cut">
              {c.targetName} <X size={11} />
            </span>
          ))}
        </div>
      )}

      {summary.activeKillChains === 0 ? (
        <div className="card safe-banner">
          <div className="card-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={20} color="#34d399" />
              <div className="card-title" style={{ color: '#6ee7b7', fontSize: 14 }}>
                0 Lethal Trifecta Kill-Chains Remaining!
              </div>
            </div>
            <span className="tier-badge tier-SAFE">NEUTRALIZED</span>
          </div>
          <div className="card-desc" style={{ color: '#a7f3d0', marginTop: 6 }}>
            Every multi-hop path connecting untrusted input, private credentials, and external exfiltration sinks has been broken in the live Relate graph.
            {summary.trojanAlerts > 0 && (
              <div style={{ marginTop: 6, color: '#fcd34d' }}>
                Note: {summary.trojanAlerts} disguised Trojan tool(s) remain mounted — check the Vector Poisoning tab to quarantine them.
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="card" style={{ background: 'rgba(16, 185, 129, 0.08)', borderColor: 'rgba(16, 185, 129, 0.3)' }}>
          <div className="card-row">
            <div>
              <div className="card-title">Minimum-Cut Counterfactual Solver</div>
              <div className="card-desc">
                Every candidate below is rehearsed live in Relate to prove exact blast-radius reduction.
              </div>
            </div>
            <button className="btn btn-primary btn-sm" onClick={onAutoSolve}>
              <Zap size={13} /> Auto-Solve to 0
            </button>
          </div>
        </div>
      )}

      {chokepoints.slice(0, 10).map((cp, idx) => (
        <div
          key={cp.id}
          className="card"
          onMouseEnter={() => onHoverCut(cp)}
          onMouseLeave={() => onHoverCut(null)}
        >
          <div className="card-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
              <span className="mono-chip" style={{ color: idx === 0 ? '#34d399' : '#94a3b8', fontWeight: 700 }}>
                #{idx + 1}
              </span>
              <span className="card-title">{cp.actionTitle}</span>
            </div>
            <span className="impact-pill">
              −{cp.chainsEliminated} (−{cp.reductionPct}%)
            </span>
          </div>

          <div className="card-desc">{cp.rationale}</div>

          <div className="card-row" style={{ marginTop: 8 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <span className="mono-chip">{cp.targetKind}</span>
              <span className="mono-chip">
                {cp.beforeChains} → {cp.afterChains} chains
              </span>
              <span className="mono-chip">{cp.rehearsalMs > 0 ? `${cp.rehearsalMs} ms` : '<0.1 ms'}</span>
            </div>
            <button
              className="btn btn-sm btn-primary"
              onClick={() => {
                onHoverCut(null);
                onApplyCut(cp);
              }}
            >
              <Scissors size={12} /> Apply Cut
            </button>
          </div>
        </div>
      ))}
    </>
  );
}
