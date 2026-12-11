// ===========================================================================
//  Le catalogue des documents téléchargeables.
// ===========================================================================
//
// Ce fichier ne contient QUE des noms, des chemins et des niveaux d'accès.
// Aucun contenu, aucune URL publique : les fichiers vivent dans un seau
// Cloud Storage privé, hors du dépôt GitHub Pages. Un PDF déposé dans
// `public/` serait servi à tout le monde, quelles que soient les règles
// écrites par ailleurs.
//
// Les chemins sont construits à partir de listes plutôt qu'écrits un par un :
// soixante-cinq entrées recopiées à la main finissent toujours par contenir
// une coquille, et une coquille ici se traduit par un fichier introuvable
// pour quelqu'un qui a payé.
//
// ⚠️ CE FICHIER PART AUSSI DANS LES CLOUD FUNCTIONS ────────────────────────
//
// `functions/tsconfig.json` remonte d'un cran pour inclure ce dossier :
// `obtenirLienTelechargement` appelle `trouverDocument()` avec SA PROPRE
// copie compilée du catalogue. Modifier ce fichier et pousser sur `main` met
// donc à jour le site, mais PAS la fonction — les cartes de téléchargement
// s'affichent et chaque demande répond `document-inconnu`.
//
// Toute modification ici exige, depuis la racine du dépôt :
//
//     firebase deploy --only functions
//
// Rien ne le détecte au build. Voir DETTE-TECHNIQUE.md, entrée du 2026-08-24.
//
// ─── Niveaux d'accès ─────────────────────────────────────────────────────
//
// Chaque document déclare la liste EXPLICITE des niveaux qui y ont droit.
// Ce n'est PAS une hiérarchie : « acheteur » n'inclut pas « restreint » par
// défaut, chaque document choisit ses ayants droit. Cette souplesse permet
// par exemple qu'un « restreint » (code de classe) reçoive la version
// ÉTUDIANT des notes, tandis qu'un « acheteur » reçoit la version PROF
// (plus complète). Aucun tri automatique par « qui paye le plus voit le
// plus » — la politique éditoriale décide, document par document.

/**
 * Les trois niveaux d'accès possibles, portés par le champ `niveau` d'un
 * `Acces`. Le défaut runtime (accès sans niveau, ou avec un niveau inconnu)
 * est « restreint » — cf. `niveauDe` dans telechargement.ts. Un accès mal
 * configuré doit donner TROP PEU, jamais trop.
 */
export type NiveauAcces = "restreint" | "acheteur" | "enseignant";

/**
 * Un document téléchargeable du catalogue.
 *
 * Ce type vit ici (et pas dans telechargement.ts) parce que le catalogue en
 * est la seule source. telechargement.ts l'importe pour raisonner sur les
 * autorisations, sans jamais en fabriquer.
 */
export type Document = {
  id: string;
  coursId: string;
  titre: string;
  /** Chemin dans le seau privé. Jamais exposé au navigateur. */
  chemin: string;
  categorie: "notes" | "exercices" | "revision" | "examens";
  /**
   * Liste explicite — pas de hiérarchie implicite. Un document visible à
   * un niveau donné doit y figurer, littéralement.
   */
  niveauxAutorises: NiveauAcces[];
};

/**
 * Un cours du catalogue.
 *
 * `id` sert à trois choses à la fois, et c'est délibéré : c'est la racine du
 * dossier dans le seau privé, la clé du document Firestore
 * `utilisateurs/{uid}/acces/{coursId}`, et la valeur comparée par
 * `deciderTelechargement` pour refuser un document d'un autre cours. Une
 * seule chaîne pour les trois — trois constantes finiraient par diverger, et
 * la divergence porterait sur qui a le droit de télécharger quoi.
 *
 * `prefixeId` préfixe les identifiants de documents du cours. Il existe pour
 * une raison précise : les identifiants doivent être uniques dans TOUT le
 * catalogue, or les schémas d'identifiants se répètent d'un cours à l'autre.
 * `exercices-ch01` conviendrait aussi bien au calcul différentiel qu'aux
 * probabilités — deux documents distincts, un seul identifiant, et le
 * mauvais fichier livré. Le préfixe rend la collision impossible par
 * construction plutôt que de compter sur le test qui la détecterait.
 *
 * Le calcul différentiel porte un préfixe VIDE, et n'en portera jamais : ses
 * identifiants sont déjà servis à des gens qui ont payé, cités dans l'UI et
 * dans les accès Firestore existants. Les renommer casserait leurs
 * téléchargements pour un gain purement esthétique. Tout cours ajouté après
 * lui prend un préfixe.
 */
type Cours = {
  id: string;
  prefixeId: string;
};

const CALCUL_DIFFERENTIEL: Cours = {
  id: "calcul-differentiel",
  prefixeId: "",
};

const PROBABILITES_STATISTIQUE: Cours = {
  id: "probabilites-statistique",
  prefixeId: "ps-",
};

const CALCUL_INTEGRAL: Cours = {
  id: "calcul-integral",
  prefixeId: "ci-",
};

// ─── Constantes de politique de niveau ───────────────────────────────────
//
// Chaque triplet reflète UNE décision éditoriale, nommée par ce qu'elle
// concerne — pas par la valeur de l'énumération. Deux constantes peuvent
// avoir la même valeur littérale (notes-PROF et examens partagent
// ["acheteur", "enseignant"]) : c'est voulu, la valeur commune n'est pas
// une coïncidence à extraire, ce sont deux politiques distinctes qui se
// trouvent aujourd'hui à coïncider et qui peuvent diverger demain.

/** Les notes version ÉTUDIANT : restreint (codes de classe) + enseignant. */
const NIVEAUX_NOTES_ETUDIANT: NiveauAcces[] = ["restreint", "enseignant"];

/** Les notes version PROF : réservées aux acheteurs (et enseignants). */
const NIVEAUX_NOTES_ENSEIGNANT: NiveauAcces[] = ["acheteur", "enseignant"];

/** Exercices et séries de révision : ouverts à tous les niveaux. */
const NIVEAUX_EXERCICES_REVISION: NiveauAcces[] = [
  "restreint",
  "acheteur",
  "enseignant",
];

/** Examens : réservés aux acheteurs (et enseignants). */
const NIVEAUX_EXAMENS: NiveauAcces[] = ["acheteur", "enseignant"];

/**
 * Les trois cahiers qu'un chapitre peut avoir : les énoncés, les indices, le
 * corrigé.
 *
 * Un chapitre déclare EXPLICITEMENT lesquels existent. Il n'y a pas de
 * valeur par défaut « les trois » : un chapitre qui ne déclare rien ne publie
 * aucun cahier. C'est délibéré — le défaut doit être le silence, parce
 * qu'une entrée de catalogue sans fichier dans le seau produit une carte
 * visible dont le bouton échoue, pour quelqu'un qui a payé.
 *
 * Le chapitre 2 de prob-stat en est l'illustration : ses indices ne sont pas
 * écrits (97 exercices sur 160 n'en ont pas), donc il ne déclare que
 * `exercices` et `corrige`. Le jour où ils le seront, on ajoute `indices` à
 * sa liste et l'entrée apparaît — sans toucher à rien d'autre.
 *
 * Depuis le 2026-10-05, AUCUN cours ne déclare `indices` : le calcul
 * différentiel a fusionné les siens dans son corrigé. La valeur reste dans
 * le type parce que le mécanisme sert toujours — c'est la porte d'entrée
 * pour prob-stat.
 */
type Cahier = "exercices" | "indices" | "corrige";

/**
 * Ce qui distingue les trois cahiers dans le nom du fichier, l'identifiant et
 * le titre affiché. Le suffixe d'identifiant des énoncés est vide : leur id
 * garde la forme courte `exercices-chXX`, parce que c'est le fichier
 * « principal » du triplet — comme `intra1` l'est pour son triplet d'examen.
 */
const CAHIERS: Record<Cahier, { fichier: string; suffixeId: string; libelle: string }> = {
  exercices: { fichier: "1-exercices", suffixeId: "", libelle: "Exercices" },
  indices: { fichier: "2-indices", suffixeId: "-indices", libelle: "Indices" },
  corrige: { fichier: "3-corrige", suffixeId: "-corrige", libelle: "Corrigé" },
};

/**
 * L'ordre d'émission, qui est aussi l'ordre d'affichage dans /mon-compte :
 * énoncés → indices → corrigé, la progression pédagogique attendue. Il ne
 * dépend pas de l'ordre dans lequel un chapitre déclare ses cahiers.
 */
const ORDRE_CAHIERS: Cahier[] = ["exercices", "indices", "corrige"];

/**
 * Les cahiers du calcul différentiel : énoncés et corrigé.
 *
 * ⚠️ Le nom dit « COMPLETS » et la liste n'en contient que deux : c'est
 * voulu. « Complet » qualifie le cours, pas le type `Cahier` — ce sont tous
 * les cahiers que le calcul différentiel publie.
 *
 * Le cahier d'indices a été retiré le 2026-10-05. Il ne s'est rien perdu :
 * le corrigé émet l'indice de chaque exercice juste avant sa réponse finale,
 * donc l'étudiant qui bloque le trouve au même endroit qu'avant, sans
 * ouvrir un second document. Le cahier séparé faisait doublon, au prix de
 * 73 pages de PDF et de 7 entrées à tenir à jour.
 *
 * `indices` reste une valeur valide du type : prob-stat pourra la déclarer
 * le jour où ses indices seront écrits.
 */
const CAHIERS_CALCUL: Cahier[] = ["exercices", "corrige"];

type Chapitre = {
  n: string;
  titre: string;
  fichier: string;
  /** Les cahiers publiés pour ce chapitre. Absent ou vide : aucun. */
  cahiers?: Cahier[];
};

const CHAPITRES_CALCUL: Chapitre[] = [
  { n: "1", titre: "Fonctions et domaines", fichier: "ch01-fonctions", cahiers: CAHIERS_CALCUL },
  { n: "2", titre: "Limites", fichier: "ch02-limites", cahiers: CAHIERS_CALCUL },
  { n: "3", titre: "Continuité", fichier: "ch03-continuite", cahiers: CAHIERS_CALCUL },
  { n: "4", titre: "La dérivée : définition", fichier: "ch04-derivee-definition", cahiers: CAHIERS_CALCUL },
  { n: "5", titre: "Règles de dérivation", fichier: "ch05-regles-derivation", cahiers: CAHIERS_CALCUL },
  { n: "6", titre: "Étude de fonction", fichier: "ch06-etude-fonction", cahiers: CAHIERS_CALCUL },
  { n: "7", titre: "Applications", fichier: "ch07-applications-sn", cahiers: CAHIERS_CALCUL },
];

/**
 * Probabilités et statistique. Les `fichier` sont les slugs
 * produits par le `build.sh` du projet de notes — ASCII, minuscules, sans
 * underscore. Ils doivent correspondre au nom réel du PDF dans le seau :
 * un accent ou une majuscule de travers ici, et le fichier est introuvable
 * pour quelqu'un qui y a droit.
 */
const CHAPITRES_PROBSTAT: Chapitre[] = [
  // Les quatre chapitres ont des cahiers produits à ce jour, et seulement
  // deux des trois : seule une partie des exercices a un indice (20 sur 117
  // au chapitre 1, 69 sur 166 au chapitre 2, 18 sur 115 au chapitre 3, aucun
  // sur 97 au chapitre 4), donc le cahier d'indices n'est pas généré.
  {
    n: "1",
    titre: "Statistiques descriptives",
    fichier: "ch01-statistiques-descriptives",
    cahiers: ["exercices", "corrige"],
  },
  {
    n: "2",
    titre: "Probabilités",
    fichier: "ch02-probabilites",
    cahiers: ["exercices", "corrige"],
  },
  {
    n: "3",
    titre: "Inférence statistique",
    fichier: "ch03-inference-statistique",
    cahiers: ["exercices", "corrige"],
  },
  {
    n: "4",
    titre: "Corrélation, régression et test du khi-carré",
    fichier: "ch04-correlation-regression-khi-carre",
    cahiers: ["exercices", "corrige"],
  },
];

const EXAMENS: { id: string; titre: string }[] = [
  { id: "intra1", titre: "Examen intra 1" },
  { id: "intra2", titre: "Examen intra 2" },
  { id: "intra3", titre: "Examen intra 3" },
  { id: "intra4", titre: "Examen intra 4" },
  { id: "finalA", titre: "Examen final A" },
  { id: "finalB", titre: "Examen final B" },
];

/**
 * Fabrique une entrée du catalogue. `cours` en premier paramètre parce que
 * c'est lui qui décide à la fois du préfixe d'identifiant et de la racine du
 * chemin — les deux endroits où une confusion entre cours se paie.
 */
function doc(
  cours: Cours,
  id: string,
  titre: string,
  chemin: string,
  categorie: Document["categorie"],
  niveauxAutorises: NiveauAcces[],
): Document {
  return {
    id: `${cours.prefixeId}${id}`,
    coursId: cours.id,
    titre,
    chemin: `${cours.id}/${chemin}`,
    categorie,
    niveauxAutorises,
  };
}

/**
 * Les cahiers d'exercices d'un chapitre — ceux qu'il déclare, dans l'ordre
 * canonique et pas dans l'ordre de déclaration.
 *
 * Un chapitre sans `cahiers` n'en produit aucun : un cahier n'apparaît au
 * catalogue qu'une fois son PDF dans le seau.
 */
function cahiersDeChapitre(cours: Cours, c: Chapitre): Document[] {
  const num = c.fichier.slice(0, 4); // « ch01 »
  return ORDRE_CAHIERS.filter((k) => (c.cahiers ?? []).includes(k)).map((k) => {
    const { fichier, suffixeId, libelle } = CAHIERS[k];
    return doc(
      cours,
      `exercices-${num}${suffixeId}`,
      `${libelle} — chapitre ${c.n} : ${c.titre}`,
      `exercices/${num}-${fichier}.pdf`,
      "exercices",
      NIVEAUX_EXERCICES_REVISION,
    );
  });
}

/**
 * Les deux versions d'un chapitre de notes. Identique pour tous les cours :
 * même paire de fichiers, même politique de niveaux, seul le slug change.
 */
function notesDeChapitre(cours: Cours, c: Chapitre): Document[] {
  return [
    doc(
      cours,
      `notes-${c.fichier}-etudiant`,
      `Chapitre ${c.n} — ${c.titre} (étudiant)`,
      `notes/${c.fichier}-ETUDIANT.pdf`,
      "notes",
      NIVEAUX_NOTES_ETUDIANT,
    ),
    doc(
      cours,
      `notes-${c.fichier}-prof`,
      `Chapitre ${c.n} — ${c.titre} (enseignant)`,
      `notes/${c.fichier}-PROF.pdf`,
      "notes",
      NIVEAUX_NOTES_ENSEIGNANT,
    ),
  ];
}

export const DOCUMENTS: Document[] = [
  // ═══ Calcul différentiel ═══════════════════════════════════════════════

  // --- Notes de cours, deux versions par chapitre plus les recueils ---------
  doc(
    CALCUL_DIFFERENTIEL,
    "notes-complet-etudiant",
    "Notes complètes — version étudiant",
    "notes/calcul-differentiel-ETUDIANT.pdf",
    "notes",
    NIVEAUX_NOTES_ETUDIANT,
  ),
  doc(
    CALCUL_DIFFERENTIEL,
    "notes-complet-prof",
    "Notes complètes — version enseignant",
    "notes/calcul-differentiel-PROF.pdf",
    "notes",
    NIVEAUX_NOTES_ENSEIGNANT,
  ),
  ...CHAPITRES_CALCUL.flatMap((c) => notesDeChapitre(CALCUL_DIFFERENTIEL, c)),

  // --- Recueils d'exercices : énoncés, corrigé ------------------------------
  //
  // Deux fichiers par chapitre. Le cahier d'indices a été retiré le
  // 2026-10-05 : le corrigé porte déjà l'indice de chaque exercice, juste
  // avant sa réponse finale. L'étudiant qui bloque le trouve donc sans
  // ouvrir la solution intégrale — ce que le cahier séparé servait à
  // garantir — mais dans un document de moins.
  //
  // Les PDF gardent leurs noms `1-exercices` et `3-corrige`, sans le « 2 »
  // intermédiaire. Renuméroter aurait cassé les chemins du seau et les
  // identifiants du catalogue pour un gain nul.
  //
  // L'ID de l'énoncé garde la forme courte `exercices-chXX`, sans suffixe :
  // c'est le fichier « principal » de la paire, comme `intra1` l'est pour le
  // triplet énoncé / corrigé / grille des examens plus bas.
  ...CHAPITRES_CALCUL.flatMap((c) => cahiersDeChapitre(CALCUL_DIFFERENTIEL, c)),

  // --- Série de révision cumulative -----------------------------------------
  //
  // Première des deux séries publiées (l'autre, le méli-mélo du chapitre 5,
  // suit). Les cinq méli-mélos A–E ont été retirés du catalogue
  // le 2026-09-24 : leurs PDF restent dans le seau, mais plus rien ne les
  // déclare, donc `obtenirLienTelechargement` répond `document-inconnu` même
  // à qui devinerait l'URL. Leur machinerie (banque/meli-melo.json,
  // generer-melimelo.js, verifier-melimelo.py) reste en place dans le projet
  // jumeau : les séries continuent d'être générées et vérifiées, simplement
  // plus publiées. Les remettre en ligne ne demanderait qu'un bloc comme
  // celui-ci.
  //
  // Elle diffère des méli-mélos par sa source : ceux-ci tiraient leurs
  // exercices dans les banques de chapitre, tandis que celle-ci a ses
  // cinquante exercices en propre (`banque/revision-cumulative.json`). Ils
  // n'apparaissent dans aucun cahier de chapitre, et le recueil ne montre ni
  // le type, ni le niveau, ni le chapitre d'origine : l'étudiant doit
  // reconnaître la situation lui-même.
  doc(
    CALCUL_DIFFERENTIEL,
    "revision-cumulative",
    "Série de révision cumulative — chapitres 1 à 3",
    "revision/revision-cumulative.pdf",
    "revision",
    NIVEAUX_EXERCICES_REVISION,
  ),
  doc(
    CALCUL_DIFFERENTIEL,
    "revision-cumulative-solutions",
    "Série de révision cumulative — solutions",
    "revision/revision-cumulative-solutions.pdf",
    "revision",
    NIVEAUX_EXERCICES_REVISION,
  ),

  // --- Série méli-mélo du chapitre 5 ----------------------------------------
  //
  // Cinquante exercices de dérivation qui combinent chacun au moins deux
  // règles du chapitre 5. Comme la série cumulative, ils ont leur propre
  // banque (`banque/melange-ch05.json`), que la synchronisation n'envoie pas
  // au site : ces deux PDF en sont le seul accès. Rien à voir avec les
  // méli-mélos A–E retirés plus haut, malgré le nom.
  doc(
    CALCUL_DIFFERENTIEL,
    "revision-melange-ch05",
    "Série méli-mélo — chapitre 5 : Règles de dérivation",
    "revision/melange-ch05.pdf",
    "revision",
    NIVEAUX_EXERCICES_REVISION,
  ),
  doc(
    CALCUL_DIFFERENTIEL,
    "revision-melange-ch05-solutions",
    "Série méli-mélo — chapitre 5 : solutions",
    "revision/melange-ch05-solutions.pdf",
    "revision",
    NIVEAUX_EXERCICES_REVISION,
  ),

  // --- Série de révision pour l'examen 3 -------------------------------------
  //
  // Cinquante-cinq exercices écrits pour la série (projet jumeau,
  // `revision-examen3/questions/`), absents des banques de chapitre :
  // dérivées, analyse de fonctions et optimisation. Deux documents, comme les
  // autres séries de ce cours : le recueil des énoncés, puis les solutions
  // (tableau des réponses finales, puis solutions détaillées), produits par
  // `scripts/generer-revision-examen3.js`.
  //
  // Accès « restreint » SEULEMENT, par décision de l'enseignant (2026-11-24) :
  // contrairement aux deux séries précédentes (NIVEAUX_EXERCICES_REVISION),
  // ni les acheteurs ni les enseignants ne la voient. La liste est écrite en
  // clair plutôt que tirée d'une constante : aucun autre document ne la
  // partage.
  doc(
    CALCUL_DIFFERENTIEL,
    "revision-examen3",
    "Série de révision pour l'examen 3",
    "revision/revision-examen3.pdf",
    "revision",
    ["restreint"],
  ),
  doc(
    CALCUL_DIFFERENTIEL,
    "revision-examen3-solutions",
    "Série de révision pour l'examen 3 — solutions",
    "revision/revision-examen3-solutions.pdf",
    "revision",
    ["restreint"],
  ),

  // --- Exercices de préparation à l'examen final ----------------------------
  //
  // Trente exercices écrits pour la série (projet jumeau,
  // `preparation-final/questions/`), absents des notes, des banques et des
  // autres séries, sur sept types mélangés : graphique à compléter, dérivée,
  // dérivée évaluée, taux de variation en contexte, tendance à long terme,
  // taux liés, étude de courbe. Deux documents : les énoncés en version
  // complète (un exercice par page, avec espaces de réponse, tableaux vierges
  // et grilles ; la version compacte n'est pas publiée), puis le corrigé
  // (réponses finales seulement). Téléversés le 2026-12-10 par
  // `scripts/televerser-preparation-final-cd.mjs`.
  //
  // Accès aux trois niveaux, par décision de l'enseignant (2026-12-10). La
  // liste est écrite en clair, comme pour la série de l'examen 3 : c'est une
  // décision propre à cette série, même si elle coïncide aujourd'hui avec
  // NIVEAUX_EXERCICES_REVISION.
  doc(
    CALCUL_DIFFERENTIEL,
    "revision-examen-final",
    "Exercices de préparation à l'examen final",
    "revision/preparation-examen-final.pdf",
    "revision",
    ["restreint", "acheteur", "enseignant"],
  ),
  doc(
    CALCUL_DIFFERENTIEL,
    "revision-examen-final-corrige",
    "Exercices de préparation à l'examen final — corrigé (réponses finales)",
    "revision/preparation-examen-final-corrige.pdf",
    "revision",
    ["restreint", "acheteur", "enseignant"],
  ),

  // --- Examens : énoncé, corrigé, grille ------------------------------------
  ...EXAMENS.flatMap((e) => [
    doc(
      CALCUL_DIFFERENTIEL,
      e.id,
      e.titre,
      `examens/${e.id}.pdf`,
      "examens",
      NIVEAUX_EXAMENS,
    ),
    doc(
      CALCUL_DIFFERENTIEL,
      `${e.id}-corrige`,
      `${e.titre} — corrigé détaillé`,
      `examens/${e.id}-corrige.pdf`,
      "examens",
      NIVEAUX_EXAMENS,
    ),
    doc(
      CALCUL_DIFFERENTIEL,
      `${e.id}-grille`,
      `${e.titre} — grille de correction`,
      `examens/${e.id}-grille.pdf`,
      "examens",
      NIVEAUX_EXAMENS,
    ),
  ]),

  // ═══ Probabilités et statistique ═══════════════════════════════════════
  //
  // Quatre chapitres, deux versions chacun : huit documents, tous en
  // catégorie « notes ».
  //
  // Deux absences, toutes deux voulues à ce stade :
  //
  //   - Pas de recueil complet. Le calcul différentiel en a un parce qu'il
  //     a un `main.tex` qui assemble ses chapitres ; les notes de probabilités sont
  //     quatre documents autonomes, sans document maître. Le recueil
  //     viendra quand ce main existera.
  //   - Pas d'examens : rien n'est encore écrit.
  //
  // La catégorie « révision » a deux séries, déclarées plus bas : le méli-mélo
  // du chapitre 3, puis la série de préparation à l'examen final (depuis le
  // 2026-11-26). Les examens s'ajouteront ici sans rien changer à ce
  // qui précède : un document absent du catalogue est simplement un document
  // que personne ne peut demander.
  ...CHAPITRES_PROBSTAT.flatMap((c) => notesDeChapitre(PROBABILITES_STATISTIQUE, c)),

  // --- Cahiers d'exercices : chapitres 2 et 3 -------------------------------
  //
  // Deux cahiers sur trois : les énoncés et le corrigé. Le cahier d'indices
  // n'existe pas : une partie des exercices n'en a pas (voir
  // CHAPITRES_PROBSTAT), et le générateur le saute plutôt que de produire
  // des entrées vides.
  //
  // Les chapitres 1 et 4 ne déclarent aucun cahier : ils ne sont pas
  // générés. Le catalogue ne connaît que ce qui est réellement dans le seau.
  ...CHAPITRES_PROBSTAT.flatMap((c) => cahiersDeChapitre(PROBABILITES_STATISTIQUE, c)),

  // --- Série méli-mélo du chapitre 3 ----------------------------------------
  //
  // Soixante-dix questions qui n'existent que dans cette série : la règle de
  // series/melimelo-*.json les exclut des cahiers, du catalogue public et du
  // blob servi par obtenirExercices. Ces deux PDF en sont donc le seul accès.
  // Le recueil ne montre ni le type, ni la notion, ni la section : l'étudiant
  // doit reconnaître l'outil lui-même.
  doc(
    PROBABILITES_STATISTIQUE,
    "revision-melimelo-ch03",
    "Série méli-mélo — chapitre 3 : Inférence statistique",
    "revision/melimelo-ch03.pdf",
    "revision",
    NIVEAUX_EXERCICES_REVISION,
  ),
  doc(
    PROBABILITES_STATISTIQUE,
    "revision-melimelo-ch03-solutions",
    "Série méli-mélo — chapitre 3 : solutions",
    "revision/melimelo-ch03-solutions.pdf",
    "revision",
    NIVEAUX_EXERCICES_REVISION,
  ),

  // --- Série de préparation à l'examen final -------------------------------
  //
  // Quarante exercices écrits pour la série (series/revision-examen-final.json
  // du projet de la banque), absents des banques de chapitre : probabilités,
  // intervalle de confiance et taille d'échantillon, tests sur une moyenne,
  // khi-carré, corrélation et régression. Deux documents, comme le méli-mélo :
  // les énoncés (table du khi-carré en annexe), puis les solutions. Accès aux
  // trois niveaux, par décision de l'enseignant (2026-11-26).
  doc(
    PROBABILITES_STATISTIQUE,
    "revision-examen-final",
    "Série de préparation à l'examen final",
    "revision/revision-examen-final.pdf",
    "revision",
    NIVEAUX_EXERCICES_REVISION,
  ),
  doc(
    PROBABILITES_STATISTIQUE,
    "revision-examen-final-solutions",
    "Série de préparation à l'examen final — solutions",
    "revision/revision-examen-final-solutions.pdf",
    "revision",
    NIVEAUX_EXERCICES_REVISION,
  ),

  // ═══ Calcul intégral ════════════════════════════════════════════════════
  //
  // Les NEUF chapitres, complets : les notes dans leurs deux versions et un
  // document d'exercices par chapitre, puis la série méli-mélo 1 (chapitres 3
  // à 5) et les exercices de préparation pour l'examen final, en fin de bloc. Le catalogue est un INVENTAIRE, mais
  // l'inverse n'est pas vrai : un fichier peut vivre dans le seau sans être
  // déclaré ici, et il devient alors invisible et intéléchargeable. Les
  // examens n'existent pas encore pour ce cours, donc ils n'ont pas d'entrée
  // — leur politique d'accès, elle, existe déjà (NIVEAUX_EXAMENS) : les
  // publier plus tard ne demandera aucune modification de la logique d'accès.
  //
  // Les noms de fichiers dans le seau reprennent ceux de `build/` du projet
  // notes-calcul-integral, sans renommage : la comparaison des MD5 entre le
  // seau et le disque se fait ainsi fichier pour fichier. D'où le PROF en
  // majuscules dans le chemin des notes enseignant, alors que l'identifiant
  // dit « enseignant » comme partout ailleurs dans le catalogue.
  //
  // Plus aucune mention « exercices à venir » : les neuf chapitres ont leurs
  // exercices. Chacune a été retirée dans le commit même qui publiait les
  // exercices du chapitre concerné, jamais avant — un titre qui annonce comme
  // manquant un document déjà offert est aussi trompeur que l'inverse. Les
  // chapitres 4 et 5, publiés le 2026-10-05, n'en ont jamais porté, et les
  // chapitres 6 à 9, publiés le 2026-10-13, non plus : leurs notes et leurs
  // exercices sont partis dans le même lot.
  //
  // Les titres des chapitres 6 et 9 nomment un mathématicien — la règle de
  // L'Hospital, la série de Maclaurin. C'est du vocabulaire mathématique
  // consacré, et le catalogue nomme chaque document comme le document se
  // nomme lui-même : son titre ici est celui de son \chapter{} LaTeX. Aucun
  // titre ne porte de sigle de cours, de nom d'établissement, ni le nom de
  // quiconque participe au site.
  //
  // Un seul document d'exercices par chapitre : le recueil complet, qui
  // contient les énoncés, les réponses finales et les solutions détaillées,
  // ouvert aux trois niveaux comme les cahiers des autres cours.
  //
  // La version « énoncés seuls » n'est déclarée pour aucun chapitre. Pour les
  // chapitres 1 à 3, les PDF restent dans le seau aux chemins
  // `exercices/chNN-enonces-seul.pdf` (déclaration retirée le 2026-09-15) :
  // ils servent à distribuer un devoir hors du site. Non déclarés, ils sont
  // invisibles dans /mon-compte et refusés au téléchargement —
  // `trouverDocument` ne les connaît pas. Pour les chapitres 4 à 9, ces PDF
  // existent dans `build/` mais n'ont jamais été téléversés : rien à retirer.
  // Les déclarer un jour demanderait une entrée ici, et un téléversement pour
  // les chapitres 4 à 9.
  doc(
    CALCUL_INTEGRAL,
    "notes-ch01-integrale-indefinie-etudiant",
    "Chapitre 1 — Intégrale indéfinie et primitives (étudiant)",
    "notes/ch01-integrale-indefinie-ETUDIANT.pdf",
    "notes",
    NIVEAUX_NOTES_ETUDIANT,
  ),
  doc(
    CALCUL_INTEGRAL,
    "notes-ch01-integrale-indefinie-enseignant",
    "Chapitre 1 — Intégrale indéfinie et primitives (enseignant)",
    "notes/ch01-integrale-indefinie-PROF.pdf",
    "notes",
    NIVEAUX_NOTES_ENSEIGNANT,
  ),
  doc(
    CALCUL_INTEGRAL,
    "notes-ch02-integrale-definie-etudiant",
    "Chapitre 2 — Intégrale définie et théorème fondamental (étudiant)",
    "notes/ch02-integrale-definie-ETUDIANT.pdf",
    "notes",
    NIVEAUX_NOTES_ETUDIANT,
  ),
  doc(
    CALCUL_INTEGRAL,
    "notes-ch02-integrale-definie-enseignant",
    "Chapitre 2 — Intégrale définie et théorème fondamental (enseignant)",
    "notes/ch02-integrale-definie-PROF.pdf",
    "notes",
    NIVEAUX_NOTES_ENSEIGNANT,
  ),
  doc(
    CALCUL_INTEGRAL,
    "notes-ch03-techniques-integration-etudiant",
    "Chapitre 3 — Techniques d'intégration (étudiant)",
    "notes/ch03-techniques-integration-ETUDIANT.pdf",
    "notes",
    NIVEAUX_NOTES_ETUDIANT,
  ),
  doc(
    CALCUL_INTEGRAL,
    "notes-ch03-techniques-integration-enseignant",
    "Chapitre 3 — Techniques d'intégration (enseignant)",
    "notes/ch03-techniques-integration-PROF.pdf",
    "notes",
    NIVEAUX_NOTES_ENSEIGNANT,
  ),
  doc(
    CALCUL_INTEGRAL,
    "exercices-ch01-complet",
    "Exercices, réponses et solutions — chapitre 1 : Intégrale indéfinie et primitives",
    "exercices/ch01-complet.pdf",
    "exercices",
    NIVEAUX_EXERCICES_REVISION,
  ),
  doc(
    CALCUL_INTEGRAL,
    "exercices-ch02-complet",
    "Exercices, réponses et solutions — chapitre 2 : Intégrale définie et théorème fondamental",
    "exercices/ch02-complet.pdf",
    "exercices",
    NIVEAUX_EXERCICES_REVISION,
  ),
  doc(
    CALCUL_INTEGRAL,
    "exercices-ch03-complet",
    "Exercices, réponses et solutions — chapitre 3 : Techniques d'intégration",
    "exercices/ch03-complet.pdf",
    "exercices",
    NIVEAUX_EXERCICES_REVISION,
  ),
  doc(
    CALCUL_INTEGRAL,
    "notes-ch04-applications-integrale-definie-etudiant",
    "Chapitre 4 — Applications de l'intégrale définie (étudiant)",
    "notes/ch04-applications-integrale-definie-ETUDIANT.pdf",
    "notes",
    NIVEAUX_NOTES_ETUDIANT,
  ),
  doc(
    CALCUL_INTEGRAL,
    "notes-ch04-applications-integrale-definie-enseignant",
    "Chapitre 4 — Applications de l'intégrale définie (enseignant)",
    "notes/ch04-applications-integrale-definie-PROF.pdf",
    "notes",
    NIVEAUX_NOTES_ENSEIGNANT,
  ),
  doc(
    CALCUL_INTEGRAL,
    "exercices-ch04-complet",
    "Exercices, réponses et solutions — chapitre 4 : Applications de l'intégrale définie",
    "exercices/ch04-complet.pdf",
    "exercices",
    NIVEAUX_EXERCICES_REVISION,
  ),
  doc(
    CALCUL_INTEGRAL,
    "notes-ch05-equations-differentielles-etudiant",
    "Chapitre 5 — Équations différentielles et modélisation (étudiant)",
    "notes/ch05-equations-differentielles-ETUDIANT.pdf",
    "notes",
    NIVEAUX_NOTES_ETUDIANT,
  ),
  doc(
    CALCUL_INTEGRAL,
    "notes-ch05-equations-differentielles-enseignant",
    "Chapitre 5 — Équations différentielles et modélisation (enseignant)",
    "notes/ch05-equations-differentielles-PROF.pdf",
    "notes",
    NIVEAUX_NOTES_ENSEIGNANT,
  ),
  doc(
    CALCUL_INTEGRAL,
    "exercices-ch05-complet",
    "Exercices, réponses et solutions — chapitre 5 : Équations différentielles et modélisation",
    "exercices/ch05-complet.pdf",
    "exercices",
    NIVEAUX_EXERCICES_REVISION,
  ),
  doc(
    CALCUL_INTEGRAL,
    "notes-ch06-formes-indeterminees-etudiant",
    "Chapitre 6 — Formes indéterminées et règle de L'Hospital (étudiant)",
    "notes/ch06-formes-indeterminees-ETUDIANT.pdf",
    "notes",
    NIVEAUX_NOTES_ETUDIANT,
  ),
  doc(
    CALCUL_INTEGRAL,
    "notes-ch06-formes-indeterminees-enseignant",
    "Chapitre 6 — Formes indéterminées et règle de L'Hospital (enseignant)",
    "notes/ch06-formes-indeterminees-PROF.pdf",
    "notes",
    NIVEAUX_NOTES_ENSEIGNANT,
  ),
  doc(
    CALCUL_INTEGRAL,
    "exercices-ch06-complet",
    "Exercices, réponses et solutions — chapitre 6 : Formes indéterminées et règle de L'Hospital",
    "exercices/ch06-complet.pdf",
    "exercices",
    NIVEAUX_EXERCICES_REVISION,
  ),
  doc(
    CALCUL_INTEGRAL,
    "notes-ch07-integrales-impropres-etudiant",
    "Chapitre 7 — Intégrales impropres (étudiant)",
    "notes/ch07-integrales-impropres-ETUDIANT.pdf",
    "notes",
    NIVEAUX_NOTES_ETUDIANT,
  ),
  doc(
    CALCUL_INTEGRAL,
    "notes-ch07-integrales-impropres-enseignant",
    "Chapitre 7 — Intégrales impropres (enseignant)",
    "notes/ch07-integrales-impropres-PROF.pdf",
    "notes",
    NIVEAUX_NOTES_ENSEIGNANT,
  ),
  doc(
    CALCUL_INTEGRAL,
    "exercices-ch07-complet",
    "Exercices, réponses et solutions — chapitre 7 : Intégrales impropres",
    "exercices/ch07-complet.pdf",
    "exercices",
    NIVEAUX_EXERCICES_REVISION,
  ),
  doc(
    CALCUL_INTEGRAL,
    "notes-ch08-series-numeriques-etudiant",
    "Chapitre 8 — Séries numériques (étudiant)",
    "notes/ch08-series-numeriques-ETUDIANT.pdf",
    "notes",
    NIVEAUX_NOTES_ETUDIANT,
  ),
  doc(
    CALCUL_INTEGRAL,
    "notes-ch08-series-numeriques-enseignant",
    "Chapitre 8 — Séries numériques (enseignant)",
    "notes/ch08-series-numeriques-PROF.pdf",
    "notes",
    NIVEAUX_NOTES_ENSEIGNANT,
  ),
  doc(
    CALCUL_INTEGRAL,
    "exercices-ch08-complet",
    "Exercices, réponses et solutions — chapitre 8 : Séries numériques",
    "exercices/ch08-complet.pdf",
    "exercices",
    NIVEAUX_EXERCICES_REVISION,
  ),
  doc(
    CALCUL_INTEGRAL,
    "notes-ch09-series-puissances-etudiant",
    "Chapitre 9 — Séries de puissances et série de Maclaurin (étudiant)",
    "notes/ch09-series-puissances-ETUDIANT.pdf",
    "notes",
    NIVEAUX_NOTES_ETUDIANT,
  ),
  doc(
    CALCUL_INTEGRAL,
    "notes-ch09-series-puissances-enseignant",
    "Chapitre 9 — Séries de puissances et série de Maclaurin (enseignant)",
    "notes/ch09-series-puissances-PROF.pdf",
    "notes",
    NIVEAUX_NOTES_ENSEIGNANT,
  ),
  doc(
    CALCUL_INTEGRAL,
    "exercices-ch09-complet",
    "Exercices, réponses et solutions — chapitre 9 : Séries de puissances et série de Maclaurin",
    "exercices/ch09-complet.pdf",
    "exercices",
    NIVEAUX_EXERCICES_REVISION,
  ),

  // --- Série méli-mélo 1 : chapitres 3 à 5 ----------------------------------
  //
  // Quarante exercices écrits pour la série, absents des banques de chapitre
  // (identifiants mm01-NNN dans le projet de notes), sur cinq types de
  // questions mélangés : substitution trigonométrique, aire, volume de
  // révolution, identification d'un solide parmi six dessins, équation
  // différentielle à poser en mots. Ouverte aux trois niveaux, comme les
  // séries méli-mélo des deux autres cours.
  //
  // Un seul document, comme pour les chapitres de ce cours : le recueil
  // complet (énoncés, réponses finales, solutions détaillées), là où les deux
  // autres cours publient le recueil et ses solutions séparément. La version
  // « énoncés seuls » existe dans `build/` mais n'est ni déclarée ni
  // téléversée. Le nom de fichier est celui de `build/`, sans renommage.
  doc(
    CALCUL_INTEGRAL,
    "revision-melimelo-1",
    "Série méli-mélo 1 — chapitres 3 à 5 : Techniques, aires, volumes et modélisation",
    "revision/mm01-complet.pdf",
    "revision",
    NIVEAUX_EXERCICES_REVISION,
  ),

  // --- Exercices de préparation pour l'examen final -------------------------
  //
  // Trente-trois exercices écrits pour la série (identifiants fp01-NNN),
  // absents des notes, des banques et du méli-mélo, sur sept types mélangés :
  // intervalle de convergence, aire par les deux découpages, intégrale
  // impropre appliquée, poser l'intégrale d'une région, équation
  // différentielle appliquée, développement de Maclaurin, intégration par
  // parties. Deux documents, comme la série de préparation de probabilités :
  // les énoncés suivis des réponses finales, puis les solutions détaillées,
  // sous les mêmes numéros. Ouverte aux trois niveaux, comme le méli-mélo 1
  // (2026-11-29). Les noms de fichiers sont ceux de `build/`, sans renommage.
  doc(
    CALCUL_INTEGRAL,
    "revision-examen-final",
    "Exercices de préparation pour l'examen final",
    "revision/fp01-enonces-reponses.pdf",
    "revision",
    NIVEAUX_EXERCICES_REVISION,
  ),
  doc(
    CALCUL_INTEGRAL,
    "revision-examen-final-solutions",
    "Exercices de préparation pour l'examen final — solutions détaillées",
    "revision/fp01-solutions-detaillees.pdf",
    "revision",
    NIVEAUX_EXERCICES_REVISION,
  ),
];

/** Recherche par identifiant. Renvoie null plutôt que undefined : la règle
 *  d'autorisation attend explicitement « pas de document ». */
export function trouverDocument(id: string): Document | null {
  return DOCUMENTS.find((d) => d.id === id) ?? null;
}

/**
 * Vrai si ce document est visible pour ce niveau d'accès. Pas de hiérarchie :
 * on regarde uniquement la liste explicite `niveauxAutorises` du document.
 */
export function documentVisible(doc: Document, niveau: NiveauAcces): boolean {
  return doc.niveauxAutorises.includes(niveau);
}

/** Le catalogue filtré pour un niveau donné. */
export function documentsVisibles(niveau: NiveauAcces): Document[] {
  return DOCUMENTS.filter((d) => documentVisible(d, niveau));
}

export const LIBELLES_CATEGORIES: Record<Document["categorie"], string> = {
  notes: "Notes de cours",
  exercices: "Exercices et solutions",
  revision: "Séries de révision",
  examens: "Examens et corrigés",
};
