// =====================================================================================================================
// config.js — L'ENDROIT À MODIFIER pour changer un thème, une règle ou un réglage du jeu « L'île d'Archimède ».
//
// - Changer la notion d'une épreuve : mettre dans `notion` l'identifiant d'une notion de questions.js (NOTIONS).
//   Pour une nouvelle notion (fractions partielles, intégrales impropres…), ajouter d'abord ses modèles dans
//   questions.js, puis la nommer ici.
// - Changer une règle (pénalité, temps limite, nombre de grilles…) : modifier `regles` de l'épreuve.
// - `niveaux` donne le niveau de difficulté (1 à 3) de chaque question, dans l'ordre où elles sont posées.
// - Une épreuve dont `disponible` est false est fermée par un panneau « Bientôt » sur la place centrale.
// Ce fichier ne contient que des données : aucun calcul, aucune dépendance.
// =====================================================================================================================

export const JEU = {
  titre: "L'île d'Archimède",
  cours: 'Calcul intégral',
  versionSauvegarde: 1,
  cleSauvegarde: 'ile-archimede:partie',
  cleReglages: 'ile-archimede:reglages',
  // Ordre de grandeur de la partie : affiché à l'écran titre
  dureeAnnoncee: 'environ une heure, en plusieurs fois si tu veux',
};

// Directions sur l'île : en degrés, 0 = nord (vers le phare), sens des aiguilles d'une montre.
export const EPREUVES = [
  {
    id: 'foret', numero: 1, nom: 'Le labyrinthe de la forêt', notion: 'primitives', disponible: true,
    direction: 60, couleur: '#3e7b3a',
    resume: 'Trouve la sortie du labyrinthe. Chaque grille s’ouvre avec une bonne réponse.',
    regles: {
      taille: 13,            // cellules par côté
      cellule: 4,            // mètres
      grilles: 6,            // grilles sur le vrai chemin
      penalite: 20,          // secondes ajoutées au chronomètre de l'épreuve par mauvaise réponse
      boucles: 0.07,         // part des murs internes ouverts après coup (sans jamais contourner une grille)
      niveaux: [1, 1, 2, 2, 3, 3],
    },
  },
  {
    id: 'plage', numero: 2, nom: 'La course de la plage', notion: 'sommations', disponible: true,
    direction: 120, couleur: '#e3b85c',
    resume: 'Franchis tous les points de contrôle avant la fin du temps.',
    regles: {
      pointsControle: 6,
      tempsLimite: 360,      // secondes (6 minutes)
      penalite: 15,          // secondes retirées au temps restant par mauvaise réponse
      longueur: 340,         // mètres de piste
      niveaux: [1, 1, 2, 2, 3, 3],
    },
  },
  {
    id: 'marecage', numero: 3, nom: 'Le pont des marécages', notion: 'definie', disponible: true,
    direction: 180, couleur: '#6f8f5a',
    resume: 'Traverse le pont : marche sur la planche qui porte la bonne réponse.',
    regles: { rangees: 8, niveaux: [1, 1, 1, 2, 2, 2, 3, 3] },
  },
  {
    id: 'mine', numero: 4, nom: 'La mine abandonnée', notion: 'substitution', disponible: true,
    direction: 240, couleur: '#8a6a4a',
    resume: 'Guide le chariot : à chaque aiguillage, prends la bonne voie.',
    regles: { aiguillages: 6, niveaux: [1, 1, 2, 2, 3, 3] },
  },
  {
    id: 'phare', numero: 5, nom: 'Le phare', notion: 'parties', disponible: true,
    direction: 0, couleur: '#d9534f',
    resume: 'Monte l’escalier et rallume le phare : 5 bonnes réponses de suite au sommet.',
    regles: {
      paliers: 5,                       // une grille par palier
      serieSommet: 5,                   // bonnes réponses de suite pour rallumer la lampe
      niveaux: [1, 1, 2, 2, 2],         // une question par palier
      niveauxSommet: [2, 2, 2, 3, 3],   // selon la longueur de la série en cours (une erreur la ramène à zéro)
    },
  },
  {
    id: 'ruines', numero: 6, nom: 'Les ruines de la montagne', notion: 'aire', disponible: true,
    direction: 300, couleur: '#9b8bb4',
    resume: 'Trouve les 5 parchemins cachés et réponds à leurs questions.',
    regles: { parchemins: 5, niveaux: [1, 2, 2, 3, 3] },
  },
];

// Nom de chaque notion tel qu'il s'affiche (panneaux, carnet, bilan)
export const NOMS_NOTIONS = {
  primitives: 'Primitives immédiates',
  sommations: 'Sommations',
  definie: 'Intégrale définie',
  substitution: 'Changement de variable',
  parties: 'Intégration par parties',
  aire: 'Aire entre deux courbes',
};

// Joueur et monde
export const JOUEUR = {
  vitesse: 4.2,            // m/s en marchant
  vitesseRapide: 7.2,      // m/s en courant (Maj, ou bouton Courir)
  hauteurYeux: 1.62,
  rayon: 0.35,
  sensibilite: 0.0022,     // radians par pixel de souris
};
