export const GB = 1024 ** 3;

// "3,2 Go", "850 Mo", "40 Ko" : poids affichés à l'utilisateur.
export function formatSize(bytes: number): string {
  if (bytes <= 0) return "0 Ko";
  if (bytes >= GB) return `${(bytes / GB).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Go`;
  const mb = bytes / 1024 ** 2;
  if (mb >= 1) return `${Math.round(mb).toLocaleString("fr-FR")} Mo`;
  return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("fr-FR")} Ko`;
}
