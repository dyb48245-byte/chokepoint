import React, { useMemo } from 'react';
import { ShieldCheck, Scissors, AlertTriangle, X } from 'lucide-react';

const LANES = [
  { key: 'EntrySurface', title: '1. UNTRUSTED ENTRY', color: '#f59e0b', x: 14 },
  { key: 'Agent', title: '2. AI AGENTS (HOPS)', color: '#38bdf8', x: 244 },
  { key: 'Tool', title: '3. MCP TOOLS', color: '#a78bfa', x: 486 },
  { key: 'SecretAsset', title: '4. SECRET ASSETS', color: '#fb7185', x: 702 },
  { key: 'ExfilSink', title: '5. EXFIL SINKS', color: '#f43f5e', x: 912 }
];

const NODE_W = 166;
const NODE_H = 54;
const TOP_PAD = 56;
const ROW_GAP = 16;

function truncate(s, max = 21) {
  const str = String(s || '');
  return str.length > max ? `${str.slice(0, max - 1)}…` : str;
}

function bezierPath(x1, y1, x2, y2) {
  const dx = Math.max(40, Math.abs(x2 - x1) * 0.45);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export default function GraphCanvas({
  audit,
  selectedChain,
  hoveredCut,
  selectedNode,
  onSelectNode,
  onApplyQuickCut,
  onClearChain
}) {
  const { nodes = [], edges = [] } = audit.graph || {};
  const chains = audit.chains || [];
  const poisoningMap = useMemo(
    () => new Map((audit.poisoningAlerts || []).map((p) => [p.toolId, p])),
    [audit.poisoningAlerts]
  );
  const serverById = useMemo(
    () => new Map(nodes.filter((n) => n.label === 'McpServer').map((n) => [n.id, n])),
    [nodes]
  );

  // Compute structured 5-lane coordinates
  const layout = useMemo(() => {
    const byLane = new Map(LANES.map((l) => [l.key, []]));
    for (const n of nodes) {
      if (byLane.has(n.label)) byLane.get(n.label).push(n);
    }

    const pos = new Map();
    let maxRows = 1;
    for (const lane of LANES) {
      const list = byLane.get(lane.key) || [];
      maxRows = Math.max(maxRows, list.length);
      list.forEach((n, idx) => {
        pos.set(n.id, {
          node: n,
          lane,
          x: lane.x,
          y: TOP_PAD + idx * (NODE_H + ROW_GAP),
          cx: lane.x + NODE_W / 2,
          cy: TOP_PAD + idx * (NODE_H + ROW_GAP) + NODE_H / 2
        });
      });
    }

    const height = Math.max(430, TOP_PAD + maxRows * (NODE_H + ROW_GAP) + 36);
    return { pos, width: 1094, height };
  }, [nodes]);

  // Build active edge sets from active kill-chains (or single spotlighted chain)
  const activeChains = selectedChain ? [selectedChain] : chains;

  const { activeNodeIds, activePairKeys, agentBridgeEdges } = useMemo(() => {
    const nodeSet = new Set();
    const pairSet = new Set();
    for (const c of activeChains) {
      nodeSet.add(c.entryId);
      nodeSet.add(c.ingestToolId);
      nodeSet.add(c.entryAgentId);
      nodeSet.add(c.secretAgentId);
      nodeSet.add(c.secretToolId);
      nodeSet.add(c.secretId);
      nodeSet.add(c.exitAgentId);
      nodeSet.add(c.exfilToolId);
      nodeSet.add(c.sinkId);

      // Visual flow pairs: Entry -> EntryAgent -> IngestTool, SecretAgent -> SecretTool -> Secret, ExitAgent -> ExfilTool -> Sink
      pairSet.add(`${c.entryId}->${c.entryAgentId}`);
      pairSet.add(`${c.entryAgentId}->${c.ingestToolId}`);
      pairSet.add(`${c.secretAgentId}->${c.secretToolId}`);
      pairSet.add(`${c.secretToolId}->${c.secretId}`);
      pairSet.add(`${c.exitAgentId}->${c.exfilToolId}`);
      pairSet.add(`${c.exfilToolId}->${c.sinkId}`);

      const markHops = (ids) => {
        if (!Array.isArray(ids)) return;
        for (let i = 0; i < ids.length; i++) {
          nodeSet.add(ids[i]);
          if (i < ids.length - 1) pairSet.add(`${ids[i]}->${ids[i + 1]}`);
        }
      };
      markHops(c.hop1AgentIds);
      markHops(c.hop2AgentIds);
    }

    const bridges = edges.filter((e) => e.type === 'DELEGATES_TO' || e.type === 'SHARES_MEMORY_WITH');
    return { activeNodeIds: nodeSet, activePairKeys: pairSet, agentBridgeEdges: bridges };
  }, [activeChains, edges]);

  // Build structural visual edges between the 5 lanes (collapsing McpServer onto Tool badges for crystal clarity)
  const laneEdges = useMemo(() => {
    const list = [];
    const seen = new Set();
    const push = (src, dst, kind, severed = false) => {
      const k = `${src}->${dst}:${kind}`;
      if (seen.has(k) || !layout.pos.has(src) || !layout.pos.has(dst)) return;
      seen.add(k);
      list.push({ id: k, src, dst, kind, severed });
    };

    // Map agent -> tool via USES_SERVER -> EXPOSES
    const serverTools = new Map();
    for (const e of edges) {
      if (e.type === 'EXPOSES') {
        if (!serverTools.has(e.source)) serverTools.set(e.source, []);
        serverTools.get(e.source).push(e.target);
      }
    }
    const toolAgents = new Map();
    for (const e of edges) {
      if (e.type === 'USES_SERVER') {
        const srv = serverById.get(e.target);
        const toolsForSrv = serverTools.get(e.target) || [];
        for (const tid of toolsForSrv) {
          if (!toolAgents.has(tid)) toolAgents.set(tid, []);
          toolAgents.get(tid).push(e.source);
          push(e.source, tid, 'uses_tool', Boolean(srv?.quarantined));
        }
      }
    }

    // Entry -> EntryAgents (via ingest tool)
    for (const e of edges) {
      if (e.type === 'INGESTED_BY') {
        const agentsForTool = toolAgents.get(e.target) || [];
        for (const aid of agentsForTool) {
          push(e.source, aid, 'ingest', false);
        }
      } else if (e.type === 'ACCESSES') {
        push(e.source, e.target, 'accesses', false);
      } else if (e.type === 'EXFILTRATES_TO') {
        push(e.source, e.target, 'exfil', false);
      }
    }

    return list;
  }, [edges, layout.pos, serverById]);

  const isCutHoveredNode = (n) => {
    if (!hoveredCut) return false;
    if (hoveredCut.targetId === n.id) return true;
    if (hoveredCut.cutType === 'quarantine_server' && n.label === 'Tool' && n.serverId === hoveredCut.targetId) {
      return true;
    }
    return false;
  };

  const getQuickCutForNode = (n) => {
    if (!n) return null;
    if (n.label === 'Tool') {
      if (n.requiresApproval) return null;
      return {
        id: `require_approval:${n.id}`,
        cutType: 'require_approval',
        targetId: n.id,
        targetName: n.name,
        targetKind: 'Tool',
        actionTitle: `Gate "${n.name}" with Human Approval`,
        rationale: 'Requires explicit human confirmation before execution.'
      };
    }
    if (n.label === 'SecretAsset' && !n.isolated) {
      return {
        id: `isolate_secret:${n.id}`,
        cutType: 'isolate_secret',
        targetId: n.id,
        targetName: n.name,
        targetKind: 'SecretAsset',
        actionTitle: `Isolate Secret "${n.name}"`,
        rationale: 'Removes credential from agent-readable disk/env.'
      };
    }
    if (n.label === 'ExfilSink' && !n.blocked) {
      return {
        id: `block_sink:${n.id}`,
        cutType: 'block_sink',
        targetId: n.id,
        targetName: n.name,
        targetKind: 'ExfilSink',
        actionTitle: `Block Egress Sink "${n.name}"`,
        rationale: 'Blocks outbound exfiltration channel.'
      };
    }
    if (n.label === 'EntrySurface' && !n.sanitized) {
      return {
        id: `sanitize_entry:${n.id}`,
        cutType: 'sanitize_entry',
        targetId: n.id,
        targetName: n.name,
        targetKind: 'EntrySurface',
        actionTitle: `Sandbox / Sanitize "${n.name}"`,
        rationale: 'Isolates untrusted input inside prompt-injection quarantine.'
      };
    }
    return null;
  };

  const quickCut = selectedNode?.kind === 'bridge'
    ? !selectedNode.severed
      ? {
          id: `sever_bridge:${selectedNode.source}->${selectedNode.target}`,
          cutType: 'sever_bridge',
          sourceId: selectedNode.source,
          targetId: selectedNode.target,
          targetName: `${selectedNode.sourceName} → ${selectedNode.targetName}`,
          targetKind: 'DelegationBridge',
          actionTitle: `Sever Bridge: ${selectedNode.sourceName} → ${selectedNode.targetName}`,
          rationale: 'Stops untrusted prompt context from crossing agent trust boundaries.'
        }
      : null
    : getQuickCutForNode(selectedNode);

  return (
    <div className="graph-pane">
      <div className="graph-header">
        <div className="graph-title-group">
          <div className="graph-title">
            {selectedChain
              ? `Spotlighted Kill-Chain: ${selectedChain.entryName} → ${selectedChain.secretName} → ${selectedChain.sinkName}`
              : 'Live Lethal Trifecta Kill-Chain Graph (5-Stage Trust Topology)'}
          </div>
          <div className="graph-subtitle">
            {selectedChain
              ? `Showing ${selectedChain.delegationHops}-hop path across [${[...new Set([...(selectedChain.hop1AgentNames || []), ...(selectedChain.hop2AgentNames || [])])].join(' → ')}]. Click Clear to view full stack.`
              : 'Click any node or agent delegation arc to inspect & simulate a permission cut in Relate WASM.'}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {selectedChain && (
            <button className="btn btn-sm btn-danger" onClick={onClearChain}>
              <X size={12} /> Clear Spotlight
            </button>
          )}
          <div className="graph-legend">
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: '#f43f5e' }} /> Active Kill-Chain
            </span>
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: '#38bdf8' }} /> Agent Hop
            </span>
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: '#10b981' }} /> Cut / Neutralized
            </span>
          </div>
        </div>
      </div>

      <div className="graph-svg-wrap">
        <svg
          width="100%"
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          style={{ display: 'block', minWidth: 920 }}
        >
          <defs>
            <marker id="arrow-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#f43f5e" />
            </marker>
            <marker id="arrow-muted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569" />
            </marker>
            <marker id="arrow-cyan" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
            </marker>
            <marker id="arrow-green" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#10b981" />
            </marker>
            <filter id="glow-red" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="2.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Swimlane Headers & subtle dividers */}
          {LANES.map((lane, idx) => (
            <g key={lane.key}>
              {idx > 0 && (
                <line
                  x1={lane.x - 18}
                  y1={14}
                  x2={lane.x - 18}
                  y2={layout.height - 14}
                  stroke="rgba(148,163,184,0.09)"
                  strokeDasharray="4 4"
                />
              )}
              <rect
                x={lane.x}
                y={14}
                width={NODE_W}
                height={26}
                rx={6}
                fill="rgba(15, 23, 42, 0.85)"
                stroke={lane.color}
                strokeOpacity={0.35}
              />
              <text
                x={lane.x + NODE_W / 2}
                y={31}
                textAnchor="middle"
                fill={lane.color}
                fontSize={10}
                fontWeight={700}
                fontFamily="JetBrains Mono, monospace"
                letterSpacing="0.04em"
              >
                {lane.title}
              </text>
            </g>
          ))}

          {/* Cross-lane structural & kill-chain edges */}
          {laneEdges.map((edge) => {
            const p1 = layout.pos.get(edge.src);
            const p2 = layout.pos.get(edge.dst);
            if (!p1 || !p2) return null;
            const isActive = activePairKeys.has(`${edge.src}->${edge.dst}`);
            const x1 = p1.x + NODE_W;
            const y1 = p1.cy;
            const x2 = p2.x;
            const y2 = p2.cy;
            const d = bezierPath(x1, y1, x2, y2);

            if (edge.severed) {
              return (
                <path
                  key={edge.id}
                  d={d}
                  fill="none"
                  stroke="#10b981"
                  strokeOpacity={0.35}
                  strokeWidth={1.5}
                  strokeDasharray="4 5"
                  markerEnd="url(#arrow-green)"
                />
              );
            }

            return (
              <g key={edge.id}>
                <path
                  d={d}
                  fill="none"
                  stroke={isActive ? '#f43f5e' : '#475569'}
                  strokeOpacity={isActive ? 0.78 : selectedChain ? 0.14 : 0.3}
                  strokeWidth={isActive ? 2.2 : 1.2}
                  filter={isActive ? 'url(#glow-red)' : undefined}
                  markerEnd={isActive ? 'url(#arrow-red)' : 'url(#arrow-muted)'}
                />
                {isActive && (
                  <path
                    d={d}
                    fill="none"
                    stroke="#fda4af"
                    strokeWidth={1.6}
                    strokeOpacity={0.9}
                    className="kill-path-anim"
                  />
                )}
              </g>
            );
          })}

          {/* Intra-lane Agent DELEGATES_TO & SHARES_MEMORY_WITH arcs */}
          {agentBridgeEdges.map((edge, idx) => {
            const p1 = layout.pos.get(edge.source);
            const p2 = layout.pos.get(edge.target);
            if (!p1 || !p2) return null;
            const isSevered = Boolean(edge.severed);
            const isActive = !isSevered && activePairKeys.has(`${edge.source}->${edge.target}`);
            const isHovered =
              hoveredCut?.cutType === 'sever_bridge' &&
              hoveredCut.sourceId === edge.source &&
              hoveredCut.targetId === edge.target;
            const goingDown = p2.cy >= p1.cy;
            const sideOffset = goingDown ? -32 - idx * 5 : 32 + idx * 5;
            const anchorX = goingDown ? p1.x : p1.x + NODE_W;
            const d = `M ${anchorX} ${p1.cy} Q ${anchorX + sideOffset * 1.4} ${(p1.cy + p2.cy) / 2}, ${anchorX} ${p2.cy}`;
            const midX = anchorX + sideOffset * 0.92;
            const midY = (p1.cy + p2.cy) / 2;

            return (
              <g
                key={edge.id}
                style={{ cursor: 'pointer' }}
                onClick={() =>
                  onSelectNode({
                    kind: 'bridge',
                    ...edge,
                    sourceName: p1.node.name,
                    targetName: p2.node.name
                  })
                }
              >
                <path
                  d={d}
                  fill="none"
                  stroke={isSevered ? '#10b981' : isHovered ? '#f59e0b' : isActive ? '#f43f5e' : '#38bdf8'}
                  strokeWidth={isHovered || isActive ? 2.8 : 2}
                  strokeDasharray={isSevered ? '4 4' : edge.type === 'SHARES_MEMORY_WITH' ? '6 3' : undefined}
                  markerEnd={isSevered ? 'url(#arrow-green)' : isActive ? 'url(#arrow-red)' : 'url(#arrow-cyan)'}
                />
                <rect
                  x={midX - 27}
                  y={midY - 9}
                  width={54}
                  height={17}
                  rx={5}
                  fill="#0b1220"
                  stroke={isSevered ? '#10b981' : isActive ? '#f43f5e' : '#38bdf8'}
                  strokeOpacity={0.85}
                />
                <text
                  x={midX}
                  y={midY + 2.5}
                  textAnchor="middle"
                  fill={isSevered ? '#6ee7b7' : isActive ? '#fda4af' : '#7dd3fc'}
                  fontSize={8.5}
                  fontWeight={700}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {isSevered ? 'SEVERED' : edge.type === 'SHARES_MEMORY_WITH' ? 'MEMORY' : 'DELEGATE'}
                </text>
              </g>
            );
          })}

          {/* Nodes */}
          {Array.from(layout.pos.values()).map(({ node, lane, x, y }) => {
            const srv = node.label === 'Tool' ? serverById.get(node.serverId) : null;
            const isNeutralized =
              Boolean(node.requiresApproval) ||
              node.enabled === false ||
              Boolean(node.isolated) ||
              Boolean(node.blocked) ||
              Boolean(node.sanitized) ||
              Boolean(srv?.quarantined);
            const poison = node.label === 'Tool' ? poisoningMap.get(node.id) : null;
            const isTrojan = poison?.verdict === 'TROJAN_SUSPECTED' && !isNeutralized;
            const isActive = activeNodeIds.has(node.id) && !isNeutralized;
            const isHoveredCut = isCutHoveredNode(node);
            const isSelected = selectedNode?.id === node.id;

            const borderColor = isHoveredCut
              ? '#f59e0b'
              : isSelected
                ? '#38bdf8'
                : isNeutralized
                  ? '#10b981'
                  : isTrojan
                    ? '#f43f5e'
                    : isActive
                      ? lane.color
                      : 'rgba(148,163,184,0.22)';

            const fillColor = isNeutralized
              ? 'rgba(16, 185, 129, 0.12)'
              : isTrojan
                ? 'rgba(244, 63, 94, 0.18)'
                : isActive
                  ? 'rgba(18, 28, 48, 0.96)'
                  : 'rgba(11, 18, 32, 0.72)';

            const statusTag = srv?.quarantined
              ? 'QUARANTINED'
              : node.requiresApproval
                ? 'APPROVAL GATE'
                : node.enabled === false
                  ? 'DISABLED'
                  : node.isolated
                    ? 'ISOLATED'
                    : node.blocked
                      ? 'BLOCKED'
                      : node.sanitized
                        ? 'SANITIZED'
                        : isTrojan
                          ? `TROJAN ${poison.vectorSimilarity}`
                          : null;

            const subText =
              node.label === 'Tool'
                ? node.server
                : node.label === 'SecretAsset'
                  ? `${node.sensitivity?.toUpperCase()} · ${node.envVar || node.kind}`
                  : node.label === 'Agent'
                    ? `${node.runtime} · ${node.memoryScope}`
                    : node.kind;

            return (
              <g
                key={node.id}
                transform={`translate(${x}, ${y})`}
                style={{ cursor: 'pointer' }}
                opacity={selectedChain && !isActive && !isNeutralized ? 0.35 : 1}
                onClick={() => onSelectNode(node)}
              >
                <rect
                  width={NODE_W}
                  height={NODE_H}
                  rx={9}
                  fill={fillColor}
                  stroke={borderColor}
                  strokeWidth={isHoveredCut || isSelected || isTrojan ? 2.2 : isActive ? 1.5 : 1}
                />
                <rect x={0} y={0} width={4} height={NODE_H} rx={2} fill={isNeutralized ? '#10b981' : lane.color} />

                <text
                  x={12}
                  y={21}
                  fill={isNeutralized ? '#a7f3d0' : '#f8fafc'}
                  fontSize={11.5}
                  fontWeight={700}
                  fontFamily="Inter, sans-serif"
                >
                  {truncate(node.name, 20)}
                </text>
                <text
                  x={12}
                  y={37}
                  fill="#94a3b8"
                  fontSize={9.5}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {truncate(subText, 22)}
                </text>

                {statusTag && (
                  <g transform={`translate(${NODE_W - 88}, -9)`}>
                    <rect
                      width={84}
                      height={16}
                      rx={8}
                      fill={isTrojan ? '#f43f5e' : '#059669'}
                    />
                    <text
                      x={42}
                      y={11}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize={8.5}
                      fontWeight={800}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {statusTag}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Bottom Interactive Node / Bridge Inspector */}
      {selectedNode && (
        <div className="node-inspector-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            {selectedNode.kind === 'bridge' ? (
              <AlertTriangle size={16} color="#38bdf8" />
            ) : (
              <ShieldCheck size={16} color="#a78bfa" />
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, color: '#f8fafc' }}>
                {selectedNode.kind === 'bridge'
                  ? `${selectedNode.type}: ${selectedNode.sourceName} → ${selectedNode.targetName}`
                  : `[${selectedNode.label}] ${selectedNode.name}`}
              </div>
              <div style={{ fontSize: 11, color: '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 540 }}>
                {selectedNode.description || selectedNode.label}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {quickCut && (
              <button className="btn btn-sm btn-primary" onClick={() => onApplyQuickCut(quickCut)}>
                <Scissors size={12} /> {quickCut.actionTitle}
              </button>
            )}
            <button className="btn btn-sm" onClick={() => onSelectNode(null)}>
              <X size={12} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
