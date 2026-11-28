import Link from 'next/link';
import PageMessage, { boutonPrincipal } from './components/PageMessage';

// Adresse inconnue (lien perime, faute de frappe...).
export default function PageIntrouvable() {
  return (
    <PageMessage icone="explore_off" titre="Page introuvable" texte="Cette adresse n'existe pas ou n'existe plus. Revenez à l'accueil pour continuer.">
      <Link href="/" style={boutonPrincipal}>
        <span className="ms" style={{ fontSize: '20px' }}>home</span>Retour à l&apos;accueil
      </Link>
    </PageMessage>
  );
}
