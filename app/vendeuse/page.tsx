'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { toutLire } from '@/lib/requetes';
import { useUtilisateur, seDeconnecter } from '@/lib/utilisateur';
import { FalloraLogo } from '../components/Logo';
import { useIsMobile } from '../components/useMediaQuery';
import { type RecuData } from '../components/Recu';
import RecuModal from '../components/RecuModal';
import MesVentes from './MesVentes';
import ChangerMotDePasse from '../components/ChangerMotDePasse';
import { lireFile, ecrireFile, ajouterAFile, nouvelId, type PayloadVente } from '@/lib/fileHorsLigne';
import { normaliserTel, sansAccents } from '@/lib/recherche';
import { grouperParModele, libelleVariante, nomArticle, categoriesDe } from '@/lib/variantes';
import NomArticle from '../components/NomArticle';

type ClienteConnue = { id: number; nom: string; telephone: string | null };
const CLIENTE_VIDE = { id: null as number | null, nom: '', telephone: '' };

const inputStyle: React.CSSProperties = { height: '44px', padding: '0 14px', borderRadius: '12px', background: 'var(--surface-inset)', border: '1px solid var(--line)', outline: 'none', color: 'var(--ink)', fontSize: '14px', width: '100%' };

export default function VendeusePage() {
  const { utilisateur: user } = useUtilisateur();
  const isMobile = useIsMobile();
  const [produits, setProduits] = useState<any[]>([]);
  const [panier, setPanier] = useState<any[]>([]);
  const [cliente, setCliente] = useState(CLIENTE_VIDE);
  const [clientesConnues, setClientesConnues] = useState<ClienteConnue[]>([]);
  const [suggestionsOuvertes, setSuggestionsOuvertes] = useState(false);
  const [recherche, setRecherche] = useState('');
  const [categorieSel, setCategorieSel] = useState('');
  const [remiseOuverte, setRemiseOuverte] = useState(false);
  const [remiseMode, setRemiseMode] = useState<'fcfa' | 'pct'>('fcfa');
  const [remiseSaisie, setRemiseSaisie] = useState<number | ''>('');
  const [remiseMotif, setRemiseMotif] = useState('');
  const [remiseMaxPct, setRemiseMaxPct] = useState(0);
  const [modePaiement, setModePaiement] = useState('cash');
  const [montantPaye, setMontantPaye] = useState<number | ''>('');
  const [statutPaiement, setStatutPaiement] = useState<'paye' | 'partiel'>('paye');
  const [chargement, setChargement] = useState(true);
  const [enregistrement, setEnregistrement] = useState(false);
  const [succes, setSucces] = useState('');
  const [erreur, setErreur] = useState('');
  const [recu, setRecu] = useState<RecuData | null>(null);
  const [objectifMois, setObjectifMois] = useState(0);
  const [realiseMois, setRealiseMois] = useState(0);
  const [enLigne, setEnLigne] = useState(true);
  const [nbEnAttente, setNbEnAttente] = useState(0);
  const [synchro, setSynchro] = useState(false);
  const [onglet, setOnglet] = useState<'vendre' | 'historique'>('vendre');
  const [versionHisto, setVersionHisto] = useState(0); // force le rechargement de « Mes ventes »
  const syncRef = useRef(false); // garde anti double-synchronisation (concurrence)
  const router = useRouter();

  // La redirection si non connecte est prise en charge par useUtilisateur().
  useEffect(() => {
    chargerProduits(); chargerObjectif(); chargerClientes(); chargerReglages();
    setEnLigne(navigator.onLine);
    setNbEnAttente(lireFile().length);
    const auRetour = () => { setEnLigne(true); synchroniser(); };
    const aLaPerte = () => setEnLigne(false);
    window.addEventListener('online', auRetour);
    window.addEventListener('offline', aLaPerte);
    synchroniser(); // depile d'eventuelles ventes en attente d'une session precedente
    return () => { window.removeEventListener('online', auRetour); window.removeEventListener('offline', aLaPerte); };
  }, []);

  // Depile la file locale vers /api/ventes. Garde en file uniquement ce qui
  // echoue par RESEAU ; ce qui est refuse par la base (stock parti...) est
  // retire et signale a la vendeuse. Best-effort, jamais bloquant.
  const synchroniser = async () => {
    if (syncRef.current || !navigator.onLine) return;
    const file = lireFile();
    if (file.length === 0) return;
    syncRef.current = true; setSynchro(true);
    const restants: typeof file = [];
    const refuses: string[] = [];
    try {
      for (const item of file) {
        try {
          const rep = await fetch('/api/ventes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item.payload) });
          if (rep.ok) continue; // envoyee -> on la sort de la file
          const r = await rep.json().catch(() => ({}));
          refuses.push(`${item.apercu.cliente} : ${r.message || 'refusée'}`);
        } catch {
          restants.push(item); // reseau encore coupe -> on la garde
        }
      }
      ecrireFile(restants);
      setNbEnAttente(restants.length);
      if (refuses.length > 0) setErreur(`${refuses.length} vente(s) hors ligne non enregistrée(s) — ${refuses.join(' ; ')}`);
      await chargerProduits();
      chargerObjectif(); chargerClientes(); setVersionHisto(x => x + 1);
    } finally {
      syncRef.current = false; setSynchro(false);
    }
  };

  const chargerProduits = async () => {
    const { data } = await supabase.from('produits').select('*').eq('actif', true).order('nom');
    setProduits(data || []);
    setChargement(false);
  };

  // Fichier clientes (pot commun, lisible par toute vendeuse connectee) pour
  // les suggestions : retrouver une cliente au lieu de creer un doublon.
  const chargerClientes = async () => {
    try {
      const data = await toutLire<ClienteConnue>(() => supabase.from('clientes').select('id, nom, telephone').order('id'));
      setClientesConnues(data);
    } catch {
      // hors ligne : on garde la liste deja chargee
    }
  };

  // Objectif du mois de la vendeuse + son realise (RLS : ne renvoie que les siens).
  // Plafond de remise fixe par l'admin (la base le reverifie a l'envoi).
  const chargerReglages = async () => {
    const { data } = await supabase.from('reglages').select('remise_max_pct').eq('id', 1).maybeSingle();
    if (data) setRemiseMaxPct(Number(data.remise_max_pct) || 0);
  };

  const chargerObjectif = async () => {
    const n = new Date();
    const debutMois = new Date(n.getFullYear(), n.getMonth(), 1);
    const periode = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-01`;
    const [{ data: obj }, ventes] = await Promise.all([
      supabase.from('objectifs_vendeuses').select('objectif').eq('periode', periode).maybeSingle(),
      toutLire(() => supabase.from('ventes').select('id, total').eq('annulee', false).gte('date_vente', debutMois.toISOString()).order('id')),
    ]);
    setObjectifMois(Number(obj?.objectif) || 0);
    setRealiseMois(ventes.reduce((s: number, v: any) => s + v.total, 0));
  };

  const ajouterAuPanier = (produit: any) => {
    const reel = produits.find(p => p.id === produit.id);
    if (!reel) return;
    const existant = panier.find(p => p.id === produit.id);
    const qteActuelle = existant?.quantite ?? 0;
    if (qteActuelle >= reel.stock_restant) return;
    if (existant) setPanier(panier.map(p => p.id === produit.id ? { ...p, quantite: p.quantite + 1 } : p));
    else setPanier([...panier, { ...reel, quantite: 1 }]);
  };

  const retirerDuPanier = (id: number) => {
    const ex = panier.find(p => p.id === id);
    if (!ex) return;
    if (ex.quantite === 1) setPanier(panier.filter(p => p.id !== id));
    else setPanier(panier.map(p => p.id === id ? { ...p, quantite: p.quantite - 1 } : p));
  };

  const fermerRemise = () => { setRemiseOuverte(false); setRemiseSaisie(''); setRemiseMotif(''); setRemiseMode('fcfa'); };

  const supprimerDuPanier = (id: number) => setPanier(panier.filter(p => p.id !== id));

  const sousTotal = panier.reduce((s, p) => s + p.prix * p.quantite, 0);
  const remiseNum = Number(remiseSaisie) || 0;
  const remise = !remiseOuverte || remiseNum <= 0 ? 0
    : Math.round(remiseMode === 'pct' ? sousTotal * remiseNum / 100 : remiseNum);
  const estAdmin = user?.role === 'admin';
  // Meme arrondi que la base : floor(sous-total x plafond / 100).
  const remiseMax = estAdmin ? sousTotal : Math.floor(sousTotal * remiseMaxPct / 100);
  const total = Math.max(0, sousTotal - remise);
  const montantPayeNum = Number(montantPaye) || 0;
  const montantEffectif = statutPaiement === 'paye' ? total : montantPayeNum;
  const resteAPayer = Math.max(0, total - montantEffectif);
  const nbArticles = panier.reduce((s, p) => s + p.quantite, 0);

  const rechercheNorm = sansAccents(recherche);
  const categories = categoriesDe(produits);
  const produitsAffiches = produits
    .filter(p => !categorieSel || p.categorie === categorieSel)
    .filter(p => !rechercheNorm || [p.nom, p.description, p.categorie, p.modele].some(t => sansAccents(t).includes(rechercheNorm)));
  // Une carte par article : les tailles / couleurs d'un meme modele sont regroupees.
  const groupes = grouperParModele(produitsAffiches);

  // Suggestions : nom (sans accents) ou numero (normalise) deja connus.
  const nomNorm = sansAccents(cliente.nom);
  const telNorm = normaliserTel(cliente.telephone);
  const suggestions = cliente.id || (nomNorm.length < 2 && telNorm.length < 3) ? [] : clientesConnues
    .filter(c => (nomNorm.length >= 2 && sansAccents(c.nom).includes(nomNorm)) || (telNorm.length >= 3 && normaliserTel(c.telephone).includes(telNorm)))
    .slice(0, 6);
  // Numero complet deja attribue : la vente ira sur cette fiche de toute facon.
  const ficheDuNumero = !cliente.id && telNorm.length >= 9 ? clientesConnues.find(c => normaliserTel(c.telephone) === telNorm) : undefined;
  const choisirCliente = (c: ClienteConnue) => { setCliente({ id: c.id, nom: c.nom, telephone: c.telephone || '' }); setSuggestionsOuvertes(false); };

  // Toute la vente part en un seul appel a enregistrer_vente(), executee en
  // une transaction cote base. Avant, c'etaient 5 inserts separes depuis le
  // navigateur : un echec en cours de route laissait une vente sans produits.
  //
  // On n'envoie ni les prix ni le total : la base les lit et les calcule
  // elle-meme. Ce que le navigateur affirme n'engage plus rien.
  const enregistrerVente = async () => {
    if (panier.length === 0) { setErreur('Ajoutez des produits au panier.'); return; }
    if (!cliente.nom.trim()) { setErreur('Entrez le nom de la cliente.'); return; }
    if (statutPaiement === 'partiel' && (!montantPaye || montantPayeNum <= 0)) { setErreur('Entrez le montant payé.'); return; }
    if (remise > sousTotal) { setErreur('La remise dépasse le montant de la vente.'); return; }
    if (remise > remiseMax) { setErreur(`Remise maximum autorisée : ${remiseMaxPct} % (${remiseMax.toLocaleString()} FCFA).`); return; }
    const payload: PayloadVente = {
      cliente_id: cliente.id,
      cliente_nom: cliente.nom,
      cliente_telephone: cliente.telephone || null,
      produits: panier.map(p => ({ produit_id: p.id, quantite: p.quantite })),
      statut_paiement: statutPaiement,
      montant_paye: statutPaiement === 'paye' ? null : montantPayeNum,
      mode_paiement: modePaiement,
      ...(remise > 0 ? { remise, remise_motif: remiseMotif.trim() || null } : {}),
    };
    setErreur(''); setEnregistrement(true);

    // Hors ligne : on met la vente en file d'attente locale, envoi auto au retour.
    if (!navigator.onLine) { mettreEnFile(payload); setEnregistrement(false); return; }

    try {
      // Passe par /api/ventes : la meme RPC enregistrer_vente() est appelee cote
      // serveur (vente identique, atomique, stock verrouille), puis l'admin est
      // notifie. La notification ne peut jamais faire echouer la vente.
      const reponse = await fetch('/api/ventes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const resultat = await reponse.json().catch(() => ({}));

      if (!reponse.ok) {
        // Messages metier utiles : stock insuffisant, produit inactif, montant invalide.
        setErreur(resultat.message || 'Erreur lors de l\'enregistrement.');
        return;
      }

      // On capture un reçu (snapshot) AVANT de vider le panier.
      const numero = `${new Date().getFullYear()}-${String(resultat?.id ?? '').padStart(4, '0')}`;
      setRecu({
        boutique: 'Fallora',
        numero,
        date: new Date().toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
        vendeuse: user?.nom || '',
        client: cliente.nom.trim(),
        telephone: cliente.telephone || null,
        items: panier.map(p => ({ nom: p.nom, variante: libelleVariante(p) || undefined, quantite: p.quantite, prix: p.prix })),
        total,
        remise,
        paye: montantEffectif,
        reste: resteAPayer,
        mode: modePaiement,
        statut: statutPaiement,
      });

      setSucces('Vente enregistrée avec succès !');
      // Stock affiche mis a jour tout de suite ; la relecture en base se fait
      // en arriere-plan, sans bloquer la vendeuse ni le bouton.
      const vendus = panier;
      setProduits(prev => prev.map(p => {
        const ligne = vendus.find(x => x.id === p.id);
        return ligne ? { ...p, stock_restant: Math.max(0, p.stock_restant - ligne.quantite) } : p;
      }));
      setPanier([]); setCliente(CLIENTE_VIDE); setSuggestionsOuvertes(false); setMontantPaye(''); setStatutPaiement('paye'); setModePaiement('cash'); fermerRemise();
      chargerProduits(); chargerObjectif(); chargerClientes(); setVersionHisto(x => x + 1);
      setTimeout(() => setSucces(''), 4000);
    } catch {
      // Echec RESEAU (fetch a jete) : on bascule en file d'attente plutot que
      // de perdre la vente. Une vraie erreur metier passe par !reponse.ok ci-dessus.
      mettreEnFile(payload);
    } finally { setEnregistrement(false); }
  };

  // Met une vente en file locale + decrement optimiste du stock affiche (pour
  // eviter la survente tant qu'on est hors ligne). Vide le panier.
  const mettreEnFile = (payload: PayloadVente) => {
    const file = ajouterAFile({ id: nouvelId(), payload, apercu: { cliente: cliente.nom.trim(), total, date: new Date().toISOString() } });
    setNbEnAttente(file.length);
    setProduits(prev => prev.map(p => {
      const ligne = panier.find(x => x.id === p.id);
      return ligne ? { ...p, stock_restant: Math.max(0, p.stock_restant - ligne.quantite) } : p;
    }));
    setSucces('Vente enregistrée hors ligne — envoi automatique au retour du réseau.');
    setPanier([]); setCliente(CLIENTE_VIDE); setSuggestionsOuvertes(false); setMontantPaye(''); setStatutPaiement('paye'); setModePaiement('cash'); fermerRemise();
    setTimeout(() => setSucces(''), 5000);
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)' }}>
      {/* Header */}
      <header style={{ position: 'sticky', top: 0, zIndex: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: isMobile ? '14px 16px' : '16px 32px', background: 'rgba(236,229,214,.85)', backdropFilter: 'blur(16px)', borderBottom: '1px solid var(--line)' }}>
        <FalloraLogo layout="row" markSize={32} wordSize={22} tagline="Espace vendeuse" />
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0 }}>
          {user && !isMobile && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 14px', borderRadius: '12px', background: 'var(--surface)', border: '1px solid var(--line)' }}>
              <div style={{ width: '28px', height: '28px', borderRadius: '8px', background: 'var(--avatar)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--accent-20)' }}>
                <span style={{ fontFamily: "var(--font-cormorant), serif", fontSize: '14px', color: 'var(--accent)', fontWeight: 600 }}>{user.nom?.[0]?.toUpperCase()}</span>
              </div>
              <span style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--ink)' }}>{user.nom}</span>
            </div>
          )}
          <ChangerMotDePasse bouton={ouvrir => (
            <button onClick={ouvrir} aria-label="Changer mon mot de passe" title="Changer mon mot de passe" style={{ background: 'transparent', border: '1px solid var(--line)', borderRadius: '10px', padding: '8px 12px', cursor: 'pointer', display: 'flex', alignItems: 'center', color: 'var(--ink-55)' }}>
              <span className="ms" style={{ fontSize: '18px' }}>key</span>
            </button>
          )} />
          <button onClick={seDeconnecter} aria-label="Se déconnecter" style={{ background: 'transparent', border: '1px solid var(--line)', borderRadius: '10px', padding: '8px 12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--ink-55)', fontSize: '13px' }}>
            <span className="ms" style={{ fontSize: '18px' }}>logout</span>
          </button>
        </div>
      </header>

      {(!enLigne || nbEnAttente > 0) && (
        <div style={{ maxWidth: '1400px', margin: '0 auto', padding: isMobile ? '14px 16px 0' : '20px 32px 0' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', padding: '12px 16px', borderRadius: '14px', background: enLigne ? 'var(--warn-tint)' : 'var(--surface-inset)', border: `1px solid ${enLigne ? 'var(--warn-line)' : 'var(--line)'}` }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '9px', fontSize: '13.5px', fontWeight: 600, color: 'var(--ink)' }}>
              <span className="ms" style={{ fontSize: '19px', color: enLigne ? 'var(--warn)' : 'var(--ink-45)' }}>{enLigne ? 'cloud_upload' : 'cloud_off'}</span>
              {!enLigne
                ? <span>Hors ligne — les ventes sont enregistrées et seront envoyées au retour du réseau.{nbEnAttente > 0 ? ` (${nbEnAttente} en attente)` : ''}</span>
                : <span>{nbEnAttente} vente{nbEnAttente > 1 ? 's' : ''} en attente d'envoi.</span>}
            </div>
            {enLigne && nbEnAttente > 0 && (
              <button onClick={synchroniser} disabled={synchro} style={{ display: 'flex', alignItems: 'center', gap: '6px', height: '38px', padding: '0 16px', borderRadius: '10px', cursor: synchro ? 'default' : 'pointer', fontSize: '13px', fontWeight: 700, background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', opacity: synchro ? 0.6 : 1 }}>
                <span className="ms" style={{ fontSize: '17px' }}>sync</span>{synchro ? 'Envoi…' : 'Synchroniser'}
              </button>
            )}
          </div>
        </div>
      )}

      {objectifMois > 0 && (() => {
        const pct = Math.min(100, Math.round((realiseMois / objectifMois) * 100));
        const atteint = realiseMois >= objectifMois;
        const reste = Math.max(0, objectifMois - realiseMois);
        const mois = new Date().toLocaleDateString('fr-FR', { month: 'long' });
        return (
          <div style={{ maxWidth: '1400px', margin: '0 auto', padding: isMobile ? '14px 16px 0' : '20px 32px 0' }}>
            <div style={{ padding: isMobile ? '14px 16px' : '16px 20px', borderRadius: '16px', background: atteint ? 'var(--success-tint)' : 'var(--surface)', border: `1px solid ${atteint ? 'var(--success-line)' : 'var(--accent-20)'}` }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '9px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 700, color: 'var(--ink)' }}>
                  <span className="ms" style={{ fontSize: '19px', color: atteint ? 'var(--success)' : 'var(--accent)' }}>flag</span>Mon objectif de {mois}
                </div>
                <div style={{ fontSize: '13.5px', color: 'var(--ink-70)' }}>
                  <b style={{ color: 'var(--ink)' }}>{realiseMois.toLocaleString()}</b> / {objectifMois.toLocaleString()} FCFA
                  <span style={{ marginLeft: '8px', fontWeight: 700, color: atteint ? 'var(--success)' : 'var(--accent)' }}>{pct}%</span>
                </div>
              </div>
              <div style={{ height: '10px', borderRadius: '20px', background: 'var(--surface-inset)', overflow: 'hidden' }}>
                <div style={{ width: `${pct}%`, height: '100%', borderRadius: '20px', background: atteint ? 'var(--success)' : 'var(--accent-grad)' }} />
              </div>
              <div style={{ fontSize: '12.5px', color: atteint ? 'var(--success)' : 'var(--ink-45)', fontWeight: 600, marginTop: '7px' }}>{atteint ? '🎯 Objectif atteint, bravo !' : `Encore ${reste.toLocaleString()} FCFA pour atteindre l'objectif`}</div>
            </div>
          </div>
        );
      })()}

      {/* Onglets */}
      <div style={{ maxWidth: '1400px', margin: '0 auto', padding: isMobile ? '14px 16px 0' : '20px 32px 0' }}>
        <div role="tablist" style={{ display: 'flex', gap: '4px', padding: '4px', borderRadius: '14px', background: 'var(--surface-inset)', border: '1px solid var(--line)', maxWidth: '420px' }}>
          {([['vendre', 'point_of_sale', 'Vendre'], ['historique', 'receipt_long', 'Mes ventes']] as const).map(([val, icone, label]) => (
            <button key={val} role="tab" aria-selected={onglet === val} onClick={() => setOnglet(val)} style={{ flex: 1, height: '40px', borderRadius: '10px', cursor: 'pointer', border: 'none', fontSize: '14px', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px', background: onglet === val ? 'var(--surface)' : 'transparent', color: onglet === val ? 'var(--accent-deep)' : 'var(--ink-55)', boxShadow: onglet === val ? 'var(--shadow-md)' : 'none' }}>
              <span className="ms" style={{ fontSize: '19px' }}>{icone}</span>{label}
            </button>
          ))}
        </div>
      </div>

      {onglet === 'historique' ? (
        <MesVentes isMobile={isMobile} vendeuseNom={user?.nom || ''} enAttente={nbEnAttente > 0 ? lireFile() : []} rafraichir={versionHisto} onRecu={setRecu} />
      ) : chargement ? (
        <div aria-busy="true" aria-label="Chargement des produits" style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 380px', gap: '24px', padding: isMobile ? '18px 16px' : '28px 32px', maxWidth: '1400px', margin: '0 auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(170px,1fr))', gap: '14px', alignContent: 'start' }}>
            {Array.from({ length: 8 }, (_, i) => <div key={i} className="squelette" style={{ height: '190px' }} />)}
          </div>
          {!isMobile && <div className="squelette" style={{ height: '420px', borderRadius: '20px' }} />}
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 380px', gap: isMobile ? '18px' : '24px', padding: isMobile ? '18px 16px' : '28px 32px', maxWidth: '1400px', margin: '0 auto' }}>

          {/* Grille produits */}
          <div>
            <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--ink)', marginBottom: '16px' }}>
              Sélectionner des articles <span style={{ fontSize: '13px', color: 'var(--ink-45)', fontWeight: 400 }}>({produits.filter(p => p.stock_restant > 0).length} disponibles)</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '0 14px', height: '46px', borderRadius: '14px', background: 'var(--surface)', border: '1px solid var(--line)', marginBottom: '16px' }}>
              <span className="ms" style={{ fontSize: '20px', color: 'var(--accent)' }}>search</span>
              <input type="search" placeholder="Rechercher un article…" aria-label="Rechercher un article" value={recherche} onChange={e => setRecherche(e.target.value)} style={{ flex: 1, minWidth: 0, background: 'transparent', border: 'none', outline: 'none', color: 'var(--ink)', fontSize: '14.5px' }} />
              {recherche && (
                <button onClick={() => setRecherche('')} aria-label="Effacer la recherche" style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--ink-45)', display: 'flex', padding: '4px' }}>
                  <span className="ms" style={{ fontSize: '18px' }}>close</span>
                </button>
              )}
            </div>
            {categories.length > 0 && (
              <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '4px', marginBottom: '14px' }}>
                {[['', 'Tout'], ...categories.map(c => [c, c])].map(([val, label]) => (
                  <button key={val} onClick={() => setCategorieSel(val)} style={{ flexShrink: 0, height: '34px', padding: '0 14px', borderRadius: '20px', cursor: 'pointer', fontSize: '13px', fontWeight: 600, border: categorieSel === val ? 'none' : '1px solid var(--line)', background: categorieSel === val ? 'var(--accent)' : 'var(--surface)', color: categorieSel === val ? 'var(--on-accent)' : 'var(--ink-70)' }}>{label}</button>
                ))}
              </div>
            )}
            {succes && (
              <div style={{ padding: '12px 16px', borderRadius: '12px', background: 'var(--success-tint)', border: '1px solid var(--success-line)', color: 'var(--success)', fontSize: '13.5px', textAlign: 'center', marginBottom: '16px', fontWeight: 600 }}>{succes}</div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(170px,1fr))', gap: '14px' }}>
              {produitsAffiches.length === 0 && (
                <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '40px 0', color: 'var(--ink-45)', fontSize: '13.5px' }}>
                  {recherche ? <>Aucun article ne correspond à « {recherche} ».</> : 'Aucun article dans cette catégorie.'}
                </div>
              )}
              {groupes.map(({ base, variantes }) => variantes.length > 1 ? (() => {
                const image = variantes.find(v => v.image)?.image;
                const prixMin = Math.min(...variantes.map(v => v.prix)), prixMax = Math.max(...variantes.map(v => v.prix));
                const dispo = variantes.reduce((n, v) => n + Math.max(0, v.stock_restant - (panier.find(x => x.id === v.id)?.quantite ?? 0)), 0);
                const qteGroupe = variantes.reduce((n, v) => n + (panier.find(x => x.id === v.id)?.quantite ?? 0), 0);
                return (
                  <div key={`g-${base}`} style={{ gridColumn: isMobile ? '1 / -1' : 'span 2', display: 'flex', gap: '12px', padding: '14px', borderRadius: '16px', background: 'var(--surface)', border: `1px solid ${qteGroupe > 0 ? 'var(--accent-30)' : 'var(--line)'}`, opacity: dispo === 0 && qteGroupe === 0 ? 0.55 : 1 }}>
                    {image ? (
                      <img src={image} alt={base} style={{ width: '84px', height: '84px', objectFit: 'cover', borderRadius: '12px', flexShrink: 0 }} />
                    ) : (
                      <div style={{ width: '84px', height: '84px', flexShrink: 0, borderRadius: '12px', background: 'var(--img-empty)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--line)' }}>
                        <span className="ms" style={{ fontSize: '32px', color: 'var(--accent-30)' }}>image</span>
                      </div>
                    )}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--ink)', lineHeight: 1.3 }}>{base}</div>
                      <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--accent)', margin: '2px 0 8px' }}>
                        {prixMin === prixMax ? `${prixMin.toLocaleString()} FCFA` : `${prixMin.toLocaleString()} – ${prixMax.toLocaleString()} FCFA`}
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {variantes.map(v => {
                          const q = panier.find(x => x.id === v.id)?.quantite ?? 0;
                          const reste = v.stock_restant - q;
                          const epuise = v.stock_restant === 0;
                          return (
                            <div key={v.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', opacity: epuise ? 0.5 : 1 }}>
                              <span style={{ flex: 1, minWidth: 0, fontSize: '12.5px', fontWeight: 600, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {libelleVariante(v) || v.nom}
                                <span style={{ fontWeight: 500, color: epuise ? 'var(--danger)' : reste <= 2 ? 'var(--warn)' : 'var(--ink-45)', marginLeft: '6px' }}>{epuise ? 'épuisé' : `${reste} dispo`}</span>
                              </span>
                              {prixMin !== prixMax && <span style={{ fontSize: '11.5px', color: 'var(--ink-55)' }}>{v.prix.toLocaleString()}</span>}
                              {q > 0 && (
                                <>
                                  <button onClick={() => retirerDuPanier(v.id)} aria-label={`Retirer un ${nomArticle(v)}`} style={{ width: '26px', height: '26px', borderRadius: '8px', border: 'none', cursor: 'pointer', background: 'var(--accent-16)', color: 'var(--accent-deep)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    <span className="ms" style={{ fontSize: '15px' }}>remove</span>
                                  </button>
                                  <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--accent-deep)', minWidth: '14px', textAlign: 'center' }}>{q}</span>
                                </>
                              )}
                              <button onClick={() => ajouterAuPanier(v)} disabled={epuise || q >= v.stock_restant} aria-label={`Ajouter un ${nomArticle(v)}`} style={{ width: '28px', height: '28px', borderRadius: '9px', border: 'none', cursor: epuise || q >= v.stock_restant ? 'not-allowed' : 'pointer', background: epuise || q >= v.stock_restant ? 'var(--surface-inset)' : 'var(--accent-grad)', color: epuise || q >= v.stock_restant ? 'var(--ink-25)' : 'var(--on-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <span className="ms" style={{ fontSize: '17px' }}>add</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })() : (() => {
                const produit = variantes[0];
                const dansLePanier = panier.find(p => p.id === produit.id);
                const qte = dansLePanier?.quantite ?? 0;
                const stockRestant = produit.stock_restant - qte;
                const epuise = produit.stock_restant === 0;
                const plein = qte >= produit.stock_restant;
                return (
                  <div key={produit.id} style={{ padding: '14px', borderRadius: '16px', background: 'var(--surface)', border: `1px solid ${epuise ? 'var(--line-soft)' : qte > 0 ? 'var(--accent-30)' : 'var(--line)'}`, opacity: epuise ? 0.55 : 1 }}>
                    {produit.image ? (
                      <img src={produit.image} alt={produit.nom} style={{ width: '100%', height: '84px', objectFit: 'cover', borderRadius: '12px', marginBottom: '12px' }} />
                    ) : (
                      <div style={{ height: '84px', borderRadius: '12px', marginBottom: '12px', background: 'var(--img-empty)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--line)' }}>
                        <span className="ms" style={{ fontSize: '32px', color: 'var(--accent-30)' }}>image</span>
                      </div>
                    )}
                    <NomArticle p={produit} style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--ink)', lineHeight: 1.3, marginBottom: '4px' }} />
                    <div style={{ fontSize: '11.5px', color: epuise ? 'var(--danger)' : stockRestant <= 2 ? 'var(--warn)' : 'var(--ink-45)', marginBottom: '8px' }}>
                      {epuise ? 'Épuisé' : `${stockRestant} disponible${stockRestant > 1 ? 's' : ''}`}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--accent)' }}>{produit.prix?.toLocaleString()} FCFA</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {qte > 0 && (
                          <>
                            <button onClick={() => retirerDuPanier(produit.id)} aria-label={`Retirer un ${nomArticle(produit)}`} style={{ width: '28px', height: '28px', borderRadius: '8px', border: 'none', cursor: 'pointer', background: 'var(--accent-16)', color: 'var(--accent-deep)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <span className="ms" style={{ fontSize: '16px' }}>remove</span>
                            </button>
                            <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--accent-deep)', minWidth: '16px', textAlign: 'center' }}>{qte}</span>
                          </>
                        )}
                        <button onClick={() => ajouterAuPanier(produit)} disabled={epuise || plein} aria-label={`Ajouter un ${nomArticle(produit)}`} style={{ width: '32px', height: '32px', borderRadius: '10px', border: 'none', cursor: epuise || plein ? 'not-allowed' : 'pointer', background: epuise || plein ? 'var(--surface-inset)' : 'var(--accent-grad)', color: epuise || plein ? 'var(--ink-25)' : 'var(--on-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <span className="ms" style={{ fontSize: '20px' }}>add</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })())}
            </div>
          </div>

          {/* Panier sticky */}
          <div style={{ position: isMobile ? 'static' : 'sticky', top: '88px', padding: '24px', borderRadius: '20px', background: 'var(--surface-2)', border: '1px solid var(--accent-20)', backdropFilter: 'blur(22px)', boxShadow: 'var(--shadow-lg)', height: 'fit-content' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '18px' }}>
              <span className="ms" style={{ fontSize: '22px', color: 'var(--accent)' }}>shopping_bag</span>
              <span style={{ fontSize: '16px', fontWeight: 700, color: 'var(--ink)' }}>Panier</span>
              {nbArticles > 0 && <span style={{ marginLeft: 'auto', fontSize: '12px', fontWeight: 700, color: 'var(--accent-deep)', background: 'var(--accent-16)', padding: '3px 10px', borderRadius: '20px' }}>{nbArticles} article{nbArticles > 1 ? 's' : ''}</span>}
            </div>

            {erreur && (
              <div style={{ padding: '10px 14px', borderRadius: '10px', background: 'var(--danger-tint)', border: '1px solid var(--danger-line)', color: 'var(--danger)', fontSize: '12.5px', marginBottom: '14px', textAlign: 'center' }}>{erreur}</div>
            )}

            {/* Articles */}
            {panier.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--ink-35)', fontSize: '13px' }}>
                <span className="ms" style={{ fontSize: '36px', display: 'block', marginBottom: '8px' }}>shopping_cart</span>
                Panier vide
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '16px', maxHeight: '200px', overflowY: 'auto', paddingRight: '4px' }}>
                {panier.map(p => (
                  <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{ width: '30px', height: '30px', borderRadius: '9px', background: 'var(--accent-12)', border: '1px solid var(--accent-20)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13px', fontWeight: 700, color: 'var(--accent-deep)', flexShrink: 0 }}>{p.quantite}</div>
                    <NomArticle p={p} style={{ flex: 1, fontSize: '13.5px', fontWeight: 500, color: 'var(--ink)' }} />
                    <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--ink)', flexShrink: 0 }}>{(p.prix * p.quantite).toLocaleString()}</div>
                    <button onClick={() => supprimerDuPanier(p.id)} aria-label={`Supprimer ${nomArticle(p)} du panier`} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--danger)', padding: '4px', display: 'flex' }}>
                      <span className="ms" style={{ fontSize: '16px' }}>close</span>
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div style={{ height: '1px', background: 'var(--line)', margin: '4px 0 16px' }} />

            {/* Infos cliente */}
            <div style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '.5px', color: 'var(--ink-45)', textTransform: 'uppercase', marginBottom: '10px' }}>Informations cliente</div>
            {cliente.id ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px', borderRadius: '12px', background: 'var(--success-tint)', border: '1px solid var(--success-line)', marginBottom: '16px' }}>
                <span className="ms" style={{ fontSize: '20px', color: 'var(--success)' }}>how_to_reg</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{cliente.nom}</div>
                  <div style={{ fontSize: '12px', color: 'var(--ink-55)' }}>{cliente.telephone || 'Sans téléphone'} · cliente existante</div>
                </div>
                <button onClick={() => setCliente(CLIENTE_VIDE)} aria-label="Changer de cliente" style={{ background: 'transparent', border: '1px solid var(--line)', borderRadius: '9px', cursor: 'pointer', color: 'var(--ink-55)', fontSize: '12px', fontWeight: 600, padding: '6px 10px' }}>Changer</button>
              </div>
            ) : (
              <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px' }}>
                <input style={inputStyle} placeholder="Nom de la cliente *" aria-label="Nom de la cliente" autoComplete="off" value={cliente.nom} onFocus={() => setSuggestionsOuvertes(true)} onChange={e => { setCliente({ ...cliente, nom: e.target.value }); setSuggestionsOuvertes(true); }} />
                <input style={inputStyle} type="tel" placeholder="Téléphone (optionnel)" aria-label="Téléphone de la cliente" autoComplete="off" value={cliente.telephone} onFocus={() => setSuggestionsOuvertes(true)} onChange={e => { setCliente({ ...cliente, telephone: e.target.value }); setSuggestionsOuvertes(true); }} />
                {ficheDuNumero && (
                  <div style={{ fontSize: '12.5px', color: 'var(--ink-70)', padding: '8px 12px', borderRadius: '10px', background: 'var(--accent-12)', border: '1px solid var(--accent-25)' }}>
                    Ce numéro appartient à <b>{ficheDuNumero.nom}</b> : la vente ira sur sa fiche.
                  </div>
                )}
                {suggestionsOuvertes && suggestions.length > 0 && (
                  <div role="listbox" aria-label="Clientes existantes" style={{ borderRadius: '12px', background: 'var(--surface)', border: '1px solid var(--accent-25)', boxShadow: 'var(--shadow-md)', overflow: 'hidden' }}>
                    <div style={{ fontSize: '10.5px', fontWeight: 700, letterSpacing: '.5px', textTransform: 'uppercase', color: 'var(--ink-45)', padding: '8px 12px 4px' }}>Clientes existantes</div>
                    {suggestions.map(c => (
                      <button key={c.id} role="option" aria-selected={false} onClick={() => choisirCliente(c)} style={{ display: 'flex', alignItems: 'center', gap: '10px', width: '100%', padding: '9px 12px', background: 'transparent', border: 'none', borderTop: '1px solid var(--line-soft)', cursor: 'pointer', textAlign: 'left' }}>
                        <span className="ms" style={{ fontSize: '18px', color: 'var(--accent)' }}>person</span>
                        <span style={{ flex: 1, minWidth: 0, fontSize: '13.5px', fontWeight: 600, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.nom}</span>
                        <span style={{ fontSize: '12px', color: 'var(--ink-45)', whiteSpace: 'nowrap' }}>{c.telephone || 'sans tél.'}</span>
                      </button>
                    ))}
                    <button onClick={() => setSuggestionsOuvertes(false)} style={{ width: '100%', padding: '8px 12px', background: 'var(--surface-inset)', border: 'none', borderTop: '1px solid var(--line-soft)', cursor: 'pointer', fontSize: '12px', fontWeight: 600, color: 'var(--ink-55)' }}>
                      Nouvelle cliente — ignorer les suggestions
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Statut paiement */}
            <div style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}>
              {([['paye', 'check_circle', 'Payé complet'], ['partiel', 'schedule', 'Partiel']] as const).map(([val, icon, label]) => (
                <button key={val} onClick={() => setStatutPaiement(val)} style={{ flex: 1, height: '42px', borderRadius: '11px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px', cursor: 'pointer', fontSize: '13px', fontWeight: 600, background: statutPaiement === val ? 'var(--accent-16)' : 'var(--surface)', border: `1px solid ${statutPaiement === val ? 'var(--accent-30)' : 'var(--line)'}`, color: statutPaiement === val ? 'var(--accent-deep)' : 'var(--ink-55)' }}>
                  <span className="ms" style={{ fontSize: '18px' }}>{icon}</span>{label}
                </button>
              ))}
            </div>

            {/* Mode paiement */}
            <div style={{ display: 'flex', gap: '6px', marginBottom: '14px' }}>
              {[['cash', 'Cash'], ['mobile_money', 'Mobile Money'], ['orange_money', 'Orange']].map(([val, label]) => (
                <button key={val} onClick={() => setModePaiement(val)} style={{ flex: 1, height: '36px', borderRadius: '10px', border: `1px solid ${modePaiement === val ? 'var(--accent-30)' : 'var(--line)'}`, background: modePaiement === val ? 'var(--accent-12)' : 'transparent', color: modePaiement === val ? 'var(--accent-deep)' : 'var(--ink-45)', fontSize: '11.5px', fontWeight: 600, cursor: 'pointer' }}>{label}</button>
              ))}
            </div>

            {/* Montant partiel */}
            {statutPaiement === 'partiel' && (
              <div style={{ marginBottom: '14px' }}>
                <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '.4px', color: 'var(--ink-45)', textTransform: 'uppercase', marginBottom: '6px' }}>Montant payé (FCFA) *</div>
                <input type="number" style={inputStyle} placeholder="0" aria-label="Montant payé" value={montantPaye} onChange={e => setMontantPaye(e.target.value === '' ? '' : Number(e.target.value))} min="0" />
                {montantPayeNum > 0 && resteAPayer > 0 && (
                  <div style={{ marginTop: '8px', padding: '10px 14px', borderRadius: '10px', background: 'var(--warn-tint)', border: '1px solid var(--warn-line)', fontSize: '13px', color: 'var(--warn)', fontWeight: 600 }}>
                    Reste à payer : {resteAPayer.toLocaleString()} FCFA
                  </div>
                )}
              </div>
            )}

            {/* Monnaie à rendre (paiement complet) */}
            {statutPaiement === 'paye' && montantPayeNum > total && (
              <div style={{ marginBottom: '14px', padding: '10px 14px', borderRadius: '10px', background: 'var(--success-tint)', border: '1px solid var(--success-line)', fontSize: '13px', color: 'var(--success)', fontWeight: 600 }}>
                Monnaie à rendre : {(montantPayeNum - total).toLocaleString()} FCFA
              </div>
            )}

            {/* Remise */}
            {panier.length > 0 && (estAdmin || remiseMaxPct > 0) && (
              remiseOuverte ? (
                <div style={{ marginBottom: '14px', padding: '12px', borderRadius: '12px', background: 'var(--accent-12)', border: '1px solid var(--accent-25)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                    <span style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '.5px', color: 'var(--ink-55)', textTransform: 'uppercase' }}>Remise</span>
                    <button onClick={fermerRemise} aria-label="Retirer la remise" style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--ink-45)', display: 'flex', padding: '2px' }}>
                      <span className="ms" style={{ fontSize: '17px' }}>close</span>
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: '6px', marginBottom: '8px' }}>
                    <input type="number" min="0" inputMode="numeric" aria-label="Montant de la remise" placeholder="0" value={remiseSaisie} onChange={e => setRemiseSaisie(e.target.value === '' ? '' : Number(e.target.value))} style={{ ...inputStyle, flex: 1, minWidth: 0 }} />
                    {([['fcfa', 'FCFA'], ['pct', '%']] as const).map(([val, label]) => (
                      <button key={val} onClick={() => setRemiseMode(val)} style={{ width: '58px', height: '44px', borderRadius: '11px', cursor: 'pointer', fontSize: '13px', fontWeight: 700, border: `1px solid ${remiseMode === val ? 'var(--accent-30)' : 'var(--line)'}`, background: remiseMode === val ? 'var(--surface)' : 'transparent', color: remiseMode === val ? 'var(--accent-deep)' : 'var(--ink-45)' }}>{label}</button>
                    ))}
                  </div>
                  <input style={inputStyle} placeholder="Motif (optionnel) : fidélité, défaut…" aria-label="Motif de la remise" value={remiseMotif} onChange={e => setRemiseMotif(e.target.value)} />
                  <div style={{ fontSize: '12px', marginTop: '7px', fontWeight: 600, color: remise > remiseMax ? 'var(--danger)' : 'var(--ink-55)' }}>
                    {remise > remiseMax
                      ? `Trop élevée : maximum ${remiseMaxPct} % (${remiseMax.toLocaleString()} FCFA).`
                      : estAdmin ? 'Aucun plafond pour l’administratrice.' : `Maximum autorisé : ${remiseMaxPct} % (${remiseMax.toLocaleString()} FCFA).`}
                  </div>
                </div>
              ) : (
                <button onClick={() => setRemiseOuverte(true)} style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '14px', background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--accent-deep)', fontSize: '13px', fontWeight: 700 }}>
                  <span className="ms" style={{ fontSize: '18px' }}>sell</span>Ajouter une remise
                </button>
              )
            )}

            {/* Total */}
            {remise > 0 && (
              <div style={{ borderTop: '1px solid var(--line)', paddingTop: '12px', display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13.5px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--ink-55)' }}><span>Sous-total</span><span>{sousTotal.toLocaleString()} FCFA</span></div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--accent-deep)', fontWeight: 700 }}><span>Remise</span><span>−{remise.toLocaleString()} FCFA</span></div>
              </div>
            )}
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', padding: '14px 0', marginBottom: '14px', borderTop: remise > 0 ? 'none' : '1px solid var(--line)' }}>
              <span style={{ fontSize: '14px', color: 'var(--ink-55)' }}>Total</span>
              <span>
                <span style={{ fontSize: '28px', fontWeight: 800, color: 'var(--ink)' }}>{total.toLocaleString()}</span>
                <span style={{ fontSize: '13px', color: 'var(--accent)', fontWeight: 700, marginLeft: '5px' }}>FCFA</span>
              </span>
            </div>

            <button onClick={enregistrerVente} disabled={enregistrement || panier.length === 0} style={{ width: '100%', height: '52px', border: 'none', borderRadius: '15px', cursor: enregistrement || panier.length === 0 ? 'not-allowed' : 'pointer', background: panier.length === 0 ? 'var(--accent-20)' : 'var(--accent-grad)', color: 'var(--on-accent)', fontSize: '15px', fontWeight: 700, boxShadow: panier.length > 0 ? 'var(--shadow-accent)' : 'none', opacity: enregistrement ? 0.7 : 1 }}>
              {enregistrement ? 'Enregistrement...' : 'Valider la vente'}
            </button>
          </div>
        </div>
      )}

      {recu && <RecuModal data={recu} onClose={() => setRecu(null)} libelleFermer="Nouvelle vente" onErreur={setErreur} />}
    </div>
  );
}
