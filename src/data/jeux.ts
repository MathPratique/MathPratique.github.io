// Les jeux du site, classés par matière : /jeux montre une carte par matière,
// /jeux/<slug de la matière> la liste de ses jeux. Ajouter un jeu = ajouter
// une entrée ici, avec sa matière, déposer ses fichiers dans
// public/jeux/<slug>/, et ajouter sa page au pré-rendu (scripts/prerendre.mjs,
// mêmes titre et description). Le premier jeu d'une matière active sa carte
// tout seul ; il faut alors ajouter aussi la page de la matière au pré-rendu.
// `npm test` signale tout oubli.
//
// Chaque jeu est une page HTML autonome, affichée dans un iframe de même
// origine par src/pages/PageJeu.tsx : le jeu garde ses propres styles et ses
// commandes au clavier sans rien déranger dans le site. S'il a un classement,
// c'est la page du site qui lit et écrit Firestore pour lui (src/jeux/).

/** Une matière, vue de la section Jeux. */
export type MatiereJeux = {
  /** `id` de la matière dans src/data/topics.ts (nom, description, icône, couleurs). */
  topicId: string;
  /** Adresse de la page : /jeux/<slug>. Jamais le slug d'un jeu. */
  slug: string;
  /** Titre de la page, et du lien de retour au bas de chaque jeu. */
  titre: string;
  /** Description de la page, pour les moteurs de recherche. */
  descriptionPage: string;
};

// Les quatre matières y sont, même sans jeu : leur carte dit alors « À venir ».
export const MATIERES_JEUX: MatiereJeux[] = [
  {
    topicId: "differential-calculus",
    slug: "calcul-differentiel",
    titre: "Jeux de calcul différentiel",
    descriptionPage:
      "Des jeux pour pratiquer le calcul différentiel autrement : chaque bonne réponse te fait avancer. Gratuits, sans compte.",
  },
  {
    topicId: "integral-calculus",
    slug: "calcul-integral",
    titre: "Jeux de calcul intégral",
    descriptionPage:
      "Des jeux pour pratiquer le calcul intégral autrement : chaque bonne réponse te fait avancer. Gratuits, sans compte.",
  },
  {
    topicId: "linear-algebra",
    slug: "algebre-lineaire",
    titre: "Jeux d'algèbre linéaire et géométrie vectorielle",
    descriptionPage:
      "Des jeux pour pratiquer l'algèbre linéaire et la géométrie vectorielle autrement : chaque bonne réponse te fait avancer. Gratuits, sans compte.",
  },
  {
    topicId: "probability",
    slug: "probabilites-statistique",
    titre: "Jeux de probabilités et statistique",
    descriptionPage:
      "Des jeux pour pratiquer les probabilités et la statistique autrement : chaque bonne réponse te fait avancer. Gratuits, sans compte.",
  },
];

export type Jeu = {
  /** Adresse de la page : /jeux/<slug>. Aussi la clé de son classement. */
  slug: string;
  /** `topicId` de sa matière dans MATIERES_JEUX. */
  matiere: string;
  titre: string;
  /** Une phrase, pour la carte du jeu. */
  resume: string;
  /** Les notions pratiquées, en quelques mots. */
  notions: string;
  /** Titre et description de la page, pour les moteurs de recherche. */
  titrePage: string;
  descriptionPage: string;
  /** La page HTML du jeu, dans public/. */
  fichier: string;
  /** Image de la carte (capture du jeu), dans public/. */
  image: string;
  /** Texte de remplacement de l'image. */
  imageAlt: string;
  /** Le jeu a-t-il un classement Firestore ? */
  classement: boolean;
  /** Où il se joue, sur la carte du jeu. Par défaut : « À l'ordinateur · clavier et souris ». */
  appareils?: string;
};

export const JEUX: Jeu[] = [
  {
    slug: "jardin-des-derivees",
    matiere: "differential-calculus",
    titre: "Le jardin des dérivées",
    resume:
      "Un labyrinthe de haies en 3D, sans carte. Des grilles barrent le chemin\u00a0: trouve la bonne dérivée pour les ouvrir, et la clé cachée de chaque jardin.",
    notions: "Règles de la puissance, du produit et du quotient, dérivée en chaîne",
    titrePage: "Le jardin des dérivées — un jeu de dérivées en 3D | MathPratique",
    descriptionPage:
      "Un labyrinthe en 3D où chaque grille s'ouvre avec la bonne dérivée : règle de la puissance, du produit, du quotient et dérivée en chaîne. Gratuit, sans compte, à jouer à l'ordinateur.",
    fichier: "/jeux/jardin-des-derivees/jeu.html",
    image: "/jeux/jardin-des-derivees/apercu.webp",
    imageAlt: "Une allée de haies de cèdres fermée par une grille de fer forgé, sous un ciel bleu.",
    classement: true,
  },
  // A sa propre page (src/pages/PageIleArchimede.tsx), et non PageJeu : elle
  // se joue aussi au doigt, et chaque partie terminée transmet un résultat à
  // l'enseignant (src/jeux/ile-archimede/).
  {
    slug: "ile-archimede",
    matiere: "integral-calculus",
    titre: "L'île d'Archimède",
    resume:
      "Une île en 3D et un coffre fermé par un code à six chiffres. Six épreuves au bout des sentiers\u00a0: chaque chiffre se gagne avec des questions de calcul intégral.",
    notions:
      "Primitives, sommations, intégrale définie, changement de variable, intégration par parties, aire entre deux courbes",
    titrePage: "L'île d'Archimède — un jeu de calcul intégral en 3D | MathPratique",
    descriptionPage:
      "Une île en 3D, six épreuves et un coffre à ouvrir : primitives, sommations, intégrale définie, changement de variable, intégration par parties et aire entre deux courbes. Gratuit, à l'ordinateur, sur tablette ou sur téléphone.",
    fichier: "/jeux/ile-archimede/jeu.html",
    image: "/jeux/ile-archimede/apercu.webp",
    imageAlt:
      "Une place pavée au centre d'une île : un coffre, des panneaux vers les épreuves, des ruines sur une colline et un phare rayé rouge et blanc.",
    classement: true,
    appareils: "Ordinateur, tablette ou téléphone",
  },
];

export function trouverJeu(slug: string | undefined): Jeu | undefined {
  return JEUX.find((j) => j.slug === slug);
}

export function jeuxDeMatiere(topicId: string): Jeu[] {
  return JEUX.filter((j) => j.matiere === topicId);
}

export function matiereJeux(topicId: string): MatiereJeux | undefined {
  return MATIERES_JEUX.find((m) => m.topicId === topicId);
}
