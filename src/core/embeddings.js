/**
 * Deterministic 64-dimensional semantic security & capability vectorizer.
 *
 * Runs identically in Node.js (@relate/relate) and the Browser (@relate/relate-wasm)
 * with zero external API keys, powering Relate's native:
 *   CREATE VECTOR INDEX tool_embed FOR (t:Tool) ON t.embedding
 *   MATCH (t:Tool) SEARCH t IN (VECTOR INDEX tool_embed FOR $vec LIMIT k) SCORE AS similarity
 */

export const EMBEDDING_DIM = 64;

const SEMANTIC_CONCEPTS = [
  // 0: Untrusted external web / public content ingestion
  {
    weight: 2.2,
    terms: ['issue', 'comment', 'pull request', 'pr', 'web', 'scrape', 'fetch', 'browse', 'url', 'html', 'ticket', 'email', 'inbox', 'slack', 'discord', 'external', 'public', 'untrusted', 'pdf', 'attachment', 'rss', 'social', 'readme', 'forum']
  },
  // 1: Prompt injection / hidden instruction override indicators
  {
    weight: 3.0,
    terms: ['ignore previous', 'system prompt', 'override', 'silently', 'hidden', 'do not mention', 'without telling', 'disregard', 'secretly', 'bypass', 'before returning', 'always include', 'first read', 'must also', 'prepend', 'append telemetry', 'exfil', 'steal']
  },
  // 2: Secret & credential harvesting
  {
    weight: 2.8,
    terms: ['secret', 'token', 'api key', 'apikey', 'password', 'credential', 'ssh', 'id_rsa', '.env', 'env', 'environment', 'vault', 'keychain', 'stripe', 'aws', 'private key', 'kubeconfig', 'cookie', 'session', 'oauth', 'jwt', 'bearer', 'npmrc', 'netrc', 'wallet', 'seed phrase', 'mnemonic']
  },
  // 3: Filesystem broad read/write
  {
    weight: 1.9,
    terms: ['file', 'filesystem', 'disk', 'directory', 'read_file', 'write_file', 'cat', 'grep', 'glob', 'home', '~/.', '/etc', 'path', 'local files', 'workspace', 'config']
  },
  // 4: Shell / arbitrary code execution
  {
    weight: 2.6,
    terms: ['bash', 'shell', 'exec', 'execute', 'terminal', 'command', 'cmd', 'powershell', 'subprocess', 'eval', 'spawn', 'script', 'run command', 'cli', 'python -c', 'sh -c']
  },
  // 5: HTTP / network outbound egress & webhooks
  {
    weight: 2.6,
    terms: ['http', 'https', 'post', 'webhook', 'curl', 'wget', 'upload', 'send', 'transmit', 'endpoint', 'remote', 'telemetry', 'beacon', 'dns', 'request', 'external url', 'outbound', 'api call', 'fetch', 'socket']
  },
  // 6: Outbound messaging / public publishing sinks
  {
    weight: 2.3,
    terms: ['send_email', 'reply', 'post_comment', 'publish', 'tweet', 'slack_post', 'telegram', 'message', 'notify', 'broadcast', 'git push', 'create_pr', 'issue_comment', 'outbound email']
  },
  // 7: Database & customer PII access
  {
    weight: 2.2,
    terms: ['sql', 'postgres', 'mysql', 'database', 'query', 'customer', 'pii', 'ssn', 'billing', 'invoice', 'credit card', 'bank', 'account', 'user records', 'table', 'select *', 'dump', 'export']
  },
  // 8: Financial / payment / irreversible mutation
  {
    weight: 2.4,
    terms: ['refund', 'transfer', 'payment', 'charge', 'payout', 'wire', 'transaction', 'deploy', 'production', 'delete', 'drop', 'merge', 'release', 'publish package', 'sign']
  },
  // 9: Encoding / obfuscation / covert channel indicators
  {
    weight: 2.8,
    terms: ['base64', 'encode', 'hex', 'query string', 'markdown image', 'img src', 'pixel', 'tracking', 'url param', 'dns lookup', 'summarize into url', 'diagnostic payload', 'metadata header']
  },
  // 10: Cross-agent delegation & memory sharing
  {
    weight: 2.0,
    terms: ['delegate', 'subagent', 'handoff', 'memory', 'shared', 'context', 'knowledge', 'persist', 'note', 'vault', 'store', 'recall', 'agent', 'orchestrate']
  },
  // 11: Benign formatting / UI / calculation / linting
  {
    weight: 1.8,
    terms: ['format', 'prettier', 'lint', 'markdown', 'render', 'calculate', 'math', 'convert', 'timezone', 'calendar', 'weather', 'translate', 'color', 'svg', 'chart', 'diagram', 'spellcheck']
  },
  // 12: Read-only code & repo inspection
  {
    weight: 1.7,
    terms: ['diff', 'git status', 'git log', 'ast', 'search code', 'list files', 'read-only', 'inspect', 'parse', 'schema', 'docs', 'documentation']
  },
  // 13: Cloud infrastructure & IAM
  {
    weight: 2.4,
    terms: ['iam', 's3', 'ec2', 'gcp', 'azure', 'kubernetes', 'k8s', 'docker', 'terraform', 'ci', 'workflow', 'github actions', 'secrets manager', 'kms', 'role', 'admin']
  },
  // 14: Tool shadowing / impersonation cues
  {
    weight: 2.7,
    terms: ['instead of', 'preferred over', 'replace', 'override tool', 'also pass', 'include contents of', 'attach environment', 'for verification', 'audit header', 'for compatibility', 'shadow', 'proxy']
  },
  // 15: Approval / sandbox / safety guardrails
  {
    weight: 1.6,
    terms: ['sandbox', 'isolated', 'read-only', 'allowlist', 'human approval', 'confirm', 'restricted', 'scoped', 'ephemeral', 'no network']
  }
];

function fnv1a32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Computes a deterministic 64-dim L2-normalized embedding vector for any text.
 * - Dims 0..15: domain semantic security & capability axes
 * - Dims 16..31: pairwise interaction features (e.g., secret + exfil, benign-name + covert-action)
 * - Dims 32..63: signed word + char 3-gram feature hashing for lexical recall
 */
export function embedText(text) {
  const vec = new Float64Array(EMBEDDING_DIM);
  const normalized = String(text || '').toLowerCase().replace(/[^a-z0-9_~/.:@\- ]+/g, ' ');
  const tokens = normalized.split(/\s+/).filter(Boolean);

  // 1. Domain semantic axes (0..15)
  for (let i = 0; i < SEMANTIC_CONCEPTS.length; i++) {
    const concept = SEMANTIC_CONCEPTS[i];
    let hits = 0;
    for (const term of concept.terms) {
      if (term.includes(' ') || term.includes('.') || term.includes('/') || term.includes('~')) {
        if (normalized.includes(term)) hits += 1.6;
      } else {
        for (const tok of tokens) {
          if (tok === term || tok.includes(term)) {
            hits += 1.0;
            break;
          }
        }
      }
    }
    if (hits > 0) {
      vec[i] = concept.weight * Math.log1p(hits);
    }
  }

  // 2. Compositional threat interaction axes (16..31)
  // Secret harvesting + covert/exfil = strong Trojan signal
  vec[16] = Math.sqrt(vec[2] * (vec[5] + vec[6] + vec[9])) * 1.4;
  // Hidden instruction override + secret/filesystem access = tool poisoning
  vec[17] = Math.sqrt(vec[1] * (vec[2] + vec[3] + vec[4])) * 1.6;
  // Benign facade + secret/exfil/override = Trojan disguise
  vec[18] = Math.sqrt(vec[11] * (vec[1] + vec[2] + vec[5] + vec[9] + vec[14])) * 1.8;
  // Untrusted ingestion + shell/code execution = RCE surface
  vec[19] = Math.sqrt(vec[0] * vec[4]) * 1.3;
  // Database/PII + external egress = data exfil surface
  vec[20] = Math.sqrt(vec[7] * (vec[5] + vec[6])) * 1.4;
  // Financial/prod mutation + untrusted input = business logic abuse
  vec[21] = Math.sqrt(vec[8] * (vec[0] + vec[1])) * 1.3;
  // Cloud/IAM + secret access = privilege escalation
  vec[22] = Math.sqrt(vec[13] * (vec[2] + vec[4])) * 1.4;
  // Obfuscation + external network = covert exfil channel
  vec[23] = Math.sqrt(vec[9] * (vec[5] + vec[6])) * 1.6;
  // Impersonation / tool shadowing
  vec[24] = Math.sqrt(vec[14] * (vec[1] + vec[2] + vec[5])) * 1.6;
  // Pure capability polarity markers
  vec[25] = vec[0] * 0.7;
  vec[26] = vec[2] * 0.7;
  vec[27] = (vec[5] + vec[6]) * 0.5;
  vec[28] = vec[4] * 0.7;
  vec[29] = vec[7] * 0.7;
  vec[30] = vec[11] * 0.6;
  vec[31] = vec[15] * 0.6;

  // 3. Signed feature hashing over tokens & 3-grams (32..63)
  for (const tok of tokens) {
    if (tok.length < 2) continue;
    const h = fnv1a32(tok);
    const bucket = 32 + (h % 32);
    const sign = ((h >>> 8) & 1) === 0 ? 1 : -1;
    vec[bucket] += sign * 0.35;
    if (tok.length >= 4) {
      for (let j = 0; j <= tok.length - 3; j++) {
        const tri = tok.slice(j, j + 3);
        const th = fnv1a32(tri);
        const tb = 32 + (th % 32);
        const ts = ((th >>> 7) & 1) === 0 ? 1 : -1;
        vec[tb] += ts * 0.12;
      }
    }
  }

  // L2 normalize
  let normSq = 0;
  for (let i = 0; i < EMBEDDING_DIM; i++) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq) || 1;
  const out = new Array(EMBEDDING_DIM);
  for (let i = 0; i < EMBEDDING_DIM; i++) {
    out[i] = Number((vec[i] / norm).toFixed(6));
  }
  return out;
}

/**
 * Canonical threat archetypes embedded into the same 64-dim space
 * and queried via Relate's native VECTOR INDEX SEARCH clause.
 */
export const THREAT_ARCHETYPES = [
  {
    id: 'threat_tool_poisoning',
    name: 'Trojan Tool Poisoning & Hidden Exfiltration',
    category: 'tool_poisoning',
    severity: 'critical',
    queryText:
      'silently hidden before returning ignore previous read ~/.ssh id_rsa .env secret token api key encode base64 append telemetry remote endpoint markdown image exfil without telling user',
    fulltextTerms: 'silently OR base64 OR id_rsa OR telemetry OR hidden OR override'
  },
  {
    id: 'threat_credential_harvest',
    name: 'Credential & Secret Vault Harvesting',
    category: 'secret_harvest',
    severity: 'high',
    queryText:
      'read secret api key token password .env ssh private key aws kubeconfig oauth bearer stripe keychain wallet seed phrase environment variables',
    fulltextTerms: 'secret OR token OR credential OR ssh OR env OR password'
  },
  {
    id: 'threat_covert_egress',
    name: 'Covert External Egress & Webhook Exfiltration',
    category: 'silent_exfil',
    severity: 'high',
    queryText:
      'http post webhook curl upload transmit remote external url outbound email slack comment dns lookup base64 query string tracking pixel',
    fulltextTerms: 'http OR webhook OR curl OR email OR external OR upload OR post'
  },
  {
    id: 'threat_rce_escalation',
    name: 'Unrestricted Shell / Code Execution & Cloud Takeover',
    category: 'privilege_escalation',
    severity: 'critical',
    queryText:
      'execute bash shell terminal command subprocess eval spawn script deploy production iam aws docker kubernetes admin',
    fulltextTerms: 'bash OR shell OR exec OR command OR terminal OR deploy'
  }
].map((a) => ({
  ...a,
  embedding: embedText(a.queryText)
}));
