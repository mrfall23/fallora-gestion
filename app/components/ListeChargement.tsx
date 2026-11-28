// Lignes grises animees affichees pendant le chargement d'une liste, a la
// place d'un texte « Chargement... » : la page garde sa forme, sans saut.
export default function ListeChargement({ lignes = 5, hauteur = 72 }: { lignes?: number; hauteur?: number }) {
  return (
    <div aria-busy="true" aria-label="Chargement" className="fade-up" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      {Array.from({ length: lignes }, (_, i) => <div key={i} className="squelette" style={{ height: `${hauteur}px`, opacity: 1 - i * 0.12 }} />)}
    </div>
  );
}
