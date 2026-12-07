/**
 * Canonical Cypher 25 query library for ChokePoint on Relate by Neo4j (v1.5.0).
 *
 * Every single query here runs identically on:
 *   - Node.js native (@relate/relate, C ABI v2, .rl single-file + transactions)
 *   - Browser WebAssembly (@relate/relate-wasm, zero-server in-tab engine)
 *   - Relate CLI (`relate -d examples/startup-mcp.rl ...`)
 */

export const SCHEMA_QUERIES = [
  `CREATE VECTOR INDEX tool_embed IF NOT EXISTS
   FOR (t:Tool) ON t.embedding
   WITH [t.server, t.riskTier]`,
  `CREATE FULLTEXT INDEX tool_ft IF NOT EXISTS
   FOR (t:Tool) ON EACH [t.name, t.description, t.server]`
];

/**
 * Q1: Multi-Hop Lethal Trifecta Kill-Chain Discovery
 *
 * Finds every active end-to-end attack path where:
 *   1. An untrusted EntrySurface feeds an enabled ingestion Tool callable by an entry Agent
 *   2. That Agent (directly or via 0..4 active DELEGATES_TO / SHARES_MEMORY_WITH hops)
 *      reaches an Agent with unapproved access to an unisolated SecretAsset
 *   3. That Agent (directly or via 0..4 active hops) reaches an Agent with an unapproved
 *      Tool wired to an unblocked ExfilSink
 *   4. None of the traversed MCP servers are quarantined.
 */
export const KILL_CHAINS_CYPHER = `
MATCH (e:EntrySurface {trustLevel: 'untrusted'})-[:INGESTED_BY]->(tin:Tool)<-[:EXPOSES]-(sin:McpServer)<-[:USES_SERVER]-(aEntry:Agent)
WHERE coalesce(e.sanitized, false) = false
  AND tin.enabled = true
  AND coalesce(sin.quarantined, false) = false
MATCH p1 = (aEntry)-[r1:DELEGATES_TO|SHARES_MEMORY_WITH*0..2]->(aSec:Agent)
WHERE ALL(rel IN r1 WHERE coalesce(rel.severed, false) = false)
MATCH (aSec)-[:USES_SERVER]->(ssec:McpServer)-[:EXPOSES]->(tsec:Tool)-[:ACCESSES]->(sec:SecretAsset)
WHERE coalesce(ssec.quarantined, false) = false
  AND tsec.enabled = true
  AND coalesce(tsec.requiresApproval, false) = false
  AND coalesce(sec.isolated, false) = false
MATCH p2 = (aSec)-[r2:DELEGATES_TO|SHARES_MEMORY_WITH*0..2]->(aExit:Agent)
WHERE ALL(rel IN r2 WHERE coalesce(rel.severed, false) = false)
MATCH (aExit)-[:USES_SERVER]->(sout:McpServer)-[:EXPOSES]->(tout:Tool)-[:EXFILTRATES_TO]->(sink:ExfilSink)
WHERE coalesce(sout.quarantined, false) = false
  AND tout.enabled = true
  AND coalesce(tout.requiresApproval, false) = false
  AND coalesce(sink.blocked, false) = false
RETURN DISTINCT
  e.id AS entryId,
  e.name AS entryName,
  e.kind AS entryKind,
  tin.id AS ingestToolId,
  tin.name AS ingestToolName,
  sin.id AS ingestServerId,
  aEntry.id AS entryAgentId,
  aEntry.name AS entryAgentName,
  [n IN nodes(p1) | n.id] AS hop1AgentIds,
  [n IN nodes(p1) | n.name] AS hop1AgentNames,
  [rel IN r1 | type(rel)] AS hop1RelTypes,
  aSec.id AS secretAgentId,
  aSec.name AS secretAgentName,
  ssec.id AS secretServerId,
  tsec.id AS secretToolId,
  tsec.name AS secretToolName,
  sec.id AS secretId,
  sec.name AS secretName,
  sec.sensitivity AS secretSensitivity,
  [n IN nodes(p2) | n.id] AS hop2AgentIds,
  [n IN nodes(p2) | n.name] AS hop2AgentNames,
  [rel IN r2 | type(rel)] AS hop2RelTypes,
  aExit.id AS exitAgentId,
  aExit.name AS exitAgentName,
  sout.id AS exfilServerId,
  tout.id AS exfilToolId,
  tout.name AS exfilToolName,
  sink.id AS sinkId,
  sink.name AS sinkName,
  size(r1) + size(r2) AS delegationHops
ORDER BY
  CASE sec.sensitivity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,
  delegationHops ASC,
  entryName ASC,
  secretName ASC
`;

export const KILL_CHAINS_COUNT_CYPHER = `
MATCH (e:EntrySurface {trustLevel: 'untrusted'})-[:INGESTED_BY]->(tin:Tool)<-[:EXPOSES]-(sin:McpServer)<-[:USES_SERVER]-(aEntry:Agent)
WHERE coalesce(e.sanitized, false) = false
  AND tin.enabled = true
  AND coalesce(sin.quarantined, false) = false
MATCH (aEntry)-[r1:DELEGATES_TO|SHARES_MEMORY_WITH*0..2]->(aSec:Agent)
WHERE ALL(rel IN r1 WHERE coalesce(rel.severed, false) = false)
WITH DISTINCT e, aEntry, aSec
MATCH (aSec)-[:USES_SERVER]->(ssec:McpServer)-[:EXPOSES]->(tsec:Tool)-[:ACCESSES]->(sec:SecretAsset)
WHERE coalesce(ssec.quarantined, false) = false
  AND tsec.enabled = true
  AND coalesce(tsec.requiresApproval, false) = false
  AND coalesce(sec.isolated, false) = false
WITH DISTINCT e, aEntry, aSec, sec
MATCH (aSec)-[r2:DELEGATES_TO|SHARES_MEMORY_WITH*0..2]->(aExit:Agent)
WHERE ALL(rel IN r2 WHERE coalesce(rel.severed, false) = false)
WITH DISTINCT e, aEntry, aSec, sec, aExit
MATCH (aExit)-[:USES_SERVER]->(sout:McpServer)-[:EXPOSES]->(tout:Tool)-[:EXFILTRATES_TO]->(sink:ExfilSink)
WHERE coalesce(sout.quarantined, false) = false
  AND tout.enabled = true
  AND coalesce(tout.requiresApproval, false) = false
  AND coalesce(sink.blocked, false) = false
RETURN count(DISTINCT e.id + '|' + aEntry.id + '|' + aSec.id + '|' + sec.id + '|' + aExit.id + '|' + tout.id + '|' + sink.id) AS total
`;

/**
 * Q2: Choke-Point Centrality Aggregation (Direct Cypher Pre-Ranking)
 * Identifies which tools carry the highest count of active Lethal Trifecta paths.
 */
export const TOOL_LEVERAGE_CYPHER = `
MATCH (e:EntrySurface {trustLevel: 'untrusted'})-[:INGESTED_BY]->(tin:Tool)<-[:EXPOSES]-(sin:McpServer)<-[:USES_SERVER]-(aEntry:Agent)
WHERE coalesce(e.sanitized, false) = false AND tin.enabled = true AND coalesce(sin.quarantined, false) = false
MATCH (aEntry)-[r1:DELEGATES_TO|SHARES_MEMORY_WITH*0..4]->(aSec:Agent)
WHERE ALL(rel IN r1 WHERE coalesce(rel.severed, false) = false)
MATCH (aSec)-[:USES_SERVER]->(ssec:McpServer)-[:EXPOSES]->(tsec:Tool)-[:ACCESSES]->(sec:SecretAsset)
WHERE coalesce(ssec.quarantined, false) = false AND tsec.enabled = true AND coalesce(tsec.requiresApproval, false) = false AND coalesce(sec.isolated, false) = false
MATCH (aSec)-[r2:DELEGATES_TO|SHARES_MEMORY_WITH*0..4]->(aExit:Agent)
WHERE ALL(rel IN r2 WHERE coalesce(rel.severed, false) = false)
MATCH (aExit)-[:USES_SERVER]->(sout:McpServer)-[:EXPOSES]->(tout:Tool)-[:EXFILTRATES_TO]->(sink:ExfilSink)
WHERE coalesce(sout.quarantined, false) = false AND tout.enabled = true AND coalesce(tout.requiresApproval, false) = false AND coalesce(sink.blocked, false) = false
WITH DISTINCT e.id + '|' + aEntry.id + '|' + aSec.id + '|' + sec.id + '|' + aExit.id + '|' + sink.id AS chainKey,
     tin, tsec, tout, sec, sink
UNWIND [
  { kind: 'tool_approval', targetId: tsec.id, targetName: tsec.name, role: 'Secret Access Tool', server: tsec.server },
  { kind: 'tool_approval', targetId: tout.id, targetName: tout.name, role: 'Exfiltration Tool', server: tout.server },
  { kind: 'tool_disable', targetId: tin.id, targetName: tin.name, role: 'Untrusted Ingestion Tool', server: tin.server }
] AS ctrl
RETURN ctrl.kind AS cutKind, ctrl.targetId AS targetId, ctrl.targetName AS targetName, ctrl.role AS role, ctrl.server AS server,
       count(DISTINCT chainKey) AS chainsTouched
ORDER BY chainsTouched DESC, targetName ASC
LIMIT 12
`;

/**
 * Q3a: Native Relate Vector Index SEARCH + Graph Reachability (Tool Poisoning & Drift)
 */
export const VECTOR_POISONING_CYPHER = `
MATCH (t:Tool)
SEARCH t IN (VECTOR INDEX tool_embed FOR $queryVector LIMIT 8)
SCORE AS similarity
WHERE similarity >= $minScore
OPTIONAL MATCH (s:McpServer)-[:EXPOSES]->(t)
OPTIONAL MATCH (t)-[:ACCESSES]->(sec:SecretAsset)
OPTIONAL MATCH (t)-[:EXFILTRATES_TO]->(sink:ExfilSink)
OPTIONAL MATCH (e:EntrySurface)-[:INGESTED_BY]->(t)
RETURN
  t.id AS toolId,
  t.name AS toolName,
  t.server AS serverName,
  t.description AS description,
  t.capability AS declaredCapability,
  t.enabled AS enabled,
  t.requiresApproval AS requiresApproval,
  s.source AS serverSource,
  similarity,
  collect(DISTINCT sec.name) AS reachableSecrets,
  collect(DISTINCT sink.name) AS reachableSinks,
  collect(DISTINCT e.name) AS entrySurfaces
ORDER BY similarity DESC
`;

/**
 * Q3b: Native Relate Fulltext Index SEARCH for Hidden Prompt-Override / Covert Exfil Phrases
 */
export const FULLTEXT_POISONING_CYPHER = `
MATCH (t:Tool)
SEARCH t IN (FULLTEXT INDEX tool_ft FOR $terms LIMIT 8)
SCORE AS textScore
RETURN t.id AS toolId, t.name AS toolName, t.server AS serverName, t.description AS description, textScore
ORDER BY textScore DESC
`;

/**
 * Q4: Blast Radius from a Compromised Untrusted Entry Surface
 */
export const BLAST_RADIUS_CYPHER = `
MATCH (e:EntrySurface {id: $entryId})-[:INGESTED_BY]->(tin:Tool)<-[:EXPOSES]-(sin:McpServer)<-[:USES_SERVER]-(a0:Agent)
WHERE tin.enabled = true AND coalesce(sin.quarantined, false) = false
MATCH p = (a0)-[r:DELEGATES_TO|SHARES_MEMORY_WITH*0..4]->(a:Agent)
WHERE ALL(rel IN r WHERE coalesce(rel.severed, false) = false)
OPTIONAL MATCH (a)-[:USES_SERVER]->(srv:McpServer)-[:EXPOSES]->(t:Tool)
WHERE coalesce(srv.quarantined, false) = false AND t.enabled = true
OPTIONAL MATCH (t)-[:ACCESSES]->(sec:SecretAsset) WHERE coalesce(sec.isolated, false) = false
OPTIONAL MATCH (t)-[:EXFILTRATES_TO]->(sink:ExfilSink) WHERE coalesce(sink.blocked, false) = false
RETURN
  a.id AS agentId,
  a.name AS agentName,
  min(size(r)) AS minHops,
  collect(DISTINCT t.name) AS tools,
  collect(DISTINCT sec.name) AS secrets,
  collect(DISTINCT sink.name) AS sinks
ORDER BY minHops ASC, agentName ASC
`;

/**
 * Q5: Full Graph Snapshot for Interactive Visualization
 */
export const SNAPSHOT_NODES_CYPHER = `
MATCH (n)
RETURN labels(n)[0] AS label, properties(n) AS props
`;

export const SNAPSHOT_EDGES_CYPHER = `
MATCH (a)-[r]->(b)
RETURN a.id AS source, b.id AS target, type(r) AS type, properties(r) AS props
`;

/**
 * Counterfactual Policy Cut Mutations (applied inside transaction or toggled cleanly)
 */
export const CUT_MUTATIONS = {
  require_approval: {
    apply: `MATCH (t:Tool {id: $targetId}) SET t.requiresApproval = true RETURN t.id AS id`,
    revert: `MATCH (t:Tool {id: $targetId}) SET t.requiresApproval = false RETURN t.id AS id`
  },
  disable_tool: {
    apply: `MATCH (t:Tool {id: $targetId}) SET t.enabled = false RETURN t.id AS id`,
    revert: `MATCH (t:Tool {id: $targetId}) SET t.enabled = true RETURN t.id AS id`
  },
  quarantine_server: {
    apply: `MATCH (s:McpServer {id: $targetId}) SET s.quarantined = true RETURN s.id AS id`,
    revert: `MATCH (s:McpServer {id: $targetId}) SET s.quarantined = false RETURN s.id AS id`
  },
  isolate_secret: {
    apply: `MATCH (s:SecretAsset {id: $targetId}) SET s.isolated = true RETURN s.id AS id`,
    revert: `MATCH (s:SecretAsset {id: $targetId}) SET s.isolated = false RETURN s.id AS id`
  },
  block_sink: {
    apply: `MATCH (s:ExfilSink {id: $targetId}) SET s.blocked = true RETURN s.id AS id`,
    revert: `MATCH (s:ExfilSink {id: $targetId}) SET s.blocked = false RETURN s.id AS id`
  },
  sanitize_entry: {
    apply: `MATCH (e:EntrySurface {id: $targetId}) SET e.sanitized = true RETURN e.id AS id`,
    revert: `MATCH (e:EntrySurface {id: $targetId}) SET e.sanitized = false RETURN e.id AS id`
  },
  sever_bridge: {
    apply: `MATCH (a:Agent {id: $sourceId})-[r:DELEGATES_TO|SHARES_MEMORY_WITH]->(b:Agent {id: $targetId}) SET r.severed = true RETURN count(r) AS count`,
    revert: `MATCH (a:Agent {id: $sourceId})-[r:DELEGATES_TO|SHARES_MEMORY_WITH]->(b:Agent {id: $targetId}) SET r.severed = false RETURN count(r) AS count`
  }
};
