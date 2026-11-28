-- Fiches clientes : modification et fusion (admin).
begin;
do $$
declare a bigint; b bigint; c bigint;
begin
  insert into clientes (nom, telephone) values ('Awa', '677123456') returning id into a;
  insert into clientes (nom, telephone) values ('Awa B', null) returning id into b;
  insert into clientes (nom, telephone) values ('Binta', '699001122') returning id into c;
  insert into ventes (vendeuse_id, cliente_id, total, montant_paye, reste_a_payer, statut_paiement) values (7, a, 1000, 1000, 0, 'paye'), (7, b, 2000, 0, 2000, 'partiel');

  perform test.connecter(7, false);
  perform test.refuse(format('select modifier_cliente(%s, %L, null)', a, 'X'), 'administrateur', 'vendeuse refusee');

  perform test.connecter(1, true);
  perform test.refuse(format('select modifier_cliente(%s, %L, %L)', b, 'Awa B', '+237 699 00 11 22'), 'appartient deja', 'numero deja pris');
  perform modifier_cliente(a, '  Awa Diallo ', '+237 677 12 34 56');
  perform test.egal((select nom from clientes where id = a), 'Awa Diallo', 'nom nettoye');
  perform test.egal((select telephone from clientes where id = a), '677123456', 'numero normalise');

  perform test.egal(fusionner_clientes(b, a), 1, 'une vente deplacee');
  perform test.egal((select count(*) from clientes where id = a)::int, 0, 'fiche absorbee supprimee');
  perform test.egal((select telephone from clientes where id = b), '677123456', 'numero recupere');
  perform test.egal((select count(*) from ventes where cliente_id = b)::int, 2, 'toutes les ventes rattachees');
  perform test.refuse(format('select fusionner_clientes(%s, %s)', b, b), 'differentes', 'fusion avec soi-meme');
end $$;
rollback;
