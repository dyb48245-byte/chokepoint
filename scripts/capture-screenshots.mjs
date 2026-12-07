import http from 'http';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);
const distDir = path.resolve('dist');
const shotDir = path.resolve('docs/screenshots');
fs.mkdirSync(shotDir, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const full = path.join(distDir, rel);
  if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(full);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
});

server.listen(0, '127.0.0.1', async () => {
  const { port } = server.address();
  const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const shots = [
    ['dashboard-initial.png', `http://127.0.0.1:${port}/?scenario=startup-mcp&tab=chokepoints`],
    ['vector-poisoning.png', `http://127.0.0.1:${port}/?scenario=startup-mcp&tab=poisoning`],
    ['autosolve-safe.png', `http://127.0.0.1:${port}/?scenario=startup-mcp&autosolve=1`],
    ['cypher-plan.png', `http://127.0.0.1:${port}/?scenario=startup-mcp&tab=cypher`]
  ];
  try {
    for (const [file, url] of shots) {
      const outPath = path.join(shotDir, file);
      await execFileAsync(chrome, [
        '--headless=new',
        '--disable-gpu',
        '--window-size=1440,900',
        '--virtual-time-budget=9000',
        `--screenshot=${outPath}`,
        url
      ], { timeout: 30000 });
      console.log(`[OK] ${file} (${(fs.statSync(outPath).size / 1024).toFixed(1)} KB)`);
    }
  } finally {
    server.close();
  }
});
