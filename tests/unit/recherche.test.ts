// Tests de lib/recherche.ts : meme normalisation du telephone qu'en base
// (prive.normaliser_tel), recherche insensible aux accents.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normaliserTel, sansAccents } from '../../lib/recherche.ts';

test('normaliserTel : les ecritures d\'un meme numero donnent le meme resultat', () => {
  for (const t of ['677 12 34 56', '677-12-34-56', '+237 677123456', '00237677123456', '237677123456', '677123456']) {
    assert.equal(normaliserTel(t), '677123456', t);
  }
});

test('normaliserTel : vide, null et numeros partiels', () => {
  assert.equal(normaliserTel(''), '');
  assert.equal(normaliserTel(null), '');
  assert.equal(normaliserTel(undefined), '');
  assert.equal(normaliserTel('6 77'), '677');
  // 237 en tete d'un numero qui n'a pas 12 chiffres : garde tel quel.
  assert.equal(normaliserTel('2376771'), '2376771');
});

test('sansAccents : minuscules sans accents, espaces retires aux bords', () => {
  assert.equal(sansAccents('  Hélène '), 'helene');
  assert.equal(sansAccents('ÉCHARPE à Pois'), 'echarpe a pois');
  assert.equal(sansAccents(null), '');
});
