// Logo Claude (étoile orange), pour signaler le connecteur. Tracé approximatif : remplaçable par le fichier officiel.
export function ClaudeMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} fill="none" stroke="#D97757" strokeWidth="9" strokeLinecap="round" aria-hidden="true">
      <line x1="50" y1="50" x2="53.2" y2="4.1" />
      <line x1="50" y1="50" x2="69.0" y2="21.8" />
      <line x1="50" y1="50" x2="89.5" y2="30.7" />
      <line x1="50" y1="50" x2="79.9" y2="52.1" />
      <line x1="50" y1="50" x2="88.1" y2="75.7" />
      <line x1="50" y1="50" x2="65.8" y2="82.4" />
      <line x1="50" y1="50" x2="46.9" y2="93.9" />
      <line x1="50" y1="50" x2="32.1" y2="76.5" />
      <line x1="50" y1="50" x2="8.7" y2="70.2" />
      <line x1="50" y1="50" x2="16.1" y2="47.6" />
      <line x1="50" y1="50" x2="15.2" y2="26.5" />
      <line x1="50" y1="50" x2="36.8" y2="23.0" />
    </svg>
  );
}
