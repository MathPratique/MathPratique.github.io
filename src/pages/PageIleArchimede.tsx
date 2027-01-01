import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import AnimatedSection from "../components/ui/AnimatedSection";
import { matiereJeux, trouverJeu } from "../data/jeux";
import type { DonneesClassement } from "../jeux/classement";
import { formaterTemps, rangTexte } from "../jeux/regles";
import { JEU_ILE, usePontIle } from "../jeux/ile-archimede/usePontIle";

// L'île d'Archimède dans sa page : l'en-tête et le pied de page du site, le
// jeu dans un iframe de même origine, et le classement en dessous.
//
// Contrairement au jardin des dérivées (PageJeu), l'île se joue aussi au
// doigt : le jeu est chargé sur tous les appareils. Le bouton « Plein écran »
// utilise l'API du navigateur ; là où elle n'existe pas pour un iframe
// (iPhone), le jeu couvre simplement toute la fenêtre, avec un bouton pour en
// sortir.

const SOURIS = "(hover: hover) and (pointer: fine)";

// null pendant le pré-rendu (aucun navigateur) : on ne sait pas encore
function useSouris(): boolean | null {
  return useSyncExternalStore(
    (rappel) => {
      const mq = window.matchMedia(SOURIS);
      mq.addEventListener("change", rappel);
      return () => mq.removeEventListener("change", rappel);
    },
    () => window.matchMedia(SOURIS).matches,
    () => null,
  );
}

const dateCourte = (ms: number | null) =>
  ms ? new Date(ms).toLocaleDateString("fr-CA", { day: "numeric", month: "short", year: "numeric" }) : "";

function TableauClassement({ donnees }: { donnees: DonneesClassement }) {
  const horsTop = donnees.moi && !donnees.top.some((l) => l.moi) ? donnees.moi : null;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm tabular-nums">
          <thead>
            <tr className="text-left text-xs font-semibold uppercase tracking-wider text-ink-600">
              <th className="px-3 py-2">Rang</th>
              <th className="px-3 py-2">Pseudonyme</th>
              <th className="px-3 py-2 text-right">Temps</th>
              <th className="hidden px-3 py-2 sm:table-cell">Date</th>
            </tr>
          </thead>
          <tbody>
            {donnees.top.length === 0 ? (
              <tr>
                <td colSpan={4} className="border-t border-brand-100 px-3 py-3 italic text-ink-600">
                  Aucun temps pour l'instant. Le premier temps inscrit apparaîtra ici.
                </td>
              </tr>
            ) : (
              donnees.top.map((l, k) => (
                <tr key={k} className={l.moi ? "bg-brand-50 font-semibold" : undefined}>
                  <td className="border-t border-brand-100 px-3 py-2 text-brand-700">{k + 1}</td>
                  <td className="border-t border-brand-100 px-3 py-2 [overflow-wrap:anywhere]">{l.pseudo}</td>
                  <td className="border-t border-brand-100 px-3 py-2 text-right">{formaterTemps(l.temps)}</td>
                  <td className="hidden whitespace-nowrap border-t border-brand-100 px-3 py-2 text-ink-600 sm:table-cell">{dateCourte(l.date)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {horsTop && horsTop.rang && (
        <p className="mt-3 text-sm text-ink-600">
          Ton meilleur temps : {formaterTemps(horsTop.temps)}, sous le pseudonyme « {horsTop.pseudo} ». Tu es{" "}
          {rangTexte(horsTop.rang)} au classement.
        </p>
      )}
    </>
  );
}

export default function PageIleArchimede() {
  const jeu = trouverJeu(JEU_ILE);
  const iframe = useRef<HTMLIFrameElement | null>(null);
  const souris = useSouris();
  const { donnees, erreur, disponible, connecte, admin, chargement } = usePontIle(iframe);
  // Plein écran de secours : le jeu couvre la fenêtre (iPhone, ou API refusée)
  const [couvre, setCouvre] = useState(false);

  useEffect(() => {
    if (!jeu) return;
    document.title = jeu.titrePage;
    document.querySelector('meta[name="description"]')?.setAttribute("content", jeu.descriptionPage);
  }, [jeu]);

  // Pendant le plein écran de secours, la page derrière ne défile plus
  useEffect(() => {
    if (!couvre) return;
    const avant = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    iframe.current?.contentWindow?.focus();
    return () => {
      document.documentElement.style.overflow = avant;
    };
  }, [couvre]);

  if (!jeu) return null;
  const matiere = matiereJeux(jeu.matiere);

  const pleinEcran = () => {
    const el = iframe.current;
    if (!el) return;
    if (typeof el.requestFullscreen === "function" && document.fullscreenEnabled) {
      el.requestFullscreen()
        .then(() => el.contentWindow?.focus())
        .catch(() => setCouvre(true));
    } else {
      setCouvre(true);
    }
  };

  return (
    <div className="container-page py-12 sm:py-16">
      <AnimatedSection className="mx-auto max-w-3xl text-center">
        <span className="inline-block rounded-full bg-brand-100 px-4 py-1.5 text-sm font-semibold text-brand-700">
          Jeu gratuit · ordinateur, tablette ou téléphone
        </span>
        <h1 className="mt-4 text-balance text-3xl font-bold sm:text-5xl">{jeu.titre}</h1>
        <p className="mt-4 text-balance text-base text-ink-600 sm:text-lg">{jeu.resume}</p>
      </AnimatedSection>

      <div className="mx-auto mt-10 max-w-6xl">
        <div
          className={
            couvre
              ? "fixed inset-0 z-[100] bg-[#08343d]"
              : "overflow-hidden rounded-3xl border border-brand-100 bg-[#08343d] shadow-sm shadow-brand-900/5"
          }
          style={couvre ? undefined : { height: "min(calc(100svh - 6rem), 760px)", minHeight: 320 }}
        >
          {souris === null ? (
            <p className="flex h-full items-center justify-center text-sm text-white/80">Chargement du jeu…</p>
          ) : (
            <iframe
              ref={iframe}
              src={jeu.fichier}
              title={jeu.titre}
              className="block h-full w-full border-0"
              allow="fullscreen; autoplay"
            />
          )}
          {couvre && (
            <button
              type="button"
              onClick={() => setCouvre(false)}
              className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 cursor-pointer rounded-full bg-black/60 px-4 py-2 text-sm font-semibold text-white"
            >
              Quitter le plein écran
            </button>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-600">
            {souris === false ? (
              <>Touche le jeu pour commencer. Sur téléphone, tourne l'appareil à l'horizontale et passe en plein écran.</>
            ) : (
              <>
                Clique dans le jeu pour commencer. <span className="whitespace-nowrap">Échap : pause</span> (et sortie du plein écran).
              </>
            )}
          </p>
          <button
            type="button"
            onClick={pleinEcran}
            disabled={souris === null}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors duration-200 hover:bg-brand-700 disabled:cursor-default disabled:opacity-50"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
            </svg>
            Plein écran
          </button>
        </div>
        {!chargement && disponible && !connecte && (
          <p className="mt-4 rounded-2xl border border-brand-100 bg-brand-50/60 px-4 py-3 text-sm text-ink-700">
            Tu peux jouer sans compte, mais rien ne sera enregistré. Pour que ton résultat soit transmis à ton
            enseignant et que ton temps puisse entrer au classement,{" "}
            <Link to="/connexion" state={{ retour: `/jeux/${jeu.slug}` }} className="font-semibold text-brand-700 hover:underline">
              connecte-toi avec ton compte MathPratique
            </Link>
            .
          </p>
        )}
        {admin && (
          <p className="mt-4 text-sm">
            <Link to="/jeux/ile-archimede/resultats" className="font-semibold text-brand-700 hover:underline">
              Résultats des élèves →
            </Link>
          </p>
        )}
      </div>

      <section className="mx-auto mt-12 max-w-3xl rounded-3xl border border-brand-100 bg-white p-5 shadow-sm shadow-brand-900/5 sm:p-8" aria-labelledby="titre-classement">
        <h2 id="titre-classement" className="text-xl font-bold sm:text-2xl">
          Classement : les 10 meilleurs temps
        </h2>
        <p className="mt-1 text-sm text-ink-600">Temps total pour ouvrir le coffre. Un seul temps par joueur : son meilleur.</p>
        <div className="mt-5">
          {donnees ? (
            <TableauClassement donnees={donnees} />
          ) : (
            <p className="text-sm text-ink-600">
              {erreur || (!chargement && !disponible) ? "Le classement n'est pas disponible pour le moment." : "Chargement du classement…"}
            </p>
          )}
        </div>
        {!chargement && disponible && !connecte && (
          <p className="mt-4 text-sm text-ink-600">
            Pour inscrire tes temps, <Link to="/connexion" state={{ retour: `/jeux/${jeu.slug}` }} className="font-semibold text-brand-700 hover:underline">connecte-toi avec ton compte MathPratique</Link>.
            Tu choisis un pseudonyme : pas besoin d'utiliser ton vrai nom.
          </p>
        )}
      </section>

      <p className="mx-auto mt-10 max-w-3xl text-center text-sm">
        <Link to={matiere ? `/jeux/${matiere.slug}` : "/jeux"} className="font-semibold text-brand-700 hover:underline">
          ← {matiere?.titre ?? "Tous les jeux"}
        </Link>
      </p>
    </div>
  );
}
