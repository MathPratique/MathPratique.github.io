// Les jeux du site, affichés sur /jeux. Ajouter un jeu = ajouter une entrée
// ici, déposer ses fichiers dans public/jeux/<slug>/, et ajouter sa page au
// pré-rendu (scripts/prerendre.mjs, mêmes titre et description).
//
// Chaque jeu est une page HTML autonome, affichée dans un iframe de même
// origine par src/pages/PageJeu.tsx : le jeu garde ses propres styles et ses
// commandes au clavier sans rien déranger dans le site. S'il a un classement,
// c'est la page du site qui lit et écrit Firestore pour lui (src/jeux/).

export type Jeu = {
  /** Adresse de la page : /jeux/<slug>. Aussi la clé de son classement. */
  slug: string;
  titre: string;
  /** Une phrase, pour la carte de /jeux. */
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
  /** Où il se joue, sur la carte de /jeux. Par défaut : « À l'ordinateur · clavier et souris ». */
  appareils?: string;
};

export const JEUX: Jeu[] = [
  {
    slug: "jardin-des-derivees",
    titre: "Le jardin des dérivées",
    resume:
      "Un labyrinthe de haies en 3D, sans carte. Des grilles barrent le chemin : trouve la bonne dérivée pour les ouvrir, et la clé cachée de chaque jardin.",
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
    titre: "L'île d'Archimède",
    resume:
      "Une île en 3D et un coffre fermé par un code à six chiffres. Six épreuves au bout des sentiers : chaque chiffre se gagne avec des questions de calcul intégral.",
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
