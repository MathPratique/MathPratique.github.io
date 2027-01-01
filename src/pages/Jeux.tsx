import { useEffect } from "react";
import CarteMatiere from "../components/matieres/CarteMatiere";
import GrilleMatieres from "../components/matieres/GrilleMatieres";
import AnimatedSection from "../components/ui/AnimatedSection";
import { libelleJeux } from "../data/compteurs";
import { jeuxDeMatiere, matiereJeux } from "../data/jeux";

// Les jeux, par matière : même mise en page et mêmes cartes que la page
// Exercices. La pastille et le lien dépendent du nombre de jeux de la matière
// dans src/data/jeux.ts : ajouter un jeu ne demande aucune modification ici.

// Recopiés dans scripts/prerendre.mjs (les effets ne s'exécutent pas au
// pré-rendu) ; un test vérifie qu'ils restent identiques.
const TITRE = "Jeux de maths — MathPratique";
const DESCRIPTION =
  "Des jeux pour pratiquer les maths autrement, comme un labyrinthe en 3D où chaque grille s'ouvre avec la bonne dérivée. Gratuits, sans compte.";

export default function Jeux() {
  useEffect(() => {
    document.title = TITRE;
    document.querySelector('meta[name="description"]')?.setAttribute("content", DESCRIPTION);
  }, []);

  return (
    <div className="container-page py-12 sm:py-16">
      <AnimatedSection className="max-w-2xl">
        <h1 className="text-balance text-4xl font-bold sm:text-5xl">Jeux</h1>
        <p className="mt-4 text-balance text-lg text-ink-600">
          Choisis une matière, puis joue&nbsp;: chaque bonne réponse te fait
          avancer. C'est gratuit, sans compte.
        </p>
      </AnimatedSection>

      <AnimatedSection delay={0.1} className="mt-10">
        <GrilleMatieres
          carte={(topic) => {
            const nb = jeuxDeMatiere(topic.id).length;
            const badge = libelleJeux(nb);
            const matiere = matiereJeux(topic.id);
            return (
              <CarteMatiere
                topic={topic}
                badge={badge}
                aVenir={nb === 0 || !matiere}
                action="Jouer"
                etiquette={`Jouer : ${topic.name}, ${badge}`}
                destination={matiere && `/jeux/${matiere.slug}`}
              />
            );
          }}
        />
      </AnimatedSection>
    </div>
  );
}
