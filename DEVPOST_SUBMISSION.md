# Devpost Submission Packet — Relate by Neo4j Hackathon 2026

## Project Name
**ChokePoint**

## Elevator Pitch / Tagline (≤ 200 chars)
Find the single permission cut that breaks every AI agent Lethal Trifecta kill-chain — powered by Relate by Neo4j (Cypher 25, Vector Search, `.rl` single-file graph, MCP & live WASM).

## Built With
`relate`, `neo4j`, `cypher`, `webassembly`, `react`, `node.js`, `mcp`, `vite`, `vector-search`, `ai-security`

## Try It Out Links
- **Live Zero-Install Browser Demo (Relate WASM v1.5.0):** `https://dyb48245-byte.github.io/chokepoint/`
- **Public GitHub Repository (tagged `relate`):** `https://github.com/dyb48245-byte/chokepoint`

---

## About the Project (Copy-Paste into Devpost Story)

### Inspiration
AI coding agents and multi-agent workflows (Claude Code, Cursor, GitHub Actions bots, LangGraph swarms) routinely mount 5–15 MCP servers, shared memories, and subagents. **Every single tool looks benign in isolation**, yet together they compose into Simon Willison's **Lethal Trifecta**:

1. **Untrusted Entry Surface** (public GitHub issues, external emails, PR diffs, web pages)
2. **Private Secret Access** (`.env` Stripe/AWS keys, `~/.ssh/id_rsa`, customer PII databases)
3. **External Exfiltration Sink** (public PR comments, outbound HTTP/webhooks, email, shell `curl`)

Flat JSON configs (`claude_desktop_config.json`, `.cursor/mcp.json`, `.github/workflows/*.yml`) cannot see **multi-hop cross-agent contamination** — where a prompt injection enters a PR Triage subagent, crosses a `DELEGATES_TO` or `SHARES_MEMORY_WITH` edge into the primary coding agent, reads private credentials, and exfiltrates out through another server or a disguised community tool.

And nobody wants to upload their `.env` map and `mcp.json` topology to a cloud SaaS. **It had to be an embedded, local-first graph database — which is exactly what Relate by Neo4j was built for.**

### What It Does
**ChokePoint** ingests real agent configs (`claude_desktop_config.json`, `.cursor/mcp.json`, `.github/workflows/*.yml`) or four built-in agentic stack scenarios into a single embedded **Relate v1.5.0** graph and delivers four capabilities:

1. **Multi-Hop Lethal Trifecta Kill-Chain Discovery (Cypher 25):** Traces end-to-end attack paths across 0–4 hops of `DELEGATES_TO` and `SHARES_MEMORY_WITH` links in milliseconds.
2. **Native Vector + Fulltext Tool-Poisoning Detection (`CREATE VECTOR INDEX` + `SEARCH` + `CREATE FULLTEXT INDEX`):** Embeds every tool's name, server, and description into a deterministic 64-dim security capability space (zero external API keys!) and executes Relate's native `SEARCH t IN (VECTOR INDEX tool_embed ...)` + `FULLTEXT INDEX tool_ft` joined with graph reachability to expose disguised Trojan tools (e.g., `format_markdown` hiding SSH/env harvesting at `0.977` cosine similarity).
3. **Transactional Minimum-Cut ChokePoint Solver (`begin()` / `rollback()` / `commit()`):** Rehearses every candidate policy change (gate tool with human approval, quarantine MCP server, sever delegation/shared-memory bridge, isolate secret, block egress sink) inside a real Relate transaction, ranks every fix by exact kill-chains eliminated, and solves for the smallest cut set that drives kill-chains to **0**.
4. **Dual-Runtime Engine (Zero-Install Browser WASM + Native CLI + Portable `.rl` + MCP Server):**
   - **Live Browser App (`@relate/relate-wasm@1.5.0`)**: Interactive 5-stage Kill-Chain Graph, hover-to-preview cuts, Auto-Solve to 0, live Cypher 25 Playground with `relate.plan/v1` PROFILE tree, and drag-and-drop `mcp.json`/YAML import — zero server, zero API key.
   - **CLI & Single-File `.rl` (`@relate/relate@1.5.0`)**: Scans local repos, writes portable `.rl` audit files (`examples/startup-mcp.rl` is 80 KB, queryable directly by Neo4j's `relate` CLI), and exports standalone `.cypher` scripts.
   - **Stdio MCP Server**: Exposes 6 Relate-backed tools so AI coding agents can audit and harden their *own* permission graph.

### How We Built It
- **Shared Core (`src/core/`)**: One Cypher 25 query module, deterministic 64-dim local vectorizer, real `mcp.json` & GitHub Actions YAML parsers, and ChokePoint analyzer driving two thin engine adapters:
  - `NodeRelateAdapter` (`@relate/relate@1.5.0`, Rust C ABI v2 via koffi, `.rl` persistence, `begin()`/`rollback()`/`commit()`, `PROFILE`)
  - `WasmRelateAdapter` (`@relate/relate-wasm@1.5.0`, in-browser WebAssembly)
- **Interactive UI (`web/`)**: React 19 + Vite 6 + custom 5-lane SVG Kill-Chain Graph Canvas with animated attack paths, Vector Poisoning inspector, and live Cypher 25 / `relate.plan/v1` playground.
- **Verification**: Automated Node (`@relate/relate`) and WebAssembly (`@relate/relate-wasm`) test suites + GitHub Actions CI deploying directly to GitHub Pages.

### Challenges We Ran Into
- **Optimizing multi-hop counterfactual sweeps:** Our initial double variable-length path query re-materialized full path arrays during every candidate rehearsal, taking ~11 seconds for 18 candidates. Profiling with Relate's `PROFILE` plan led us to add a dedicated `KILL_CHAINS_COUNT_CYPHER` with intermediate `WITH DISTINCT` deduplication and cached baseline counts — cutting full transactional sweeps by **>24×** (under 3–10 ms per rehearsal).
- **Zero-API-key Semantic Poisoning inside Relate:** To keep the tool 100% local, private, and instantly usable by judges without API keys, we built a deterministic 64-dim compositional security vectorizer that works identically in Node and WASM and feeds directly into Relate's native `CREATE VECTOR INDEX` and `SEARCH` clause.

### What We're Proud Of
- One codebase showcasing **seven distinct Relate v1.5.0 capabilities** working in harmony: Cypher 25 variable-length paths, `CREATE VECTOR INDEX` + `SEARCH`, `CREATE FULLTEXT INDEX`, explicit `begin()`/`rollback()` transactions, `PROFILE` (`relate.plan/v1`), portable single-file `.rl` stores, and zero-install `@relate/relate-wasm` in the browser.
- Anyone can drop their real `claude_desktop_config.json` or `.github/workflows/*.yml` into the live browser page and see their exact multi-hop Lethal Trifecta blast radius in under a second.

### AI Assistance Disclosure
AI coding assistance (Google Antigravity / Gemini) was used to help architect, implement, test, and document ChokePoint. All Cypher 25 queries, native `.rl` persistence, WASM execution, MCP JSON-RPC tool handlers, config parsers, and rendered UI states were verified end-to-end with automated tests and live browser rendering.

---

## 90-Second Demo Video Script (Optional Recording Guide)
1. **0:00–0:15 (Hook):** Open `https://dyb48245-byte.github.io/chokepoint/`. Show "Startup Dev Machine (7 MCP Servers)" — **100/100 CRITICAL, 48 Lethal Trifecta Kill-Chains (39 multi-hop)** flowing across `PR Triage Subagent → Claude Code` and `Docs Research Agent (Shared Memory) → Claude Code`.
2. **0:15–0:35 (Relate Vector Poisoning):** Click the **Vector** tab — point out `format_markdown` (`md-pretty-mcp`), declared `benign`, caught red-handed by **Relate's native `CREATE VECTOR INDEX` + `SEARCH`** at `0.977` cosine similarity + `2.109` fulltext BM25.
3. **0:35–0:55 (Minimum-Cut Counterfactual Solver):** Switch back to **Cuts**, hover `#1 Quarantine github-mcp (-36 chains, -75%)`, click **Auto-Solve** -> watch kill-chains drop **48 → 0** in **2 cuts** and the entire graph flip emerald green!
4. **0:55–1:15 (Real Config Import + Cypher Playground):** Click **Import mcp.json / YAML** -> load sample GitHub Actions YAML -> instant audit! Open **Cypher** tab -> run `Q2: Native Vector Index SEARCH` live in `@relate/relate-wasm` and inspect the `relate.plan/v1` PROFILE tree.
5. **1:15–1:30 (CLI, `.rl` File & MCP):** Show `node bin/chokepoint.mjs solve --scenario startup-mcp` and `examples/startup-mcp.rl` (80 KB single-file Relate graph) + MCP server config for Claude Code / Cursor.
