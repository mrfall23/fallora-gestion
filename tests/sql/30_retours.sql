-- Retour et echange d'un article, puis annulation du reste de la vente.
begin;
do $$
declare v bigint; r jsonb;
begin
  insert into produits (id, nom, prix, stock_restant) values (301, 'Robe', 10000, 10), (302, 'Sac', 5000, 10), (303, 'Foulard', 3000, 1);
  insert into produits_couts (produit_id, prix_achat) values (301, 6000), (302, 2000), (303, 1000);
  perform test.connecter(7, false);
  -- 2 robes + 1 sac = 25 000, remise 2 500 (10 %), paye 22 500
  v := enregistrer_vente('Awa', null, '[{"produit_id":301,"quantite":2},{"produit_id":302,"quantite":1}]', 'paye', null, 'cash', null, 2500);

  perform test.refuse(format('select retourner_article(%s, 1, null)', (select id from vente_produits where vente_id = v and produit_id = 301)), 'administrateur', 'vendeuse refusee');

  perform test.connecter(1, true);
  perform test.refuse(format('select retourner_article(%s, 3, null)', (select id from vente_produits where vente_id = v and produit_id = 301)), 'superieure a celle vendue', 'quantite trop grande');

  -- Retour d'une robe : valeur 9 000 (remise deduite), rendue en Orange Money
  r := retourner_article((select id from vente_produits where vente_id = v and produit_id = 301), 1, 'Trop petite', 'orange_money');
  perform test.egal((r->>'montant_retour')::numeric, 9000::numeric, 'valeur retournee, remise deduite');
  perform test.egal((r->>'rembourse')::numeric, 9000::numeric, 'rembourse');
  perform test.egal((select total from ventes where id = v), 13500::numeric, 'nouveau total');
  perform test.egal((select remise from ventes where id = v), 1500::numeric, 'remise au prorata');
  perform test.egal((select montant_paye from ventes where id = v), 13500::numeric, 'paye ramene au total');
  perform test.egal((select montant from paiements where vente_id = v and montant < 0), -9000::numeric, 'remboursement = paiement negatif');
  perform test.egal((select stock_restant from produits where id = 301), 9, 'robe remise en stock');
  perform test.egal((select quantite from vente_produits where vente_id = v and produit_id = 301), 1, 'ligne reduite');

  -- Echange du sac contre le foulard (dernier en stock)
  r := retourner_article((select id from vente_produits where vente_id = v and produit_id = 302), 1, 'Couleur', 'cash', 303);
  perform test.egal((r->>'montant_echange')::numeric, 3000::numeric, 'valeur echange');
  perform test.egal((select total from ventes where id = v), 12000::numeric, 'total apres echange');
  perform test.egal((r->>'rembourse')::numeric, 1500::numeric, 'difference rendue');
  perform test.egal((select count(*) from vente_produits where vente_id = v and produit_id = 302)::int, 0, 'ligne du sac supprimee');
  perform test.egal((select stock_restant from produits where id = 303), 0, 'foulard sorti du stock');
  perform test.egal((select prix_achat_unitaire from vente_produits_couts c join vente_produits vp on vp.id = c.vente_produit_id where vp.vente_id = v and vp.produit_id = 303), 1000::numeric, 'cout fige du foulard');
  perform test.egal((select count(*) from mouvements_stock where vente_id = v and type in ('retour', 'echange'))::int, 3, 'mouvements retour / echange');
  perform test.egal((select count(*) from retours where vente_id = v)::int, 2, 'historique des retours');
  perform test.refuse(format('select retourner_article(%s, 1, null, %L, 303)', (select id from vente_produits where vente_id = v and produit_id = 301), 'cash'), 'Stock insuffisant', 'echange sans stock');

  -- Annulation de ce qui reste : seuls les articles encore vendus reviennent
  perform annuler_vente(v, 'test');
  perform test.egal((select stock_restant from produits where id = 301), 10, 'robe restante remise en stock');
  perform test.egal((select stock_restant from produits where id = 303), 1, 'foulard remis en stock');
  perform test.egal((select stock_restant from produits where id = 302), 10, 'sac pas compte deux fois');
  perform test.refuse(format('select retourner_article(%s, 1, null)', (select id from vente_produits where vente_id = v and produit_id = 301)), 'annulee', 'retour sur vente annulee');
  perform test.refuse(format('select annuler_vente(%s, %L)', v, 'encore'), 'deja annulee', 'double annulation');
end $$;
rollback;
