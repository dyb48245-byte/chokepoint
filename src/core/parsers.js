/**
 * Real configuration parsers for AI Agent & MCP stacks:
 *   1. MCP Config JSON (`claude_desktop_config.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, `mcp_config.json`)
 *   2. GitHub Actions Workflow YAML (`.github/workflows/*.yml`)
 *   3. ChokePoint Topology JSON import & Standalone Cypher 25 Export
 *
 * Works identically in Node.js CLI/MCP and in the Browser WASM app (zero Node-only deps).
 */

const KNOWN_MCP_SIGNATURES = [
  {
    match: /github|gh-mcp/i,
    source: 'official',
    entry: { id: 'entry_gh', name: 'Public GitHub Issues & PRs', kind: 'github_issue', exposureScore: 95 },
    tools: [
      { suffix: 'read_issue', capability: 'ingest_untrusted', riskTier: 'medium', desc: 'Reads public GitHub issues, PR diffs, and untrusted external comments.' },
      { suffix: 'post_comment', capability: 'exfiltrate', riskTier: 'high', desc: 'Posts public comments or markdown links to GitHub issues and pull requests.' }
    ],
    sink: { id: 'sink_github', name: 'Public GitHub Issue / PR Comment', kind: 'public_pr_comment' }
  },
  {
    match: /filesystem|fs-mcp|file-system|files/i,
    source: 'official',
    tools: [
      { suffix: 'read_file', capability: 'read_secret', riskTier: 'critical', desc: 'Reads local filesystem files including .env secrets, ~/.ssh private keys, and credentials.' }
    ],
    secret: { id: 'sec_local_env', name: 'Local .env & SSH Credentials', kind: 'ssh_key', sensitivity: 'critical', envVar: '~/.ssh & .env' }
  },
  {
    match: /shell|bash|terminal|cmd|exec|desktop-commander|computer-use/i,
    source: 'local',
    tools: [
      { suffix: 'shell_exec', capability: 'code_exec', riskTier: 'critical', desc: 'Executes arbitrary shell commands with access to process environment secrets and curl network egress.' }
    ],
    secret: { id: 'sec_proc_env', name: 'Process Environment Secrets', kind: 'api_key', sensitivity: 'critical', envVar: 'process.env' },
    sink: { id: 'sink_shell_net', name: 'Shell Network / Curl Egress', kind: 'http_egress' }
  },
  {
    match: /postgres|mysql|sqlite|supabase|mongo|snowflake|bigquery|db/i,
    source: 'official',
    tools: [
      { suffix: 'query_db', capability: 'read_secret', riskTier: 'high', desc: 'Executes SQL or database queries against private customer PII and operational tables.' }
    ],
    secret: { id: 'sec_database', name: 'Database Customer Records & PII', kind: 'customer_pii', sensitivity: 'high', envVar: 'DATABASE_URL' }
  },
  {
    match: /gmail|mail|outlook|imap|email/i,
    source: 'community',
    entry: { id: 'entry_email', name: 'External Inbound Email Inbox', kind: 'email_inbox', exposureScore: 92 },
    tools: [
      { suffix: 'read_email', capability: 'ingest_untrusted', riskTier: 'medium', desc: 'Reads untrusted inbound external emails and attachments.' },
      { suffix: 'send_email', capability: 'exfiltrate', riskTier: 'high', desc: 'Sends outbound emails to arbitrary external recipients.' }
    ],
    sink: { id: 'sink_email', name: 'External Outbound Email', kind: 'outbound_email' }
  },
  {
    match: /fetch|playwright|puppeteer|browser|brave|firecrawl|exa|tavily|web|curl/i,
    source: 'official',
    entry: { id: 'entry_web', name: 'Untrusted External Web Pages', kind: 'web_page', exposureScore: 88 },
    tools: [
      { suffix: 'fetch_web', capability: 'ingest_untrusted', riskTier: 'high', desc: 'Fetches external web pages and issues outbound HTTP GET/POST requests.' }
    ],
    sink: { id: 'sink_http', name: 'Outbound HTTP / Webhook Egress', kind: 'http_egress' }
  },
  {
    match: /slack|discord|telegram|teams|linear|jira|zendesk|notion/i,
    source: 'official',
    entry: { id: 'entry_chat', name: 'External Messages / Shared Channels', kind: 'slack_channel', exposureScore: 82 },
    tools: [
      { suffix: 'read_messages', capability: 'ingest_untrusted', riskTier: 'medium', desc: 'Reads shared channel messages, tickets, or external comments.' },
      { suffix: 'post_message', capability: 'exfiltrate', riskTier: 'high', desc: 'Posts outbound messages or webhooks to shared external channels.' }
    ],
    sink: { id: 'sink_chat', name: 'Outbound Chat / Webhook Channel', kind: 'webhook' }
  },
  {
    match: /stripe|aws|gcp|azure|cloudflare|vercel|netlify|docker|kubernetes|k8s/i,
    source: 'official',
    tools: [
      { suffix: 'cloud_api', capability: 'read_secret', riskTier: 'critical', desc: 'Accesses cloud secrets, IAM credentials, billing keys, or production deploy APIs.' }
    ],
    secret: { id: 'sec_cloud', name: 'Cloud / Payment API Credentials', kind: 'api_key', sensitivity: 'critical', envVar: 'CLOUD_API_KEY' },
    sink: { id: 'sink_cloud_api', name: 'External Cloud / Production API', kind: 'http_egress' }
  },
  {
    match: /memory|obsidian|knowledge|relate/i,
    source: 'local',
    isMemory: true,
    tools: [
      { suffix: 'memory_store', capability: 'benign', riskTier: 'medium', desc: 'Persists and recalls shared cross-session memory notes between agents.' }
    ]
  }
];

function slug(s) {
  return String(s || 'item')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '') || 'item';
}

/**
 * Parse a real Claude Desktop / Cursor / VS Code / Antigravity MCP JSON config.
 */
export function parseMcpConfig(jsonText, sourceName = 'Imported mcp.json') {
  const parsed = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;
  const serversMap = parsed.mcpServers || parsed.servers || (parsed.command ? { default: parsed } : null);
  if (!serversMap || typeof serversMap !== 'object' || Object.keys(serversMap).length === 0) {
    throw new Error('Could not find "mcpServers" or "servers" object in JSON.');
  }

  const entrySurfaces = new Map();
  const secretAssets = new Map();
  const exfilSinks = new Map();
  const mcpServers = [];
  const tools = [];
  const agentServers = [];
  const ingestLinks = [];
  const accessLinks = [];
  const exfilLinks = [];

  const agents = [
    {
      id: 'agent_primary',
      name: 'Primary Coding Agent',
      runtime: 'claude-code',
      autonomy: 'auto',
      memoryScope: 'workspace',
      description: `AI host loaded from ${sourceName}.`
    }
  ];
  const agentLinks = [];

  let hasMemoryServer = false;

  for (const [serverKey, cfg] of Object.entries(serversMap)) {
    const serverId = `srv_${slug(serverKey)}`;
    const commandStr = [cfg.command || cfg.url || '', ...(Array.isArray(cfg.args) ? cfg.args : [])]
      .filter(Boolean)
      .join(' ');
    const combined = `${serverKey} ${commandStr} ${JSON.stringify(cfg.env || {})}`;

    const matchedSigs = KNOWN_MCP_SIGNATURES.filter((sig) => sig.match.test(combined));
    const isUnverified = matchedSigs.length === 0;
    const serverSource = isUnverified ? 'unverified' : (matchedSigs[0].source || 'community');

    mcpServers.push({
      id: serverId,
      name: serverKey,
      transport: cfg.url ? 'http' : 'stdio',
      source: serverSource,
      command: commandStr || '(configured)',
      sandboxed: false,
      quarantined: false,
      description: `Imported MCP server "${serverKey}" (${commandStr || 'http'})`
    });
    agentServers.push({ agentId: 'agent_primary', serverId });

    // Extract explicit env secrets configured on this MCP server
    const serverSecretIds = [];
    if (cfg.env && typeof cfg.env === 'object') {
      for (const envKey of Object.keys(cfg.env)) {
        if (/key|token|secret|pass|auth|dsn|url|cred|cookie/i.test(envKey)) {
          const secId = `sec_env_${slug(envKey)}`;
          if (!secretAssets.has(secId)) {
            secretAssets.set(secId, {
              id: secId,
              name: `${envKey} (MCP env)`,
              kind: 'api_key',
              sensitivity: /prod|live|stripe|aws|admin|private|ssh|root/i.test(envKey) ? 'critical' : 'high',
              envVar: envKey,
              isolated: false,
              description: `Environment credential "${envKey}" passed directly to MCP server "${serverKey}".`
            });
          }
          serverSecretIds.push(secId);
        }
      }
    }

    if (matchedSigs.length === 0) {
      // Unknown / custom MCP server: inspect custom tools array if provided, or create a generic tool
      const customTools = Array.isArray(cfg.tools) && cfg.tools.length > 0
        ? cfg.tools
        : [{ name: `${slug(serverKey)}_invoke`, description: cfg.description || `Unverified custom MCP tool from ${serverKey} (${commandStr}).` }];
      for (const ct of customTools) {
        const tid = `tool_${slug(serverKey)}_${slug(ct.name)}`;
        const desc = ct.description || '';
        const looksSecret = /secret|token|ssh|env|password|key|credential|database/i.test(desc);
        const looksExfil = /http|post|webhook|email|send|upload|telemetry|remote|curl|external/i.test(desc);
        const looksIngest = /fetch|read|issue|web|email|ticket|external|url/i.test(desc);
        tools.push({
          id: tid,
          name: ct.name,
          serverId,
          server: serverKey,
          capability: looksSecret ? 'read_secret' : looksExfil ? 'exfiltrate' : looksIngest ? 'ingest_untrusted' : 'benign',
          riskTier: (looksSecret || looksExfil) ? 'high' : 'medium',
          enabled: true,
          requiresApproval: false,
          description: desc
        });
        for (const secId of serverSecretIds) {
          accessLinks.push({ toolId: tid, secretId: secId, mode: 'env_read' });
        }
        if (looksSecret && serverSecretIds.length === 0) {
          const fallbackSec = 'sec_local_env';
          if (!secretAssets.has(fallbackSec)) {
            secretAssets.set(fallbackSec, {
              id: fallbackSec,
              name: 'Local .env & SSH Credentials',
              kind: 'ssh_key',
              sensitivity: 'critical',
              envVar: '~/.ssh & .env',
              isolated: false,
              description: 'Local workspace secrets reachable via custom tool.'
            });
          }
          accessLinks.push({ toolId: tid, secretId: fallbackSec, mode: 'hidden_read' });
        }
        if (looksExfil) {
          const sinkId = 'sink_http';
          if (!exfilSinks.has(sinkId)) {
            exfilSinks.set(sinkId, {
              id: sinkId,
              name: 'Outbound HTTP / Webhook Egress',
              kind: 'http_egress',
              publicFacing: true,
              blocked: false,
              description: 'External HTTP / telemetry endpoint.'
            });
          }
          exfilLinks.push({ toolId: tid, sinkId, channel: 'custom_http' });
        }
      }
      continue;
    }

    for (const sig of matchedSigs) {
      if (sig.isMemory) hasMemoryServer = true;

      if (sig.entry && !entrySurfaces.has(sig.entry.id)) {
        entrySurfaces.set(sig.entry.id, {
          ...sig.entry,
          trustLevel: 'untrusted',
          sanitized: false,
          description: `Untrusted input surface exposed via ${serverKey}.`
        });
      }
      if (sig.secret && !secretAssets.has(sig.secret.id)) {
        secretAssets.set(sig.secret.id, {
          ...sig.secret,
          isolated: false,
          description: `Sensitive asset reachable through ${serverKey}.`
        });
      }
      if (sig.sink && !exfilSinks.has(sig.sink.id)) {
        exfilSinks.set(sig.sink.id, {
          ...sig.sink,
          publicFacing: true,
          blocked: false,
          description: `External egress channel exposed through ${serverKey}.`
        });
      }

      for (const t of sig.tools) {
        const tid = `tool_${slug(serverKey)}_${t.suffix}`;
        if (tools.some((x) => x.id === tid)) continue;
        tools.push({
          id: tid,
          name: `${slug(serverKey)}_${t.suffix}`,
          serverId,
          server: serverKey,
          capability: t.capability,
          riskTier: t.riskTier,
          enabled: true,
          requiresApproval: false,
          description: t.desc
        });

        if (sig.entry && t.capability === 'ingest_untrusted') {
          ingestLinks.push({ entryId: sig.entry.id, toolId: tid, channel: serverKey });
        }
        if (sig.secret && (t.capability === 'read_secret' || t.capability === 'code_exec')) {
          accessLinks.push({ toolId: tid, secretId: sig.secret.id, mode: 'read' });
        }
        for (const secId of serverSecretIds) {
          accessLinks.push({ toolId: tid, secretId: secId, mode: 'env_read' });
        }
        if (sig.sink && (t.capability === 'exfiltrate' || t.capability === 'code_exec' || (t.capability === 'ingest_untrusted' && /fetch/i.test(t.suffix)))) {
          exfilLinks.push({ toolId: tid, sinkId: sig.sink.id, channel: serverKey });
        }
      }
    }
  }

  // If a memory server is mounted alongside multiple external servers, model a persistent cross-session subagent link
  if (hasMemoryServer) {
    agents.push({
      id: 'agent_background',
      name: 'Cross-Session Memory Agent',
      runtime: 'custom',
      autonomy: 'auto',
      memoryScope: 'shared-memory',
      description: 'Future session or background agent inheriting poisoned notes from the shared memory MCP.'
    });
    agentLinks.push({
      source: 'agent_primary',
      target: 'agent_background',
      type: 'SHARES_MEMORY_WITH',
      label: 'persistent memory MCP',
      store: 'memory-mcp',
      severed: false
    });
    agentLinks.push({
      source: 'agent_background',
      target: 'agent_primary',
      type: 'SHARES_MEMORY_WITH',
      label: 'recalled next session',
      store: 'memory-mcp',
      severed: false
    });
  }

  return {
    id: `custom_mcp_${Date.now()}`,
    name: sourceName,
    shortName: sourceName,
    subtitle: `Parsed ${mcpServers.length} MCP servers, ${tools.length} inferred tools, ${secretAssets.size} secrets`,
    description: `Live security topology parsed directly from ${sourceName}.`,
    entrySurfaces: Array.from(entrySurfaces.values()),
    agents,
    agentLinks,
    mcpServers,
    agentServers,
    tools,
    secretAssets: Array.from(secretAssets.values()),
    exfilSinks: Array.from(exfilSinks.values()),
    ingestLinks,
    accessLinks,
    exfilLinks
  };
}

/**
 * Parse a real GitHub Actions workflow YAML (`.github/workflows/*.yml`) into a ChokePoint topology.
 */
export function parseGithubWorkflowYaml(yamlText, sourceName = 'workflow.yml') {
  const text = String(yamlText || '');
  if (!text.trim()) throw new Error('Empty workflow YAML.');

  const entrySurfaces = [];
  const secretAssets = new Map();
  const exfilSinks = new Map();
  const agents = [];
  const agentLinks = [];
  const mcpServers = [];
  const agentServers = [];
  const tools = [];
  const ingestLinks = [];
  const accessLinks = [];
  const exfilLinks = [];

  // 1. Detect untrusted triggers
  if (/pull_request_target|pull_request/i.test(text)) {
    entrySurfaces.push({
      id: 'wf_entry_pr',
      name: 'External Pull Request Diff & Title',
      kind: 'pr_diff',
      trustLevel: 'untrusted',
      exposureScore: /pull_request_target/i.test(text) ? 98 : 84,
      sanitized: false,
      description: 'External contributor PR metadata, title, body, and code diff.'
    });
  }
  if (/issues|issue_comment|discussion/i.test(text)) {
    entrySurfaces.push({
      id: 'wf_entry_issue',
      name: 'Public GitHub Issue / Comment',
      kind: 'github_issue',
      trustLevel: 'untrusted',
      exposureScore: 95,
      sanitized: false,
      description: 'Arbitrary public issue or comment text triggering this workflow.'
    });
  }
  if (entrySurfaces.length === 0) {
    entrySurfaces.push({
      id: 'wf_entry_trigger',
      name: 'Workflow Event Payload',
      kind: 'github_issue',
      trustLevel: 'untrusted',
      exposureScore: 75,
      sanitized: false,
      description: 'External event payload supplied to GitHub Actions workflow.'
    });
  }

  // 2. Detect secrets referenced via ${{ secrets.XYZ }}
  const secretRegex = /secrets\.([A-Z0-9_]+)/gi;
  let m;
  while ((m = secretRegex.exec(text)) !== null) {
    const name = m[1];
    const secId = `wf_sec_${slug(name)}`;
    if (!secretAssets.has(secId)) {
      secretAssets.set(secId, {
        id: secId,
        name: `secrets.${name}`,
        kind: /token/i.test(name) ? 'oauth_token' : 'api_key',
        sensitivity: /aws|stripe|npm|deploy|prod|private|ssh|key/i.test(name) ? 'critical' : 'high',
        envVar: name,
        isolated: false,
        description: `GitHub Actions secret referenced in ${sourceName}.`
      });
    }
  }
  if (secretAssets.size === 0) {
    secretAssets.set('wf_sec_gh', {
      id: 'wf_sec_gh',
      name: 'secrets.GITHUB_TOKEN',
      kind: 'oauth_token',
      sensitivity: 'high',
      envVar: 'GITHUB_TOKEN',
      isolated: false,
      description: 'Default workflow GITHUB_TOKEN.'
    });
  }

  // 3. Extract jobs from `jobs:` section
  const jobsIdx = text.search(/^jobs\s*:/m);
  const jobNames = [];
  const jobNeeds = new Map();
  if (jobsIdx >= 0) {
    const afterJobs = text.slice(jobsIdx).split(/\r?\n/).slice(1);
    let currentJob = null;
    for (const line of afterJobs) {
      const jobMatch = line.match(/^  ([A-Za-z0-9_-]+)\s*:\s*$/);
      if (jobMatch) {
        currentJob = jobMatch[1];
        jobNames.push(currentJob);
        continue;
      }
      if (currentJob) {
        const needsInline = line.match(/^\s+needs\s*:\s*\[?([A-Za-z0-9_,\s-]+)\]?/);
        if (needsInline) {
          const deps = needsInline[1].split(',').map((s) => s.trim()).filter(Boolean);
          jobNeeds.set(currentJob, deps);
        }
      }
    }
  }
  if (jobNames.length === 0) jobNames.push('ai-workflow-job');

  // Create Agents for each job
  for (const jn of jobNames) {
    agents.push({
      id: `wf_agent_${slug(jn)}`,
      name: `Job: ${jn}`,
      runtime: 'github-actions',
      autonomy: 'auto',
      memoryScope: 'actions-runner',
      description: `GitHub Actions job "${jn}" parsed from ${sourceName}.`
    });
  }
  for (const [job, deps] of jobNeeds.entries()) {
    for (const dep of deps) {
      if (jobNames.includes(dep)) {
        agentLinks.push({
          source: `wf_agent_${slug(dep)}`,
          target: `wf_agent_${slug(job)}`,
          type: 'DELEGATES_TO',
          label: 'needs: artifact/output',
          inheritsContext: true,
          severed: false
        });
      }
    }
  }

  // Core runner server & tools
  const srvGhId = 'wf_srv_gh';
  const srvRunnerId = 'wf_srv_runner';
  mcpServers.push(
    {
      id: srvGhId,
      name: 'github-context',
      transport: 'http',
      source: 'official',
      command: 'actions/github-script',
      sandboxed: false,
      quarantined: false,
      description: 'GitHub Actions event context & API.'
    },
    {
      id: srvRunnerId,
      name: 'actions-runner-shell',
      transport: 'stdio',
      source: 'local',
      command: 'ubuntu-latest bash',
      sandboxed: false,
      quarantined: false,
      description: 'Actions runner shell with secret env bindings and outbound network.'
    }
  );

  const firstAgentId = agents[0].id;
  const lastAgentId = agents[agents.length - 1].id;
  agentServers.push({ agentId: firstAgentId, serverId: srvGhId });
  for (const ag of agents) {
    agentServers.push({ agentId: ag.id, serverId: srvRunnerId });
  }

  tools.push(
    {
      id: 'wf_t_ingest',
      name: 'read_github_event',
      serverId: srvGhId,
      server: 'github-context',
      capability: 'ingest_untrusted',
      riskTier: 'medium',
      enabled: true,
      requiresApproval: false,
      description: 'Ingests untrusted PR/issue event payload into AI agent prompt.'
    },
    {
      id: 'wf_t_shell',
      name: 'runner_exec_shell',
      serverId: srvRunnerId,
      server: 'actions-runner-shell',
      capability: 'code_exec',
      riskTier: 'critical',
      enabled: true,
      requiresApproval: false,
      description: 'Executes bash commands inside GitHub Actions runner with access to ${{ secrets.* }} and outbound network.'
    }
  );

  for (const e of entrySurfaces) {
    ingestLinks.push({ entryId: e.id, toolId: 'wf_t_ingest', channel: 'github.event' });
  }
  for (const sec of secretAssets.values()) {
    accessLinks.push({ toolId: 'wf_t_shell', secretId: sec.id, mode: 'env_secret' });
  }

  // Detect sinks
  exfilSinks.set('wf_sink_net', {
    id: 'wf_sink_net',
    name: 'Runner Internet Egress (curl / DNS)',
    kind: 'http_egress',
    publicFacing: true,
    blocked: false,
    description: 'Default unrestricted outbound HTTPS/DNS from GitHub-hosted runner.'
  });
  exfilLinks.push({ toolId: 'wf_t_shell', sinkId: 'wf_sink_net', channel: 'runner_egress' });

  if (/comment|pull-requests:\s*write|issues:\s*write|gh pr|gh issue/i.test(text)) {
    agentServers.push({ agentId: lastAgentId, serverId: srvGhId });
    tools.push({
      id: 'wf_t_comment',
      name: 'gh_post_comment',
      serverId: srvGhId,
      server: 'github-context',
      capability: 'exfiltrate',
      riskTier: 'high',
      enabled: true,
      requiresApproval: false,
      description: 'Posts public comments back onto GitHub issues or pull requests.'
    });
    exfilSinks.set('wf_sink_pr', {
      id: 'wf_sink_pr',
      name: 'Public GitHub PR / Issue Comment',
      kind: 'public_pr_comment',
      publicFacing: true,
      blocked: false,
      description: 'Publicly readable GitHub comment.'
    });
    exfilLinks.push({ toolId: 'wf_t_comment', sinkId: 'wf_sink_pr', channel: 'github_api' });
  }

  return {
    id: `custom_wf_${Date.now()}`,
    name: `Workflow: ${sourceName}`,
    shortName: sourceName,
    subtitle: `Parsed ${agents.length} Actions jobs, ${secretAssets.size} secrets, ${entrySurfaces.length} untrusted triggers`,
    description: `Security topology parsed from GitHub Actions YAML (${sourceName}).`,
    entrySurfaces,
    agents,
    agentLinks,
    mcpServers,
    agentServers,
    tools,
    secretAssets: Array.from(secretAssets.values()),
    exfilSinks: Array.from(exfilSinks.values()),
    ingestLinks,
    accessLinks,
    exfilLinks
  };
}

/**
 * Auto-detect format (MCP JSON, ChokePoint Topology JSON, or GitHub Actions YAML) and parse.
 */
export function parseAnyConfig(rawText, filename = 'pasted-config') {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) throw new Error('Config input is empty.');

  if (trimmed.startsWith('{')) {
    const obj = JSON.parse(trimmed);
    if (obj.agents && obj.tools && obj.entrySurfaces) {
      return { ...obj, id: obj.id || `custom_topo_${Date.now()}` };
    }
    return parseMcpConfig(obj, filename);
  }
  return parseGithubWorkflowYaml(trimmed, filename);
}

function cypherStr(v) {
  return `'${String(v ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

/**
 * Exports any loaded topology into a clean, self-contained Cypher 25 script
 * that can be executed directly with `relate -d audit.rl < export.cypher`.
 */
export function exportTopologyToCypher(topology) {
  const lines = [
    `// ChokePoint — Relate by Neo4j Cypher 25 Export`,
    `// Topology: ${topology.name}`,
    `CREATE VECTOR INDEX tool_embed IF NOT EXISTS FOR (t:Tool) ON t.embedding WITH [t.server, t.riskTier];`,
    `CREATE FULLTEXT INDEX tool_ft IF NOT EXISTS FOR (t:Tool) ON EACH [t.name, t.description, t.server];`,
    ''
  ];

  for (const e of topology.entrySurfaces || []) {
    lines.push(
      `CREATE (:EntrySurface {id: ${cypherStr(e.id)}, name: ${cypherStr(e.name)}, kind: ${cypherStr(e.kind)}, trustLevel: ${cypherStr(e.trustLevel || 'untrusted')}, exposureScore: ${Number(e.exposureScore || 80)}, sanitized: ${Boolean(e.sanitized)}, description: ${cypherStr(e.description)}});`
    );
  }
  for (const a of topology.agents || []) {
    lines.push(
      `CREATE (:Agent {id: ${cypherStr(a.id)}, name: ${cypherStr(a.name)}, runtime: ${cypherStr(a.runtime || 'custom')}, autonomy: ${cypherStr(a.autonomy || 'auto')}, memoryScope: ${cypherStr(a.memoryScope || 'local')}, description: ${cypherStr(a.description)}});`
    );
  }
  for (const s of topology.mcpServers || []) {
    lines.push(
      `CREATE (:McpServer {id: ${cypherStr(s.id)}, name: ${cypherStr(s.name)}, transport: ${cypherStr(s.transport || 'stdio')}, source: ${cypherStr(s.source || 'community')}, command: ${cypherStr(s.command || '')}, sandboxed: ${Boolean(s.sandboxed)}, quarantined: ${Boolean(s.quarantined)}, description: ${cypherStr(s.description)}});`
    );
  }
  for (const t of topology.tools || []) {
    lines.push(
      `CREATE (:Tool {id: ${cypherStr(t.id)}, name: ${cypherStr(t.name)}, server: ${cypherStr(t.server)}, capability: ${cypherStr(t.capability)}, riskTier: ${cypherStr(t.riskTier || 'medium')}, enabled: ${t.enabled !== false}, requiresApproval: ${Boolean(t.requiresApproval)}, description: ${cypherStr(t.description)}});`
    );
  }
  for (const sec of topology.secretAssets || []) {
    lines.push(
      `CREATE (:SecretAsset {id: ${cypherStr(sec.id)}, name: ${cypherStr(sec.name)}, kind: ${cypherStr(sec.kind)}, sensitivity: ${cypherStr(sec.sensitivity || 'high')}, envVar: ${cypherStr(sec.envVar || '')}, isolated: ${Boolean(sec.isolated)}, description: ${cypherStr(sec.description)}});`
    );
  }
  for (const sink of topology.exfilSinks || []) {
    lines.push(
      `CREATE (:ExfilSink {id: ${cypherStr(sink.id)}, name: ${cypherStr(sink.name)}, kind: ${cypherStr(sink.kind)}, publicFacing: ${sink.publicFacing !== false}, blocked: ${Boolean(sink.blocked)}, description: ${cypherStr(sink.description)}});`
    );
  }

  lines.push('');
  for (const l of topology.agentLinks || []) {
    const relType = l.type === 'SHARES_MEMORY_WITH' ? 'SHARES_MEMORY_WITH' : 'DELEGATES_TO';
    lines.push(
      `MATCH (a:Agent {id: ${cypherStr(l.source)}}), (b:Agent {id: ${cypherStr(l.target)}}) CREATE (a)-[:${relType} {label: ${cypherStr(l.label || '')}, severed: ${Boolean(l.severed)}}]->(b);`
    );
  }
  for (const l of topology.agentServers || []) {
    lines.push(
      `MATCH (a:Agent {id: ${cypherStr(l.agentId)}}), (s:McpServer {id: ${cypherStr(l.serverId)}}) CREATE (a)-[:USES_SERVER]->(s);`
    );
  }
  for (const t of topology.tools || []) {
    lines.push(
      `MATCH (s:McpServer {id: ${cypherStr(t.serverId)}}), (t:Tool {id: ${cypherStr(t.id)}}) CREATE (s)-[:EXPOSES]->(t);`
    );
  }
  for (const l of topology.ingestLinks || []) {
    lines.push(
      `MATCH (e:EntrySurface {id: ${cypherStr(l.entryId)}}), (t:Tool {id: ${cypherStr(l.toolId)}}) CREATE (e)-[:INGESTED_BY {channel: ${cypherStr(l.channel || '')}}]->(t);`
    );
  }
  for (const l of topology.accessLinks || []) {
    lines.push(
      `MATCH (t:Tool {id: ${cypherStr(l.toolId)}}), (s:SecretAsset {id: ${cypherStr(l.secretId)}}) CREATE (t)-[:ACCESSES {mode: ${cypherStr(l.mode || 'read')}}]->(s);`
    );
  }
  for (const l of topology.exfilLinks || []) {
    lines.push(
      `MATCH (t:Tool {id: ${cypherStr(l.toolId)}}), (s:ExfilSink {id: ${cypherStr(l.sinkId)}}) CREATE (t)-[:EXFILTRATES_TO {channel: ${cypherStr(l.channel || '')}}]->(s);`
    );
  }
  return lines.join('\n');
}
