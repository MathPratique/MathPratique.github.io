// Résultats des élèves à L'île d'Archimède — page réservée au compte
// administrateur du site (même uid que estAdministrateurSite() dans
// firestore.rules). Les comptes « enseignant » n'y ont pas accès : les règles
// Firestore refusent la lecture à tout autre compte, cette page ne fait que
// l'annoncer poliment.
//
// Chargée à la demande, ni pré-rendue ni dans le plan du site, `noindex`.

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../firebase/useAuth";
import { chargerFirebase, MESSAGE_NON_CONFIGURE } from "../firebase/config";
import { UID_ADMINISTRATEUR } from "../devoirs/regles";
import { usePagePrivee } from "../devoirs/usePagePrivee";
import {
  EPREUVES_ILE,
  SEUIL_MAITRISE,
  bilanNotions,
  dateHeure,
  formaterDuree,
  mention,
  partieFiable,
  pourcentage,
  totalBonnes,
  totalReponses,
  trierResultats,
  versCsv,
  type LigneResultat,
  type Tri,
} from "../jeux/ile-archimede/regles";
import { abonnerResultats } from "../jeux/ile-archimede/resultats";

const TITRE = "Résultats — L'île d'Archimède";
const ADRESSE = "/jeux/ile-archimede/resultats";

function Message({ children }: { children?: ReactNode }) {
  return (
    <div className="container-page py-16 sm:py-20">
      <div className="mx-auto max-w-md text-center">
        <h1 className="text-balance text-3xl font-bold sm:text-4xl">Résultats des élèves</h1>
        {children && <div className="mt-4 text-base text-ink-600">{children}</div>}
      </div>
    </div>
  );
}

type Lecture = { etat: "chargement" | "pret" | "erreur"; lignes: LigneResultat[] };

/** Écoute la collection des résultats tant que `actif` (compte administrateur). */
function useResultats(actif: boolean): Lecture {
  const [lecture, setLecture] = useState<Lecture>({ etat: "chargement", lignes: [] });
  useEffect(() => {
    if (!actif) return;
    let fin: (() => void) | null = null;
    let annule = false;
    chargerFirebase().then(async (services) => {
      if (!services || annule) return;
      const desabonner = await abonnerResultats(
        services.db,
        (lignes) => setLecture({ etat: "pret", lignes }),
        (e) => {
          console.warn("[résultats] lecture refusée", e);
          setLecture((l) => ({ ...l, etat: "erreur" }));
        },
      );
      if (annule) desabonner();
      else fin = desabonner;
    });
    return () => {
      annule = true;
      fin?.();
    };
  }, [actif]);
  return lecture;
}

function telechargerCsv(lignes: LigneResultat[]) {
  const d = new Date(), deux = (n: number) => String(n).padStart(2, "0");
  const nom = `resultats-ile-archimede-${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}.csv`;
  const url = URL.createObjectURL(new Blob([versCsv(lignes)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nom;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const BOUTONS_TRI: { tri: Tri; texte: string }[] = [
  { tri: "recent", texte: "Plus récents" },
  { tri: "temps", texte: "Meilleurs temps" },
  { tri: "nom", texte: "Nom" },
];

export default function ResultatsIleArchimede() {
  usePagePrivee(TITRE);
  const { utilisateur, chargement, disponible } = useAuth();
  const estAdmin = utilisateur !== null && utilisateur.uid === UID_ADMINISTRATEUR;
  const { etat, lignes } = useResultats(estAdmin);
  const [tri, setTri] = useState<Tri>("recent");
  const ordonnees = useMemo(() => trierResultats(lignes, tri), [lignes, tri]);
  const bilan = useMemo(() => bilanNotions(lignes), [lignes]);

  if (!disponible) return <Message>{MESSAGE_NON_CONFIGURE}</Message>;
  if (chargement) return <Message>Un instant…</Message>;
  if (!utilisateur) return <Navigate to="/connexion" state={{ retour: ADRESSE }} replace />;
  if (!estAdmin) return <Message>Cette page est réservée à l'administrateur du site.</Message>;

  return (
    <div className="container-page py-12 sm:py-16">
      <div className="mx-auto max-w-6xl">
        <p className="text-sm">
          <Link to="/jeux/ile-archimede" className="font-semibold text-brand-700 hover:underline">
            ← L'île d'Archimède
          </Link>
        </p>
        <h1 className="mt-3 text-balance text-3xl font-bold sm:text-4xl">Résultats des élèves</h1>
        <p className="mt-2 text-sm text-ink-600">
          Une ligne par partie terminée, transmise par un élève connecté. Visible seulement par le compte
          administrateur du site. Les parties en mode vérification ou d'une sauvegarde modifiée sont atténuées et ne
          comptent pas dans le bilan.
        </p>

        <section className="mt-8 rounded-3xl border border-brand-100 bg-white p-5 shadow-sm shadow-brand-900/5 sm:p-8" aria-labelledby="titre-notions">
          <h2 id="titre-notions" className="text-xl font-bold">Notions les moins maîtrisées</h2>
          <p className="mt-1 text-sm text-ink-600">
            {bilan.eleves
              ? `Dernière partie de ${bilan.eleves} élève${bilan.eleves > 1 ? "s" : ""}, de la notion la moins réussie à la plus réussie.`
              : "Aucune partie à analyser pour l'instant."}
          </p>
          {bilan.eleves > 0 && (
            <ul className="mt-5 space-y-3">
              {bilan.notions.map((x) => {
                const p = pourcentage(x.bonnes, x.total);
                return (
                  <li key={x.id}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                      <span className="font-semibold">{x.nom}</span>
                      <span className="tabular-nums text-ink-600">
                        {p === null
                          ? "—"
                          : `${p} % · ${x.bonnes}/${x.total} · ${x.faibles} élève${x.faibles > 1 ? "s" : ""} sous ${SEUIL_MAITRISE * 100} %`}
                      </span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-brand-50">
                      <div
                        className={p !== null && p < SEUIL_MAITRISE * 100 ? "h-full bg-amber-500" : "h-full bg-brand-600"}
                        style={{ width: `${p ?? 0}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="mt-8 rounded-3xl border border-brand-100 bg-white p-5 shadow-sm shadow-brand-900/5 sm:p-8" aria-labelledby="titre-parties">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="titre-parties" className="text-xl font-bold">
              Parties terminées{" "}
              <span className="text-base font-normal text-ink-600">
                ({lignes.length === 1 ? "1 résultat" : `${lignes.length} résultats`})
              </span>
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-ink-600">Trier :</span>
              {BOUTONS_TRI.map((b) => (
                <button
                  key={b.tri}
                  type="button"
                  aria-pressed={tri === b.tri}
                  onClick={() => setTri(b.tri)}
                  className={`cursor-pointer rounded-full border px-3 py-1 text-sm font-semibold transition-colors ${
                    tri === b.tri ? "border-brand-600 bg-brand-600 text-white" : "border-brand-200 text-brand-700 hover:bg-brand-50"
                  }`}
                >
                  {b.texte}
                </button>
              ))}
              <button
                type="button"
                onClick={() => telechargerCsv(ordonnees)}
                disabled={!lignes.length}
                className="cursor-pointer rounded-full bg-brand-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:cursor-default disabled:opacity-50"
              >
                Exporter en CSV
              </button>
            </div>
          </div>

          {etat === "erreur" && (
            <p className="mt-4 text-sm text-red-700">Les résultats ne peuvent pas être lus pour l'instant. Rouvre la page dans un moment.</p>
          )}

          <div className="mt-5 overflow-x-auto">
            <table className="w-full border-collapse text-sm tabular-nums">
              <thead>
                <tr className="text-left text-xs font-semibold uppercase tracking-wider text-ink-600">
                  <th className="px-2 py-2">Élève</th>
                  <th className="px-2 py-2 text-right">Temps</th>
                  {EPREUVES_ILE.map((e) => (
                    <th key={e.id} className="px-2 py-2 text-right" title={e.nom}>{e.court}</th>
                  ))}
                  <th className="px-2 py-2 text-right">Réussite</th>
                  <th className="px-2 py-2">Date</th>
                  <th className="px-2 py-2">Mention</th>
                </tr>
              </thead>
              <tbody>
                {ordonnees.length === 0 ? (
                  <tr>
                    <td colSpan={EPREUVES_ILE.length + 5} className="border-t border-brand-100 px-2 py-3 italic text-ink-600">
                      {etat === "chargement"
                        ? "Chargement des résultats…"
                        : "Aucun résultat pour l'instant. Le résultat d'un élève apparaît ici dès qu'il ouvre le coffre."}
                    </td>
                  </tr>
                ) : (
                  ordonnees.map((l) => {
                    const b = totalBonnes(l), t = totalReponses(l), p = pourcentage(b, t);
                    return (
                      <tr key={l.id} className={partieFiable(l) ? undefined : "text-ink-600 opacity-60"}>
                        <td className="border-t border-brand-100 px-2 py-2 font-semibold [overflow-wrap:anywhere]">{l.nom}</td>
                        <td className="border-t border-brand-100 px-2 py-2 text-right">{formaterDuree(l.temps)}</td>
                        {l.epreuves.map((s, k) => (
                          <td key={k} className="border-t border-brand-100 px-2 py-2 text-right">{formaterDuree(s)}</td>
                        ))}
                        <td className="whitespace-nowrap border-t border-brand-100 px-2 py-2 text-right">
                          {p === null ? "—" : `${p} % (${b}/${t})`}
                        </td>
                        <td className="whitespace-nowrap border-t border-brand-100 px-2 py-2">{dateHeure(l.date)}</td>
                        <td className="border-t border-brand-100 px-2 py-2">{mention(l)}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
