import { useEffect } from "react";
import { Link } from "react-router-dom";
import AnimatedSection from "../components/ui/AnimatedSection";
import { jeuxDeMatiere, type MatiereJeux } from "../data/jeux";

// Les jeux d'une matière, à /jeux/<slug de la matière>. Une carte par entrée
// de src/data/jeux.ts : ajouter un jeu ne demande aucune modification ici.

export default function JeuxMatiere({ matiere }: { matiere: MatiereJeux }) {
  const jeux = jeuxDeMatiere(matiere.topicId);

  // Mêmes titre et description que dans scripts/prerendre.mjs (un test le vérifie).
  useEffect(() => {
    document.title = `${matiere.titre} — MathPratique`;
    document.querySelector('meta[name="description"]')?.setAttribute("content", matiere.descriptionPage);
  }, [matiere]);

  return (
    <div className="container-page py-12 sm:py-16">
      <AnimatedSection>
        <Link
          to="/jeux"
          className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-brand-200 bg-white px-4 py-2 text-sm font-medium text-brand-700 transition-colors duration-200 hover:bg-brand-50"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M15 18l-6-6 6-6"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </svg>
          Toutes les matières
        </Link>
      </AnimatedSection>

      <AnimatedSection delay={0.05} className="mt-6 max-w-2xl">
        <h1 className="text-balance text-4xl font-bold sm:text-5xl">{matiere.titre}</h1>
        <p className="mt-4 text-balance text-lg text-ink-600">
          {jeux.length > 0
            ? "Choisis un jeu\u00a0: chaque bonne réponse te fait avancer."
            : "Aucun jeu dans cette matière pour l'instant — reviens bientôt."}
        </p>
      </AnimatedSection>

      {jeux.length > 0 && (
        <ul className="mt-10 grid max-w-5xl gap-6 md:grid-cols-2">
          {jeux.map((jeu) => (
            <li key={jeu.slug}>
              <Link
                to={`/jeux/${jeu.slug}`}
                className="group flex h-full cursor-pointer flex-col overflow-hidden rounded-3xl border border-brand-100 bg-white shadow-sm shadow-brand-900/5 transition-shadow duration-200 hover:shadow-md"
              >
                <img
                  src={jeu.image}
                  alt={jeu.imageAlt}
                  width={680}
                  height={382}
                  loading="lazy"
                  className="aspect-video w-full bg-[#10241a] object-cover"
                />
                <div className="flex flex-1 flex-col p-6">
                  <h2 className="text-2xl font-bold">{jeu.titre}</h2>
                  <p className="mt-2 text-ink-600">{jeu.resume}</p>
                  <p className="mt-3 text-sm text-ink-600">
                    <span className="font-semibold text-ink-700">Notions : </span>
                    {jeu.notions}
                  </p>
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs font-semibold uppercase tracking-wider text-brand-700">
                      {jeu.appareils ?? "À l'ordinateur · clavier et souris"}
                    </span>
                    <span className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 transition-transform duration-300 group-hover:translate-x-1">
                      Jouer
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M5 12h14M13 6l6 6-6 6" />
                      </svg>
                    </span>
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
