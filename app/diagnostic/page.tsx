import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { DiagnosticFrame } from "@/components/diagnostic/DiagnosticFrame";

export const metadata: Metadata = {
  title: "Diagnostic de ton workflow post-prod podcast | naocast.",
  description: "Réponds à quelques questions et découvre à quel niveau est ton workflow de post-production, et les étapes où tu peux gagner du temps avec Claude.",
};

// Lead magnet public : le diagnostic, sans compte. Une personne déjà connectée est renvoyée vers sa version dans l'app.
export default async function PublicDiagnosticPage() {
  const session = await auth();
  if (session?.user) redirect("/podcast/diagnostic");
  return (
    <div className="min-h-screen bg-background">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-6 py-5">
        <Link href="/" className="font-display text-2xl font-bold text-ink">naocast.</Link>
        <Link href="/login" className="text-sm font-semibold text-ink hover:underline">Connexion</Link>
      </header>
      <main className="mx-auto w-full max-w-3xl">
        <DiagnosticFrame context="public" user={null} signupUrl="/signup?from=diagnostic" />
      </main>
    </div>
  );
}
