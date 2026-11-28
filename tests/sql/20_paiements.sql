-- Encaissement d'un reste du (vendeuse sur ses ventes, admin sur toutes).
begin;
do $$
declare v bigint;
begin
  insert into produits (id, nom, prix, stock_restant) values (201, 'Robe', 10000, 5);
  perform test.connecter(7, false);
  v := enregistrer_vente('Awa', null, '[{"produit_id":201,"quantite":1}]', 'partiel', 3000, 'cash');

  perform test.connecter(8, false);
  perform test.refuse(format('select enregistrer_paiement(%s, 1000, %L)', v, 'cash'), 'propres ventes', 'autre vendeuse refusee');

  perform test.connecter(7, false);
  perform test.refuse(format('select enregistrer_paiement(%s, 8000, %L)', v, 'cash'), 'superieur au reste', 'depassement refuse');
  perform test.refuse(format('select enregistrer_paiement(%s, 0, %L)', v, 'cash'), 'positif', 'montant nul refuse');
  perform enregistrer_paiement(v, 2000, 'orange_money');
  perform test.egal((select reste_a_payer from ventes where id = v), 5000::numeric, 'reste apres versement');
  perform test.egal((select statut_paiement from ventes where id = v), 'partiel', 'toujours partiel');

  perform test.connecter(1, true);
  perform enregistrer_paiement(v, 5000, 'cash');
  perform test.egal((select reste_a_payer from ventes where id = v), 0::numeric, 'solde par l''admin');
  perform test.egal((select statut_paiement from ventes where id = v), 'paye', 'statut paye');
  perform test.egal((select montant_paye from ventes where id = v), (select sum(montant) from paiements where vente_id = v), 'paye = somme des paiements');
  perform test.refuse(format('select enregistrer_paiement(%s, 1, %L)', v, 'cash'), 'deja soldee', 'vente soldee');
end $$;
rollback;
