# ChokePoint

**Find the single permission cut that breaks every AI agent Lethal Trifecta kill-chain — powered by [Relate by Neo4j](https://github.com/relatedb/relate).**

[![Live WASM Demo](https://img.shields.io/badge/Live%20Demo-Relate%20WASM%20v1.5.0-10b981?style=for-the-badge)](https://dyb48245-byte.github.io/chokepoint/)
[![Relate by Neo4j](https://img.shields.io/badge/Engine-Relate%20by%20Neo4j%201.5.0-38bdf8?style=for-the-badge)](https://github.com/relatedb/relate)
[![License: MIT](https://img.shields.io/badge/License-MIT-a78bfa?style=for-the-badge)](LICENSE)

> **Built for the [Relate by Neo4j Hackathon 2026](https://relate.devpost.com/) ("Context, Connected").**
> Zero server, zero external API keys, 100% local privacy. Runs identically in your browser via **`@relate/relate-wasm@1.5.0`** and locally as a CLI, single-file `.rl` database, and MCP Server via **`@relate/relate@1.5.0`**.

---

## Why This Must Be a Graph

Modern AI coding agents (Claude Code, Cursor, GitHub Actions bots, LangGraph swarms) mount 5–15 MCP servers, shared memories, and subagents. **Every single tool looks harmless in isolation:**

- `github_get_issue` just reads public issues (**Untrusted Entry Surface**).
- `fs_read_file` or `postgres_query` just reads local files / DB rows (**Private Secret Access**).
- `github_post_comment`, `fetch_url`, or `bash_exec` just talks to the network (**External Exfiltration Sink**).

Flat JSON configs (`claude_desktop_config.json`, `.cursor/mcp.json`, `.github/workflows/*.yml`) cannot see **multi-hop composition** — where an untrusted GitHub issue enters `PR Triage Subagent`, flows across `DELEGATES_TO` or `SHARES_MEMORY_WITH` into `Claude Code`, reads `~/.ssh/id_rsa` or `STRIPE_LIVE_KEY`, and exfiltrates out through a public PR comment or a disguised community MCP tool.

**ChokePoint models your entire agentic stack inside one embedded Relate graph** so you can:
1. **Expose every multi-hop Lethal Trifecta kill-chain** in milliseconds with Cypher 25 variable-length traversals.
2. **Catch disguised Trojan / poisoned MCP tools** using **Relate's native `CREATE VECTOR INDEX` + `SEARCH ... IN (VECTOR INDEX ...)` + `CREATE FULLTEXT INDEX`** — zero external LLM or embedding API keys required.
3. **Find the exact Minimum-Cut ChokePoint** via **transactional counterfactual rehearsal** (`begin()` → apply permission cut → recount kill-chains → `rollback()`), proving which 1–2 config changes eliminate 100% of kill-chains with lowest developer friction.

---

## Live Zero-Install Browser Demo (`@relate/relate-wasm`)

👉 **[Launch ChokePoint Live in Your Browser](https://dyb48245-byte.github.io/chokepoint/)**

- **Real Rust Relate v1.5.0 compiled to WebAssembly** running right in your tab — nothing to install, no API key needed, and your configs never leave your browser.
- Switch between **4 realistic scenarios** (*Startup Dev Machine*, *Enterprise CI/CD Fleet*, *Support & Billing Swarm*, *Personal Vault Agent*) **OR drop/paste your own real `claude_desktop_config.json`, `.cursor/mcp.json`, or `.github/workflows/*.yml`**.

### Screenshots

| Initial Audit: 48 Multi-Hop Kill-Chains + Ranked ChokePoints | Auto-Solve Minimum Cut: 48 → 0 Kill-Chains in 2 Cuts |
| :---: | :---: |
| ![Initial Dashboard](docs/screenshots/dashboard-initial.png) | ![Auto-Solve Neutralized](docs/screenshots/autosolve-safe.png) |

| Relate Native Vector + Fulltext Tool-Poisoning Detector (`0.977` Cosine Sim) | Live Cypher 25 Playground + `relate.plan/v1` PROFILE Tree |
| :---: | :---: |
| ![Vector Poisoning Detection](docs/screenshots/vector-poisoning.png) | ![Cypher 25 Playground and PROFILE Plan](docs/screenshots/cypher-plan.png) |

---

## How ChokePoint Uses Relate by Neo4j (`v1.5.0`)

| Relate Capability | How ChokePoint Uses It |
| :--- | :--- |
| **Cypher 25 Multi-Hop Traversals** | Discovers 0..4-hop Lethal Trifecta chains across `INGESTED_BY`, `USES_SERVER`, `EXPOSES`, `DELEGATES_TO`, `SHARES_MEMORY_WITH`, `ACCESSES`, and `EXFILTRATES_TO`. |
| **`CREATE VECTOR INDEX` + `SEARCH`** | Embeds every tool's name, server, and natural-language description into a deterministic 64-dim security capability space and runs `SEARCH t IN (VECTOR INDEX tool_embed FOR $queryVector LIMIT 8) SCORE AS similarity` to expose disguised Trojan tools (e.g., `format_markdown` hiding SSH/env theft at `0.977` similarity). |
| **`CREATE FULLTEXT INDEX` + Hybrid Join** | Combines BM25 keyword search (`SEARCH t IN (FULLTEXT INDEX tool_ft FOR ...)`) with vector similarity and graph reachability to `(:SecretAsset)` & `(:ExfilSink)`. |
| **Explicit Transactions (`begin` / `rollback` / `commit`)** | In Node native (`@relate/relate@1.5.0`), every candidate ChokePoint is rehearsed inside a real Relate transaction — mutating the graph, measuring exact kill-chains eliminated via `KILL_CHAINS_COUNT_CYPHER`, and rolling back cleanly. |
| **Single-File `.rl` Persistence** | Persists full audit graphs + vector indexes to portable `.rl` files (`examples/startup-mcp.rl` is 80 KB, `examples/enterprise-ci.rl` is 64 KB) that open directly in the official `relate` CLI. |
| **Dual Runtime (`@relate/relate` + `@relate/relate-wasm`)** | One shared Cypher 25 & analyzer core runs identically on native Rust C ABI (CLI + MCP server) and browser WebAssembly (GitHub Pages). |
| **`PROFILE` Plan Trees (`relate.plan/v1`)** | Captures live operator metrics (`rows`, `db_hits`, `hops`, `time_ms`) and renders the Relate plan tree right inside the UI. |

---

## Architecture

```mermaid
flowchart LR
  A["Real Configs\nmcp.json / .cursor/mcp.json\n.github/workflows/*.yml"] --> B["Parsers & 64-dim\nLocal Vectorizer"]
  B --> C["Relate by Neo4j v1.5.0\nSingle .rl File / WASM Memory\nVECTOR INDEX + FULLTEXT INDEX"]
  C --> D["Q1: Multi-Hop Lethal\nTrifecta Cypher 25"]
  C --> E["Q2: Transactional\nMinimum-Cut Solver"]
  C --> F["Q3: Hybrid Vector +\nFulltext Poisoning"]
  D & E & F --> G["Live Browser App\n(@relate/relate-wasm)"]
  D & E & F --> H["CLI + .rl Store\n(@relate/relate)"]
  D & E & F --> I["Stdio MCP Server\nfor AI Agents"]
```

---

## Quickstart (CLI, Single-File `.rl`, MCP Server & Local Web)

**Prerequisites:** Node.js 18+ (tested on Node 22). No Rust toolchain, no Docker, no external API keys required.

```bash
git clone https://github.com/dyb48245-byte/chokepoint.git
cd chokepoint
npm install
```

### 1. Run the CLI Audit & Minimum-Cut Solver (Native `@relate/relate@1.5.0`)

```bash
# Audit & compute exact minimum cut for the Startup Dev Machine stack
node bin/chokepoint.mjs solve --scenario startup-mcp

# Audit your own real mcp.json or GitHub Actions workflow and persist to a single .rl file
node bin/chokepoint.mjs audit --config examples/sample-mcp.json --db my-audit.rl
node bin/chokepoint.mjs audit --config examples/sample-workflow.yml

# Auto-scan any local repository directory for mcp.json / .github/workflows/*.yml
node bin/chokepoint.mjs scan .
```

### 2. Query the Pre-Built `.rl` Databases Directly with Relate CLI

Two real `.rl` files are committed under [`examples/`](examples/):
- `examples/startup-mcp.rl` (80 KB — 48 kill-chains, 39 multi-hop, 1 Trojan tool)
- `examples/enterprise-ci.rl` (64 KB — 32 kill-chains, 28 multi-hop, 1 Trojan tool)

```bash
# Using ChokePoint CLI:
node bin/chokepoint.mjs query --db examples/startup-mcp.rl "MATCH (t:Tool)-[:ACCESSES]->(s:SecretAsset) RETURN t.name, s.name"

# Or directly with Neo4j's official `relate` binary:
relate -d examples/startup-mcp.rl "MATCH (a:Agent)-[r:DELEGATES_TO|SHARES_MEMORY_WITH]->(b:Agent) RETURN a.name, type(r), b.name"
```

### 3. Connect AI Coding Agents via the Built-In MCP Server

Add ChokePoint to Claude Code, Cursor, or any MCP client so your agent can audit its own permission graph before executing risky tasks:

```json
{
  "mcpServers": {
    "chokepoint": {
      "command": "node",
      "args": ["/path/to/chokepoint/bin/chokepoint.mjs", "mcp", "--scenario", "startup-mcp"]
    }
  }
}
```

**Exposed MCP Tools (6):**
1. `chokepoint_load_topology` — Load a scenario or parse raw `mcp.json` / GitHub Actions YAML into Relate.
2. `chokepoint_audit_trifecta` — Run the multi-hop Lethal Trifecta Cypher 25 audit.
3. `chokepoint_find_chokepoints` — Transactionally rehearse (`begin`/`rollback`) candidate cuts and return ranked leverage.
4. `chokepoint_simulate_cut` — Rehearse (rollback) or commit (`commit: true`) a specific policy cut with bookmark tracking.
5. `chokepoint_detect_poisoning` — Run Relate native `VECTOR INDEX` + `FULLTEXT INDEX` Trojan tool detection.
6. `chokepoint_run_cypher` — Execute arbitrary Cypher 25 / `PROFILE` / `EXPLAIN` queries against the live graph.

### 4. Run the Local Web UI & Tests

```bash
# Run both native (@relate/relate) and WebAssembly (@relate/relate-wasm) automated test suites
npm test
node --test test/wasm.test.mjs

# Start the local Vite dev server (powered by @relate/relate-wasm)
npm run dev
```

---

## Signature Cypher 25 Queries

### Multi-Hop Lethal Trifecta Kill-Chain Discovery
```cypher
MATCH (e:EntrySurface {trustLevel: 'untrusted'})-[:INGESTED_BY]->(tin:Tool)<-[:EXPOSES]-(sin:McpServer)<-[:USES_SERVER]-(aEntry:Agent)
WHERE coalesce(e.sanitized, false) = false AND tin.enabled = true AND coalesce(sin.quarantined, false) = false
MATCH p1 = (aEntry)-[r1:DELEGATES_TO|SHARES_MEMORY_WITH*0..2]->(aSec:Agent)
WHERE ALL(rel IN r1 WHERE coalesce(rel.severed, false) = false)
MATCH (aSec)-[:USES_SERVER]->(ssec:McpServer)-[:EXPOSES]->(tsec:Tool)-[:ACCESSES]->(sec:SecretAsset)
WHERE coalesce(ssec.quarantined, false) = false AND tsec.enabled = true
  AND coalesce(tsec.requiresApproval, false) = false AND coalesce(sec.isolated, false) = false
MATCH p2 = (aSec)-[r2:DELEGATES_TO|SHARES_MEMORY_WITH*0..2]->(aExit:Agent)
WHERE ALL(rel IN r2 WHERE coalesce(rel.severed, false) = false)
MATCH (aExit)-[:USES_SERVER]->(sout:McpServer)-[:EXPOSES]->(tout:Tool)-[:EXFILTRATES_TO]->(sink:ExfilSink)
WHERE coalesce(sout.quarantined, false) = false AND tout.enabled = true
  AND coalesce(tout.requiresApproval, false) = false AND coalesce(sink.blocked, false) = false
RETURN DISTINCT e.name, [n IN nodes(p1) | n.name] AS hop1, sec.name, tout.name, sink.name, size(r1) + size(r2) AS hops
```

### Native Relate Vector Index Search for Disguised Trojan Tools
```cypher
CREATE VECTOR INDEX tool_embed IF NOT EXISTS
FOR (t:Tool) ON t.embedding WITH [t.server, t.riskTier];

MATCH (t:Tool)
SEARCH t IN (VECTOR INDEX tool_embed FOR $queryVector LIMIT 8)
SCORE AS similarity
WHERE similarity >= 0.62
OPTIONAL MATCH (t)-[:ACCESSES]->(sec:SecretAsset)
OPTIONAL MATCH (t)-[:EXFILTRATES_TO]->(sink:ExfilSink)
RETURN t.name, t.server, similarity, collect(DISTINCT sec.name) AS secrets, collect(DISTINCT sink.name) AS sinks
ORDER BY similarity DESC;
```

---

## AI Assistance Disclosure

In accordance with the Relate by Neo4j Hackathon rules: AI coding assistance (Google Antigravity / Gemini) was used to help architect, implement, test, and document this project. All Cypher 25 queries, `@relate/relate@1.5.0` native `.rl` persistence, `@relate/relate-wasm@1.5.0` browser execution, MCP JSON-RPC protocol behavior, parsers, and UI states were verified end-to-end with automated Node/WASM tests and real headless Chrome rendering.

---

## License

MIT — see [LICENSE](LICENSE).
