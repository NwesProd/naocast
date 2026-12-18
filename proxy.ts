import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/auth.config";

const { auth } = NextAuth(authConfig);

// Le middleware ne protège que les pages, pas les routes API : chaque route
// API vérifie déjà elle-même l'authentification (requireUserId/requireOwnedEpisode
// dans lib/authz.ts) et répond en JSON plutôt que par une redirection HTML.
// Ça évite aussi la limite de taille de requête que Next.js applique aux
// requêtes passant par le middleware (bloquait les uploads > 10 Mo, cf.
// générique/pochette du podcast ou rushs vidéo).
const PUBLIC_PATHS = ["/", "/login", "/signup", "/forgot-password", "/reset-password", "/magic-login", "/unsubscribe", "/diagnostic"];

// Le back office (/admin) peut être affiché dans un cadre (iframe) du back
// office nwes (app.nwes.fr) : sa CSP n'autorise que les sites de cette liste
// (ADMIN_FRAME_ANCESTORS, séparés par des espaces, app.nwes.fr par défaut).
// Toutes les autres pages interdisent d'être affichées dans un cadre (cf.
// next.config.ts). Pour que le cookie de session admin (SameSite=Strict)
// fonctionne dans ce cadre, l'admin doit être servi depuis un sous-domaine
// du même site que le back office nwes (ADMIN_HOST, ex. naocast-admin.nwes.fr).
function adminFrameAncestors(): string {
  return `'self' ${process.env.ADMIN_FRAME_ANCESTORS || "https://app.nwes.fr"}`;
}

// Domaine dédié à l'app naocast affichée dans un cadre du back office nwes (EMBED_HOST, ex.
// naocast-app.nwes.fr, sous-domaine de nwes.fr pour que le cookie de connexion tienne dans le
// cadre). Sur ce domaine UNIQUEMENT, les pages peuvent être affichées par app.nwes.fr ;
// partout ailleurs (app.naocast.com...), elles restent interdites de cadre (anti-clickjacking).
const FRAME_DENY = "frame-ancestors 'none'";

export default auth((req) => {
  const { pathname } = req.nextUrl;
  const isAdminPath = pathname === "/admin" || pathname.startsWith("/admin/");
  const embedHost = process.env.EMBED_HOST?.toLowerCase();
  const requestHost = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").toLowerCase();
  const onEmbedHost = !!embedHost && requestHost === embedHost;
  const proto = req.headers.get("x-forwarded-proto") || "https";

  // Pose la politique de cadre sur la réponse d'une page.
  function withFrameRules(res: NextResponse): NextResponse {
    if (onEmbedHost) {
      res.headers.set("Content-Security-Policy", `frame-ancestors ${adminFrameAncestors()}`);
    } else {
      res.headers.set("Content-Security-Policy", FRAME_DENY);
      res.headers.set("X-Frame-Options", "DENY");
    }
    return res;
  }

  // Domaine dédié à l'admin : n'y sert que l'admin, jamais l'app des
  // utilisateurs (connexion, dashboard...).
  const adminHost = process.env.ADMIN_HOST?.toLowerCase();
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").toLowerCase();
  // (Sauf si ce domaine sert aussi l'app embarquée : EMBED_HOST identique à ADMIN_HOST.)
  if (adminHost && host === adminHost && host !== embedHost && !isAdminPath) {
    // Reste sur le domaine d'origine (nextUrl.origin est recalculé à partir de
    // NEXTAUTH_URL, il renverrait sur app.naocast.com et sortirait du cadre).
    return NextResponse.redirect(new URL("/admin", `${proto}://${host}`));
  }

  // Le back office a sa propre connexion et sa propre session (cf.
  // lib/admin.ts) : il ne dépend pas de la session de l'app, c'est son propre
  // layout qui redirige vers /admin/login.
  if (isAdminPath) {
    const res = NextResponse.next();
    res.headers.set("Content-Security-Policy", `frame-ancestors ${adminFrameAncestors()}`);
    return res;
  }

  // /depot/<jeton> : page de dépôt du monteur (lien privé reçu par email), sans compte naocast.
  if (!req.auth && !PUBLIC_PATHS.includes(pathname) && !pathname.startsWith("/depot/")) {
    // Origine de la requête et non nextUrl.origin (recalculé à partir de NEXTAUTH_URL) : sur le
    // domaine embarqué, la connexion doit rester dans le cadre.
    const loginUrl = new URL("/login", onEmbedHost ? `${proto}://${requestHost}` : req.nextUrl.origin);
    // Reprend la page demandée après la connexion (ex. consentement OAuth du connecteur Claude).
    if (req.method === "GET" && pathname !== "/") loginUrl.searchParams.set("next", `${pathname}${req.nextUrl.search}`);
    return NextResponse.redirect(loginUrl);
  }

  // Le layout de l'app lit ce chemin (x-pathname) pour garder fermés les comptes dont la carte n'est pas encore enregistrée.
  const forwarded = new Headers(req.headers);
  forwarded.set("x-pathname", pathname);
  return withFrameRules(NextResponse.next({ request: { headers: forwarded } }));
});

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|amandine.jpg|api|\\.well-known).*)"],
};
