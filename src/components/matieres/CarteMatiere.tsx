import { Link } from "react-router-dom";
import type { Topic } from "../../data/topics";

type CarteMatiereProps = {
  topic: Topic;
  /** Texte de la pastille : « 1 jeu », « 100 exercices gratuits », « À venir »… */
  badge: string;
  /** Rien à ouvrir pour l'instant : carte inerte. */
  aVenir: boolean;
  /** Mot du lien, devant la flèche : « Commencer », « Jouer ». */
  action: string;
  /** Nom de la carte pour les lecteurs d'écran. */
  etiquette: string;
  destination?: string;
  onSelect?: () => void;
};

/**
 * Une carte de matière, commune aux pages Exercices, Quiz personnalisé et
 * Jeux — trois modes de rendu, gouvernés par les données :
 *   1. `aVenir` → `<div>` inerte, atténué, sans flèche ni focus
 *   2. `destination` renseigné → `<Link>` vers la page de la matière
 *   3. sinon → `<button>` qui déclenche `onSelect` (mode quiz)
 *
 * Nom, description, icône et couleurs viennent de `data/topics.ts`.
 */
export default function CarteMatiere({
  topic,
  badge,
  aVenir,
  action,
  etiquette,
  destination,
  onSelect,
}: CarteMatiereProps) {
  const style = topic.couleur;
  const classesCommunes =
    "group relative flex w-full flex-col items-start gap-4 overflow-hidden " +
    `rounded-3xl p-7 text-left text-white shadow-lg shadow-black/5 ring-1 ring-white/10 sm:p-8 ${style.bg}`;
  const contenu = (
    <>
      <div className={`flex h-14 w-14 items-center justify-center rounded-2xl ${style.iconBg}`}>
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={topic.icon} />
        </svg>
      </div>

      <div className="flex-1">
        <h3 className="font-display text-2xl font-bold leading-tight !text-white sm:text-3xl">
          {topic.name}
        </h3>
        <p className="mt-3 text-base text-white/90">{topic.description}</p>
      </div>

      <div className="mt-2 flex w-full items-center justify-between">
        <span className="rounded-full bg-black/20 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm">
          {badge}
        </span>
        {/* Pas de flèche pour une matière à venir : la carte n'est pas
            cliquable, promettre l'action serait mensonger. */}
        {!aVenir && (
          <span className="inline-flex items-center gap-1 text-sm font-semibold transition-transform duration-300 group-hover:translate-x-1">
            {action}
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12h14M13 5l7 7-7 7" />
            </svg>
          </span>
        )}
      </div>
    </>
  );

  if (aVenir) {
    return (
      <div aria-disabled className={`${classesCommunes} cursor-default opacity-60`}>
        {contenu}
      </div>
    );
  }
  const interactif = `cursor-pointer transition-all duration-300 hover:-translate-y-1 hover:shadow-xl hover:ring-4 ${style.hoverBg} ${style.ring}`;
  if (destination) {
    return (
      <Link
        to={destination}
        className={`${classesCommunes} ${interactif}`}
        aria-label={etiquette}
      >
        {contenu}
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`${classesCommunes} ${interactif}`}
      aria-label={etiquette}
    >
      {contenu}
    </button>
  );
}
