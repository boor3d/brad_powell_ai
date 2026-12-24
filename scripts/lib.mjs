// Shared by the site build and Resume Studio: compile LaTeX, strip private text, parse a resume.
import { spawn } from 'node:child_process';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const at = (...p) => path.join(ROOT, ...p);

export function run(cmd, args, { cwd, input, timeout = 120_000, env } = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd, env: env ?? process.env });
    let out = '', err = '', timedOut = false;
    const t = setTimeout(() => { timedOut = true; p.kill('SIGKILL'); }, timeout);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => { clearTimeout(t); resolve({ code: -1, out, err: String(e), timedOut }); });
    p.on('close', (code) => { clearTimeout(t); resolve({ code, out, err, timedOut }); });
    p.stdin.on('error', () => {});
    p.stdin.end(input ?? '');
  });
}

// ---- LaTeX source handling ---------------------------------------------------

/** Remove comments: everything from an unescaped % to the end of the line. */
export const stripComments = (tex) =>
  tex.split('\n').map((l) => {
    const m = /(^|[^\\])((?:\\\\)*)%/.exec(l);
    if (!m) return l;
    const kept = l.slice(0, m.index + m[1].length + m[2].length);
    return kept.trim() ? kept : null;
  }).filter((l) => l !== null).join('\n');

/** Read a balanced {...} group starting at or after `i` (whitespace allowed). */
function group(s, i) {
  while (/\s/.test(s[i] ?? '')) i++;
  if (s[i] !== '{') return null;
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === '\\') { j++; continue; }
    if (s[j] === '{') depth++;
    else if (s[j] === '}' && --depth === 0) return { text: s.slice(i + 1, j), end: j + 1 };
  }
  throw new Error('Unbalanced braces: a { is never closed.');
}

/** Replace every \cmd{...} using fn(content). */
function replaceCmd(s, cmd, fn) {
  const re = new RegExp(`\\\\${cmd}(?![a-zA-Z])`, 'g');
  let out = '', pos = 0, m;
  while ((m = re.exec(s))) {
    const g = group(s, re.lastIndex);
    if (!g) continue;
    out += s.slice(pos, m.index) + fn(g.text);
    pos = re.lastIndex = g.end;
  }
  return out + s.slice(pos);
}

export function privateParts(tex) {
  const parts = [];
  replaceCmd(stripComments(tex), 'private', (t) => (parts.push(t), ''));
  return parts;
}

/** The version that may leave this machine: no comments, no \private, \public unwrapped. */
export function toPublic(tex) {
  let s = replaceCmd(stripComments(tex), 'private', () => '');
  s = replaceCmd(s, 'public', (t) => t);
  s = s.replace(/\\begin\{bullets\}\s*\\end\{bullets\}/g, '');
  if (/\\private(?![a-zA-Z])/.test(s)) throw new Error('A \\private command is written without {braces}, so it cannot be removed safely.');
  return s.replace(/\n[ \t]*\n(\s*\n)+/g, '\n\n').replace(/[ \t]+$/gm, '');
}

/** Turn inline LaTeX into plain text. */
export function plain(s) {
  s = replaceCmd(s, 'href', () => '');
  for (const c of ['textbf', 'textit', 'emph', 'underline', 'texttt', 'mbox', 'private', 'medium']) s = replaceCmd(s, c, (t) => t);
  s = replaceCmd(s, 'public', () => '');
  return s
    .replace(/\\textbar(\{\})?/g, '|').replace(/\\textasciitilde(?:\{\}|\s+|(?![a-zA-Z]))/g, '\u0001').replace(/\\LaTeX(\{\})?/g, 'LaTeX')
    .replace(/\\([&%$#_{}])/g, '$1').replace(/\\\\/g, ' ').replace(/\\[ ,;]/g, ' ')
    .replace(/---/g, '\u2014').replace(/--/g, '\u2013').replace(/~/g, ' ')
    .replace(/``/g, '\u201c').replace(/''/g, '\u201d').replace(/`/g, '\u2018').replace(/'/g, '\u2019')
    .replace(/\\[a-zA-Z]+\s*/g, '').replace(/[{}]/g, '').replace(/\s+/g, ' ').replace(/\u0001/g, '~').trim();
}

export function parseResume(tex) {
  const s = stripComments(tex);
  const r = { sections: [] };
  for (const f of ['name', 'headline', 'email', 'phone', 'website', 'linkedin', 'github', 'clearance']) {
    replaceCmd(s, f, (t) => ((r[f] ??= plain(t)), ''));
  }
  const body = s.slice(Math.max(0, s.indexOf('\\begin{document}')));
  const re = /\\(section|org|role|skills|item)(?![a-zA-Z])/g;
  let m, sec, org, role;
  while ((m = re.exec(body))) {
    const args = [];
    let end = re.lastIndex;
    for (let n = { section: 1, org: 2, role: 2, skills: 2, item: 0 }[m[1]]; n > 0; n--) {
      const g = group(body, end);
      if (!g) break;
      args.push(plain(g.text)); end = g.end;
    }
    re.lastIndex = end;
    if (m[1] === 'section') { sec = { title: args[0], orgs: [] }; r.sections.push(sec); org = role = null; }
    else if (m[1] === 'org' && sec) { org = { name: args[0], place: args[1] ?? '', roles: [], bullets: [] }; sec.orgs.push(org); role = null; }
    else if (m[1] === 'skills' && sec) { sec.orgs.push({ name: args[0], place: '', roles: [], bullets: [args[1] ?? ''] }); org = role = null; }
    else if (m[1] === 'role' && org) { role = { title: args[0], dates: args[1] ?? '', bullets: [] }; org.roles.push(role); }
    else if (m[1] === 'item') {
      const rest = body.slice(end);
      const stop = rest.search(/\\(item|end|section|org|role|skills)(?![a-zA-Z])/);
      const text = plain(stop < 0 ? rest : rest.slice(0, stop));
      if (text) (role ?? org)?.bullets.push(text);
    }
  }
  return r;
}

// ---- Compile -----------------------------------------------------------------

export const tectonic = () => (existsSync(at('.tools/tectonic')) ? at('.tools/tectonic') : 'tectonic');

/** Compile LaTeX source to PDF bytes. Returns { pdf, pages } or { error, line, log }. */
export async function compile(tex, slot = 'main') {
  const dir = at('.build', slot);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  await cp(at('template'), dir, { recursive: true });
  await writeFile(path.join(dir, 'resume.tex'), tex);
  const r = await run(tectonic(), ['--untrusted', '--keep-logs', '--chatter', 'minimal', 'resume.tex'], { cwd: dir, timeout: 180_000 });
  const log = (r.err + r.out).trim();
  if (r.code === 0) {
    const texlog = await readFile(path.join(dir, 'resume.log'), 'utf8').catch(() => '');
    return { pdf: await readFile(path.join(dir, 'resume.pdf')), pages: Number(/Output written on \S+ \((\d+) page/.exec(texlog)?.[1] ?? 0), log };
  }
  if (r.code === -1) return { error: 'The LaTeX engine is missing. Run: npm run setup', log };
  if (r.timedOut) return { error: 'LaTeX took longer than 3 minutes and was stopped.', log };
  const m = /error: (?:resume\.tex:(\d+): )?(.+)/.exec(log);
  return { error: m ? m[2] : 'LaTeX could not compile this file.', line: m?.[1] ? Number(m[1]) : null, log };
}
