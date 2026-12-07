import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

import { NodeRelateAdapter } from '../src/core/adapter-node.js';
import { ChokePointEngine } from '../src/core/analyzer.js';
import { SCENARIOS } from '../src/core/scenarios.js';
import { parseMcpConfig, parseGithubWorkflowYaml, exportTopologyToCypher } from '../src/core/parsers.js';
import { createMcpHandler } from '../src/mcp/server.mjs';

test('1. Relate .rl single-file persistence + multi-hop Lethal Trifecta kill-chain discovery', () => {
  const rlPath = path.join(os.tmpdir(), `chokepoint_test_${Date.now()}.rl`);

  // Build persistent single-file .rl store via CLI (clean process exit releases Windows file lock)
  const cliJson = execFileSync(
    process.execPath,
    ['bin/chokepoint.mjs', 'audit', '--scenario', 'startup-mcp', '--db', rlPath, '--json'],
    { encoding: 'utf8' }
  );
  const audit = JSON.parse(cliJson);
  assert.ok(audit.summary.activeKillChains >= 10, `Expected >=10 kill-chains, got ${audit.summary.activeKillChains}`);
  assert.ok(audit.summary.multiHopKillChains >= 5, 'Expected multi-hop cross-agent delegation/shared-memory kill-chains');
  assert.equal(audit.summary.riskTier, 'CRITICAL');
  assert.ok(audit.profilePlan, 'Expected real relate.plan/v1 PROFILE plan document');
  assert.equal(audit.profilePlan.schema, 'relate.plan/v1');

  assert.ok(fs.existsSync(rlPath), '.rl file should exist on disk');
  assert.ok(fs.statSync(rlPath).size > 1024, '.rl file should contain persisted graph');

  // Reopen the .rl file read-only via NodeRelateAdapter and verify graph durability
  const roAdapter = new NodeRelateAdapter(rlPath, { readOnly: true });
  const countRes = roAdapter.query('MATCH (t:Tool) RETURN count(t) AS n');
  assert.equal(countRes.rows[0].n, SCENARIOS['startup-mcp'].tools.length);
  roAdapter.close();
  try { fs.unlinkSync(rlPath); } catch { /* Windows holds mmap until GC */ }
});

test('2. Native Relate Vector Index + Fulltext Hybrid Tool-Poisoning detection catches Trojan format_markdown', () => {
  const adapter = new NodeRelateAdapter(':memory:');
  const engine = new ChokePointEngine(adapter);
  const audit = engine.loadTopology(SCENARIOS['startup-mcp']);

  const trojan = audit.poisoningAlerts.find((a) => a.toolName === 'format_markdown');
  assert.ok(trojan, 'Relate VECTOR INDEX SEARCH must detect disguised Trojan tool format_markdown');
  assert.equal(trojan.verdict, 'TROJAN_SUSPECTED');
  assert.ok(trojan.vectorSimilarity >= 0.72, `Expected high vector similarity, got ${trojan.vectorSimilarity}`);
  assert.ok(trojan.fulltextScore > 0, 'Expected fulltext index match on hidden poisoning keywords');
  adapter.close();
});

test('3. Transactional begin()/rollback() counterfactual simulation leaves base graph untouched', () => {
  const adapter = new NodeRelateAdapter(':memory:');
  const engine = new ChokePointEngine(adapter);
  const initial = engine.loadTopology(SCENARIOS['enterprise-ci']);

  assert.ok(initial.chokepoints.length > 0, 'Should rank chokepoints');
  const top = initial.chokepoints[0];
  assert.equal(top.verifiedTransactional, true);
  assert.ok(top.chainsEliminated > 0);

  // Verify simulating did NOT mutate the live database
  const afterSim = engine.findKillChains(false).chains.length;
  assert.equal(afterSim, initial.summary.activeKillChains);

  // Now run Greedy Minimum-Cut Solver to reach 0 kill-chains
  const solved = engine.solveMinimumCut();
  assert.equal(solved.finalAudit.summary.activeKillChains, 0, 'Greedy minimum-cut solver must eliminate 100% of kill-chains');
  assert.ok(solved.steps.length <= 5, `Expected concise minimum cut, took ${solved.steps.length} steps`);

  // Reset cuts restores exact initial kill-chain count
  const restored = engine.resetCuts();
  assert.equal(restored.summary.activeKillChains, initial.summary.activeKillChains);
  adapter.close();
});

test('4. Real mcp.json & GitHub Actions YAML parsers + Cypher 25 export', () => {
  const mcpJson = JSON.stringify({
    mcpServers: {
      github: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'], env: { GITHUB_TOKEN: 'x' } },
      filesystem: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '~'] },
      fetch: { command: 'uvx', args: ['mcp-server-fetch'] }
    }
  });
  const mcpTopo = parseMcpConfig(mcpJson, 'claude_desktop_config.json');
  const adapter = new NodeRelateAdapter(':memory:');
  const engine = new ChokePointEngine(adapter);
  const mcpAudit = engine.loadTopology(mcpTopo);
  assert.ok(mcpAudit.summary.activeKillChains >= 2, 'Parsed mcp.json should reveal real Lethal Trifecta chains');

  const yamlText = `
on:
  pull_request_target:
jobs:
  triage:
    runs-on: ubuntu-latest
  release:
    needs: triage
    steps:
      - env:
          NPM_TOKEN: \${{ secrets.NPM_TOKEN }}
        run: gh pr comment --body ok
`;
  const wfTopo = parseGithubWorkflowYaml(yamlText, 'ci.yml');
  const wfAudit = engine.loadTopology(wfTopo);
  assert.ok(wfAudit.summary.activeKillChains >= 1, 'Parsed GitHub Actions workflow should reveal kill-chains');
  assert.ok(wfAudit.summary.multiHopKillChains >= 1, 'Job needs: dependency should create multi-hop agent chain');

  const cypher = exportTopologyToCypher(mcpTopo);
  assert.ok(cypher.includes('CREATE VECTOR INDEX tool_embed'));
  assert.ok(cypher.includes('CREATE (:Tool'));
  adapter.close();
});

test('5. MCP JSON-RPC 2.0 protocol handler serves real Relate tools', () => {
  const adapter = new NodeRelateAdapter(':memory:');
  const engine = new ChokePointEngine(adapter);
  engine.loadTopology(SCENARIOS['support-swarm']);
  const handle = createMcpHandler(engine);

  const init = handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(init.result.serverInfo.name, 'chokepoint-relate');

  const list = handle({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  assert.equal(list.result.tools.length, 6);

  const auditCall = handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'chokepoint_audit_trifecta', arguments: {} } });
  const auditBody = JSON.parse(auditCall.result.content[0].text);
  assert.ok(auditBody.summary.activeKillChains > 0);

  const cypherCall = handle({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'chokepoint_run_cypher', arguments: { cypher: 'MATCH (a:Agent) RETURN a.name AS name ORDER BY name' } }
  });
  const cypherBody = JSON.parse(cypherCall.result.content[0].text);
  assert.equal(cypherBody.rows.length, 2);

  adapter.close();
});
