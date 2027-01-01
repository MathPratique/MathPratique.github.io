import { lazy, Suspense } from "react";
import { Routes, Route } from "react-router-dom";
import Layout from "./components/layout/Layout";
import Home from "./pages/Home";
import Practice from "./pages/Practice";
import Quiz from "./pages/Quiz";
import CustomQuiz from "./pages/CustomQuiz";
import Boutique from "./pages/Boutique";
import BoutiqueCalculDifferentiel from "./pages/BoutiqueCalculDifferentiel";
import AchatConfirme from "./pages/AchatConfirme";
import Enseignants from "./pages/Enseignants";
import Connexion from "./pages/Connexion";
import MonCompte from "./pages/MonCompte";
import CalculateurNoteFinale from "./pages/CalculateurNoteFinale";
import Jeux from "./pages/Jeux";
import JeuxMatiere from "./pages/JeuxMatiere";
import PageJeu from "./pages/PageJeu";
import PageIleArchimede from "./pages/PageIleArchimede";
import { MATIERES_JEUX } from "./data/jeux";
import { ProgressionProvider } from "./progression/ProgressionContext";
// Pages légales, en BROUILLON depuis le 2026-10-26 : chargées à la demande
// (rarement consultées), ni pré-rendues ni liées au pied de page tant
// qu'elles ne sont pas révisées — voir components/legal/PageBrouillon.tsx.
const PolitiqueRemboursement = lazy(() => import("./pages/PolitiqueRemboursement"));
const ConditionsUtilisation = lazy(() => import("./pages/ConditionsUtilisation"));
const PolitiqueConfidentialite = lazy(() => import("./pages/PolitiqueConfidentialite"));
const chargementPage = (
  <div className="container-page py-16 text-center text-sm text-ink-600">Chargement…</div>
);
// Chargée à la demande : cette page tire KaTeX et les 65 exercices avec
// leurs démarches, soit environ 430 ko. Les inclure dans le bundle principal
// les imposait à chaque visiteur de l'accueil, qui n'en a aucun usage.
const ExercicesCalculDifferentiel = lazy(
  () => import("./pages/ExercicesCalculDifferentiel")
);
const ExercicesProbabilitesStatistique = lazy(
  () => import("./pages/ExercicesProbabilitesStatistique")
);
// Pages réservées (étudiants d'un groupe, administrateur) : chargées à la
// demande, ni pré-rendues ni dans le plan du site, comme /mon-compte.
const Devoirs = lazy(() => import("./pages/Devoirs"));
const EditionDevoirs = lazy(() => import("./pages/EditionDevoirs"));
// Résultats de L'île d'Archimède : compte administrateur seulement.
const ResultatsIleArchimede = lazy(() => import("./pages/ResultatsIleArchimede"));

export default function App() {
  // Un provider PAR COURS, posé sur la route du cours et non à la racine.
  //
  // La progression vit dans `utilisateurs/{uid}/progression/{coursId}` : un
  // provider unique à la racine ferait écrire la progression de prob-stat
  // dans le document du calcul différentiel. Seules les deux pages de cours
  // consomment la progression, donc la porter par route suffit — et le
  // provider reste inerte tant que l'utilisateur n'a pas d'accès valide.
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/practice" element={<Practice />} />
        {/* Adresse propre et indexable, distincte du sélecteur générique. */}
        <Route
          path="/exercices/calcul-differentiel"
          element={
            <ProgressionProvider coursId="calcul-differentiel">
              <Suspense
                fallback={
                  <div className="container-page py-16 text-center text-sm text-ink-600">
                    Chargement des exercices…
                  </div>
                }
              >
                <ExercicesCalculDifferentiel />
              </Suspense>
            </ProgressionProvider>
          }
        />
        <Route
          path="/exercices/probabilites-statistique"
          element={
            <ProgressionProvider coursId="probabilites-statistique">
              <Suspense
                fallback={
                  <div className="container-page py-16 text-center text-sm text-ink-600">
                    Chargement des exercices…
                  </div>
                }
              >
                <ExercicesProbabilitesStatistique />
              </Suspense>
            </ProgressionProvider>
          }
        />
        <Route path="/quiz" element={<Quiz />} />
        <Route path="/custom-quiz" element={<CustomQuiz />} />
        <Route path="/boutique" element={<Boutique />} />
        <Route path="/boutique/calcul-differentiel" element={<BoutiqueCalculDifferentiel />} />
        <Route path="/achat-confirme" element={<AchatConfirme />} />
        <Route path="/enseignants" element={<Enseignants />} />
        <Route path="/connexion" element={<Connexion />} />
        <Route path="/mon-compte" element={<MonCompte />} />
        <Route
          path="/devoirs/:coursId"
          element={<Suspense fallback={chargementPage}><Devoirs /></Suspense>}
        />
        <Route
          path="/devoirs/:coursId/edition"
          element={<Suspense fallback={chargementPage}><EditionDevoirs /></Suspense>}
        />
        {/* Outil gratuit, sans compte ni appel réseau. */}
        <Route path="/outils/note-examen-final" element={<CalculateurNoteFinale />} />
        {/* Jeux gratuits, sans compte ; le classement demande la connexion. */}
        <Route path="/jeux" element={<Jeux />} />
        {/* Une page par matière. Les adresses des jeux n'en dépendent pas. */}
        {MATIERES_JEUX.map((m) => (
          <Route key={m.slug} path={`/jeux/${m.slug}`} element={<JeuxMatiere matiere={m} />} />
        ))}
        {/* L'île a sa propre page (jeu tactile, résultats pour l'enseignant). */}
        <Route path="/jeux/ile-archimede" element={<PageIleArchimede />} />
        <Route
          path="/jeux/ile-archimede/resultats"
          element={<Suspense fallback={chargementPage}><ResultatsIleArchimede /></Suspense>}
        />
        <Route path="/jeux/:slug" element={<PageJeu />} />
        <Route
          path="/politique-de-remboursement"
          element={<Suspense fallback={chargementPage}><PolitiqueRemboursement /></Suspense>}
        />
        <Route
          path="/conditions-d-utilisation"
          element={<Suspense fallback={chargementPage}><ConditionsUtilisation /></Suspense>}
        />
        <Route
          path="/politique-de-confidentialite"
          element={<Suspense fallback={chargementPage}><PolitiqueConfidentialite /></Suspense>}
        />
      </Route>
    </Routes>
  );
}
