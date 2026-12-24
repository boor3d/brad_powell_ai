const $ = (id) => document.getElementById(id);
const tex = $('tex'), files = $('files'), hist = $('history');
let name = '', saved = '', rev = '', mode = 'full', pdfUrl = '', errLine = null, run = 0, timer = 0;

async function api(method, url, body) {
  const r = await fetch(url, { method, body, headers: { 'x-studio': '1' } });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
}
const q = (n) => `name=${encodeURIComponent(n)}`;
function say(msg, bad = false, line = null) {
  $('status').textContent = msg;
  document.querySelector('footer').classList.toggle('bad', bad);
  errLine = line; $('goto').hidden = !line; if (line) $('goto').textContent = `Go to line ${line}`;
}
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { say(e.message, true); } };

/* ---- Editor ---- */
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
function paint() {
  let depth = 0; // inside \private{...}
  $('hl').innerHTML = tex.value.split('\n').map((l, i) => {
    let out = '', rest = l;
    const span = (cls, t) => { out += `<span class="${cls}${depth ? ' p' : ''}">${esc(t)}</span>`; };
    while (rest) {
      const m = /^(\\private(?=\{))|^(\\(?:section|org|role|name|headline|skills)(?![a-zA-Z]))|^(\\[a-zA-Z]+|\\.)|^(%.*)|^([{}])|^([^\\%{}]+)|^(.)/.exec(rest);
      const t = m[0];
      if (m[1]) { depth ||= 0; span('b', t); if (!depth) { depth = 1; out += '<span class="k p">{</span>'; rest = rest.slice(t.length + 1); continue; } }
      else if (m[2]) span('b', t); else if (m[3]) span('k', t); else if (m[4]) span('c', t);
      else if (m[5]) { if (depth) { if (t === '{') depth++; span('k', t); if (t === '}') depth--; } else span('k', t); }
      else span('t', t);
      rest = rest.slice(t.length);
    }
    return i + 1 === errLine ? `<span class="err">${out || ' '}</span>` : out;
  }).join('\n') + '\n';
  $('save').disabled = tex.value === saved;
  document.title = `${tex.value === saved ? '' : '* '}${name} | Resume Studio`;
}
function changed(now = false) {
  paint(); clearTimeout(timer);
  timer = setTimeout(preview, now ? 0 : 700);
}
async function preview() {
  const id = ++run, src = tex.value;
  say('Typesetting');
  let r;
  try { r = await fetch(`/api/compile?mode=${mode}`, { method: 'POST', body: src, headers: { 'x-studio': '1' } }); }
  catch { return say('Resume Studio stopped. Run "npm run studio" again. Your unsaved text is still here.', true); }
  if (id !== run) return;
  if (!r.ok) { const e = await r.json(); say(e.error, true, e.line); $('pages').textContent = 'Preview shows the last version that worked'; return paint(); }
  const blob = await r.blob(), n = Number(r.headers.get('x-pages'));
  if (pdfUrl) URL.revokeObjectURL(pdfUrl);
  pdfUrl = URL.createObjectURL(blob);
  $('pdf').src = `${pdfUrl}#toolbar=0&navpanes=0&view=FitH`;
  $('pages').textContent = n ? `${n} page${n > 1 ? 's' : ''}` : '';
  say(mode === 'public' ? 'Public version: private parts removed' : tex.value === saved ? 'Saved' : 'Not saved yet'); paint();
}
function insert(before, after = '') {
  const pick = tex.value.slice(tex.selectionStart, tex.selectionEnd), start = tex.selectionStart;
  tex.focus();
  document.execCommand('insertText', false, before + pick + after); // keeps Undo working
  tex.setSelectionRange(start + before.length, start + before.length + pick.length);
}
const snips = {
  job: () => insert('\n\\org{Employer}{City, ST}\n\n\\role{Title}{Month 2025 -- Present}\n\\begin{bullets}\n  \\item ', '\n\\end{bullets}\n'),
  bullet: () => insert('\n  \\item '), section: () => insert('\n\\section{', '}\n'), skills: () => insert('\n\\skills{Category}{', '}\n'),
  private: () => insert('\\private{', '}'),
};
document.querySelectorAll('[data-snip]').forEach((b) => (b.onclick = () => snips[b.dataset.snip]()));
tex.addEventListener('input', () => changed());
$('goto').onclick = () => {
  const lines = tex.value.split('\n'), at = lines.slice(0, errLine - 1).join('\n').length + (errLine > 1 ? 1 : 0);
  tex.focus(); tex.setSelectionRange(at, at + (lines[errLine - 1]?.length ?? 0));
  $('hl').querySelector('.err')?.scrollIntoView({ block: 'center' });
};

/* ---- Files ---- */
async function loadHistory() {
  const v = await api('GET', `/api/history?${q(name)}`);
  hist.replaceChildren(new Option(v.length ? 'Earlier versions' : 'No earlier versions', ''), ...v.map((id) => {
    const [d, t] = id.replace(/\.tex$/, '').split('T'), [h, m, s] = t.split('-');
    return new Option(new Date(`${d}T${h}:${m}:${s}Z`).toLocaleString(), id);
  }));
  hist.disabled = !v.length;
}
async function open(n) {
  const list = await api('GET', '/api/files');
  if (!list.length) { say('No resumes yet. Upload one to start.'); return; }
  name = list.some((f) => f.name === n) ? n : list[0].name;
  files.replaceChildren(...list.map((f) => new Option(f.name.replace(/\.tex$/, '') + (f.site ? ' (on website)' : ''), f.name, false, f.name === name)));
  const f = await api('GET', `/api/file?${q(name)}`);
  saved = tex.value = f.tex; rev = f.rev;
  tex.setSelectionRange(0, 0); document.querySelector('.scroll').scrollTop = 0;
  localStorage.setItem('resume', name);
  await loadHistory(); changed(true);
}
const okToLeave = () => tex.value === saved || confirm(`Discard unsaved changes to ${name}?`);
const save = guard(async () => { const t = tex.value;
  let r = await api('PUT', `/api/file?${q(name)}&rev=${rev}`, t);
  if (r.conflict) {
    if (!confirm(`${name} was changed somewhere else after you opened it here. Replace it with what is in this window? The other version stays under Earlier versions.`)) return say('Not saved. Reload to see the newer version, or use Save as new to keep this one.', true);
    r = await api('PUT', `/api/file?${q(name)}`, t);
  }
  rev = r.rev; saved = t; paint(); say('Saved'); await loadHistory(); });
$('save').onclick = save;
files.onchange = guard(async () => { const n = files.value; if (okToLeave()) await open(n); else files.value = name; });
$('copy').onclick = guard(async () => {
  const t = prompt('Name for the new version, for example "acme" or "lead-role":')?.trim();
  if (!t) return;
  const n = `${t.replace(/\.tex$/i, '')}.tex`;
  await api('PUT', `/api/file?${q(n)}&new=1`, tex.value); await open(n);
});
hist.onchange = guard(async () => {
  if (!hist.value) return;
  const v = await api('GET', `/api/version?${q(name)}&id=${encodeURIComponent(hist.value)}`);
  hist.value = ''; tex.focus(); tex.select(); document.execCommand('insertText', false, v.tex); // Undo brings the current text back
});
addEventListener('beforeunload', (e) => { if (tex.value !== saved) e.preventDefault(); });
addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); } });

/* ---- PDF and website ---- */
document.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => {
  mode = b.dataset.mode; document.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-pressed', x === b)); changed(true);
}));
// In the Mac app, PDFs go to the app: a save dialog, or Preview for printing.
const mac = window.webkit?.messageHandlers?.studio;
const pdfName = () => `${name.replace(/\.tex$/, '')}${mode === 'public' ? '-public' : ''}.pdf`;
const toMac = guard(async (action) => { const { data } = await read(await (await fetch(pdfUrl)).blob()); mac.postMessage({ action, name: pdfName(), data }); });
$('download').onclick = () => pdfUrl && (mac ? toMac('save') : Object.assign(document.createElement('a'), { href: pdfUrl, download: pdfName() }).click());
$('print').onclick = () => pdfUrl && (mac ? toMac('print') : window.open(pdfUrl));
$('view').onclick = () => window.open('/site/');
$('site').onclick = guard(async () => {
  if (tex.value !== saved) { await save(); if (tex.value !== saved) return; }
  say('Building the website'); await api('POST', `/api/site?${q(name)}`); await open(name);
  setTimeout(() => say('Website files updated. View website shows the result; commit and push to publish.'), 1500);
});

/* ---- Upload ---- */
const read = (f) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok({ name: f.name || 'pasted.png', data: r.result.split(',')[1] }); r.onerror = no; r.readAsDataURL(f); });
const upload = guard(async (list) => {
  if (!list.length || !okToLeave()) return;
  $('busy').hidden = false;
  try {
    const r = await api('POST', '/api/import', JSON.stringify({ files: await Promise.all(list.map(read)) }));
    await open(r.name);
    if (!r.error) setTimeout(() => say('Imported as a new resume. Check every line against your original.'), 1500);
  } finally { $('busy').hidden = true; }
});
$('upload').onclick = () => $('pickfile').click();
$('pickfile').onchange = (e) => { upload([...e.target.files]); e.target.value = ''; };
let over = 0;
const hasFiles = (e) => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', (e) => { if (hasFiles(e)) { over++; $('drop').hidden = false; } });
addEventListener('dragleave', (e) => { if (hasFiles(e) && --over <= 0) { over = 0; $('drop').hidden = true; } });
addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('drop', (e) => { if (!hasFiles(e)) return; e.preventDefault(); over = 0; $('drop').hidden = true; upload([...e.dataTransfer.files]); });
addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files ?? [])]; if (f.length) { e.preventDefault(); upload(f); } });

guard(() => open(localStorage.getItem('resume')))();
