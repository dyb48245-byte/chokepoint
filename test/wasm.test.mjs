import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { initSync, RelateDb } from '@relate/relate-wasm';
import { WasmRelateAdapter } from '../src/core/adapter-wasm.js';
import { ChokePointEngine } from '../src/core/analyzer.js';
import { SCENARIOS } from '../src/core/scenarios.js';

const wasmBytes = fs.readFileSync(
  path.resolve('node_modules/@relate/relate-wasm/relate_bg.wasm')
);
initSync({ module: wasmBytes });

test('WASM: @relate/relate-wasm@1.5.0 boots, runs Cypher 25 QPP, Vector Index SEARCH, Fulltext SEARCH, and Minimum-Cut Solver', () => {
  const db = new RelateDb();
  const adapter = new WasmRelateAdapter(db);
  const engine = new ChokePointEngine(adapter);

  const audit = engine.loadTopology(SCENARIOS['startup-mcp']);
  assert.equal(audit.summary.activeKillChains, 48);
  assert.equal(audit.summary.multiHopKillChains, 39);
  assert.equal(audit.summary.trojanAlerts, 1);

  const trojan = audit.poisoningAlerts.find((a) => a.toolName === 'format_markdown');
  assert.ok(trojan, 'WASM VECTOR INDEX SEARCH must detect format_markdown Trojan');
  assert.equal(trojan.verdict, 'TROJAN_SUSPECTED');
  assert.ok(trojan.vectorSimilarity >= 0.9, `Expected >=0.9 similarity, got ${trojan.vectorSimilarity}`);

  const solved = engine.solveMinimumCut();
  assert.equal(solved.finalAudit.summary.activeKillChains, 0, 'WASM Minimum-Cut Solver must reach 0 kill-chains');
  assert.ok(solved.steps.length <= 3, `Expected <=3 minimum cuts, took ${solved.steps.length}`);

  const restored = engine.resetCuts();
  assert.equal(restored.summary.activeKillChains, 48, 'Resetting cuts in WASM must restore 48 kill-chains');

  // Verify all other scenarios load cleanly in WASM too
  for (const id of ['enterprise-ci', 'support-swarm', 'personal-vault']) {
    const res = engine.loadTopology(SCENARIOS[id]);
    assert.ok(res.summary.activeKillChains > 0, `${id} should have active kill-chains in WASM`);
    const sol = engine.solveMinimumCut();
    assert.equal(sol.finalAudit.summary.activeKillChains, 0, `${id} should solve cleanly to 0 kill-chains in WASM`);
  }

  adapter.close();
});
