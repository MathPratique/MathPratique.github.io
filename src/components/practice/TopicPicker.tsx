import { badgeMatiere } from "../../data/topics";
import { exercises } from "../../data/exercises";
import CarteMatiere from "../matieres/CarteMatiere";
import GrilleMatieres from "../matieres/GrilleMatieres";

type TopicPickerProps = {
  onTopicSelect: (topicId: string) => void;
  /**
   * Ignorer les vitrines dédiées et toujours appeler `onTopicSelect`.
   *
   * Le quiz personnalisé se sert de ce sélecteur pour choisir une matière,
   * pas pour naviguer : l'envoyer vers la vitrine du calcul différentiel
   * l'empêcherait de composer son quiz.
   */
  resterSurPlace?: boolean;
};

export default function TopicPicker({ onTopicSelect, resterSurPlace = false }: TopicPickerProps) {
  // Les cartes `enPreparation` restent visibles (dans /practice ET dans le
  // quiz), rendues inertes par CarteMatiere — l'utilisateur les voit comme
  // une promesse, sans pouvoir cliquer. La garde qui empêche de générer un
  // quiz vide sur ces cours vit ailleurs (CustomQuiz.tsx pour l'URL
  // directe, customGenerators.ts pour la génération).
  return (
    <GrilleMatieres
      carte={(topic) => {
        // Le compte gratuit vient soit d'un champ posé sur le topic, soit
        // du décompte dans `exercises` (matières procédurales). Le badge
        // est ensuite dérivé par `badgeMatiere` — la forme dépend des
        // données, aucune condition en dur sur un `id`.
        const gratuits =
          topic.nbExercicesPublies
          ?? exercises.filter((e) => e.topicId === topic.id).length;
        const destination = resterSurPlace ? undefined : topic.pageDediee;
        return (
          <CarteMatiere
            topic={topic}
            badge={badgeMatiere(topic, gratuits)}
            aVenir={topic.enPreparation ?? false}
            action="Commencer"
            etiquette={
              destination
                ? `Voir les exercices de ${topic.name}`
                : `Choisir la matière ${topic.name}`
            }
            destination={destination}
            onSelect={() => onTopicSelect(topic.id)}
          />
        );
      }}
    />
  );
}
