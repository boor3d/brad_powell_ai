// Builds the public site into docs/ from the resume LaTeX and content/*.json.
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { at, compile, parseResume, plain, privateParts, toPublic } from './lib.mjs';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const list = (items) => (items.length ? `<ul>${items.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : '');

/** Throws if anything private shows up in text that is about to be published. */
export function assertNoLeaks(source, outputs) {
  const flat = (s) => plain(s).toLowerCase().replace(/\s+/g, ' ');
  const secrets = privateParts(source)
    .flatMap((p) => p.split(/\\item(?![a-zA-Z])/)).map((p) => flat(p.replace(/\\[a-zA-Z]+/g, ' ')))
    .filter((p) => p.length > 5);
  for (const [name, text] of Object.entries(outputs)) {
    const t = text.toLowerCase().replace(/&amp;/g, '&').replace(/\s+/g, ' ');
    const hit = secrets.find((s) => t.includes(s));
    if (hit) throw new Error(`Private text would be published in ${name}: "${hit.slice(0, 50)}". Nothing was written.`);
    const pattern = /ts\/sci|polygraph|\(\d{3}\)\s*\d{3}[-. ]\d{4}|\b\d{3}[-.]\d{3}[-.]\d{4}\b/.exec(t);
    if (pattern) throw new Error(`"${pattern[0]}" looks like a clearance or phone number and would be published in ${name}. Wrap it in \\private{...}. Nothing was written.`);
  }
}

const access = (p) =>
  p.access === 'public' ? `<a href="${esc(p.url)}">Public on GitHub</a>`
  : p.access === 'fork' ? `<a href="${esc(p.url)}">Fork on GitHub</a>`
  : p.access === 'resume' ? ''
  : '<span>Private repo, description only</span>';
const stack = (p) => (p.stack.length ? `<p class="stack">${p.stack.map(esc).join(', ')}</p>` : '');

const featured = (p, demo) => `
<article class="feature" id="${p.id}">
  <div class="feature-copy">
    <h3>${esc(p.name)}</h3>
    <p class="summary">${esc(p.summary)}</p>
    ${list(p.points)}
    ${stack(p)}
    <p class="access">${access(p)}</p>
  </div>
  <div class="demo" data-demo="${p.demo}">${demo}</div>
</article>`;

const row = (p) => `
<details class="project" id="${p.id}">
  <summary><span class="p-name">${esc(p.name)}</span><span class="p-sum">${esc(p.summary)}</span><span class="p-year">${esc(p.year)}</span></summary>
  <div class="p-body">${list(p.points)}<div>${stack(p)}<p class="access">${access(p)}</p></div></div>
</details>`;

const orgBlock = (o) => `
<article class="org" id="${slug(o.name)}">
  <header><h3>${esc(o.name)}</h3><p>${esc(o.place)}</p></header>
  <div>${o.roles.map((r) => `<section class="role"><h4>${esc(r.title)}</h4><p class="dates">${esc(r.dates)}</p>${list(r.bullets)}</section>`).join('')}${list(o.bullets)}</div>
</article>`;

export async function build() {
  const site = JSON.parse(await readFile(at('content/site.json'), 'utf8'));
  const projects = JSON.parse(await readFile(at('content/projects.json'), 'utf8'));

  // With "showResume": false in content/site.json the resume is never even read.
  // When it is on, a fresh clone has no private source, so it falls back to the committed public copy.
  const on = site.showResume === true;
  const file = on ? (site.resume && existsSync(at(site.resume)) ? site.resume : 'content/resume.public.tex') : null;
  const source = on ? await readFile(at(file), 'utf8') : '';
  const pub = toPublic(source);
  const r = on ? parseResume(pub) : { sections: [], name: site.name, email: site.email, linkedin: site.linkedin, github: site.github };
  for (const f of ['name', 'email']) if (!r[f]) throw new Error(on ? `The resume has no \\${f}{...} line, which the website needs.` : `content/site.json has no "${f}".`);

  // Projects listed only on the resume join the page automatically.
  const isProjects = (s) => /project/i.test(s.title);
  for (const o of r.sections.filter(isProjects).flatMap((s) => s.orgs)) {
    if (projects.some((p) => p.name.toLowerCase() === o.name.toLowerCase())) continue;
    const text = [o.name, ...o.roles.flatMap((x) => [x.title, ...x.bullets]), ...o.bullets].join(' ');
    projects.push({
      id: slug(o.name), name: o.name, access: 'resume', year: (o.roles[0]?.dates.match(/\d{4}/g) ?? ['']).at(-1),
      summary: o.roles[0]?.title ?? '', points: [...o.roles.flatMap((x) => x.bullets), ...o.bullets], stack: [],
      caps: site.capabilities.filter((c) => c.terms && new RegExp(c.terms, 'i').test(text)).map((c) => c.id),
    });
  }

  // Graph: capabilities link to projects (tagged) and employers or schools (matched on resume text).
  const sections = r.sections.filter((s) => !isProjects(s));
  const orgs = sections.flatMap((s) => s.orgs.map((o) => ({ o, edu: /education/i.test(s.title) })));
  const used = new Set(projects.flatMap((p) => p.caps));
  const nodes = [
    ...site.capabilities.filter((c) => c.terms || used.has(c.id)).map((c) => ({ id: c.id, label: c.label, kind: 'cap', about: c.about })),
    ...projects.map((p) => ({ id: p.id, label: p.short ?? p.name, kind: 'project', about: p.summary })),
  ];
  const links = projects.flatMap((p) => p.caps.map((c) => [c, p.id]));
  for (const { o, edu } of orgs) {
    const text = o.roles.flatMap((x) => [x.title, ...x.bullets]).join(' ');
    const caps = site.capabilities.filter((c) => c.terms && new RegExp(c.terms, 'i').test(text));
    if (!caps.length) continue;
    nodes.push({ id: slug(o.name), label: o.name, kind: 'work', about: edu ? o.roles[0].title : o.roles.map((x) => x.title).join(', ') });
    links.push(...caps.map((c) => [c.id, slug(o.name)]));
  }

  const demos = Object.fromEntries(await Promise.all(['trace', 'gate', 'steer'].map(async (d) => [d, await readFile(at(`site/demo-${d}.html`), 'utf8')])));
  const vars = {
    TITLE: esc([r.name, r.headline].filter(Boolean).join(' | ')), NAME: esc(r.name), HEADLINE: esc(r.headline ?? ''), LEDE: esc(site.lede), URL: esc(site.url), PDF: esc(site.pdf),
    EMAIL: esc(r.email),
    PROFILES: [['LinkedIn', 'linkedin.com/in/', r.linkedin], ['GitHub', 'github.com/', r.github]]
      .filter(([, , user]) => user).map(([label, base, user]) => `<a href="https://${base}${esc(user)}">${label}</a>`).join(''),
    FEATURED: projects.filter((p) => p.demo).map((p) => featured(p, demos[p.demo])).join(''),
    PROJECTS: projects.filter((p) => !p.demo).map(row).join(''),
    RESUME: sections.map((s) => `<section class="record"><h2>${esc(s.title)}</h2>${s.orgs.map(orgBlock).join('')}</section>`).join(''),
    GRAPH: JSON.stringify({ nodes, links }).replace(/</g, '\\u003c'),
  };
  let page = await readFile(at('site/index.html'), 'utf8');
  page = page.replace(on ? /<!--\/?resume-->/g : /<!--resume-->[\s\S]*?<!--\/resume-->/g, '');
  const html = page.replace(/\{\{(\w+)\}\}/g, (_, k) => {
    if (!(k in vars)) throw new Error(`Unknown placeholder {{${k}}} in site/index.html`);
    return vars[k];
  });

  assertNoLeaks(source, { 'the web page': html, 'the public LaTeX': pub });
  const c = on ? await compile(pub, 'public') : {};
  if (c.error) throw new Error(`The public resume did not compile: ${c.error}`);

  // Everything checked out, so write.
  await rm(at('docs'), { recursive: true, force: true });
  await mkdir(at('docs'), { recursive: true });
  for (const f of await readdir(at('site'))) {
    if (!f.endsWith('.html')) await cp(at('site', f), at('docs', f), { recursive: true });
  }
  await writeFile(at('docs/index.html'), html);
  if (on) await writeFile(at('docs', site.pdf), c.pdf);
  await writeFile(at('docs/.nojekyll'), '');
  if (on) await writeFile(at('content/resume.public.tex'), pub);
  else await rm(at('content/resume.public.tex'), { force: true });
  return { source: file ?? 'content/ only (resume is off)', projects: projects.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const r = await build();
    console.log(`Built docs/ from ${r.source} (${r.projects} projects).`);
  } catch (e) { console.error(`Build stopped. ${e.message}`); process.exit(1); }
}
