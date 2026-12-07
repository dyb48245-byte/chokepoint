#!/usr/bin/env node
/**
 * ChokePoint MCP Server (Model Context Protocol — JSON-RPC 2.0 over stdio).
 *
 * Lets AI coding agents (Claude Code, Cursor, Antigravity, Codex) inspect and harden
 * their OWN MCP permission topology backed by a real Relate by Neo4j (.rl) graph.
 */

import readline from 'readline';
import { NodeRelateAdapter } from '../core/adapter-node.js';
import { ChokePointEngine } from '../core/analyzer.js';
import { SCENARIOS } from '../core/scenarios.js';
import { parseAnyConfig } from '../core/parsers.js';

const SERVER_INFO = {
  name: 'chokepoint-relate',
  version: '1.0.0'
};

export const MCP_TOOLS = [
  {
    name: 'chokepoint_load_topology',
    description:
      'Load a built-in agentic stack scenario (startup-mcp, enterprise-ci, support-swarm, personal-vault) OR parse a raw mcp.json / GitHub Actions YAML into the live Relate graph database.',
    inputSchema: {
      type: 'object',
      properties: {
        scenario: {
          type: 'string',
          enum: ['startup-mcp', 'enterprise-ci', 'support-swarm', 'personal-vault'],
          description: 'Built-in scenario id.'
        },
        configText: {
          type: 'string',
          description: 'Optional raw mcp.json, claude_desktop_config.json, or GitHub Actions YAML to parse.'
        },
        sourceName: {
          type: 'string',
          description: 'Optional label for the imported config.'
        }
      }
    }
  },
  {
    name: 'chokepoint_audit_trifecta',
    description:
      'Run the Cypher 25 multi-hop Lethal Trifecta audit on the current Relate graph, returning risk score, active attack chains across agent delegations/shared memory, and Relate query timings.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'chokepoint_find_chokepoints',
    description:
      'Transactionally rehearse (begin/rollback) every candidate permission cut in Relate to rank the highest-leverage choke points by exact kill-chains eliminated.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max ranked recommendations to return (default 8).' }
      }
    }
  },
  {
    name: 'chokepoint_simulate_cut',
    description:
      'Rehearse a specific policy cut inside a Relate transaction (rollback by default) or commit it permanently (commit=true) and return before/after kill-chain delta.',
    inputSchema: {
      type: 'object',
      required: ['cutType', 'targetId'],
      properties: {
        cutType: {
          type: 'string',
          enum: ['require_approval', 'disable_tool', 'quarantine_server', 'isolate_secret', 'block_sink', 'sanitize_entry', 'sever_bridge']
        },
        targetId: { type: 'string', description: 'Node id (or target agent id for sever_bridge).' },
        sourceId: { type: 'string', description: 'Source agent id (required only for sever_bridge).' },
        commit: { type: 'boolean', description: 'If true, commit the policy cut to the Relate store; if false (default), rollback after measuring.' }
      }
    }
  },
  {
    name: 'chokepoint_detect_poisoning',
    description:
      'Run Relate native CREATE VECTOR INDEX + SEARCH + FULLTEXT INDEX hybrid analysis to expose disguised Trojan / poisoned MCP tools.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'chokepoint_run_cypher',
    description:
      'Execute any Cypher 25 query (including EXPLAIN, PROFILE, or VECTOR/FULLTEXT SEARCH) directly against the embedded Relate graph.',
    inputSchema: {
      type: 'object',
      required: ['cypher'],
      properties: {
        cypher: { type: 'string', description: 'Cypher 25 statement to run.' },
        params: { type: 'object', description: 'Optional Cypher parameters map.' }
      }
    }
  }
];

export function createMcpHandler(engine) {
  return function handleRequest(msg) {
    const { id, method, params } = msg;

    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO
        }
      };
    }

    if (method === 'notifications/initialized') {
      return null;
    }

    if (method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOLS }
      };
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const args = params?.arguments || {};
      try {
        let payload;
        if (toolName === 'chokepoint_load_topology') {
          const topo = args.configText
            ? parseAnyConfig(args.configText, args.sourceName || 'mcp-import')
            : SCENARIOS[args.scenario || 'startup-mcp'];
          if (!topo) throw new Error(`Unknown scenario: ${args.scenario}`);
          const audit = engine.loadTopology(topo);
          payload = { loaded: audit.topologyMeta, summary: audit.summary };
        } else if (toolName === 'chokepoint_audit_trifecta') {
          const audit = engine.runFullAudit();
          payload = { summary: audit.summary, chains: audit.chains.slice(0, 20) };
        } else if (toolName === 'chokepoint_find_chokepoints') {
          const audit = engine.runFullAudit();
          payload = {
            activeKillChains: audit.summary.activeKillChains,
            chokepoints: audit.chokepoints.slice(0, args.limit || 8)
          };
        } else if (toolName === 'chokepoint_simulate_cut') {
          const cut = {
            id: `${args.cutType}:${args.sourceId ? `${args.sourceId}->` : ''}${args.targetId}`,
            cutType: args.cutType,
            sourceId: args.sourceId,
            targetId: args.targetId,
            actionTitle: `${args.cutType} (${args.targetId})`
          };
          const sim = engine.simulateCut(cut);
          if (args.commit) {
            const afterAudit = engine.applyCut(cut);
            payload = { committed: true, bookmark: afterAudit.bookmark, simulation: sim, newSummary: afterAudit.summary };
          } else {
            payload = { committed: false, rolledBack: true, simulation: sim };
          }
        } else if (toolName === 'chokepoint_detect_poisoning') {
          payload = { alerts: engine.detectToolPoisoning() };
        } else if (toolName === 'chokepoint_run_cypher') {
          const res = engine.runCustomCypher(args.cypher, args.params);
          payload = {
            columns: res.columns,
            rows: res.rows,
            elapsedMs: res.elapsedMs,
            stats: res.stats,
            plan: res.plan
          };
        } else {
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Unknown tool: ${toolName}` }
          };
        }

        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }]
          }
        };
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: `ChokePoint error: ${err.message}` }]
          }
        };
      }
    }

    if (id === undefined) return null;
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` }
    };
  };
}

export function startMcpServer({ dbPath = ':memory:', scenario = 'startup-mcp' } = {}) {
  const adapter = new NodeRelateAdapter(dbPath);
  const engine = new ChokePointEngine(adapter);
  engine.loadTopology(SCENARIOS[scenario] || SCENARIOS['startup-mcp']);
  const handle = createMcpHandler(engine);

  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const msg = JSON.parse(trimmed);
      const reply = handle(msg);
      if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`);
    } catch (err) {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: err.message } })}\n`
      );
    }
  });

  process.on('SIGINT', () => {
    adapter.close();
    process.exit(0);
  });
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}`) {
  startMcpServer();
}
