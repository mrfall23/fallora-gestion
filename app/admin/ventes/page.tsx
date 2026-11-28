'use client';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { toutLire, lireParIds } from '@/lib/requetes';
import RecuModal, { recuDepuisVente } from '../../components/RecuModal';
import { EtiquetteVariante } from '../../components/NomArticle';
import { libelleVariante, nomArticle } from '@/lib/variantes';
import { type RecuData } from '../../components/Recu';
import ListeChargement from '../../components/ListeChargement';

const BADGE = { fontSize: '12px', fontWeight: 700, padding: '5px 12px', borderRadius: '20px', whiteSpace: 'nowrap' as const };
const BADGE_PAID = { ...BADGE, color: 'var(--success)', background: 'var(--success-tint)', border: '1px solid var(--success-line)' };
const BADGE_PART = { ...BADGE, color: 'var(--warn)', background: 'var(--warn-tint)', border: '1px solid var(--warn-line)' };
const BADGE_ANNUL = { ...BADGE, color: 'var(--ink-55)', background: 'var(--surface-inset)', border: '1px solid var(--line)' };

const MODE_LABELS: Record<string, string> = { cash: 'Espèces', mobile_money: 'Mobile Money', orange_money: 'Orange Money' };
const GRILLE = '1.5fr 1.1fr 1fr .9fr .8fr 84px';
const PAR_PAGE = 50;

const champ: React.CSSProperties = { height: '42px', padding: '0 12px', borderRadius: '12px', background: 'var(--surface)', border: '1px solid var(--line)', outline: 'none', color: 'var(--ink)', fontSize: '13.5px' };

type Ligne = { vpId?: number; produitId?: number; nom: string; variante?: string; quantite: number; prix: number };
type Retour = { id: number; vente_id: number; quantite: number; montant: number; montant_echange: number; rembourse: number; mode_remboursement: string | null; motif: string | null; cree_le: string; produitNom: string; echangeNom: string | null };
type ProduitEchange = { id: number; nom: string; taille: string | null; couleur: string | null; prix: number; stock_restant: number };
type Paiement = { id: number; montant: number; mode: string; date_paiement: string };
type Vente = {
  id: number; date_vente: string; total: number; remise: number | null; remise_motif: string | null; montant_paye: number; reste_a_payer: number; statut_paiement: string;
  annulee: boolean; annulee_le: string | null; motif_annulation: string | null; vendeuse_id: number | null;
  canal?: string | null; reference_site?: string | null; // vente en ligne : commande du site (FA-1001…)
  clienteNom: string | null; clienteTelephone: string | null; vendeuseNom: string | null;
  lignes: Ligne[]; paiements: Paiement[]; retours: Retour[];
};

// Bornes de periode en heure locale (= heure du Cameroun sur les appareils de la boutique).
function debutPeriode(p: string): Date | null {
  const n = new Date();
  if (p === 'jour') return new Date(n.getFullYear(), n.getMonth(), n.getDate());
  if (p === '7j') return new Date(n.getFullYear(), n.getMonth(), n.getDate() - 6);
  if (p === 'mois') return new Date(n.getFullYear(), n.getMonth(), 1);
  if (p === 'mois_prec') return new Date(n.getFullYear(), n.getMonth() - 1, 1);
  return null;
}
function finPeriode(p: string): Date | null {
  const n = new Date();
  return p === 'mois_prec' ? new Date(n.getFullYear(), n.getMonth(), 1) : null;
}

export default function AdminVentes() {
  const [ventes, setVentes] = useState<Vente[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreurChargement, setErreurChargement] = useState('');
  // Filtres
  const [recherche, setRecherche] = useState('');
  const [periode, setPeriode] = useState('tout');
  const [vendeuse, setVendeuse] = useState('toutes');
  const [statut, setStatut] = useState('actives');
  const [limite, setLimite] = useState(PAR_PAGE);
  // Detail / actions
  const [ouverte, setOuverte] = useState<number | null>(null);
  const [recu, setRecu] = useState<RecuData | null>(null);
  const [venteAAnnuler, setVenteAAnnuler] = useState<number | null>(null);
  const [motif, setMotif] = useState('');
  const [erreurAnnul, setErreurAnnul] = useState('');
  const [annulation, setAnnulation] = useState(false);
  // Retour / echange d'un article
  const [retourLigne, setRetourLigne] = useState<number | null>(null); // id de la ligne (vente_produits)
  const [retourQte, setRetourQte] = useState(1);
  const [retourMotif, setRetourMotif] = useState('');
  const [retourMode, setRetourMode] = useState('cash');
  const [echangeId, setEchangeId] = useState('');
  const [produitsEchange, setProduitsEchange] = useState<ProduitEchange[]>([]);
  const [retourEnCours, setRetourEnCours] = useState(false);
  const [erreurRetour, setErreurRetour] = useState('');
  const [messageRetour, setMessageRetour] = useState('');

  useEffect(() => { chargerVentes(); }, []);

  const chargerVentes = async () => {
    try {
      const ventesData = await toutLire(() => supabase.from('ventes').select('*').order('date_vente', { ascending: false }).order('id', { ascending: false }));
      const venteIds = ventesData.map((v: any) => v.id);
      const [clientes, utilisateurs, vp, paiements] = await Promise.all([
        lireParIds('clientes', 'id, nom, telephone', 'id', ventesData.map((v: any) => v.cliente_id)),
        lireParIds('utilisateurs', 'id, nom', 'id', ventesData.map((v: any) => v.vendeuse_id)),
        lireParIds('vente_produits', 'id, vente_id, produit_id, quantite, prix_unitaire', 'vente_id', venteIds),
        lireParIds('paiements', 'id, vente_id, montant, mode, date_paiement', 'vente_id', venteIds),
      ]);
      // Table retours absente tant que la migration n'est pas appliquee : liste vide.
      type LigneRetour = Omit<Retour, 'produitNom' | 'echangeNom'> & { produit_id: number; echange_produit_id: number | null };
      const retours = await lireParIds<LigneRetour>('retours', 'id, vente_id, produit_id, quantite, montant, echange_produit_id, montant_echange, rembourse, mode_remboursement, motif, cree_le', 'vente_id', venteIds).catch(() => [] as LigneRetour[]);
      const produits = await lireParIds('produits', 'id, nom, taille, couleur', 'id', [...vp.map((x: any) => x.produit_id), ...retours.flatMap(r => r.echange_produit_id ? [r.produit_id, r.echange_produit_id] : [r.produit_id])]);
      const parId = <T extends { id: number }>(l: T[]) => new Map(l.map(x => [x.id, x]));
      const cMap = parId(clientes as any[]), uMap = parId(utilisateurs as any[]), pMap = parId(produits as any[]);
      const lignesPar = new Map<number, Ligne[]>(), paiementsPar = new Map<number, Paiement[]>();
      for (const x of vp as any[]) {
        const l = lignesPar.get(x.vente_id) || [];
        l.push({ vpId: x.id, produitId: x.produit_id, nom: pMap.get(x.produit_id)?.nom || 'Produit supprimé', variante: pMap.get(x.produit_id) ? libelleVariante(pMap.get(x.produit_id)) || undefined : undefined, quantite: x.quantite, prix: Number(x.prix_unitaire) || 0 });
        lignesPar.set(x.vente_id, l);
      }
      const retoursPar = new Map<number, Retour[]>();
      for (const r of retours) {
        const l = retoursPar.get(r.vente_id) || [];
        const pr = pMap.get(r.produit_id), pe = r.echange_produit_id ? pMap.get(r.echange_produit_id) : null;
        l.push({ ...r, montant: Number(r.montant) || 0, montant_echange: Number(r.montant_echange) || 0, rembourse: Number(r.rembourse) || 0, produitNom: pr ? nomArticle(pr) : 'Produit', echangeNom: pe ? nomArticle(pe) : null });
        retoursPar.set(r.vente_id, l);
      }
      for (const p of paiements as any[]) {
        const l = paiementsPar.get(p.vente_id) || [];
        l.push({ id: p.id, montant: Number(p.montant) || 0, mode: p.mode, date_paiement: p.date_paiement });
        paiementsPar.set(p.vente_id, l);
      }
      setVentes(ventesData.map((v: any) => ({
        ...v,
        clienteNom: cMap.get(v.cliente_id)?.nom || null,
        clienteTelephone: cMap.get(v.cliente_id)?.telephone || null,
        vendeuseNom: uMap.get(v.vendeuse_id)?.nom || (v.canal === 'en_ligne' ? 'Site web' : null),
        lignes: lignesPar.get(v.id) || [],
        paiements: (paiementsPar.get(v.id) || []).sort((a, b) => a.date_paiement.localeCompare(b.date_paiement)),
        retours: retoursPar.get(v.id) || [],
      })));
      setErreurChargement('');
    } catch (e: any) {
      setErreurChargement(`Impossible de charger les ventes : ${e?.message || 'erreur réseau'}`);
    }
    setChargement(false);
  };

  const vendeuses = useMemo(() => {
    const m = new Map<number, string>();
    for (const v of ventes) if (v.vendeuse_id && v.vendeuseNom) m.set(v.vendeuse_id, v.vendeuseNom);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [ventes]);

  const filtrees = useMemo(() => {
    const q = recherche.trim().toLowerCase().replace(/^n°\s*/, '');
    const debut = debutPeriode(periode), fin = finPeriode(periode);
    return ventes.filter(v => {
      if (statut === 'actives' && v.annulee) return false;
      if (statut === 'annulees' && !v.annulee) return false;
      if ((statut === 'paye' || statut === 'partiel') && (v.annulee || v.statut_paiement !== statut)) return false;
      if (vendeuse === 'site' ? v.canal !== 'en_ligne' : vendeuse !== 'toutes' && String(v.vendeuse_id) !== vendeuse) return false;
      const d = new Date(v.date_vente);
      if (debut && d < debut) return false;
      if (fin && d >= fin) return false;
      if (q) {
        const texte = [v.clienteNom, v.clienteTelephone, v.vendeuseNom, String(v.id), v.reference_site, ...v.lignes.map(l => `${l.nom} ${l.variante || ''}`)].filter(Boolean).join(' ').toLowerCase();
        if (!texte.includes(q)) return false;
      }
      return true;
    });
  }, [ventes, recherche, periode, vendeuse, statut]);

  const totaux = useMemo(() => {
    const actives = filtrees.filter(v => !v.annulee);
    return {
      nb: filtrees.length,
      ca: actives.reduce((s, v) => s + (Number(v.total) || 0), 0),
      encaisse: actives.reduce((s, v) => s + (Number(v.montant_paye) || 0), 0),
      reste: actives.reduce((s, v) => s + (Number(v.reste_a_payer) || 0), 0),
    };
  }, [filtrees]);

  const ouvrirRecu = (v: Vente) => setRecu(recuDepuisVente({
    ...v, items: v.lignes, mode: v.paiements[0]?.mode,
  }));

  // Annulation (admin) : archive la vente et remet le stock en rayon.
  const ouvrirAnnulation = (id: number) => { setVenteAAnnuler(id); setMotif(''); setErreurAnnul(''); };

  const ouvrirRetour = async (l: Ligne) => {
    if (retourLigne === l.vpId) { setRetourLigne(null); return; }
    setRetourLigne(l.vpId ?? null); setRetourQte(1); setRetourMotif(''); setRetourMode('cash'); setEchangeId(''); setErreurRetour(''); setMessageRetour('');
    if (produitsEchange.length === 0) {
      const { data } = await supabase.from('produits').select('id, nom, taille, couleur, prix, stock_restant').eq('actif', true).gt('stock_restant', 0).order('nom');
      setProduitsEchange(((data || []) as ProduitEchange[]).map(p => ({ ...p, prix: Number(p.prix) || 0 })));
    }
  };

  // Retour (et echange eventuel) d'un article : la base rend le stock,
  // recalcule la vente et enregistre l'eventuel remboursement.
  const confirmerRetour = async (l: Ligne) => {
    if (!l.vpId) return;
    if (retourQte < 1 || retourQte > l.quantite) { setErreurRetour(`Quantité entre 1 et ${l.quantite}.`); return; }
    setRetourEnCours(true); setErreurRetour('');
    const { data, error } = await supabase.rpc('retourner_article', {
      p_vente_produit_id: l.vpId, p_quantite: retourQte, p_motif: retourMotif.trim() || null,
      p_mode_remboursement: retourMode, p_echange_produit_id: echangeId ? Number(echangeId) : null,
    });
    setRetourEnCours(false);
    if (error) { setErreurRetour(error.message || 'Retour impossible.'); return; }
    const r = (data || {}) as { rembourse?: number; reste_a_payer?: number; montant_echange?: number };
    const parts = [`${retourQte} × ${l.nom}${l.variante ? ` (${l.variante.split(' · ').join(', ')})` : ''} ${r.montant_echange ? 'échangé' : 'retourné'} et remis en stock`];
    if (Number(r.rembourse) > 0) parts.push(`à rembourser : ${Number(r.rembourse).toLocaleString()} FCFA (${MODE_LABELS[retourMode] || retourMode})`);
    if (Number(r.reste_a_payer) > 0) parts.push(`reste dû : ${Number(r.reste_a_payer).toLocaleString()} FCFA`);
    setMessageRetour(parts.join(' — ') + '.');
    setRetourLigne(null); setProduitsEchange([]);
    await chargerVentes();
  };

  const confirmerAnnulation = async (id: number) => {
    if (!motif.trim()) { setErreurAnnul("Indiquez le motif de l'annulation."); return; }
    setAnnulation(true); setErreurAnnul('');
    const { error } = await supabase.rpc('annuler_vente', { p_vente_id: id, p_motif: motif.trim() });
    setAnnulation(false);
    if (error) { setErreurAnnul(error.message || "Échec de l'annulation."); return; }
    setVenteAAnnuler(null);
    await chargerVentes();
  };

  if (chargement) return <ListeChargement />;

  const visibles = filtrees.slice(0, limite);
  const filtreActif = recherche || periode !== 'tout' || vendeuse !== 'toutes' || statut !== 'actives';

  return (
    <div className="fade-up">
      {messageRetour && (
        <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', padding: '12px 16px', borderRadius: '14px', background: 'var(--success-tint)', border: '1px solid var(--success-line)', color: 'var(--success)', fontSize: '13.5px', fontWeight: 600 }}>
          <span style={{ flex: 1 }}>{messageRetour}</span>
          <button onClick={() => setMessageRetour('')} aria-label="Fermer" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--success)', display: 'flex' }}><span className="ms" style={{ fontSize: '18px' }}>close</span></button>
        </div>
      )}
      {erreurChargement && (
        <div role="alert" style={{ marginBottom: '16px', padding: '12px 16px', borderRadius: '14px', background: 'var(--danger-tint)', border: '1px solid var(--danger-line)', color: 'var(--danger)', fontSize: '13.5px' }}>{erreurChargement}</div>
      )}

      {/* Filtres */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' }}>
        <div style={{ position: 'relative', flex: '1 1 240px' }}>
          <span className="ms" style={{ position: 'absolute', left: '12px', top: '11px', fontSize: '20px', color: 'var(--ink-45)' }}>search</span>
          <input value={recherche} onChange={e => { setRecherche(e.target.value); setLimite(PAR_PAGE); }} placeholder="Cliente, téléphone, produit, n° de vente…" style={{ ...champ, width: '100%', paddingLeft: '40px' }} />
        </div>
        <select value={periode} onChange={e => { setPeriode(e.target.value); setLimite(PAR_PAGE); }} style={champ} aria-label="Période">
          <option value="tout">Toutes les dates</option>
          <option value="jour">Aujourd&apos;hui</option>
          <option value="7j">7 derniers jours</option>
          <option value="mois">Ce mois-ci</option>
          <option value="mois_prec">Mois dernier</option>
        </select>
        <select value={vendeuse} onChange={e => { setVendeuse(e.target.value); setLimite(PAR_PAGE); }} style={champ} aria-label="Vendeuse">
          <option value="toutes">Toutes les vendeuses</option>
          <option value="site">🌐 Site web (ventes en ligne)</option>
          {vendeuses.map(([id, nom]) => <option key={id} value={String(id)}>{nom}</option>)}
        </select>
        <select value={statut} onChange={e => { setStatut(e.target.value); setLimite(PAR_PAGE); }} style={champ} aria-label="Statut">
          <option value="actives">Toutes (hors annulées)</option>
          <option value="paye">Payées</option>
          <option value="partiel">Reste à payer</option>
          <option value="annulees">Annulées</option>
        </select>
        {filtreActif && (
          <button onClick={() => { setRecherche(''); setPeriode('tout'); setVendeuse('toutes'); setStatut('actives'); setLimite(PAR_PAGE); }} style={{ ...champ, cursor: 'pointer', color: 'var(--ink-55)', fontWeight: 600 }}>Réinitialiser</button>
        )}
      </div>

      {/* Totaux de la selection */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: '12px', marginBottom: '16px' }}>
        {[
          { label: 'Ventes', valeur: totaux.nb.toLocaleString(), unite: '' },
          { label: "Chiffre d'affaires", valeur: totaux.ca.toLocaleString(), unite: 'FCFA' },
          { label: 'Encaissé', valeur: totaux.encaisse.toLocaleString(), unite: 'FCFA' },
          { label: 'Reste à encaisser', valeur: totaux.reste.toLocaleString(), unite: 'FCFA', alerte: totaux.reste > 0 },
        ].map(t => (
          <div key={t.label} style={{ padding: '14px 16px', borderRadius: '16px', background: 'var(--surface)', border: '1px solid var(--line)' }}>
            <div style={{ fontSize: '11.5px', fontWeight: 600, letterSpacing: '.4px', textTransform: 'uppercase', color: 'var(--ink-45)' }}>{t.label}</div>
            <div style={{ marginTop: '4px', fontSize: '20px', fontWeight: 800, color: t.alerte ? 'var(--warn)' : 'var(--ink)' }}>
              {t.valeur} {t.unite && <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--accent)' }}>{t.unite}</span>}
            </div>
          </div>
        ))}
      </div>

      {filtrees.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '80px', color: 'var(--ink-45)' }}>
          <span className="ms" style={{ fontSize: '48px', display: 'block', marginBottom: '12px', color: 'var(--accent-30)' }}>receipt_long</span>
          {ventes.length === 0 ? 'Aucune vente enregistrée.' : 'Aucune vente ne correspond à ces filtres.'}
        </div>
      ) : (
        <div style={{ borderRadius: '20px', background: 'var(--surface)', border: '1px solid var(--line)', overflow: 'hidden' }}>
         <div style={{ overflowX: 'auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: GRILLE, gap: '16px', padding: '16px 24px', background: 'var(--surface-inset)', borderBottom: '1px solid var(--line)', fontSize: '11.5px', fontWeight: 700, letterSpacing: '1px', textTransform: 'uppercase' as const, color: 'var(--ink-45)', minWidth: '720px' }}>
            <div>Cliente</div><div>Vendeuse</div><div>Montant</div><div>Statut</div><div style={{ textAlign: 'right' }}>Date</div><div />
          </div>
          {visibles.map(v => (
           <div key={v.id}>
            <div onClick={() => setOuverte(ouverte === v.id ? null : v.id)} style={{ display: 'grid', gridTemplateColumns: GRILLE, gap: '16px', padding: '16px 24px', borderBottom: '1px solid var(--line-soft)', alignItems: 'center', minWidth: '720px', cursor: 'pointer', opacity: v.annulee ? 0.65 : 1, background: ouverte === v.id ? 'var(--surface-inset)' : undefined }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'var(--avatar)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--accent-16)', flexShrink: 0 }}>
                  <span style={{ fontFamily: "var(--font-cormorant), serif", fontSize: '15px', color: 'var(--accent)', fontWeight: 600 }}>{(v.clienteNom || 'I')[0]}</span>
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '14.5px', fontWeight: 600, color: 'var(--ink)', textDecoration: v.annulee ? 'line-through' : undefined }}>{v.clienteNom || 'Inconnue'}</div>
                  <div style={{ fontSize: '11.5px', color: 'var(--ink-45)' }}>N° {v.id}{v.reference_site ? ` · 🌐 ${v.reference_site}` : ''}{v.clienteTelephone ? ` · ${v.clienteTelephone}` : ''}</div>
                </div>
              </div>
              <div style={{ fontSize: '14px', color: 'var(--ink-70)' }}>{v.vendeuseNom || '—'}</div>
              <div>
                <span style={{ fontSize: '15px', fontWeight: 700, color: 'var(--ink)' }}>{Number(v.total).toLocaleString()}</span>
                <span style={{ fontSize: '11px', color: 'var(--accent)', fontWeight: 600, marginLeft: '5px' }}>FCFA</span>
                {!v.annulee && v.reste_a_payer > 0 && <div style={{ fontSize: '11.5px', color: 'var(--warn)', marginTop: '2px' }}>Reste : {Number(v.reste_a_payer).toLocaleString()}</div>}
              </div>
              <div><span style={v.annulee ? BADGE_ANNUL : v.statut_paiement === 'paye' ? BADGE_PAID : BADGE_PART}>{v.annulee ? 'Annulée' : v.statut_paiement === 'paye' ? 'Payé' : 'Partiel'}</span></div>
              <div style={{ textAlign: 'right', fontSize: '13.5px', color: 'var(--ink-55)' }}>
                {new Date(v.date_vente).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: new Date(v.date_vente).getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined })}
              </div>
              <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }} onClick={e => e.stopPropagation()}>
                {!v.annulee && (
                  <>
                    <button onClick={() => ouvrirRecu(v)} aria-label={`Reçu de la vente n°${v.id}`} title="Voir / renvoyer le reçu" style={{ width: '38px', height: '38px', borderRadius: '11px', cursor: 'pointer', background: 'var(--accent-12)', border: '1px solid var(--accent-25)', color: 'var(--accent-deep)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <span className="ms" style={{ fontSize: '18px' }}>receipt_long</span>
                    </button>
                    <button onClick={() => venteAAnnuler === v.id ? setVenteAAnnuler(null) : ouvrirAnnulation(v.id)} aria-label={`Annuler la vente n°${v.id}`} title="Annuler cette vente" style={{ width: '38px', height: '38px', borderRadius: '11px', cursor: 'pointer', background: 'var(--danger-tint)', border: '1px solid var(--danger-line)', color: 'var(--danger)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <span className="ms" style={{ fontSize: '18px' }}>block</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Detail deplie */}
            {ouverte === v.id && (
              <div style={{ padding: '16px 24px 20px', borderBottom: '1px solid var(--line)', background: 'var(--surface-inset)', minWidth: '720px', display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: '24px' }}>
                <div>
                  <div style={{ fontSize: '11.5px', fontWeight: 700, letterSpacing: '.6px', textTransform: 'uppercase', color: 'var(--ink-45)', marginBottom: '8px' }}>Articles</div>
                  {v.lignes.length === 0 ? <div style={{ fontSize: '13px', color: 'var(--ink-45)' }}>—</div> : v.lignes.map((l, i) => (
                    <div key={l.vpId ?? i} style={{ borderBottom: '1px dashed var(--line)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', fontSize: '13.5px', padding: '5px 0' }}>
                        <span style={{ color: 'var(--ink)', display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', flex: 1 }}>{l.quantite} × {l.nom}{l.variante && <EtiquetteVariante texte={l.variante} />}</span>
                        <span style={{ color: 'var(--ink-70)', whiteSpace: 'nowrap' }}>{(l.quantite * l.prix).toLocaleString()} FCFA</span>
                        {!v.annulee && v.canal !== 'en_ligne' && l.vpId && (
                          <button onClick={() => ouvrirRetour(l)} aria-expanded={retourLigne === l.vpId} title="Retour ou échange de cet article" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', height: '30px', padding: '0 10px', borderRadius: '9px', cursor: 'pointer', fontSize: '12px', fontWeight: 700, background: retourLigne === l.vpId ? 'var(--accent)' : 'var(--surface)', color: retourLigne === l.vpId ? 'var(--on-accent)' : 'var(--accent-deep)', border: '1px solid var(--accent-25)' }}>
                            <span className="ms" style={{ fontSize: '15px' }}>assignment_return</span>Retour
                          </button>
                        )}
                      </div>
                      {retourLigne === l.vpId && (
                        <div style={{ margin: '4px 0 10px', padding: '12px', borderRadius: '12px', background: 'var(--surface)', border: '1px solid var(--accent-20)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                            {l.quantite > 1 && (
                              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: 'var(--ink-70)' }}>Quantité
                                <input type="number" min={1} max={l.quantite} value={retourQte} onChange={e => setRetourQte(Number(e.target.value) || 1)} style={{ width: '64px', height: '36px', padding: '0 8px', borderRadius: '9px', border: '1px solid var(--line)', background: 'var(--surface-inset)', color: 'var(--ink)', fontSize: '13px', outline: 'none' }} />
                              </label>
                            )}
                            <input value={retourMotif} onChange={e => setRetourMotif(e.target.value)} placeholder="Motif (ex : trop petite, défaut…)" aria-label="Motif du retour" style={{ flex: 1, minWidth: '180px', height: '36px', padding: '0 10px', borderRadius: '9px', border: '1px solid var(--line)', background: 'var(--surface-inset)', color: 'var(--ink)', fontSize: '13px', outline: 'none' }} />
                          </div>
                          <select value={echangeId} onChange={e => setEchangeId(e.target.value)} aria-label="Échanger contre" style={{ height: '36px', padding: '0 8px', borderRadius: '9px', border: '1px solid var(--line)', background: 'var(--surface-inset)', color: 'var(--ink)', fontSize: '13px', outline: 'none' }}>
                            <option value="">Simple retour (pas d&apos;échange)</option>
                            {produitsEchange.filter(p => p.id !== l.produitId).map(p => <option key={p.id} value={p.id}>Échanger contre : {nomArticle(p)} — {p.prix.toLocaleString()} FCFA ({p.stock_restant} en stock)</option>)}
                          </select>
                          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: 'var(--ink-70)' }}>Si remboursement, rendu en
                            <select value={retourMode} onChange={e => setRetourMode(e.target.value)} aria-label="Mode de remboursement" style={{ height: '34px', padding: '0 8px', borderRadius: '9px', border: '1px solid var(--line)', background: 'var(--surface-inset)', color: 'var(--ink)', fontSize: '13px', outline: 'none' }}>
                              {Object.entries(MODE_LABELS).map(([val, lab]) => <option key={val} value={val}>{lab}</option>)}
                            </select>
                          </label>
                          {erreurRetour && <div role="alert" style={{ fontSize: '12.5px', color: 'var(--danger)', fontWeight: 600 }}>{erreurRetour}</div>}
                          <div style={{ display: 'flex', gap: '8px' }}>
                            <button onClick={() => confirmerRetour(l)} disabled={retourEnCours} style={{ flex: 1, height: '38px', borderRadius: '10px', cursor: retourEnCours ? 'default' : 'pointer', fontSize: '13px', fontWeight: 700, background: 'var(--accent-grad)', color: 'var(--on-accent)', border: 'none', opacity: retourEnCours ? 0.6 : 1 }}>{retourEnCours ? '…' : echangeId ? "Valider l'échange" : 'Valider le retour'}</button>
                            <button onClick={() => setRetourLigne(null)} style={{ height: '38px', padding: '0 14px', borderRadius: '10px', cursor: 'pointer', fontSize: '13px', fontWeight: 600, background: 'var(--surface-inset)', color: 'var(--ink-55)', border: '1px solid var(--line)' }}>Annuler</button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                  {v.retours.length > 0 && (
                    <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      {v.retours.map(r => (
                        <div key={r.id} style={{ fontSize: '12.5px', color: 'var(--ink-55)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span className="ms" style={{ fontSize: '15px', color: 'var(--accent)' }}>{r.echangeNom ? 'swap_horiz' : 'assignment_return'}</span>
                          <span>{new Date(r.cree_le).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })} · {r.quantite} × {r.produitNom} {r.echangeNom ? `échangé contre ${r.echangeNom}` : 'retourné'}{r.rembourse > 0 ? ` · ${r.rembourse.toLocaleString()} FCFA rendus` : ''}{r.motif ? ` · « ${r.motif} »` : ''}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {Number(v.remise) > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '13px', paddingTop: '6px', color: 'var(--accent-deep)', fontWeight: 600 }}>
                      <span>Remise{v.remise_motif ? ` · ${v.remise_motif}` : ''}</span><span>−{Number(v.remise).toLocaleString()} FCFA</span>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', fontWeight: 700, paddingTop: '8px', color: 'var(--ink)' }}>
                    <span>Total</span><span>{Number(v.total).toLocaleString()} FCFA</span>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--ink-45)', marginTop: '6px' }}>
                    {new Date(v.date_vente).toLocaleString('fr-FR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '11.5px', fontWeight: 700, letterSpacing: '.6px', textTransform: 'uppercase', color: 'var(--ink-45)', marginBottom: '8px' }}>Paiements</div>
                  {v.paiements.length === 0 ? <div style={{ fontSize: '13px', color: 'var(--ink-45)' }}>Aucun paiement.</div> : v.paiements.map(p => (
                    <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '13.5px', padding: '5px 0', borderBottom: '1px dashed var(--line)' }}>
                      <span style={{ color: 'var(--ink-70)' }}>{new Date(p.date_paiement).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })} · {p.montant < 0 ? 'Remboursé · ' : ''}{MODE_LABELS[p.mode] || p.mode}</span>
                      <span style={{ color: p.montant < 0 ? 'var(--danger)' : 'var(--ink)', fontWeight: 600, whiteSpace: 'nowrap' }}>{p.montant.toLocaleString()} FCFA</span>
                    </div>
                  ))}
                  {!v.annulee && v.reste_a_payer > 0 && (
                    <div style={{ fontSize: '13px', color: 'var(--warn)', fontWeight: 600, paddingTop: '8px' }}>
                      Reste dû : {Number(v.reste_a_payer).toLocaleString()} FCFA · <a href="/admin/clients" style={{ color: 'var(--accent)' }}>encaisser depuis Clientes</a>
                    </div>
                  )}
                  {v.annulee && (
                    <div style={{ marginTop: '10px', padding: '10px 12px', borderRadius: '10px', background: 'var(--surface)', border: '1px solid var(--line)', fontSize: '13px', color: 'var(--ink-70)' }}>
                      <strong>Annulée</strong>{v.annulee_le ? ` le ${new Date(v.annulee_le).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })}` : ''}
                      {v.motif_annulation && <div style={{ marginTop: '3px' }}>Motif : {v.motif_annulation}</div>}
                    </div>
                  )}
                </div>
              </div>
            )}

            {venteAAnnuler === v.id && (
              <div style={{ padding: '16px 24px', background: 'var(--danger-tint)', borderBottom: '1px solid var(--danger-line)', minWidth: '720px' }}>
                <div style={{ fontSize: '13.5px', color: 'var(--ink)', marginBottom: '10px' }}>
                  Annuler la vente n°{v.id} ({Number(v.total).toLocaleString()} FCFA) ? Les articles seront <strong>remis en stock</strong> et la vente sortira des statistiques. Elle reste archivée.
                </div>
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <input autoFocus value={motif} onChange={e => setMotif(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') confirmerAnnulation(v.id); }} placeholder="Motif (ex : erreur de saisie, retour client…)" style={{ flex: 1, minWidth: '220px', height: '40px', padding: '0 14px', borderRadius: '10px', background: 'var(--surface)', border: '1px solid var(--line)', outline: 'none', color: 'var(--ink)', fontSize: '14px' }} />
                  <button onClick={() => confirmerAnnulation(v.id)} disabled={annulation} style={{ height: '40px', padding: '0 16px', borderRadius: '10px', cursor: 'pointer', fontSize: '13px', fontWeight: 700, background: 'var(--danger)', color: '#fff', border: 'none' }}>{annulation ? 'Annulation…' : "Confirmer l'annulation"}</button>
                  <button onClick={() => setVenteAAnnuler(null)} disabled={annulation} style={{ height: '40px', padding: '0 14px', borderRadius: '10px', cursor: 'pointer', fontSize: '13px', fontWeight: 600, background: 'var(--surface)', color: 'var(--ink-55)', border: '1px solid var(--line)' }}>Retour</button>
                </div>
                {erreurAnnul && <div style={{ fontSize: '12.5px', color: 'var(--danger)', marginTop: '8px' }}>{erreurAnnul}</div>}
              </div>
            )}
           </div>
          ))}
         </div>
         {filtrees.length > limite && (
           <div style={{ padding: '14px', textAlign: 'center', borderTop: '1px solid var(--line-soft)' }}>
             <button onClick={() => setLimite(limite + PAR_PAGE)} style={{ height: '40px', padding: '0 18px', borderRadius: '12px', cursor: 'pointer', background: 'var(--accent-12)', border: '1px solid var(--accent-25)', color: 'var(--accent-deep)', fontSize: '13.5px', fontWeight: 600 }}>
               Afficher plus ({filtrees.length - limite} restante{filtrees.length - limite > 1 ? 's' : ''})
             </button>
           </div>
         )}
        </div>
      )}

      {recu && <RecuModal data={recu} onClose={() => setRecu(null)} />}
    </div>
  );
}
