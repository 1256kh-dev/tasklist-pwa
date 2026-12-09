import assert from 'node:assert/strict';
import * as L from '../lists.js';
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; } catch (e) { fail++; console.log('FAIL:', name, '\n  ', e.message); } }
const enc = s => '?add=' + encodeURIComponent(s);

t('no query -> not found', () => assert.deepEqual(L.readAddParam(''), { found: false, title: null, cut: false, rest: '' }));
t('other params only -> not found, rest kept', () => { const r = L.readAddParam('?x=1'); assert.equal(r.found, false); assert.equal(r.rest, '?x=1'); });
t('non-string -> not found', () => assert.equal(L.readAddParam(undefined).found, false));
t('encoded Japanese decoded', () => assert.equal(L.readAddParam(enc('牛乳を買う')).title, '牛乳を買う'));
t('raw (unencoded) Japanese also works', () => assert.equal(L.readAddParam('?add=牛乳を買う').title, '牛乳を買う'));
t('+ means space', () => assert.equal(L.readAddParam('?add=buy+milk').title, 'buy milk'));
t('encoded + kept', () => assert.equal(L.readAddParam(enc('C++')).title, 'C++'));
t('& and = inside encoded title kept', () => assert.equal(L.readAddParam(enc('A&B=C')).title, 'A&B=C'));
t('trim and collapse spaces/newlines/tabs', () => assert.equal(L.readAddParam(enc('  牛乳\n\tを　買う  ')).title, '牛乳 を 買う'));
t('control / zero-width chars removed', () => assert.equal(L.readAddParam(enc('a\u0000b\u200bc\u202ed')).title, 'a b c d'));
t('empty -> found, title null', () => { for (const q of ['?add=', '?add', enc('   '), enc('\n\n')]) { const r = L.readAddParam(q); assert.equal(r.found, true, q); assert.equal(r.title, null, q); } });
t('malformed percent does not throw', () => { const r = L.readAddParam('?add=%E0%A4%A'); assert.equal(r.found, true); assert.equal(typeof r.title, 'string'); });
t('exactly max not cut', () => { const r = L.readAddParam(enc('あ'.repeat(L.MAX_ADD_TITLE))); assert.equal(r.cut, false); assert.equal(Array.from(r.title).length, L.MAX_ADD_TITLE); });
t('overlong cut to max', () => { const r = L.readAddParam(enc('あ'.repeat(5000))); assert.equal(r.cut, true); assert.equal(Array.from(r.title).length, L.MAX_ADD_TITLE); });
t('emoji not split when cutting', () => { const r = L.readAddParam(enc('😀'.repeat(300))); assert.equal(r.title, '😀'.repeat(L.MAX_ADD_TITLE)); });
t('html stays plain text', () => assert.equal(L.readAddParam(enc('<img src=x onerror=alert(1)>')).title, '<img src=x onerror=alert(1)>'));
t('add removed, other params kept', () => { const r = L.readAddParam('?utm=a&add=x&b=2'); assert.equal(r.title, 'x'); assert.equal(r.rest, '?utm=a&b=2'); });
t('only add -> rest empty', () => assert.equal(L.readAddParam(enc('x')).rest, ''));
t('multiple add -> first non-empty, all removed', () => { const r = L.readAddParam('?add=&add=b&add=c'); assert.equal(r.title, 'b'); assert.equal(r.rest, ''); });
console.log(`intake: ${pass} passed, ${fail} failed`); if (fail) process.exit(1);
