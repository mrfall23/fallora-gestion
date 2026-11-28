'use client'; // Les pages d'erreur doivent etre des composants client.
import { useEffect } from 'react';
import PageMessage, { boutonPrincipal, boutonSecondaire } from './components/PageMessage';

// Erreur inattendue dans une page : message clair au lieu de l'ecran brut de
// Next.js. « Réessayer » recharge uniquement la partie en erreur.
export default function Erreur({ error, unstable_retry }: { error: Error & { digest?: string }; unstable_retry: () => void }) {
  useEffect(() => { console.error(error); }, [error]);

  const horsLigne = typeof navigator !== 'undefined' && !navigator.onLine;
  return (
    <PageMessage
      icone={horsLigne ? 'cloud_off' : 'error'}
      titre={horsLigne ? 'Pas de connexion' : 'Un problème est survenu'}
      texte={horsLigne
        ? 'Vérifiez votre connexion internet puis réessayez. Les ventes déjà enregistrées hors ligne seront envoyées automatiquement.'
        : "Cette page n'a pas pu s'afficher. Réessayez ; si le problème continue, revenez à l'accueil."}
      detail={error.digest ? `Référence : ${error.digest}` : undefined}
    >
      <button onClick={() => unstable_retry()} style={boutonPrincipal}>
        <span className="ms" style={{ fontSize: '20px' }}>refresh</span>Réessayer
      </button>
      <button onClick={() => window.location.assign('/')} style={boutonSecondaire}>
        <span className="ms" style={{ fontSize: '19px' }}>home</span>Retour à l&apos;accueil
      </button>
    </PageMessage>
  );
}
