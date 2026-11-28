import { FalloraLogo } from './Logo';

// Gabarit commun des pages d'erreur et « page introuvable » : carte centree
// aux couleurs de Fallora, icone, titre, explication et actions.
export default function PageMessage({ icone, titre, texte, children, detail }: {
  icone: string;
  titre: string;
  texte: string;
  children: React.ReactNode;   // boutons / liens
  detail?: string;             // reference technique discrete (ex. code d'erreur)
}) {
  return (
    <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 'clamp(16px,5vw,40px)', background: 'radial-gradient(ellipse at top,var(--bg-top),var(--bg-bottom))' }}>
      <div className="fade-up" style={{ width: '100%', maxWidth: '440px', padding: 'clamp(28px,6vw,44px) clamp(22px,5vw,40px)', borderRadius: '28px', background: 'var(--surface-2)', border: '1px solid var(--accent-20)', boxShadow: 'var(--shadow-lg)', textAlign: 'center' }}>
        <div style={{ marginBottom: '26px' }}>
          <FalloraLogo layout="stack" markSize={46} wordSize={32} />
        </div>
        <span className="ms" aria-hidden style={{ fontSize: '44px', color: 'var(--accent)' }}>{icone}</span>
        <h1 style={{ margin: '10px 0 8px', fontSize: '20px', fontWeight: 700, color: 'var(--ink)' }}>{titre}</h1>
        <p style={{ margin: '0 0 24px', fontSize: '14px', lineHeight: 1.55, color: 'var(--ink-55)' }}>{texte}</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>{children}</div>
        {detail && <div style={{ marginTop: '18px', fontSize: '11px', color: 'var(--ink-35)' }}>{detail}</div>}
      </div>
    </main>
  );
}

export const boutonPrincipal: React.CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', height: '50px', border: 'none', borderRadius: '14px', cursor: 'pointer', background: 'var(--accent-grad)', color: 'var(--on-accent)', fontSize: '15px', fontWeight: 700, textDecoration: 'none', boxShadow: 'var(--shadow-accent)' };
export const boutonSecondaire: React.CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', height: '46px', borderRadius: '14px', cursor: 'pointer', background: 'transparent', border: '1px solid var(--line)', color: 'var(--ink-70)', fontSize: '14px', fontWeight: 600, textDecoration: 'none' };
