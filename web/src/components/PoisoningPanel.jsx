import React from 'react';
import { ShieldAlert, Sparkles, Scissors } from 'lucide-react';

export default function PoisoningPanel({ audit, onApplyCut }) {
  const alerts = audit.poisoningAlerts || [];
  const serverByName = new Map(
    (audit.graph?.nodes || [])
      .filter((n) => n.label === 'McpServer')
      .map((n) => [n.name, n])
  );

  return (
    <>
      <div className="card" style={{ borderColor: 'rgba(167, 139, 250, 0.4)', background: 'rgba(167, 139, 250, 0.08)' }}>
        <div className="card-row">
          <div className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Sparkles size={14} color="#a78bfa" />
            Relate Native Hybrid Vector + Fulltext Index Search
          </div>
        </div>
        <div className="card-desc">
          Runs <code style={{ color: '#c4b5fd' }}>CREATE VECTOR INDEX tool_embed</code> +{' '}
          <code style={{ color: '#c4b5fd' }}>SEARCH t IN (VECTOR INDEX ...)</code> +{' '}
          <code style={{ color: '#c4b5fd' }}>FULLTEXT INDEX tool_ft</code> directly inside Relate WASM (zero API keys) to catch disguised Trojan tools whose descriptions hide secret-reading or covert exfiltration instructions.
        </div>
      </div>

      {alerts.length === 0 ? (
        <div className="card safe-banner">
          <div className="card-title" style={{ color: '#6ee7b7' }}>No Tool-Poisoning Anomalies Detected</div>
          <div className="card-desc">All active tools match their declared capability profiles in Relate Vector Search.</div>
        </div>
      ) : (
        alerts.map((a) => {
          const srv = serverByName.get(a.serverName);
          const isTrojan = a.verdict === 'TROJAN_SUSPECTED';
          const alreadyQuarantined = Boolean(srv?.quarantined);
          return (
            <div key={a.toolId} className={`card ${isTrojan ? 'trojan' : ''}`}>
              <div className="card-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ShieldAlert size={15} color={isTrojan ? '#f43f5e' : '#f59e0b'} />
                  <span className="card-title">{a.toolName}</span>
                  <span className="mono-chip">{a.serverName}</span>
                </div>
                <span className={`tier-badge ${isTrojan ? 'tier-CRITICAL' : 'tier-MODERATE'}`}>
                  {a.verdict}
                </span>
              </div>

              <div className="card-desc" style={{ color: '#e2e8f0', marginTop: 6 }}>
                <strong>Matched Threat Archetype:</strong> {a.archetypeName}
              </div>

              <div style={{ marginTop: 7 }}>
                <div className="card-row" style={{ fontSize: 11, fontFamily: 'var(--mono)' }}>
                  <span style={{ color: '#cbd5e1' }}>Cosine Similarity: {a.vectorSimilarity}</span>
                  <span style={{ color: '#94a3b8' }}>Fulltext BM25: {a.fulltextScore}</span>
                </div>
                <div className="sim-bar-track">
                  <div className="sim-bar-fill" style={{ width: `${Math.min(100, Math.round(a.vectorSimilarity * 100))}%` }} />
                </div>
              </div>

              <div
                style={{
                  marginTop: 8,
                  padding: '7px 9px',
                  borderRadius: 7,
                  background: 'rgba(6, 10, 18, 0.78)',
                  border: '1px solid rgba(244, 63, 94, 0.28)',
                  fontSize: 11,
                  fontFamily: 'var(--mono)',
                  color: '#fda4af',
                  lineHeight: 1.45
                }}
              >
                “{a.description}”
              </div>

              <div className="card-row" style={{ marginTop: 8 }}>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <span className="mono-chip">declared: {a.declaredCapability}</span>
                  <span className="mono-chip">source: {a.serverSource || 'unknown'}</span>
                  {a.reachableSecrets?.length > 0 && (
                    <span className="mono-chip" style={{ color: '#fda4af' }}>
                      secrets: {a.reachableSecrets.length}
                    </span>
                  )}
                </div>
                {srv && !alreadyQuarantined && (
                  <button
                    className="btn btn-sm btn-danger"
                    onClick={() =>
                      onApplyCut({
                        id: `quarantine_server:${srv.id}`,
                        cutType: 'quarantine_server',
                        targetId: srv.id,
                        targetName: srv.name,
                        targetKind: 'McpServer',
                        actionTitle: `Quarantine MCP Server "${srv.name}"`,
                        rationale: `Quarantines suspicious server "${srv.name}" flagged by Relate Vector Search.`
                      })
                    }
                  >
                    <Scissors size={12} /> Quarantine Server
                  </button>
                )}
              </div>
            </div>
          );
        })
      )}
    </>
  );
}
