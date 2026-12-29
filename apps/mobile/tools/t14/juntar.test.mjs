// Lo quieto y lo que se mueve igual, junto (atlas.js, moveKey y sameRun): qué se junta y qué no.
// (node --import ./tools/t12/reg.mjs --test tools/t14/juntar.test.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import { moveKey, sameRun } from '../../src/render/atlas.js';
import { conCopias, randomPost } from '../../src/render/check14.js';
import { JUNTOS_FX, feed } from '../../src/data/gen.js';

const an = (fx, o = {}) => ({ fx, by: 'time', amt: 0.5, per: 4, cyc: 1, ...o });
const el = (anims = null, o = {}) => { const E = { k: 'fig', cx: 50, cy: 50, w: 20, h: 20, kids: [], body: { t: 'fig', soft: false }, anims, ...o }; E.sub = !!(anims && anims.length) || E.kids.some((k) => k.sub); return E; };
const n = (...L) => sameRun(L, 0);

test('los quietos seguidos se juntan, hasta el primero que se mueve', () => assert.equal(n(el(), el(), el([an('float')]), el()), 2));
test('los corrimientos iguales se juntan aunque tengan otro centro', () => {
  for (const f of ['float', 'sway', 'orbit']) assert.equal(n(el([an(f)]), el([an(f)], { cx: 80 })), 2, f);
});
test('lo que gira o escala se junta solo con el mismo centro', () => {
  for (const f of ['rock', 'spin', 'pulse', 'stretch']) {
    assert.equal(n(el([an(f)]), el([an(f)], { w: 90 })), 2, f);
    assert.equal(n(el([an(f)]), el([an(f)], { cx: 51 })), 1, f);
    assert.equal(n(el([an('float'), an(f)]), el([an('float'), an(f)], { cy: 51 })), 1, f);
  }
});
test('el orden de las animaciones no importa, y sí cada uno de sus valores', () => {
  assert.equal(n(el([an('float'), an('rock')]), el([an('rock'), an('float')])), 2);
  for (const o of [{ by: 'both' }, { amt: 0.6 }, { per: 5 }, { cyc: 2 }, { fx: 'sway' }]) assert.equal(n(el([an('float')]), el([an('float', o)])), 1, JSON.stringify(o));
  assert.equal(n(el([an('float')]), el([an('float'), an('float')])), 1);
});
test('blink y rainbow no se juntan nunca, tampoco con otras', () => {
  for (const f of ['blink', 'rainbow']) {
    assert.equal(moveKey(el([an(f)])), null, f);
    assert.equal(n(el([an('float'), an(f)]), el([an('float'), an(f)])), 1, f);
  }
});
test('no se junta lo que tiene adentro algo que se mueve, ni una figura desenfocada sola', () => {
  const con = (k) => el([an('float')], { kids: [k] });
  assert.equal(n(con(el()), con(el())), 2);
  assert.equal(n(con(el([an('spin')])), con(el([an('spin')]))), 1);
  assert.equal(moveKey(el(null, { body: { t: 'fig', soft: true } })), null);
});
test('la feed de prueba tiene todos los efectos y pasa por clean() entera; las copias al azar repiten animaciones', () => {
  const F = feed('juntos');
  assert.equal(F.length, 18);
  assert.equal(new Set(JUNTOS_FX).size, 8);
  for (const p of F) { const L = p.s.layers; assert.ok(L.length >= 30); assert.ok(L.filter((l) => l.in).length >= 10); }
  const a = randomPost(2001), b = conCopias(a, 1);
  assert.ok(b.s.layers.length > a.s.layers.length);
});
