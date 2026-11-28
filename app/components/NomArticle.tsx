import { libelleVariante } from '@/lib/variantes';

// Nom d'un article suivi, s'il y en a, de sa taille / couleur en petite
// etiquette discrete : « Robe wax  [M · Rouge] ».
export default function NomArticle({ p, style }: { p: { nom: string; taille?: string | null; couleur?: string | null }; style?: React.CSSProperties }) {
  const v = libelleVariante(p);
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0, maxWidth: '100%', ...style }}>
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.nom}</span>
      {v && <EtiquetteVariante texte={v} />}
    </span>
  );
}

export function EtiquetteVariante({ texte }: { texte: string }) {
  return (
    <span style={{ flexShrink: 0, fontSize: '11px', fontWeight: 600, lineHeight: 1.5, color: 'var(--accent-deep)', background: 'var(--accent-12)', border: '1px solid var(--accent-20)', padding: '0 7px', borderRadius: '20px', whiteSpace: 'nowrap' }}>{texte}</span>
  );
}
