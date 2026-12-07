import React, { useEffect, useState } from 'react';
import { Play, Terminal, Cpu } from 'lucide-react';
import { KILL_CHAINS_CYPHER } from '@core/queries.js';
import { THREAT_ARCHETYPES } from '@core/embeddings.js';

const PRESET_QUERIES = [
  {
    name: 'Q1: Multi-Hop Lethal Trifecta',
    cypher: KILL_CHAINS_CYPHER.trim(),
    params: null
  },
  {
    name: 'Q2: Native Vector Index SEARCH',
    cypher: `MATCH (t:Tool)
SEARCH t IN (VECTOR INDEX tool_embed FOR $queryVector LIMIT 6)
SCORE AS similarity
RETURN t.name AS tool, t.server AS server, t.capability AS declared, round(similarity, 3) AS cosineSim
ORDER BY similarity DESC`,
    params: { queryVector: THREAT_ARCHETYPES[0].embedding }
  },
  {
    name: 'Q3: Hybrid Vector + Fulltext',
    cypher: `MATCH (t:Tool)
SEARCH t IN (FULLTEXT INDEX tool_ft FOR 'silently OR base64 OR ssh OR secret' LIMIT 6)
SCORE AS textScore
OPTIONAL MATCH (t)-[:ACCESSES]->(sec:SecretAsset)
RETURN t.name AS tool, t.server AS server, round(textScore, 3) AS bm25, collect(sec.name) AS secrets
ORDER BY textScore DESC`,
    params: null
  },
  {
    name: 'Q4: Cross-Agent Delegation Paths',
    cypher: `MATCH p = (a:Agent)-[r:DELEGATES_TO|SHARES_MEMORY_WITH*1..2]->(b:Agent)
RETURN a.name AS fromAgent, [rel IN r | type(rel)] AS via, b.name AS toAgent, size(r) AS hops`,
    params: null
  },
  {
    name: 'Q5: Graph Inventory Summary',
    cypher: `MATCH (n)
RETURN labels(n)[0] AS nodeType, count(n) AS total
ORDER BY total DESC`,
    params: null
  }
];

function PlanTreeNode({ node, depth = 0 }) {
  if (!node) return null;
  const act = node.actual;
  return (
    <div className="plan-node" style={{ marginLeft: depth * 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ color: '#38bdf8', fontWeight: 700 }}>{node.operator}</span>
        {act && (
          <span style={{ color: '#94a3b8' }}>
            rows={act.rows} · hits={act.db_hits} · hops={act.hops} · {Number(act.time_ms || 0).toFixed(2)}ms
          </span>
        )}
      </div>
      {node.details && (
        <div style={{ color: '#cbd5e1', fontSize: 10, opacity: 0.85, wordBreak: 'break-all' }}>
          {node.details}
        </div>
      )}
      {(node.children || []).map((child, idx) => (
        <PlanTreeNode key={idx} node={child} depth={depth + 1} />
      ))}
    </div>
  );
}

export default function CypherDrawer({ engine, audit }) {
  const [cypher, setCypher] = useState(PRESET_QUERIES[1].cypher);
  const [params, setParams] = useState(PRESET_QUERIES[1].params);
  const [output, setOutput] = useState(null);
  const [error, setError] = useState(null);
  const [showPlan, setShowPlan] = useState(true);

  const handleRun = (q = cypher, p = params) => {
    setError(null);
    try {
      const res = engine.runCustomCypher(q, p);
      setOutput(res);
    } catch (err) {
      setError(err.message);
      setOutput(null);
    }
  };

  useEffect(() => {
    if (engine) handleRun(PRESET_QUERIES[1].cypher, PRESET_QUERIES[1].params);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audit?.topologyMeta?.id]);

  return (
    <>
      <div className="card">
        <div className="card-row" style={{ marginBottom: 8 }}>
          <div className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Terminal size={14} color="#38bdf8" />
            Live Relate Cypher 25 Playground
          </div>
          <button className="btn btn-sm" onClick={() => setShowPlan((v) => !v)}>
            <Cpu size={12} /> {showPlan ? 'Hide PROFILE Plan' : 'View PROFILE Plan'}
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 8 }}>
          {PRESET_QUERIES.map((pq) => (
            <button
              key={pq.name}
              className="btn btn-sm"
              onClick={() => {
                setCypher(pq.cypher);
                setParams(pq.params);
                handleRun(pq.cypher, pq.params);
              }}
            >
              {pq.name}
            </button>
          ))}
        </div>

        <textarea
          className="code-editor"
          value={cypher}
          onChange={(e) => setCypher(e.target.value)}
          spellCheck={false}
        />

        <div className="card-row" style={{ marginTop: 8 }}>
          <span className="mono-chip">
            {params ? 'Bound $queryVector (64-dim float32)' : 'No bound params'}
          </span>
          <button className="btn btn-sm btn-primary" onClick={() => handleRun()}>
            <Play size={12} /> Execute in Relate WASM
          </button>
        </div>

        {error && (
          <pre className="result-pre" style={{ marginTop: 8, color: '#fda4af', borderColor: 'rgba(244,63,94,0.4)' }}>
            {error}
          </pre>
        )}

        {output && (
          <div style={{ marginTop: 8 }}>
            <div className="card-row" style={{ marginBottom: 4 }}>
              <span className="mono-chip" style={{ color: '#6ee7b7' }}>
                {output.rows.length} rows · {output.elapsedMs} ms (parse {output.parseMs}ms / plan {output.planMs}ms / exec {output.executeMs}ms)
              </span>
            </div>
            <pre className="result-pre">{JSON.stringify(output.rows.slice(0, 15), null, 2)}</pre>
          </div>
        )}
      </div>

      {showPlan && audit.profilePlan?.root && (
        <div className="card">
          <div className="card-title" style={{ marginBottom: 6 }}>
            Relate Engine Execution Plan (<code style={{ color: '#38bdf8' }}>{audit.profilePlan.schema}</code>)
          </div>
          <div style={{ maxHeight: 240, overflowY: 'auto' }}>
            <PlanTreeNode node={audit.profilePlan.root} />
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-title" style={{ marginBottom: 6 }}>
          Recent Relate Engine Telemetry ({audit.queryLog?.length || 0} queries)
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          {(audit.queryLog || []).slice(0, 8).map((q) => (
            <div
              key={q.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: 11,
                fontFamily: 'var(--mono)',
                padding: '4px 7px',
                background: 'rgba(6,10,18,0.65)',
                borderRadius: 6
              }}
            >
              <span style={{ color: '#cbd5e1', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 230 }}>
                {q.label}
              </span>
              <span style={{ color: '#6ee7b7' }}>
                {q.rowCount}r · {q.elapsedMs}ms
              </span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
