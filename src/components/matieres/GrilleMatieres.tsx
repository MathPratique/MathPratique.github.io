import type { ReactNode } from "react";
import { topics, type Topic } from "../../data/topics";
import AnimatedSection from "../ui/AnimatedSection";

/**
 * La grille des matières, commune aux pages Exercices, Quiz personnalisé et
 * Jeux. Chaque page décide seulement de ce que contient la carte.
 *
 * Un seul filtre : `masquerListe` bloque partout. Une matière sans contenu
 * reste visible, sous forme de carte inerte (voir CarteMatiere).
 */
export default function GrilleMatieres({ carte }: { carte: (topic: Topic) => ReactNode }) {
  const topicsVisibles = topics.filter((t) => !t.masquerListe);
  return (
    <div className="grid gap-6 sm:grid-cols-2">
      {topicsVisibles.map((topic, i) => (
        <AnimatedSection key={topic.id} delay={i * 0.08}>
          {carte(topic)}
        </AnimatedSection>
      ))}
    </div>
  );
}
