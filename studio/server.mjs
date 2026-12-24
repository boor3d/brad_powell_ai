// Resume Studio: a local LaTeX editor with live PDF preview. Listens on this computer only.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { at, compile, toPublic } from '../scripts/lib.mjs';
import { build } from '../scripts/build.mjs';
import { importResume } from './import.mjs';

const PORT = Number(process.env.PORT ?? 4321);
const DIR = at('resumes'), HISTORY = at('resumes/.history');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.png': 'image/png' };
class Bad extends Error {}

const nameOf = (url) => {
  const n = url.searchParams.get('name') ?? '';
  if (!/^[a-z0-9][a-z0-9 _.-]*\.tex$/i.test(n) || n.includes('..')) throw new Bad('Use letters, numbers and dashes for the file name.');
  return n;
};
async function body(req, limit = 60e6) {
  const parts = []; let size = 0;
  for await (const c of req) { if ((size += c.length) > limit) throw new Bad('That upload is too large (limit 40 MB).'); parts.push(c); }
  return Buffer.concat(parts);
}
// One LaTeX run at a time.
let chain = Promise.resolve();
const queued = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };

/** Save, keeping the previous version in resumes/.history. */
async function save(name, tex) {
  const f = path.join(DIR, name);
  if (existsSync(f)) {
    const old = await readFile(f, 'utf8');
    if (old === tex) return;
    const dir = path.join(HISTORY, name);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.tex`), old);
  }
  await writeFile(f, tex);
}
const freeName = (base) => {
  const clean = base.replace(/\.[^.]*$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'imported';
  for (let i = 1; ; i++) { const n = `${clean}${i > 1 ? `-${i}` : ''}.tex`; if (!existsSync(path.join(DIR, n))) return n; }
};
const rev = (tex) => createHash('sha256').update(tex).digest('hex').slice(0, 16);
const siteConfig = async () => JSON.parse(await readFile(at('content/site.json'), 'utf8'));

const api = {
  'GET /api/files': async () => {
    const cfg = await siteConfig();
    const current = cfg.showResume === true ? path.basename(cfg.resume) : null;
    const names = (await readdir(DIR)).filter((f) => f.endsWith('.tex'));
    const files = await Promise.all(names.map(async (name) => ({ name, site: name === current, changed: (await stat(path.join(DIR, name))).mtimeMs })));
    return files.sort((a, b) => b.site - a.site || b.changed - a.changed);
  },
  'GET /api/file': async (req, url) => {
    const f = path.join(DIR, nameOf(url));
    if (!existsSync(f)) throw new Bad('That resume no longer exists.');
    const tex = await readFile(f, 'utf8');
    return { tex, rev: rev(tex) };
  },
  'PUT /api/file': async (req, url) => {
    const name = nameOf(url);
    if (url.searchParams.has('new') && existsSync(path.join(DIR, name))) throw new Bad(`${name} already exists. Pick another name.`);
    const tex = (await body(req)).toString('utf8'), seen = url.searchParams.get('rev'), f = path.join(DIR, name);
    // The window was opened before someone else saved this file: ask instead of overwriting.
    if (seen && existsSync(f) && rev(await readFile(f, 'utf8')) !== seen) return { conflict: true };
    await save(name, tex);
    return { ok: true, rev: rev(tex) };
  },
  'GET /api/history': async (req, url) => {
    const dir = path.join(HISTORY, nameOf(url));
    return existsSync(dir) ? (await readdir(dir)).filter((f) => f.endsWith('.tex')).sort().reverse().slice(0, 50) : [];
  },
  'GET /api/version': async (req, url) => {
    const id = url.searchParams.get('id') ?? '';
    if (!/^[\dTZ-]+\.tex$/.test(id)) throw new Bad('Unknown version.');
    return { tex: await readFile(path.join(HISTORY, nameOf(url), id), 'utf8') };
  },
  'POST /api/import': async (req) => {
    const { files } = JSON.parse((await body(req)).toString('utf8'));
    if (!files?.length) throw new Bad('No file arrived.');
    const r = await queued(() => importResume(files.map((f) => ({ name: String(f.name), data: Buffer.from(f.data, 'base64') }))));
    const name = freeName(path.basename(String(files[0].name)));
    await save(name, r.tex);
    return { name, error: r.error };
  },
  'POST /api/site': async (req, url) => {
    if ((await siteConfig()).showResume !== true) throw new Bad('Your resume is turned off on the website, so nothing was published. To turn it on, set "showResume" to true in content/site.json.');
    const name = nameOf(url), before = await readFile(at('content/site.json'), 'utf8');
    const cfg = { ...JSON.parse(before), resume: `resumes/${name}` };
    await writeFile(at('content/site.json'), JSON.stringify(cfg, null, 2) + '\n');
    try { await queued(build); } catch (e) { await writeFile(at('content/site.json'), before); throw new Bad(e.message); }
    return { ok: true };
  },
};

const server = http.createServer(async (req, res) => {
  const json = (code, v) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
  try {
    // Refuse other hosts (DNS rebinding) and writes from other websites (the header forces a CORS check).
    if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(req.headers.host)) return json(403, { error: 'Local use only.' });
    if (req.method !== 'GET' && req.headers['x-studio'] !== '1') return json(403, { error: 'Local use only.' });
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (req.method === 'POST' && url.pathname === '/api/compile') {
      let tex = (await body(req)).toString('utf8');
      const pub = url.searchParams.get('mode') === 'public';
      if (pub) { try { tex = toPublic(tex); } catch (e) { return json(422, { error: e.message }); } }
      const r = await queued(() => compile(tex, 'studio'));
      if (r.error) return json(422, { error: r.error, line: pub ? null : r.line });
      res.writeHead(200, { 'content-type': 'application/pdf', 'x-pages': String(r.pages) });
      return res.end(r.pdf);
    }
    const h = api[`${req.method} ${url.pathname}`];
    if (h) return json(200, await h(req, url));
    if (req.method !== 'GET') return json(404, { error: 'Not found' });

    // /site/ shows the built website, exactly as it would be published.
    const site = url.pathname.startsWith('/site/');
    const p = decodeURIComponent(site ? url.pathname.slice(5) : url.pathname).replace(/^\/$/, '/index.html');
    const base = site ? at('docs') : p.startsWith('/fonts/') ? at('site') : at('studio/ui');
    const f = path.join(base, path.normalize(p));
    if (!f.startsWith(base + path.sep) || !existsSync(f)) return json(404, { error: 'Not found' });
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(await readFile(f));
  } catch (e) {
    if (!(e instanceof Bad)) console.error(e);
    json(e instanceof Bad ? 400 : 500, { error: e.message });
  }
});

// Started by the Mac app: stop when the app goes away, even if it crashes.
if (process.env.STUDIO_APP) process.stdin.resume().on('end', () => process.exit(0)).on('error', () => process.exit(0));

await mkdir(DIR, { recursive: true });
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is busy. Resume Studio may already be open at http://localhost:${PORT}. To use another port: PORT=4322 npm run studio` : e.message); process.exit(1); });
server.listen(PORT, '127.0.0.1', () => {
  const u = `http://localhost:${PORT}`;
  console.log(`Resume Studio is running at ${u}  (Ctrl+C to stop)`);
  if (process.platform === 'darwin' && !process.env.NO_OPEN) spawn('open', [u], { stdio: 'ignore' });
});
