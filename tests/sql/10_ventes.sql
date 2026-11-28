-- Enregistrement d'une vente : stock, total, paiement, cliente, remises.
begin;
do $$
declare v bigint; v2 bigint; c1 bigint;
begin
  insert into produits (id, nom, prix, stock_restant, stock_initial) values (101, 'Robe', 10000, 5, 5), (102, 'Sac', 5000, 2, 2);
  insert into produits_couts (produit_id, prix_achat) values (101, 6000);
  perform test.connecter(7, false);

  -- Vente simple payee
  v := enregistrer_vente('Awa', '677 12 34 56', '[{"produit_id":101,"quantite":2},{"produit_id":102,"quantite":1}]', 'paye', null, 'cash');
  perform test.egal((select total from ventes where id = v), 25000::numeric, 'total = prix base x quantites');
  perform test.egal((select montant_paye from ventes where id = v), 25000::numeric, 'paye complet');
  perform test.egal((select reste_a_payer from ventes where id = v), 0::numeric, 'reste 0');
  perform test.egal((select vendeuse_id from ventes where id = v), 7::bigint, 'vendeuse = utilisateur connecte');
  perform test.egal((select stock_restant from produits where id = 101), 3, 'stock robe decremente');
  perform test.egal((select stock_restant from produits where id = 102), 1, 'stock sac decremente');
  perform test.egal((select count(*) from paiements where vente_id = v)::int, 1, 'un paiement');
  perform test.egal((select prix_achat_unitaire from vente_produits_couts c join vente_produits vp on vp.id = c.vente_produit_id where vp.vente_id = v and vp.produit_id = 101), 6000::numeric, 'cout fige');
  perform test.egal((select count(*) from mouvements_stock where vente_id = v and type = 'vente')::int, 2, 'stock journalise');
  c1 := (select cliente_id from ventes where id = v);
  perform test.egal((select telephone from clientes where id = c1), '677123456', 'telephone normalise');

  -- Meme cliente retrouvee malgre un format different du numero
  v2 := enregistrer_vente('Awa D.', '+237 677-123-456', '[{"produit_id":101,"quantite":1}]', 'partiel', 4000, 'orange_money');
  perform test.egal((select cliente_id from ventes where id = v2), c1, 'pas de doublon de cliente');
  perform test.egal((select reste_a_payer from ventes where id = v2), 6000::numeric, 'paiement partiel : reste du');
  perform test.egal((select statut_paiement from ventes where id = v2), 'partiel', 'statut partiel');

  -- Refus
  perform test.refuse($q$ select enregistrer_vente('X', null, '[{"produit_id":102,"quantite":5}]', 'paye', null, 'cash') $q$, 'Stock insuffisant', 'stock insuffisant');
  perform test.refuse($q$ select enregistrer_vente('X', null, '[]', 'paye', null, 'cash') $q$, 'panier est vide', 'panier vide');
  perform test.refuse($q$ select enregistrer_vente(' ', null, '[{"produit_id":102,"quantite":1}]', 'paye', null, 'cash') $q$, 'nom de la cliente', 'nom obligatoire');
  perform test.refuse($q$ select enregistrer_vente('X', null, '[{"produit_id":102,"quantite":1}]', 'partiel', 9000, 'cash') $q$, 'Montant paye invalide', 'paye > total');
  perform test.refuse($q$ select enregistrer_vente('X', null, '[{"produit_id":102,"quantite":1}]', 'paye', null, 'cash', 999999) $q$, 'Cliente introuvable', 'cliente inconnue');
end $$;
rollback;

-- Remises : plafond vendeuse (20 % par defaut), admin sans plafond.
begin;
do $$
declare v bigint;
begin
  insert into produits (id, nom, prix, stock_restant) values (111, 'Robe', 10000, 10);
  perform test.connecter(7, false);
  v := enregistrer_vente('Awa', null, '[{"produit_id":111,"quantite":2}]', 'paye', null, 'cash', null, 4000, 'fidelite');
  perform test.egal((select total from ventes where id = v), 16000::numeric, 'total net apres remise');
  perform test.egal((select remise from ventes where id = v), 4000::numeric, 'remise enregistree');
  perform test.egal((select remise_motif from ventes where id = v), 'fidelite', 'motif');
  perform test.refuse($q$ select enregistrer_vente('Awa', null, '[{"produit_id":111,"quantite":2}]', 'paye', null, 'cash', null, 4001) $q$, 'maximum autorise', 'remise au-dela du plafond');
  perform test.refuse($q$ select enregistrer_vente('Awa', null, '[{"produit_id":111,"quantite":1}]', 'paye', null, 'cash', null, -1) $q$, 'Remise invalide', 'remise negative');
  update reglages set remise_max_pct = 0;
  perform test.refuse($q$ select enregistrer_vente('Awa', null, '[{"produit_id":111,"quantite":1}]', 'paye', null, 'cash', null, 1) $q$, 'maximum autorise', 'plafond 0 : remises interdites');
  perform test.connecter(1, true);
  v := enregistrer_vente('Awa', null, '[{"produit_id":111,"quantite":1}]', 'paye', null, 'cash', null, 10000);
  perform test.egal((select total from ventes where id = v), 0::numeric, 'admin : remise sans plafond');
end $$;
rollback;
