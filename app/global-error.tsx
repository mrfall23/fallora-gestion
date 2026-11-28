'use client'; // Les pages d'erreur doivent etre des composants client.
import { useEffect } from 'react';

// Dernier filet : erreur dans la mise en page racine elle-meme. Ce fichier
// remplace tout le site, donc il ne s'appuie sur rien d'autre (styles en
// ligne, couleurs ecrites en dur, pas de police externe).
export default function ErreurGlobale({ error, unstable_retry }: { error: Error & { digest?: string }; unstable_retry: () => void }) {
  useEffect(() => { console.error(error); }, [error]);

  return (
    <html lang="fr">
      <body style={{ margin: 0, minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px', boxSizing: 'border-box', background: '#ECE5D6', color: '#3E2C20', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
        <title>Fallora — Problème</title>
        <div style={{ width: '100%', maxWidth: '420px', padding: '36px 28px', borderRadius: '24px', background: '#FBF7EF', border: '1px solid rgba(169,103,61,.25)', textAlign: 'center', boxShadow: '0 20px 50px rgba(62,44,32,.12)' }}>
          <div style={{ fontFamily: 'Georgia, serif', fontSize: '30px', letterSpacing: '1px', marginBottom: '18px' }}>Fallora</div>
          <h1 style={{ margin: '0 0 8px', fontSize: '19px' }}>Le site a rencontré un problème</h1>
          <p style={{ margin: '0 0 22px', fontSize: '14px', lineHeight: 1.55, color: 'rgba(62,44,32,.65)' }}>Rechargez la page. Si le problème continue, réessayez dans quelques minutes.</p>
          <button onClick={() => unstable_retry()} style={{ width: '100%', height: '50px', border: 'none', borderRadius: '14px', cursor: 'pointer', background: 'linear-gradient(135deg,#C6935C,#A9673D)', color: '#fff', fontSize: '15px', fontWeight: 700 }}>Réessayer</button>
          <button onClick={() => window.location.assign('/')} style={{ width: '100%', height: '46px', marginTop: '10px', borderRadius: '14px', cursor: 'pointer', background: 'transparent', border: '1px solid rgba(62,44,32,.18)', color: 'rgba(62,44,32,.75)', fontSize: '14px', fontWeight: 600 }}>Retour à l&apos;accueil</button>
          {error.digest && <div style={{ marginTop: '16px', fontSize: '11px', color: 'rgba(62,44,32,.4)' }}>Référence : {error.digest}</div>}
        </div>
      </body>
    </html>
  );
}
