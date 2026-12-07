#!/usr/bin/env node
/**
 * ChokePoint CLI — AI Agent & MCP Lethal Trifecta Kill-Chain Auditor on Relate by Neo4j.
 *
 * Commands:
 *   chokepoint audit [--scenario <id> | --config <file>] [--db <file.rl>] [--json]
 *   chokepoint solve [--scenario <id> | --config <file>] [--db <file.rl>] [--json]
 *   chokepoint scan <dir> [--db <file.rl>] [--json]
 *   chokepoint query --db <file.rl> "<cypher>"
 *   chokepoint export-cypher [--scenario <id> | --config <file>]
 *   chokepoint mcp [--db <file.rl>] [--scenario <id>]
 */

import fs from 'fs';
import path from 'path';
import { NodeRelateAdapter } from '../src/core/adapter-node.js';
import { ChokePointEngine } from '../src/core/analyzer.js';
import { SCENARIOS } from '../src/core/scenarios.js';
import { parseAnyConfig, exportTopologyToCypher } from '../src/core/parsers.js';
import { startMcpServer } from '../src/mcp/server.mjs';

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i += 1;
      }
    } else if (a === '-d' && argv[i + 1]) {
      flags.db = argv[i + 1];
      i += 1;
    } else {
      positional.push(a);
    }
  }
  return { command: positional[0] || 'help', positional: positional.slice(1), flags };
}

function scanDirectoryForConfigs(dir) {
  const absDir = path.resolve(dir);
  const candidates = [
    'mcp.json',
    '.cursor/mcp.json',
    '.vscode/mcp.json',
    'claude_desktop_config.json',
    'mcp_config.json',
    'examples/sample-mcp.json'
  ];
  const foundMcp = [];
  for (const rel of candidates) {
    const p = path.join(absDir, rel);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) {
      foundMcp.push(p);
    }
  }
  const wfDir = path.join(absDir, '.github', 'workflows');
  const foundWf = [];
  if (fs.existsSync(wfDir) && fs.statSync(wfDir).isDirectory()) {
    for (const f of fs.readdirSync(wfDir)) {
      if (/\.ya?ml$/i.test(f)) foundWf.push(path.join(wfDir, f));
    }
  }
  return { foundMcp, foundWf };
}

function resolveTopology(flags, scanTarget = null) {
  if (flags.config) {
    const raw = fs.readFileSync(path.resolve(flags.config), 'utf8');
    return parseAnyConfig(raw, path.basename(flags.config));
  }
  if (scanTarget) {
    const { foundMcp, foundWf } = scanDirectoryForConfigs(scanTarget);
    if (foundMcp.length > 0) {
      const raw = fs.readFileSync(foundMcp[0], 'utf8');
      return parseAnyConfig(raw, path.relative(process.cwd(), foundMcp[0]) || path.basename(foundMcp[0]));
    }
    if (foundWf.length > 0) {
      const raw = fs.readFileSync(foundWf[0], 'utf8');
      return parseAnyConfig(raw, path.relative(process.cwd(), foundWf[0]) || path.basename(foundWf[0]));
    }
    throw new Error(
      `No mcp.json, claude_desktop_config.json, or .github/workflows/*.yml found in ${path.resolve(scanTarget)}. Pass --config <file> or --scenario startup-mcp.`
    );
  }
  const scenId = flags.scenario || 'startup-mcp';
  const scen = SCENARIOS[scenId];
  if (!scen) {
    throw new Error(`Unknown scenario "${scenId}". Available: ${Object.keys(SCENARIOS).join(', ')}`);
  }
  return scen;
}

function printAuditReport(audit) {
  const s = audit.summary;
  console.log('');
  console.log('========================================================================');
  console.log(`  CHOKEPOINT — Relate by Neo4j Lethal Trifecta Auditor`);
  console.log(`  Engine:   ${audit.engine}`);
  console.log(`  Store:    ${audit.dbPath}`);
  console.log(`  Topology: ${audit.topologyMeta?.name || 'Custom'}`);
  console.log('========================================================================');
  console.log(
    `  RISK SCORE: ${s.riskScore}/100 [${s.riskTier}]  |  Kill-Chains: ${s.activeKillChains} (${s.multiHopKillChains} multi-hop)  |  Secrets at Risk: ${s.secretsExposed}  |  Trojan Alerts: ${s.trojanAlerts}`
  );
  console.log(
    `  Relate Cypher 25 Timing: ${s.queryElapsedMs} ms (parse ${s.parseMs} ms / plan ${s.planMs} ms / exec ${s.executeMs} ms)`
  );
  console.log('');

  if (audit.poisoningAlerts.length > 0) {
    console.log('  [VECTOR + FULLTEXT TOOL-POISONING ALERTS — Relate VECTOR INDEX SEARCH]');
    for (const a of audit.poisoningAlerts.slice(0, 5)) {
      console.log(
        `    * [${a.verdict}] ${a.toolName} (${a.serverName}) — vector sim=${a.vectorSimilarity}, fulltext=${a.fulltextScore} -> ${a.archetypeName}`
      );
    }
    console.log('');
  }

  console.log('  [TOP VERIFIED CHOKEPOINTS — Transactional begin()/rollback() Rehearsal]');
  if (audit.chokepoints.length === 0) {
    console.log('    No active Lethal Trifecta kill-chains detected. Stack is SAFE.');
  } else {
    for (const [idx, cp] of audit.chokepoints.slice(0, 6).entries()) {
      console.log(
        `    #${idx + 1}  [-${cp.chainsEliminated} chains | -${cp.reductionPct}% | ${cp.rehearsalMs}ms]  ${cp.actionTitle}`
      );
    }
  }
  console.log('');

  if (audit.chains.length > 0) {
    console.log(`  [SAMPLE ACTIVE LETHAL TRIFECTA KILL-CHAINS (${Math.min(5, audit.chains.length)} of ${audit.chains.length})]`);
    for (const c of audit.chains.slice(0, 5)) {
      const agentRoute = [...new Set([...(c.hop1AgentNames || []), ...(c.hop2AgentNames || [])])].join(' -> ');
      console.log(
        `    - [${c.secretSensitivity.toUpperCase()} | ${c.delegationHops} agent hops] ${c.entryName} -> (${c.ingestToolName}) -> [${agentRoute}] -> (${c.secretToolName} -> ${c.secretName}) -> (${c.exfilToolName} -> ${c.sinkName})`
      );
    }
    console.log('');
  }
}

async function main() {
  const { command, positional, flags } = parseArgs(process.argv.slice(2));

  if (command === 'help' || flags.help) {
    console.log(`
ChokePoint — Find the single permission cut that breaks every AI agent kill-chain.
Powered by Relate by Neo4j (@relate/relate@1.5.0).

Usage:
  chokepoint audit [--scenario startup-mcp|enterprise-ci|support-swarm|personal-vault | --config <file>] [--db <file.rl>] [--json]
  chokepoint solve [--scenario <id> | --config <file>] [--db <file.rl>] [--json]
  chokepoint scan <dir> [--db <file.rl>] [--json]
  chokepoint query --db <file.rl> "<CYPHER>"
  chokepoint export-cypher [--scenario <id> | --config <file>]
  chokepoint mcp [--db <file.rl>] [--scenario <id>]
`);
    return;
  }

  if (command === 'mcp') {
    startMcpServer({ dbPath: flags.db || ':memory:', scenario: flags.scenario || 'startup-mcp' });
    return;
  }

  if (command === 'export-cypher') {
    const topo = resolveTopology(flags);
    console.log(exportTopologyToCypher(topo));
    return;
  }

  if (command === 'query') {
    const dbPath = flags.db || 'examples/startup-mcp.rl';
    const cypher = positional.join(' ');
    if (!cypher) throw new Error('Provide a Cypher query string.');
    const adapter = new NodeRelateAdapter(dbPath, { readOnly: true });
    try {
      const res = adapter.query(cypher);
      console.log(JSON.stringify({ rows: res.rows, elapsedMs: res.elapsedMs, columns: res.columns }, null, 2));
    } finally {
      adapter.close();
    }
    return;
  }

  if (command === 'audit' || command === 'scan' || command === 'solve') {
    const topo = resolveTopology(flags, command === 'scan' ? (positional[0] || '.') : null);
    const dbPath = flags.db || ':memory:';
    if (dbPath !== ':memory:' && fs.existsSync(dbPath)) {
      fs.unlinkSync(dbPath);
    }
    const adapter = new NodeRelateAdapter(dbPath);
    try {
      const engine = new ChokePointEngine(adapter);
      const audit = engine.loadTopology(topo);

      if (command === 'solve') {
        const solved = engine.solveMinimumCut();
        if (flags.json) {
          console.log(JSON.stringify({ initialSummary: audit.summary, steps: solved.steps, finalSummary: solved.finalAudit.summary }, null, 2));
        } else {
          printAuditReport(audit);
          console.log('  [MINIMUM-CUT REMEDIATION PLAN]');
          for (const st of solved.steps) {
            console.log(`    Step ${st.step}: ${st.cut.actionTitle}  (${st.beforeChains} -> ${st.afterChains} chains, -${st.eliminated})`);
          }
          console.log(`    Final State: ${solved.finalAudit.summary.activeKillChains} kill-chains | Risk Score ${solved.finalAudit.summary.riskScore}/100 [${solved.finalAudit.summary.riskTier}]`);
          console.log('');
        }
      } else if (flags.json) {
        console.log(JSON.stringify(audit, null, 2));
      } else {
        printAuditReport(audit);
      }
    } finally {
      adapter.close();
    }
    return;
  }

  throw new Error(`Unknown command "${command}". Run "chokepoint help" for usage.`);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
