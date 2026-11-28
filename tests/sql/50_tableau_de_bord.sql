-- Tableau de bord : CA, benefice (remise au prorata), depenses.
begin;
do $$
declare d jsonb;
begin
  insert into produits (id, nom, prix, stock_restant, modele, taille) values (501, 'Robe', 10000, 10, 'Robe', 'S'), (502, 'Robe', 10000, 10, 'Robe', 'M'), (503, 'Sac', 5000, 10, null, null);
  insert into produits_couts (produit_id, prix_achat) values (501, 6000), (502, 6000), (503, 2000);
  perform test.connecter(7, false);
  perform enregistrer_vente('Awa', null, '[{"produit_id":501,"quantite":1},{"produit_id":502,"quantite":1},{"produit_id":503,"quantite":1}]', 'paye', null, 'cash', null, 5000);

  perform test.connecter(1, true);
  insert into depenses (categorie, montant) values ('Transport', 3000);
  perform test.refuse($q$ insert into depenses (categorie, montant) values ('Loyer', 0) $q$, 'depenses_montant_check', 'montant nul refuse');

  d := tableau_de_bord_admin();
  perform test.egal((d->'marge'->>'ca_periode')::numeric, 20000::numeric, 'CA net');
  -- 20 000 de CA - 14 000 de couts
  perform test.egal((d->'marge'->>'benefice_periode')::numeric, 6000::numeric, 'benefice brut');
  perform test.egal((d->'depenses'->>'mois')::numeric, 3000::numeric, 'depenses du mois');
  perform test.egal(jsonb_array_length(d->'produits_ca'), 2, 'tailles d''un meme article regroupees');
  perform test.egal((d->'produits_ca'->0->>'nom'), 'Robe', 'article le plus vendu');

  perform test.connecter(7, false);
  perform test.refuse('select tableau_de_bord_admin()', 'administratrice', 'reserve a l''admin');
end $$;
rollback;
