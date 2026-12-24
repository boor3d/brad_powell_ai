import test from 'node:test';
import assert from 'node:assert/strict';
import { parseResume, plain, privateParts, stripComments, toPublic } from './lib.mjs';
import { assertNoLeaks } from './build.mjs';

const doc = String.raw`\documentclass{bradresume}
\name{A B}
\private{\phone{+1 (555) 010-2000}}
\begin{document}
\section{Work}
\org{Acme \& Co}{Here, MD}
\role{Lead}{2020 -- Present}
\begin{bullets}
  % secret note
  \private{ \item Hidden {nested \textbf{thing}} work }
  \public{ \item Shown only in public }
  \item Cut costs by 90\% % trailing note
\end{bullets}
\end{document}`;

test('comments go, escaped percent signs stay', () => {
  const s = stripComments(doc);
  assert.ok(!s.includes('secret note') && !s.includes('trailing note'));
  assert.ok(s.includes('90\\%'));
});
test('public version drops private text, including nested braces', () => {
  const p = toPublic(doc);
  for (const bad of ['555', 'Hidden', 'nested', '\\private', '\\public']) assert.ok(!p.includes(bad), bad);
  assert.ok(p.includes('Shown only in public'));
  assert.equal(privateParts(doc).length, 2);
});
test('emptied bullet lists are removed so LaTeX still compiles', () => {
  assert.ok(!toPublic('\\begin{bullets}\n\\private{\\item x}\n\\end{bullets}').includes('bullets'));
});
test('unbalanced or brace-less private is an error, never a silent leak', () => {
  assert.throws(() => toPublic('\\private{oops'));
  assert.throws(() => toPublic('\\private x'));
});
test('parses structure and inline text', () => {
  const r = parseResume(toPublic(doc));
  assert.equal(r.name, 'A B');
  assert.equal(r.phone, undefined);
  const o = r.sections[0].orgs[0];
  assert.equal(o.name, 'Acme & Co');
  assert.deepEqual(o.roles[0], { title: 'Lead', dates: '2020 \u2013 Present', bullets: ['Shown only in public', 'Cut costs by 90%'] });
  assert.equal(plain("``Hi'' --- it's"), '\u201cHi\u201d \u2014 it\u2019s');
});
test('a typed tilde survives, a LaTeX non-breaking space becomes a space', () => {
  assert.equal(plain('a \\textasciitilde{}60-person team, \\textasciitilde 90\\%, Dr.~Who'), 'a ~60-person team, ~90%, Dr. Who');
});
test('leak guard catches private text and unwrapped clearances', () => {
  assert.throws(() => assertNoLeaks(doc, { page: '<p>hidden nested thing work</p>' }));
  assert.throws(() => assertNoLeaks('', { page: 'TS/SCI' }));
  assert.throws(() => assertNoLeaks('', { page: 'call (555) 010-2000' }));
  assert.doesNotThrow(() => assertNoLeaks(doc, { page: 'Cut costs by 90%' }));
});
