// Tests de lib/variantes.ts : affichage des noms d'articles et regroupement
// des tailles / couleurs d'un meme article.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { libelleVariante, nomArticle, nomDeBase, grouperParModele, categoriesDe } from '../../lib/variantes.ts';

test('nomArticle : taille et couleur entre parentheses, rien pour un article simple', () => {
  assert.equal(nomArticle({ nom: 'Robe wax', taille: 'M', couleur: 'Rouge' }), 'Robe wax (M, Rouge)');
  assert.equal(nomArticle({ nom: 'Robe wax', taille: 'M' }), 'Robe wax (M)');
  assert.equal(nomArticle({ nom: 'Robe wax', couleur: ' Bleu ' }), 'Robe wax (Bleu)');
  assert.equal(nomArticle({ nom: 'Sac cuir', taille: null, couleur: '' }), 'Sac cuir');
});

test('libelleVariante : etiquette courte', () => {
  assert.equal(libelleVariante({ taille: 'M', couleur: 'Rouge' }), 'M · Rouge');
  assert.equal(libelleVariante({ taille: ' ', couleur: null }), '');
});

test('nomDeBase : modele s\'il existe, sinon le nom', () => {
  assert.equal(nomDeBase({ nom: 'Robe wax', modele: 'Robe wax' }), 'Robe wax');
  assert.equal(nomDeBase({ nom: 'Sac', modele: '  ' }), 'Sac');
});

test('grouperParModele : une carte par article, ordre conserve', () => {
  const produits = [
    { id: 1, nom: 'Robe wax', modele: 'Robe wax', taille: 'S' },
    { id: 2, nom: 'Sac', modele: null },
    { id: 3, nom: 'Robe wax', modele: 'robe WAX ', taille: 'M' },
    { id: 4, nom: 'Sac', modele: null },
  ];
  const groupes = grouperParModele(produits);
  assert.deepEqual(groupes.map(g => [g.base, g.variantes.map(v => v.id)]), [
    ['Robe wax', [1, 3]],
    ['Sac', [2, 4]], // meme nom sans modele : regroupes aussi (cle = nom)
  ]);
});

test('categoriesDe : distinctes, triees a la francaise, vides ignorees', () => {
  assert.deepEqual(categoriesDe([{ categorie: 'Sacs' }, { categorie: 'Écharpes' }, { categorie: null }, { categorie: ' ' }, { categorie: 'Sacs' }, { categorie: 'Robes' }]), ['Écharpes', 'Robes', 'Sacs']);
});
