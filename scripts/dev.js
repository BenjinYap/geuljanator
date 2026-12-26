// Local stand-in for Vercel: serves public/ and runs the functions in api/.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { POST as read } from '../api/read.js';
import { POST as translate } from '../api/translate.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const env = join(root, '.env.local');
if (existsSync(env)) process.loadEnvFile(env);

const API = { '/api/read': read, '/api/translate': translate };
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
const port = Number(process.env.PORT ?? 3000);

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (API[pathname] && req.method === 'POST') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const response = await API[pathname](new Request(`http://localhost${pathname}`, {
      method: 'POST', headers: req.headers, body: Buffer.concat(chunks),
    }));
    res.writeHead(response.status, { 'Content-Type': 'application/json' });
    return res.end(await response.text());
  }
  const file = normalize(pathname === '/' ? '/index.html' : pathname);
  try {
    const body = await readFile(join(root, 'public', file));
    res.writeHead(200, { 'Content-Type': `${TYPES[extname(file)] ?? 'application/octet-stream'}; charset=utf-8` });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
