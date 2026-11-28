-- ═══════════════════════════════════════════════════════════════════════
-- Socle de la base de test (lance par scripts/tests-sql.sh)
--
-- Reproduit, en minimal, la base de production telle qu'elle etait AVANT la
-- migration 20261011120000 (les tables d'origine ont ete creees hors
-- migrations) ; les migrations suivantes sont ensuite appliquees telles
-- quelles. Supabase est simule :
--   - roles anon / authenticated / service_role ;
--   - prive.mon_profil_id() / prive.est_admin() lisent les reglages de
--     session « test.profil » et « test.admin » (au lieu du jeton) ;
--   - schema storage minimal pour la migration des photos.
-- ═══════════════════════════════════════════════════════════════════════

do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;

create schema prive;
create function prive.mon_profil_id() returns bigint language sql stable as $$ select nullif(current_setting('test.profil', true), '')::bigint $$;
create function prive.est_admin() returns boolean language sql stable as $$ select coalesce(current_setting('test.admin', true), '') = '1' $$;
create function prive.est_connecte() returns boolean language sql stable as $$ select prive.mon_profil_id() is not null $$;

create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id bigserial primary key, bucket_id text, name text);
alter table storage.objects enable row level security;

create table public.utilisateurs (id bigserial primary key, nom text, email text, role text default 'vendeuse', actif boolean default true, auth_id uuid);
create table public.periodes (id bigserial primary key, nom text, debut timestamptz, fin timestamptz);
create table public.clientes (id bigserial primary key, nom text not null, telephone text, created_at timestamptz default now());
create unique index clientes_telephone_unique on public.clientes (telephone) where telephone is not null;
create table public.produits (id bigserial primary key, nom text not null, prix numeric not null, stock_restant integer not null default 0, stock_initial integer, actif boolean default true, image text, description text);
create table public.ventes (id bigserial primary key, vendeuse_id bigint references public.utilisateurs (id), cliente_id bigint references public.clientes (id), total numeric, montant_paye numeric, reste_a_payer numeric, statut_paiement text, annulee boolean default false, annulee_le timestamptz, annulee_par bigint references public.utilisateurs (id), motif_annulation text, date_vente timestamptz default now());
create table public.vente_produits (id bigserial primary key, vente_id bigint references public.ventes (id), produit_id bigint references public.produits (id), quantite integer, prix_unitaire numeric);
create table public.paiements (id bigserial primary key, vente_id bigint references public.ventes (id), montant numeric, mode text, date_paiement timestamptz default now());
create table public.produits_couts (produit_id bigint primary key references public.produits (id), prix_achat numeric, maj_le timestamptz);
create table public.vente_produits_couts (vente_produit_id bigint primary key references public.vente_produits (id) on delete cascade, prix_achat_unitaire numeric not null);
create function public.enregistrer_vente(text, text, jsonb, text, numeric, text) returns bigint language sql as $$ select 0::bigint $$;

-- Comptes de test : 1 = admin, 7 et 8 = vendeuses.
insert into public.utilisateurs (id, nom, role) values (1, 'Admin', 'admin'), (7, 'Aïcha', 'vendeuse'), (8, 'Binta', 'vendeuse');

-- ── Outils d'assertion ─────────────────────────────────────────────────
create schema test;

-- Echoue si obtenu <> attendu (compare en texte).
create function test.egal(p_obtenu anycompatible, p_attendu anycompatible, p_message text) returns void language plpgsql as $$
begin
  if p_obtenu is distinct from p_attendu then
    raise exception 'ECHEC % : obtenu « % », attendu « % »', p_message, p_obtenu, p_attendu;
  end if;
end $$;

-- Echoue si la requete NE leve PAS d'erreur contenant p_contient.
create function test.refuse(p_sql text, p_contient text, p_message text) returns void language plpgsql as $$
declare v_ok boolean := false; v_err text;
begin
  begin
    execute p_sql;
  exception when others then
    v_ok := true; v_err := sqlerrm;
  end;
  if not v_ok then raise exception 'ECHEC % : aucune erreur levee', p_message; end if;
  if position(p_contient in v_err) = 0 then
    raise exception 'ECHEC % : erreur « % », attendu « % »', p_message, v_err, p_contient;
  end if;
end $$;

-- Change l'utilisateur simule pour la suite de la transaction.
create function test.connecter(p_profil bigint, p_admin boolean) returns void language sql as $$
  select set_config('test.profil', p_profil::text, true), set_config('test.admin', case when p_admin then '1' else '' end, true);
$$;
