import test from "node:test";
import assert from "node:assert/strict";
import { deciderTelechargement, VALIDITE_LIEN_MINUTES } from "../.tmp-test/acces/telechargement.js";
import { DOCUMENTS, trouverDocument, documentsVisibles } from "../.tmp-test/acces/documents.js";
import { creerAcces } from "../.tmp-test/acces/regles.js";

const DEBUT = new Date("2026-09-01T12:00:00Z").getTime();
// Base d'accès pour les tests — « acheteur » par défaut, ce qui autorise
// tous les documents utilisés dans les cas de base (exercices, révision).
// Les tests qui doivent isoler un autre niveau passent une surcharge.
const acces = (surcharge = {}) => ({
  ...creerAcces({
    coursId: "calcul-differentiel",
    source: "achat",
    niveau: "acheteur",
    debut: DEBUT,
  }),
  ...surcharge,
});
const doc = trouverDocument("exercices-ch04");

// ---------------------------------------------------------------------------
//  Le catalogue
// ---------------------------------------------------------------------------

test("le catalogue couvre les 106 documents", () => {
  // Calcul différentiel — 56 :
  //   16 notes (7 chapitres × 2 versions + 2 recueils complets)
  //   14 exercices (7 chapitres × 2 : énoncés + corrigé. Les 7 cahiers
  //      d'indices ont été retirés le 2026-10-05 : le corrigé porte déjà
  //      l'indice de chaque exercice, juste avant sa réponse finale)
  //    8 révision (la série cumulative et ses solutions, puis le méli-mélo
  //      du chapitre 5 et ses solutions, depuis le 2026-10-22, puis la série
  //      de révision pour l'examen 3 et ses solutions, depuis le 2026-11-24,
  //      en accès « restreint » seulement, puis les exercices de préparation
  //      à l'examen final et leur corrigé (réponses finales), depuis le
  //      2026-12-10 : 30 exercices écrits pour eux, aux trois niveaux
  //      d'accès — chacune a ses exercices en propre au lieu de les tirer
  //      dans les banques de chapitre. Les cinq méli-mélos A–E ont été
  //      retirés du catalogue le 2026-09-24 ; leurs PDF restent dans le
  //      seau, plus déclarés)
  //   18 examens (6 × énoncé, corrigé, grille)
  // Probabilités et statistique — 20 :
  //    8 notes (4 chapitres × 2 versions ; pas de recueil complet)
  //    8 exercices (les 4 chapitres : énoncés + corrigé chacun, sans
  //      indices ; ceux du chapitre 1 depuis le 2026-11-03, du chapitre 4
  //      depuis le 2026-11-09)
  //    4 révision (la série méli-mélo du chapitre 3 et ses solutions — ses 70
  //      questions n'existent que là : ni cahier, ni catalogue, ni blob —,
  //      puis la série de préparation à l'examen final et ses solutions,
  //      depuis le 2026-11-26 : 40 exercices écrits pour elle, hors de la
  //      banque, aux trois niveaux d'accès)
  // Calcul intégral — 30, le cours complet depuis le 2026-10-13 :
  //   18 notes (les 9 chapitres × 2 versions ; pas de recueil complet)
  //    9 exercices (les 9 chapitres, recueil complet seulement : les PDF
  //      « énoncés seuls » des chapitres 1 à 3 restent dans le seau mais ne
  //      sont plus déclarés ; ceux des chapitres 4 à 9 n'ont jamais été
  //      téléversés)
  //    3 révision (la série méli-mélo 1, chapitres 3 à 5 : un recueil
  //      complet unique, énoncés, réponses et solutions, comme les chapitres
  //      de ce cours — ses 40 exercices n'existent que là ; puis les
  //      exercices de préparation pour l'examen final, depuis le
  //      2026-11-29 : énoncés et réponses, puis solutions détaillées, 33
  //      exercices écrits pour elle, aux trois niveaux d'accès)
  //      Pas d'examens : ils n'existent pas encore pour ce cours.
  assert.equal(DOCUMENTS.length, 106);
  const parCategorie = DOCUMENTS.reduce((acc, d) => {
    acc[d.categorie] = (acc[d.categorie] ?? 0) + 1;
    return acc;
  }, {});
  assert.deepEqual(parCategorie, { notes: 42, exercices: 31, revision: 15, examens: 18 });

  const parCours = DOCUMENTS.reduce((acc, d) => {
    acc[d.coursId] = (acc[d.coursId] ?? 0) + 1;
    return acc;
  }, {});
  assert.deepEqual(parCours, {
    "calcul-differentiel": 56,
    "probabilites-statistique": 20,
    "calcul-integral": 30,
  });
});

test("les exercices de préparation à l'examen final de calcul différentiel sont visibles aux trois niveaux", () => {
  // Décision de l'enseignant (2026-12-10) : restreint, acheteur ET enseignant,
  // contrairement à la série de l'examen 3 du même cours (restreint
  // seulement). Un compte sans accès au cours reste refusé par la garde du
  // serveur.
  const ids = ["revision-examen-final", "revision-examen-final-corrige"];
  for (const id of ids) {
    const d = trouverDocument(id);
    assert.ok(d, `${id} absent du catalogue`);
    assert.equal(d.coursId, "calcul-differentiel");
    assert.equal(d.categorie, "revision");
    assert.deepEqual(d.niveauxAutorises, ["restreint", "acheteur", "enseignant"]);
  }
  assert.equal(trouverDocument(ids[0]).chemin, "calcul-differentiel/revision/preparation-examen-final.pdf");
  assert.equal(trouverDocument(ids[1]).chemin, "calcul-differentiel/revision/preparation-examen-final-corrige.pdf");
  for (const niveau of ["restreint", "acheteur", "enseignant"]) {
    const visibles = new Set(documentsVisibles(niveau).map((d) => d.id));
    for (const id of ids) assert.ok(visibles.has(id), `${id} invisible au niveau « ${niveau} »`);
  }
});

test("les exercices de préparation à l'examen final de calcul intégral sont visibles aux trois niveaux", () => {
  // Comme le méli-mélo 1 du même cours (2026-11-29) : restreint, acheteur ET
  // enseignant. Un compte sans accès au cours reste refusé par la garde du
  // serveur.
  const ids = ["ci-revision-examen-final", "ci-revision-examen-final-solutions"];
  for (const id of ids) {
    const d = trouverDocument(id);
    assert.ok(d, `${id} absent du catalogue`);
    assert.equal(d.coursId, "calcul-integral");
    assert.equal(d.categorie, "revision");
  }
  assert.equal(trouverDocument(ids[0]).chemin, "calcul-integral/revision/fp01-enonces-reponses.pdf");
  assert.equal(trouverDocument(ids[1]).chemin, "calcul-integral/revision/fp01-solutions-detaillees.pdf");
  for (const niveau of ["restreint", "acheteur", "enseignant"]) {
    const visibles = new Set(documentsVisibles(niveau).map((d) => d.id));
    for (const id of ids) assert.ok(visibles.has(id), `${id} invisible au niveau « ${niveau} »`);
  }
});

test("la série de préparation à l'examen final de prob-stat est visible aux trois niveaux", () => {
  // Décision de l'enseignant (2026-11-26) : restreint, acheteur ET enseignant.
  // Un compte sans accès au cours reste refusé par la garde du serveur.
  const ids = ["ps-revision-examen-final", "ps-revision-examen-final-solutions"];
  for (const id of ids) {
    const d = trouverDocument(id);
    assert.ok(d, `${id} absent du catalogue`);
    assert.equal(d.coursId, "probabilites-statistique");
    assert.equal(d.categorie, "revision");
  }
  assert.equal(trouverDocument(ids[0]).chemin, "probabilites-statistique/revision/revision-examen-final.pdf");
  assert.equal(trouverDocument(ids[1]).chemin, "probabilites-statistique/revision/revision-examen-final-solutions.pdf");
  for (const niveau of ["restreint", "acheteur", "enseignant"]) {
    const visibles = new Set(documentsVisibles(niveau).map((d) => d.id));
    for (const id of ids) assert.ok(visibles.has(id), `${id} invisible au niveau « ${niveau} »`);
  }
});

test("aucune entrée ne pointe vers un cahier d'indices inexistant", () => {
  // Aucun cahier d'indices de prob-stat n'est produit : 97 des 117 exercices
  // du chapitre 1, 97 des 166 du chapitre 2, 97 des 115 du chapitre 3 et les
  // 97 du chapitre 4 n'ont pas d'indice. Déclarer
  // l'entrée quand même donnerait une carte visible dont le bouton échoue —
  // pour quelqu'un qui a payé.
  //
  // Ce test verrouille la règle générale : le catalogue ne connaît que les
  // cahiers réellement produits. Il tombera le jour où les indices seront
  // écrits ET déclarés, ce qui est le bon moment pour le mettre à jour.
  const indicesProbStat = DOCUMENTS.filter(
    (d) => d.coursId === "probabilites-statistique" && d.chemin.includes("-2-indices"),
  );
  assert.deepEqual(indicesProbStat, []);

  // Et seuls les cahiers réellement produits sont déclarés : énoncés et
  // corrigé, pour chacun des quatre chapitres.
  const cahiersProbStat = DOCUMENTS.filter(
    (d) => d.coursId === "probabilites-statistique" && d.categorie === "exercices",
  ).map((d) => d.chemin);
  assert.deepEqual(cahiersProbStat, [
    "probabilites-statistique/exercices/ch01-1-exercices.pdf",
    "probabilites-statistique/exercices/ch01-3-corrige.pdf",
    "probabilites-statistique/exercices/ch02-1-exercices.pdf",
    "probabilites-statistique/exercices/ch02-3-corrige.pdf",
    "probabilites-statistique/exercices/ch03-1-exercices.pdf",
    "probabilites-statistique/exercices/ch03-3-corrige.pdf",
    "probabilites-statistique/exercices/ch04-1-exercices.pdf",
    "probabilites-statistique/exercices/ch04-3-corrige.pdf",
  ]);
});

test("le calcul différentiel publie deux cahiers par chapitre", () => {
  // Garde-fou de non-régression : chacun des 7 chapitres publie ses énoncés
  // et son corrigé, et RIEN d'autre.
  //
  // Ce test en remplace un qui exigeait les trois cahiers, dont les indices.
  // Ceux-ci ont été retirés le 2026-10-05 : le corrigé porte déjà l'indice de
  // chaque exercice, juste avant sa réponse finale, donc le cahier séparé
  // faisait doublon.
  //
  // Les PDF gardent les noms `1-exercices` et `3-corrige` : le « 2 » manquant
  // est volontaire, renuméroter aurait cassé les chemins du seau.
  const cd = DOCUMENTS.filter(
    (d) => d.coursId === "calcul-differentiel" && d.categorie === "exercices",
  );
  assert.equal(cd.length, 14);
  for (const n of ["ch01", "ch02", "ch03", "ch04", "ch05", "ch06", "ch07"]) {
    for (const suffixe of ["1-exercices", "3-corrige"]) {
      assert.ok(
        cd.some((d) => d.chemin === `calcul-differentiel/exercices/${n}-${suffixe}.pdf`),
        `manque ${n}-${suffixe}`,
      );
    }
  }

  // Et surtout : plus aucune entrée d'indices, pour aucun chapitre. Sans
  // cette assertion, le test passerait encore si les 7 entrées revenaient.
  assert.deepEqual(
    cd.filter((d) => d.chemin.includes("2-indices")),
    [],
  );
});

test("chaque document déclare au moins un niveau autorisé", () => {
  for (const d of DOCUMENTS) {
    assert.ok(
      Array.isArray(d.niveauxAutorises) && d.niveauxAutorises.length > 0,
      `${d.id} n'a pas de niveauxAutorises`,
    );
    for (const n of d.niveauxAutorises) {
      assert.ok(
        ["restreint", "acheteur", "enseignant"].includes(n),
        `${d.id} : niveau inconnu ${n}`,
      );
    }
  }
});

test("aucun identifiant en double", () => {
  const ids = DOCUMENTS.map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("aucun chemin en double, et aucun ne sort du dossier de SON cours", () => {
  const chemins = DOCUMENTS.map((d) => d.chemin);
  assert.equal(new Set(chemins).size, chemins.length);
  for (const d of DOCUMENTS) {
    // Le dossier attendu est celui du cours du document, pas un cours codé
    // en dur : un document de prob-stat rangé sous calcul-differentiel/
    // serait servi à la mauvaise cohorte.
    assert.ok(d.chemin.startsWith(`${d.coursId}/`), `${d.id} : ${d.chemin}`);
    assert.ok(!d.chemin.includes(".."), `traversée de répertoire : ${d.chemin}`);
    assert.ok(d.chemin.endsWith(".pdf"), d.chemin);
  }
});

test("tout chemin tient dans un jeu de caractères sûr pour Cloud Storage", () => {
  // Un accent dans un nom de fichier se traduit par un téléchargement qui
  // échoue pour quelqu'un qui a payé : le nom du PDF sur le disque, le
  // chemin dans le seau et l'URL signée doivent être la même chaîne, et
  // l'encodage d'un « é » ne survit pas au trajet. Les notes de prob-stat
  // s'appelaient Chapitre_1_ÉTUDIANT.pdf avant d'entrer au catalogue.
  //
  // Les majuscules restent admises : le suffixe -ETUDIANT / -PROF, mais
  // aussi finalA.pdf et finalB.pdf, qui sont au catalogue depuis le début.
  // Ce qui est proscrit, c'est le non-ASCII, l'espace et l'underscore.
  for (const d of DOCUMENTS) {
    assert.ok(
      /^[A-Za-z0-9/.-]+$/.test(d.chemin),
      `${d.id} : caractère interdit dans « ${d.chemin} »`,
    );
  }
});

test("un identifiant inconnu ne renvoie rien", () => {
  assert.equal(trouverDocument("nexiste-pas"), null);
  assert.equal(trouverDocument(""), null);
});

// ---------------------------------------------------------------------------
//  L'autorisation
// ---------------------------------------------------------------------------

test("un accès actif ouvre le document", () => {
  const d = deciderTelechargement(doc, acces(), DEBUT + 1000);
  assert.equal(d.autorise, true);
  assert.equal(d.chemin, "calcul-differentiel/exercices/ch04-1-exercices.pdf");
});

test("sans accès, rien", () => {
  const d = deciderTelechargement(doc, null, DEBUT);
  assert.equal(d.autorise, false);
  assert.equal(d.raison, "aucun-acces");
});

test("un accès expiré ne télécharge plus", () => {
  const a = acces();
  const d = deciderTelechargement(doc, a, a.dateFin + 1);
  assert.equal(d.autorise, false);
  assert.equal(d.raison, "acces-expire");
});

test("la dernière seconde d'accès fonctionne encore", () => {
  const a = acces();
  assert.equal(deciderTelechargement(doc, a, a.dateFin - 1).autorise, true);
  assert.equal(deciderTelechargement(doc, a, a.dateFin).autorise, false);
});

test("un accès à un autre cours ne donne rien", () => {
  const d = deciderTelechargement(doc, acces({ coursId: "calcul-integral" }), DEBUT);
  assert.equal(d.autorise, false);
  assert.equal(d.raison, "mauvais-cours");
});

test("un document inconnu est refusé AVANT toute question d'accès", () => {
  // Sinon, la réponse révélerait quels identifiants existent.
  const d = deciderTelechargement(null, null, DEBUT);
  assert.equal(d.raison, "document-inconnu");
  const e = deciderTelechargement(null, acces(), DEBUT);
  assert.equal(e.raison, "document-inconnu");
});

test("un code de classe donne les mêmes droits qu'un achat", () => {
  const d = deciderTelechargement(doc, acces({ source: "code-classe" }), DEBUT + 1000);
  assert.equal(d.autorise, true);
});

// ---------------------------------------------------------------------------
//  Niveaux d'accès — la garde applique la liste explicite niveauxAutorises
// ---------------------------------------------------------------------------

test("un document réservé aux acheteurs est refusé à un accès restreint", () => {
  // Un examen : niveauxAutorises = ["acheteur", "enseignant"], pas de « restreint ».
  const examen = trouverDocument("intra1");
  const a = acces({ niveau: "restreint" });
  const d = deciderTelechargement(examen, a, DEBUT + 1000);
  assert.equal(d.autorise, false);
  assert.equal(d.raison, "document-restreint");
});

test("un accès sans niveau tombe sur « restreint » — défaut le plus restrictif", () => {
  // niveau absent → niveauDe renvoie « restreint » → examen refusé.
  const examen = trouverDocument("intra1");
  const a = acces({ niveau: undefined });
  const d = deciderTelechargement(examen, a, DEBUT + 1000);
  assert.equal(d.autorise, false);
  assert.equal(d.raison, "document-restreint");
});

test("un accès avec un niveau bidon tombe sur « restreint » aussi", () => {
  const examen = trouverDocument("intra1");
  const a = acces({ niveau: "administrateur-tout-puissant" });
  const d = deciderTelechargement(examen, a, DEBUT + 1000);
  assert.equal(d.autorise, false);
  assert.equal(d.raison, "document-restreint");
});

test("une note version ÉTUDIANT est visible pour un accès restreint", () => {
  // Notes ETUDIANT : niveauxAutorises = ["restreint", "enseignant"].
  const noteEtudiant = trouverDocument("notes-complet-etudiant");
  const a = acces({ niveau: "restreint" });
  const d = deciderTelechargement(noteEtudiant, a, DEBUT + 1000);
  assert.equal(d.autorise, true);
});

test("une note version ÉTUDIANT est refusée à un acheteur (pas d'inclusion implicite)", () => {
  // Confirme que ce N'EST PAS une hiérarchie : « acheteur » n'a pas droit
  // à ce que voit « restreint » par défaut.
  const noteEtudiant = trouverDocument("notes-complet-etudiant");
  const d = deciderTelechargement(noteEtudiant, acces(), DEBUT + 1000);
  assert.equal(d.autorise, false);
  assert.equal(d.raison, "document-restreint");
});

test("le refus de niveau se déclenche AVANT le refus d'expiration", () => {
  // Un examen demandé par un accès restreint expiré doit remonter la raison
  // niveau, pas la raison expiration : le niveau ne varie pas avec le temps,
  // et informer sur l'expiration d'un document qu'on n'aurait jamais eu le
  // droit de voir serait une fuite d'information.
  const examen = trouverDocument("intra1");
  const a = acces({ niveau: "restreint" });
  const d = deciderTelechargement(examen, a, a.dateFin + 86400_000);
  assert.equal(d.autorise, false);
  assert.equal(d.raison, "document-restreint");
});

test("le refus de niveau se déclenche APRÈS le refus mauvais-cours", () => {
  // Symétrique : un accès à un cours étranger doit remonter mauvais-cours
  // avant de parler de niveau (le niveau est du bon cours, il ne s'applique
  // pas au document d'un autre cours).
  const examen = trouverDocument("intra1");
  const a = acces({ coursId: "calcul-integral", niveau: "restreint" });
  const d = deciderTelechargement(examen, a, DEBUT + 1000);
  assert.equal(d.autorise, false);
  assert.equal(d.raison, "mauvais-cours");
});

test("INVARIANT — aucun chemin n'est jamais rendu sans autorisation", () => {
  const cas = [
    [null, null],
    [null, acces()],
    [doc, null],
    [doc, acces({ coursId: "autre" })],
  ];
  for (const [d, a] of cas) {
    const r = deciderTelechargement(d, a, DEBUT);
    assert.equal(r.autorise, false);
    assert.ok(!("chemin" in r), "aucun chemin ne doit fuiter sur un refus");
  }
  // Et pour un accès expiré, à toute date postérieure.
  const a = acces();
  for (const t of [a.dateFin, a.dateFin + 86400_000, a.dateFin + 1e10]) {
    const r = deciderTelechargement(doc, a, t);
    assert.equal(r.autorise, false);
    assert.ok(!("chemin" in r));
  }
});

test("la validité du lien reste courte", () => {
  assert.ok(VALIDITE_LIEN_MINUTES > 0 && VALIDITE_LIEN_MINUTES <= 30);
});
