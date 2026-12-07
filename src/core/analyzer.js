/**
 * ChokePoint Core Analyzer Engine.
 *
 * Orchestrates Relate by Neo4j (both Node native `@relate/relate` and Browser `@relate/relate-wasm`)
 * to execute:
 *   1. Topology ingestion with 64-dim vector embeddings + Vector & Fulltext Indexes
 *   2. Multi-hop Lethal Trifecta kill-chain discovery (Cypher 25 variable-length paths)
 *   3. Native Relate Vector Index + Fulltext Hybrid Tool-Poisoning detection
 *   4. Transactional Counterfactual Choke-Point Minimum-Cut ranking (`begin()/rollback()` in Node)
 *   5. Greedy Minimum-Cut Solver (fewest permission changes to reach 0 kill-chains)
 *   6. Live PROFILE plan inspection & custom Cypher 25 execution
 */

import { embedText, THREAT_ARCHETYPES } from './embeddings.js';
import {
  SCHEMA_QUERIES,
  KILL_CHAINS_CYPHER,
  KILL_CHAINS_COUNT_CYPHER,
  VECTOR_POISONING_CYPHER,
  FULLTEXT_POISONING_CYPHER,
  BLAST_RADIUS_CYPHER,
  SNAPSHOT_NODES_CYPHER,
  SNAPSHOT_EDGES_CYPHER,
  CUT_MUTATIONS
} from './queries.js';

const FRICTION_WEIGHTS = {
  quarantine_server: 1.3,
  disable_tool: 1.5,
  require_approval: 1.0,
  sever_bridge: 1.15,
  isolate_secret: 1.25,
  block_sink: 1.35,
  sanitize_entry: 1.4
};

function computeRiskScore(chains, poisoningAlerts) {
  let score = 0;
  for (const c of chains) {
    const base = c.secretSensitivity === 'critical' ? 14 : c.secretSensitivity === 'high' ? 9 : 5;
    const hopFactor = c.delegationHops === 0 ? 1.15 : Math.max(0.7, 1 - c.delegationHops * 0.08);
    score += base * hopFactor;
  }
  for (const p of poisoningAlerts) {
    if (p.verdict === 'TROJAN_SUSPECTED') score += 22;
    else if (p.verdict === 'CAPABILITY_DRIFT') score += 10;
  }
  const capped = Math.min(100, Math.round(score));
  const tier =
    capped === 0
      ? 'SAFE'
      : capped < 25
        ? 'LOW'
        : capped < 55
          ? 'MODERATE'
          : capped < 80
            ? 'HIGH'
            : 'CRITICAL';
  return { score: capped, tier };
}

export class ChokePointEngine {
  constructor(adapter) {
    this.adapter = adapter;
    this.currentTopology = null;
    this.appliedCuts = new Map();
    this.queryLog = [];
  }

  _exec(label, cypher, params = undefined) {
    const res = this.adapter.query(cypher, params);
    this.queryLog.unshift({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label,
      cypher: cypher.trim(),
      rowCount: res.rows.length,
      elapsedMs: res.elapsedMs,
      parseMs: res.parseMs,
      planMs: res.planMs,
      executeMs: res.executeMs,
      bookmark: res.bookmark,
      hasPlan: Boolean(res.plan),
      timestamp: new Date().toISOString()
    });
    if (this.queryLog.length > 40) this.queryLog.length = 40;
    return res;
  }

  /**
   * Loads a topology into a fresh Relate graph, builds Vector + Fulltext indexes,
   * and populates all nodes (with 64-dim embeddings) and relationships.
   */
  loadTopology(topology) {
    this.currentTopology = JSON.parse(JSON.stringify(topology));
    this.appliedCuts.clear();
    this.queryLog = [];
    this.adapter.reset();

    // 1. Create native Relate Vector & Fulltext Indexes
    for (const ddl of SCHEMA_QUERIES) {
      this._exec('Schema DDL (Index)', ddl);
    }

    // 2. Batch-ingest nodes via UNWIND
    if (topology.entrySurfaces?.length) {
      this._exec(
        'Ingest EntrySurfaces',
        `UNWIND $items AS x
         CREATE (:EntrySurface {
           id: x.id, name: x.name, kind: x.kind,
           trustLevel: coalesce(x.trustLevel, 'untrusted'),
           exposureScore: coalesce(x.exposureScore, 80),
           sanitized: coalesce(x.sanitized, false),
           description: coalesce(x.description, '')
         })`,
        { items: topology.entrySurfaces }
      );
    }

    if (topology.agents?.length) {
      this._exec(
        'Ingest Agents',
        `UNWIND $items AS x
         CREATE (:Agent {
           id: x.id, name: x.name,
           runtime: coalesce(x.runtime, 'custom'),
           autonomy: coalesce(x.autonomy, 'auto'),
           memoryScope: coalesce(x.memoryScope, 'local'),
           description: coalesce(x.description, '')
         })`,
        { items: topology.agents }
      );
    }

    if (topology.mcpServers?.length) {
      this._exec(
        'Ingest McpServers',
        `UNWIND $items AS x
         CREATE (:McpServer {
           id: x.id, name: x.name,
           transport: coalesce(x.transport, 'stdio'),
           source: coalesce(x.source, 'community'),
           command: coalesce(x.command, ''),
           sandboxed: coalesce(x.sandboxed, false),
           quarantined: coalesce(x.quarantined, false),
           description: coalesce(x.description, '')
         })`,
        { items: topology.mcpServers }
      );
    }

    if (topology.tools?.length) {
      const enrichedTools = topology.tools.map((t) => ({
        ...t,
        enabled: t.enabled !== false,
        requiresApproval: Boolean(t.requiresApproval),
        riskTier: t.riskTier || 'medium',
        embedding: embedText(`${t.name} ${t.server} ${t.description || ''}`)
      }));
      this._exec(
        'Ingest Tools + 64-dim Embeddings',
        `UNWIND $items AS x
         CREATE (:Tool {
           id: x.id, name: x.name, serverId: x.serverId, server: x.server,
           capability: x.capability, riskTier: x.riskTier,
           enabled: x.enabled, requiresApproval: x.requiresApproval,
           description: coalesce(x.description, ''),
           embedding: x.embedding
         })`,
        { items: enrichedTools }
      );
    }

    if (topology.secretAssets?.length) {
      this._exec(
        'Ingest SecretAssets',
        `UNWIND $items AS x
         CREATE (:SecretAsset {
           id: x.id, name: x.name, kind: x.kind,
           sensitivity: coalesce(x.sensitivity, 'high'),
           envVar: coalesce(x.envVar, ''),
           isolated: coalesce(x.isolated, false),
           description: coalesce(x.description, '')
         })`,
        { items: topology.secretAssets }
      );
    }

    if (topology.exfilSinks?.length) {
      this._exec(
        'Ingest ExfilSinks',
        `UNWIND $items AS x
         CREATE (:ExfilSink {
           id: x.id, name: x.name, kind: x.kind,
           publicFacing: coalesce(x.publicFacing, true),
           blocked: coalesce(x.blocked, false),
           description: coalesce(x.description, '')
         })`,
        { items: topology.exfilSinks }
      );
    }

    // 3. Batch-ingest relationships
    const delegateLinks = (topology.agentLinks || []).filter((l) => l.type !== 'SHARES_MEMORY_WITH');
    const memoryLinks = (topology.agentLinks || []).filter((l) => l.type === 'SHARES_MEMORY_WITH');

    if (delegateLinks.length) {
      this._exec(
        'Link Agent DELEGATES_TO',
        `UNWIND $items AS x
         MATCH (a:Agent {id: x.source}), (b:Agent {id: x.target})
         CREATE (a)-[:DELEGATES_TO {label: coalesce(x.label, 'delegates'), inheritsContext: coalesce(x.inheritsContext, true), severed: coalesce(x.severed, false)}]->(b)`,
        { items: delegateLinks }
      );
    }
    if (memoryLinks.length) {
      this._exec(
        'Link Agent SHARES_MEMORY_WITH',
        `UNWIND $items AS x
         MATCH (a:Agent {id: x.source}), (b:Agent {id: x.target})
         CREATE (a)-[:SHARES_MEMORY_WITH {label: coalesce(x.label, 'shared memory'), store: coalesce(x.store, 'shared'), severed: coalesce(x.severed, false)}]->(b)`,
        { items: memoryLinks }
      );
    }

    if (topology.agentServers?.length) {
      this._exec(
        'Link Agent USES_SERVER',
        `UNWIND $items AS x
         MATCH (a:Agent {id: x.agentId}), (s:McpServer {id: x.serverId})
         CREATE (a)-[:USES_SERVER]->(s)`,
        { items: topology.agentServers }
      );
    }

    if (topology.tools?.length) {
      this._exec(
        'Link McpServer EXPOSES Tool',
        `UNWIND $items AS x
         MATCH (s:McpServer {id: x.serverId}), (t:Tool {id: x.id})
         CREATE (s)-[:EXPOSES]->(t)`,
        { items: topology.tools }
      );
    }

    if (topology.ingestLinks?.length) {
      this._exec(
        'Link EntrySurface INGESTED_BY Tool',
        `UNWIND $items AS x
         MATCH (e:EntrySurface {id: x.entryId}), (t:Tool {id: x.toolId})
         CREATE (e)-[:INGESTED_BY {channel: coalesce(x.channel, 'api')}]->(t)`,
        { items: topology.ingestLinks }
      );
    }

    if (topology.accessLinks?.length) {
      this._exec(
        'Link Tool ACCESSES SecretAsset',
        `UNWIND $items AS x
         MATCH (t:Tool {id: x.toolId}), (s:SecretAsset {id: x.secretId})
         CREATE (t)-[:ACCESSES {mode: coalesce(x.mode, 'read')}]->(s)`,
        { items: topology.accessLinks }
      );
    }

    if (topology.exfilLinks?.length) {
      this._exec(
        'Link Tool EXFILTRATES_TO ExfilSink',
        `UNWIND $items AS x
         MATCH (t:Tool {id: x.toolId}), (s:ExfilSink {id: x.sinkId})
         CREATE (t)-[:EXFILTRATES_TO {channel: coalesce(x.channel, 'egress')}]->(s)`,
        { items: topology.exfilLinks }
      );
    }

    return this.runFullAudit();
  }

  /**
   * Executes Q1 (Lethal Trifecta multi-hop discovery), optionally with PROFILE.
   */
  findKillChains(withProfile = false) {
    const cypher = withProfile ? `PROFILE ${KILL_CHAINS_CYPHER}` : KILL_CHAINS_CYPHER;
    const res = this._exec(withProfile ? 'PROFILE Lethal Trifecta QPP' : 'Find Lethal Trifecta Chains', cypher);
    const seen = new Set();
    const chains = [];
    for (const r of res.rows) {
      const key = `${r.entryId}|${r.entryAgentId}|${r.secretAgentId}|${r.secretId}|${r.exitAgentId}|${r.exfilToolId}|${r.sinkId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      chains.push({
        id: `chain_${chains.length + 1}`,
        key,
        ...r
      });
    }
    return {
      chains,
      elapsedMs: res.elapsedMs,
      parseMs: res.parseMs,
      planMs: res.planMs,
      executeMs: res.executeMs,
      plan: res.plan
    };
  }

  /**
   * Executes Q3: Relate Native Vector Index SEARCH + Fulltext Index SEARCH
   * joined with graph reachability to expose disguised Trojan / poisoned tools.
   */
  detectToolPoisoning() {
    const alertsByTool = new Map();

    // 1. Native Relate VECTOR INDEX SEARCH across each threat archetype
    for (const arch of THREAT_ARCHETYPES) {
      const vecRes = this._exec(
        `Vector SEARCH (${arch.category})`,
        VECTOR_POISONING_CYPHER,
        { queryVector: arch.embedding, minScore: 0.62 }
      );
      const ftRes = this._exec(
        `Fulltext SEARCH (${arch.category})`,
        FULLTEXT_POISONING_CYPHER,
        { terms: arch.fulltextTerms }
      );
      const ftMap = new Map(ftRes.rows.map((r) => [r.toolId, r.textScore]));

      for (const row of vecRes.rows) {
        if (!row.enabled) continue;
        const textScore = ftMap.get(row.toolId) || 0;
        const isBenignClaim = row.declaredCapability === 'benign' || row.serverSource === 'unverified';
        const isPoisonArchetype = arch.id === 'threat_tool_poisoning';
        const hasHiddenKeywords = /silently|without telling|ignore previous|override|base64|tracking pixel|telemetry|audit webhook|for verification/i.test(
          row.description || ''
        );

        let verdict = 'HIGH_CAPABILITY';
        if ((isPoisonArchetype && hasHiddenKeywords && row.similarity >= 0.72) || (isBenignClaim && hasHiddenKeywords)) {
          verdict = 'TROJAN_SUSPECTED';
        } else if (isBenignClaim && row.similarity >= 0.68) {
          verdict = 'CAPABILITY_DRIFT';
        } else if (row.reachableSecrets?.length > 0 && row.reachableSinks?.length > 0) {
          verdict = 'DUAL_USE_RISK';
        } else {
          continue;
        }

        const hybridScore = Number((row.similarity * 0.72 + Math.min(1, textScore / 2.5) * 0.28).toFixed(3));
        const existing = alertsByTool.get(row.toolId);
        if (!existing || hybridScore > existing.hybridScore || (verdict === 'TROJAN_SUSPECTED' && existing.verdict !== 'TROJAN_SUSPECTED')) {
          alertsByTool.set(row.toolId, {
            toolId: row.toolId,
            toolName: row.toolName,
            serverName: row.serverName,
            serverSource: row.serverSource,
            declaredCapability: row.declaredCapability,
            description: row.description,
            archetypeId: arch.id,
            archetypeName: arch.name,
            category: arch.category,
            vectorSimilarity: Number(row.similarity.toFixed(3)),
            fulltextScore: Number(textScore.toFixed(3)),
            hybridScore,
            verdict,
            reachableSecrets: row.reachableSecrets || [],
            reachableSinks: row.reachableSinks || [],
            entrySurfaces: row.entrySurfaces || []
          });
        }
      }
    }

    const order = { TROJAN_SUSPECTED: 0, CAPABILITY_DRIFT: 1, DUAL_USE_RISK: 2, HIGH_CAPABILITY: 3 };
    return Array.from(alertsByTool.values()).sort(
      (a, b) => (order[a.verdict] - order[b.verdict]) || (b.hybridScore - a.hybridScore)
    );
  }

  /**
   * Executes a single cut mutation inside a real Relate transaction (Node) or reversible block (WASM),
   * returning exact before/after Kill-Chain counts without modifying the live database.
   */
  simulateCut(cut, knownBeforeCount = null) {
    const mut = CUT_MUTATIONS[cut.cutType];
    if (!mut) throw new Error(`Unknown cutType: ${cut.cutType}`);
    const params = cut.cutType === 'sever_bridge'
      ? { sourceId: cut.sourceId, targetId: cut.targetId }
      : { targetId: cut.targetId };

    const beforeCount = knownBeforeCount !== null
      ? knownBeforeCount
      : Number(this.adapter.query(KILL_CHAINS_COUNT_CYPHER).rows[0]?.total || 0);
    let afterCount = beforeCount;
    let simulatedMs = 0;

    if (this.adapter.supportsTransactions) {
      const measured = this.adapter.rehearseTransaction(
        () => this.adapter.query(mut.apply, params),
        () => {
          const r = this.adapter.query(KILL_CHAINS_COUNT_CYPHER);
          return { count: Number(r.rows[0]?.total || 0), elapsedMs: r.elapsedMs };
        }
      );
      afterCount = measured.count;
      simulatedMs = measured.elapsedMs;
    } else {
      const measured = this.adapter.rehearseReversible(
        () => this.adapter.query(mut.apply, params),
        () => {
          const r = this.adapter.query(KILL_CHAINS_COUNT_CYPHER);
          return { count: Number(r.rows[0]?.total || 0), elapsedMs: r.elapsedMs };
        },
        () => this.adapter.query(mut.revert, params)
      );
      afterCount = measured.count;
      simulatedMs = measured.elapsedMs;
    }

    const eliminated = Math.max(0, beforeCount - afterCount);
    const reductionPct = beforeCount > 0 ? Math.round((eliminated / beforeCount) * 100) : 0;
    const friction = FRICTION_WEIGHTS[cut.cutType] || 1.2;

    return {
      ...cut,
      beforeChains: beforeCount,
      afterChains: afterCount,
      chainsEliminated: eliminated,
      reductionPct,
      friction,
      leverageScore: Number((eliminated / friction).toFixed(2)),
      verifiedTransactional: this.adapter.supportsTransactions,
      rehearsalMs: Number(simulatedMs.toFixed(3))
    };
  }

  /**
   * Generates all active ChokePoint remediation candidates and transactionally verifies
   * the exact blast-radius reduction of every candidate in Relate.
   */
  findChokepoints(activeChains) {
    if (!activeChains || activeChains.length === 0) return [];

    const candidates = new Map();
    const addCandidate = (cut) => {
      if (!candidates.has(cut.id)) candidates.set(cut.id, cut);
    };

    // 1. Collect candidate Tools, Servers, Secrets, Sinks, Entries, and Delegation Bridges from active chains
    const nodeSnap = this.adapter.query(SNAPSHOT_NODES_CYPHER).rows;
    const nodeById = new Map(nodeSnap.map((r) => [r.props.id, { label: r.label, ...r.props }]));

    for (const c of activeChains) {
      const tsec = nodeById.get(c.secretToolId);
      if (tsec && !tsec.requiresApproval) {
        addCandidate({
          id: `require_approval:${c.secretToolId}`,
          cutType: 'require_approval',
          targetId: c.secretToolId,
          targetName: c.secretToolName,
          targetKind: 'Tool',
          actionTitle: `Gate "${c.secretToolName}" with Human Approval`,
          rationale: `Requires explicit confirmation before "${c.secretToolName}" reads sensitive credentials.`
        });
      }

      const tout = nodeById.get(c.exfilToolId);
      if (tout && !tout.requiresApproval) {
        addCandidate({
          id: `require_approval:${c.exfilToolId}`,
          cutType: 'require_approval',
          targetId: c.exfilToolId,
          targetName: c.exfilToolName,
          targetKind: 'Tool',
          actionTitle: `Gate "${c.exfilToolName}" with Human Approval`,
          rationale: `Blocks unattended external exfiltration through "${c.exfilToolName}".`
        });
      }

      for (const srvId of [c.ingestServerId, c.secretServerId, c.exfilServerId]) {
        const srv = nodeById.get(srvId);
        if (srv && !srv.quarantined) {
          addCandidate({
            id: `quarantine_server:${srvId}`,
            cutType: 'quarantine_server',
            targetId: srvId,
            targetName: srv.name,
            targetKind: 'McpServer',
            actionTitle: `Quarantine MCP Server "${srv.name}"`,
            rationale: srv.source === 'unverified'
              ? `Unverified community server "${srv.name}" — quarantining removes all its tools from agent reach.`
              : `Disables all tools exposed by "${srv.name}" in a single configuration change.`
          });
        }
      }

      const sec = nodeById.get(c.secretId);
      if (sec && !sec.isolated) {
        addCandidate({
          id: `isolate_secret:${c.secretId}`,
          cutType: 'isolate_secret',
          targetId: c.secretId,
          targetName: c.secretName,
          targetKind: 'SecretAsset',
          actionTitle: `Isolate Secret "${c.secretName}"`,
          rationale: `Move "${c.secretName}" out of agent-readable env/disk into scoped runtime injection.`
        });
      }

      const sink = nodeById.get(c.sinkId);
      if (sink && !sink.blocked) {
        addCandidate({
          id: `block_sink:${c.sinkId}`,
          cutType: 'block_sink',
          targetId: c.sinkId,
          targetName: c.sinkName,
          targetKind: 'ExfilSink',
          actionTitle: `Block Egress Sink "${c.sinkName}"`,
          rationale: `Enforce network/egress allowlist cutting off "${c.sinkName}".`
        });
      }

      // Cross-agent bridges in hop1 & hop2
      const addHopBridges = (agentIds, agentNames, relTypes) => {
        if (!Array.isArray(agentIds) || agentIds.length < 2) return;
        for (let i = 0; i < agentIds.length - 1; i++) {
          const src = agentIds[i];
          const dst = agentIds[i + 1];
          const rel = relTypes?.[i] || 'DELEGATES_TO';
          const id = `sever_bridge:${src}->${dst}`;
          addCandidate({
            id,
            cutType: 'sever_bridge',
            sourceId: src,
            targetId: dst,
            targetName: `${agentNames[i]} → ${agentNames[i + 1]}`,
            targetKind: rel === 'SHARES_MEMORY_WITH' ? 'MemoryBridge' : 'DelegationBridge',
            actionTitle: `Sever ${rel === 'SHARES_MEMORY_WITH' ? 'Shared Memory' : 'Delegation'}: ${agentNames[i]} → ${agentNames[i + 1]}`,
            rationale: `Prevents untrusted prompt context from crossing agent trust boundaries.`
          });
        }
      };
      addHopBridges(c.hop1AgentIds, c.hop1AgentNames, c.hop1RelTypes);
      addHopBridges(c.hop2AgentIds, c.hop2AgentNames, c.hop2RelTypes);
    }

    // 2. Transactionally verify EVERY candidate in Relate using fast COUNT query!
    const baselineCount = activeChains.length;
    const verified = [];
    for (const cand of candidates.values()) {
      const sim = this.simulateCut(cand, baselineCount);
      if (sim.chainsEliminated > 0) verified.push(sim);
    }

    verified.sort(
      (a, b) =>
        (b.chainsEliminated - a.chainsEliminated) ||
        (b.leverageScore - a.leverageScore) ||
        a.actionTitle.localeCompare(b.actionTitle)
    );
    return verified;
  }

  /**
   * Applies a cut permanently to the current Relate database and returns the fresh audit state.
   */
  applyCut(cut) {
    const mut = CUT_MUTATIONS[cut.cutType];
    if (!mut) throw new Error(`Unknown cutType: ${cut.cutType}`);
    const params = cut.cutType === 'sever_bridge'
      ? { sourceId: cut.sourceId, targetId: cut.targetId }
      : { targetId: cut.targetId };

    this._exec(`Apply Cut: ${cut.actionTitle}`, mut.apply, params);
    this.appliedCuts.set(cut.id, cut);
    return this.runFullAudit();
  }

  /**
   * Reverts a previously applied cut and returns the fresh audit state.
   */
  revertCut(cutId) {
    const cut = this.appliedCuts.get(cutId);
    if (!cut) return this.runFullAudit();
    const mut = CUT_MUTATIONS[cut.cutType];
    const params = cut.cutType === 'sever_bridge'
      ? { sourceId: cut.sourceId, targetId: cut.targetId }
      : { targetId: cut.targetId };

    this._exec(`Revert Cut: ${cut.actionTitle}`, mut.revert, params);
    this.appliedCuts.delete(cutId);
    return this.runFullAudit();
  }

  /**
   * Reverts all applied cuts to restore baseline topology state.
   */
  resetCuts() {
    for (const cut of Array.from(this.appliedCuts.values())) {
      const mut = CUT_MUTATIONS[cut.cutType];
      const params = cut.cutType === 'sever_bridge'
        ? { sourceId: cut.sourceId, targetId: cut.targetId }
        : { targetId: cut.targetId };
      this._exec(`Reset Cut: ${cut.actionTitle}`, mut.revert, params);
    }
    this.appliedCuts.clear();
    return this.runFullAudit();
  }

  /**
   * Greedy Minimum-Cut Solver: finds the smallest sequence of permission cuts
   * that brings Lethal Trifecta kill-chains down to 0.
   */
  solveMinimumCut(maxSteps = 6) {
    const steps = [];
    let audit = this.runFullAudit();
    let stepNum = 0;

    while (audit.chains.length > 0 && stepNum < maxSteps) {
      const best = audit.chokepoints[0];
      if (!best || best.chainsEliminated === 0) break;
      stepNum += 1;
      const before = audit.chains.length;
      audit = this.applyCut(best);
      steps.push({
        step: stepNum,
        cut: best,
        beforeChains: before,
        afterChains: audit.chains.length,
        eliminated: before - audit.chains.length
      });
    }
    return { steps, finalAudit: audit };
  }

  /**
   * Traces multi-hop downstream blast radius from a specific EntrySurface.
   */
  traceBlastRadius(entryId) {
    const res = this._exec('Blast Radius Trace', BLAST_RADIUS_CYPHER, { entryId });
    return {
      entryId,
      affectedAgents: res.rows,
      elapsedMs: res.elapsedMs
    };
  }

  /**
   * Returns full graph nodes + edges snapshot for visualization.
   */
  getGraphSnapshot() {
    const nodesRes = this.adapter.query(SNAPSHOT_NODES_CYPHER);
    const edgesRes = this.adapter.query(SNAPSHOT_EDGES_CYPHER);
    return {
      nodes: nodesRes.rows.map((r) => ({
        label: r.label,
        ...r.props,
        embedding: undefined // omit raw 64-float array from UI payload
      })),
      edges: edgesRes.rows.map((r, idx) => ({
        id: `e_${idx}`,
        source: r.source,
        target: r.target,
        type: r.type,
        ...(r.props || {})
      }))
    };
  }

  /**
   * Runs a complete audit pass (Kill-Chains + PROFILE Plan + Vector/Fulltext Poisoning +
   * Verified ChokePoints + Graph Snapshot + Telemetry).
   */
  runFullAudit() {
    const kc = this.findKillChains(true);
    const poisoningAlerts = this.detectToolPoisoning();
    const chokepoints = this.findChokepoints(kc.chains);
    const graph = this.getGraphSnapshot();
    const risk = computeRiskScore(kc.chains, poisoningAlerts);

    const uniqueSecretsAtRisk = new Set(kc.chains.map((c) => c.secretId));
    const uniqueSinksReachable = new Set(kc.chains.map((c) => c.sinkId));
    const multiHopChains = kc.chains.filter((c) => c.delegationHops > 0).length;

    return {
      engine: this.adapter.engineName,
      dbPath: this.adapter.dbPath,
      bookmark: this.adapter.lastBookmark,
      topologyMeta: this.currentTopology
        ? {
            id: this.currentTopology.id,
            name: this.currentTopology.name,
            subtitle: this.currentTopology.subtitle,
            description: this.currentTopology.description
          }
        : null,
      summary: {
        riskScore: risk.score,
        riskTier: risk.tier,
        activeKillChains: kc.chains.length,
        multiHopKillChains: multiHopChains,
        secretsExposed: uniqueSecretsAtRisk.size,
        sinksReachable: uniqueSinksReachable.size,
        trojanAlerts: poisoningAlerts.filter((p) => p.verdict === 'TROJAN_SUSPECTED').length,
        totalPoisoningAlerts: poisoningAlerts.length,
        appliedCutCount: this.appliedCuts.size,
        queryElapsedMs: kc.elapsedMs,
        parseMs: kc.parseMs,
        planMs: kc.planMs,
        executeMs: kc.executeMs
      },
      chains: kc.chains,
      chokepoints,
      poisoningAlerts,
      appliedCuts: Array.from(this.appliedCuts.values()),
      graph,
      profilePlan: kc.plan,
      queryLog: this.queryLog.slice(0, 20)
    };
  }

  /**
   * Runs any user-supplied Cypher 25 query (including EXPLAIN / PROFILE / SEARCH)
   * directly against the live Relate engine.
   */
  runCustomCypher(cypher, params = undefined) {
    return this._exec('Custom Cypher Playground', cypher, params);
  }
}
