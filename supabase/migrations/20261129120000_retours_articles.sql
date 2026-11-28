-- ═══════════════════════════════════════════════════════════════════════
-- Retour ou echange d'un article (sans annuler toute la vente)
--
-- retourner_article(ligne, quantite, motif, mode_remboursement, echange)
--   - rend au stock la quantite retournee (journal : 'retour') ;
--   - retire cette quantite de la ligne de vente (ligne supprimee si 0) :
--     CA, marges et rapports restent justes sans autre changement ;
--   - echange (facultatif) : ajoute a la meme vente le meme nombre d'un autre
--     article, au prix actuel, et le retire du stock (journal : 'echange') ;
--   - nouveau total = total - valeur retournee (+ article d'echange). La
--     valeur retournee tient compte d'une remise eventuelle (au prorata) ;
--   - si la cliente avait deja paye plus que le nouveau total, un paiement
--     NEGATIF (remboursement) est enregistre dans le mode choisi ; sinon le
--     reste du baisse simplement ;
--   - trace dans la table retours (qui, quand, quoi, combien, pourquoi).
--
-- Admin uniquement, comme l'annulation. Les ventes en ligne (site) sont
-- exclues : leur stock est gere par la reservation du site.
-- ═══════════════════════════════════════════════════════════════════════

-- Nouveaux types de mouvement de stock.
alter table public.mouvements_stock drop constraint if exists mouvements_stock_type_check;
alter table public.mouvements_stock add constraint mouvements_stock_type_check
  check (type in ('ouverture', 'creation', 'vente', 'annulation', 'reappro', 'correction', 'retour', 'echange'));

create table if not exists public.retours (
  id                bigint generated always as identity primary key,
  vente_id          bigint  not null references public.ventes (id),
  produit_id        bigint  not null references public.produits (id),
  quantite          integer not null check (quantite > 0),
  montant           numeric not null,           -- valeur retournee (remise deduite)
  echange_produit_id bigint references public.produits (id),
  montant_echange   numeric not null default 0, -- valeur de l'article donne en echange
  rembourse         numeric not null default 0, -- rendu a la cliente
  mode_remboursement text,
  motif             text,
  utilisateur_id    bigint references public.utilisateurs (id),
  cree_le           timestamptz not null default now()
);

create index if not exists retours_vente on public.retours (vente_id);

alter table public.retours enable row level security;
grant select on public.retours to authenticated;
grant all on public.retours to service_role;
drop policy if exists "retours: admin lit" on public.retours;
create policy "retours: admin lit" on public.retours for select to authenticated using (prive.est_admin());

create or replace function public.retourner_article(
  p_vente_produit_id   bigint,
  p_quantite           integer,
  p_motif              text,
  p_mode_remboursement text default 'cash',
  p_echange_produit_id bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ligne      record;
  v_vente      record;
  v_nouveau    record;
  v_coef       numeric;
  v_montant    numeric;
  v_ajout      numeric := 0;
  v_vp_id      bigint;
  v_total      numeric;
  v_paye       numeric;
  v_rembourse  numeric := 0;
  v_mode       text;
begin
  if not prive.est_admin() then
    raise exception 'Reserve a l''administrateur';
  end if;

  if p_quantite is null or p_quantite <= 0 then
    raise exception 'Quantite invalide';
  end if;

  select * into v_ligne from public.vente_produits where id = p_vente_produit_id for update;
  if not found then
    raise exception 'Article introuvable dans la vente';
  end if;

  select * into v_vente from public.ventes where id = v_ligne.vente_id for update;
  if v_vente.annulee then
    raise exception 'Cette vente est annulee';
  end if;
  if v_vente.canal = 'en_ligne' then
    raise exception 'Vente en ligne : le retour se gere depuis le site';
  end if;
  if p_quantite > v_ligne.quantite then
    raise exception 'Quantite superieure a celle vendue (%)', v_ligne.quantite;
  end if;

  v_mode := coalesce(nullif(btrim(p_mode_remboursement), ''), 'cash');

  -- Valeur retournee : prix de la ligne, remise de la vente au prorata.
  v_coef    := coalesce(v_vente.total / nullif(v_vente.total + coalesce(v_vente.remise, 0), 0), 1);
  v_montant := round(v_ligne.prix_unitaire * p_quantite * v_coef);

  -- 1. Retour en stock.
  perform set_config('fallora.mvt_type', 'retour', true);
  perform set_config('fallora.mvt_vente', v_vente.id::text, true);
  perform set_config('fallora.mvt_motif', coalesce(nullif(btrim(p_motif), ''), 'Retour client'), true);
  update public.produits set stock_restant = stock_restant + p_quantite where id = v_ligne.produit_id;

  if p_quantite = v_ligne.quantite then
    delete from public.vente_produits where id = v_ligne.id; -- son cout fige part avec (cascade)
  else
    update public.vente_produits set quantite = quantite - p_quantite where id = v_ligne.id;
  end if;

  -- 2. Echange : un autre article, meme quantite, au prix actuel.
  if p_echange_produit_id is not null then
    select id, nom, prix, stock_restant into v_nouveau
      from public.produits
     where id = p_echange_produit_id and actif = true
     for update;
    if not found then
      raise exception 'Article d''echange introuvable ou retire de la vente';
    end if;
    if v_nouveau.stock_restant < p_quantite then
      raise exception 'Stock insuffisant pour %', v_nouveau.nom;
    end if;

    insert into public.vente_produits (vente_id, produit_id, quantite, prix_unitaire)
    values (v_vente.id, v_nouveau.id, p_quantite, v_nouveau.prix)
    returning id into v_vp_id;
    insert into public.vente_produits_couts (vente_produit_id, prix_achat_unitaire)
    select v_vp_id, pc.prix_achat from public.produits_couts pc where pc.produit_id = v_nouveau.id;

    perform set_config('fallora.mvt_type', 'echange', true);
    update public.produits set stock_restant = stock_restant - p_quantite where id = v_nouveau.id;
    v_ajout := v_nouveau.prix * p_quantite;
  end if;

  perform set_config('fallora.mvt_type', '', true);
  perform set_config('fallora.mvt_vente', '', true);
  perform set_config('fallora.mvt_motif', '', true);

  -- 3. Nouveau total ; remboursement si la cliente a paye plus que ce total.
  v_total := greatest(0, v_vente.total - v_montant + v_ajout);
  select coalesce(sum(montant), 0) into v_paye from public.paiements where vente_id = v_vente.id;

  if v_paye > v_total then
    v_rembourse := v_paye - v_total;
    -- Paiement negatif = argent rendu (les totaux par mode restent justes).
    -- Si la table refuse les montants negatifs, le remboursement reste trace
    -- dans retours.rembourse.
    begin
      insert into public.paiements (vente_id, montant, mode) values (v_vente.id, -v_rembourse, v_mode);
    exception when check_violation then
      null;
    end;
    v_paye := v_total;
  end if;

  -- La part de remise de l'article rendu disparait avec lui (la remise reste
  -- ainsi proportionnelle aux articles gardes).
  update public.ventes
     set total           = v_total,
         remise          = greatest(0, coalesce(remise, 0) - (v_ligne.prix_unitaire * p_quantite - v_montant)),
         montant_paye    = v_paye,
         reste_a_payer   = greatest(0, v_total - v_paye),
         statut_paiement = case when v_total - v_paye <= 0 then 'paye' else 'partiel' end
   where id = v_vente.id;

  insert into public.retours (vente_id, produit_id, quantite, montant, echange_produit_id, montant_echange, rembourse, mode_remboursement, motif, utilisateur_id)
  values (v_vente.id, v_ligne.produit_id, p_quantite, v_montant, p_echange_produit_id, v_ajout, v_rembourse,
          case when v_rembourse > 0 then v_mode end, nullif(btrim(p_motif), ''), prive.mon_profil_id());

  return jsonb_build_object(
    'montant_retour', v_montant,
    'montant_echange', v_ajout,
    'rembourse', v_rembourse,
    'total', v_total,
    'reste_a_payer', greatest(0, v_total - v_paye)
  );
end;
$$;

revoke execute on function public.retourner_article(bigint, integer, text, text, bigint) from public, anon;
grant  execute on function public.retourner_article(bigint, integer, text, text, bigint) to authenticated;
