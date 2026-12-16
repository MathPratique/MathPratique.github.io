// ============================================================================
//  Tests de firestore.rules — L'île d'Archimède :
//    classements/ile-archimede/entrees/{uid}
//    resultatsJeux/ile-archimede/parties/{uid}_{idPartie}
// ============================================================================
//
// ⚠️ CE TEST NE S'EXÉCUTE PAS PAR `npm test` : il exige l'émulateur
// Firestore. Sans FIRESTORE_EMULATOR_HOST, la suite est SKIPPÉE avec un
// message clair. Même mécanique que tests/regles-classement.test.mjs.
//
// ─── Comment lancer, exactement ───────────────────────────────────────
//
//   cd <racine du dépôt>
//   firebase emulators:exec "node --test --test-concurrency=1 tests/regles-classement.test.mjs tests/regles-devoirs.test.mjs tests/regles-progression.test.mjs tests/regles-ile-archimede.test.mjs" \
//       --only firestore --project demo-mathpratique
//
// Le projet « demo-… » n'existe pas : rien ne touche à la production.
//
// ─── Ce que ces tests garantissent ────────────────────────────────────
//
//   Classement : comme celui du jardin des dérivées, mais 5 minutes au moins ;
//   le bloc du jardin (3 minutes) ne change pas.
//   Résultats :
//   - un élève connecté AJOUTE ses propres résultats, à une adresse qui
//     commence par son uid ; il relit un de ses documents par son adresse ;
//   - il ne peut ni les modifier, ni les supprimer, ni parcourir la
//     collection, ni lire ceux des autres ;
//   - seul le compte administrateur du site lit la collection : un compte
//     « enseignant » n'y a aucun accès ;
//   - refusés : sans compte, un champ en trop ou manquant, un nom vide ou
//     trop long, des temps ou des compteurs hors bornes, une date inventée.
// ============================================================================

import { describe, test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import {
  collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, Timestamp, updateDoc, where,
} from "firebase/firestore";

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rules = readFileSync(resolve(RACINE, "firestore.rules"), "utf-8");
const ADMIN = /request\.auth\.uid == "([^"]+)"/.exec(rules)?.[1];

const skipReason = process.env.FIRESTORE_EMULATOR_HOST
  ? undefined
  : "émulateur Firestore requis — voir en-tête du fichier pour la commande";

const JEU = "ile-archimede";
const ID = "Ab3dEf6hIj9k";
const DATE_EN_PLACE = Timestamp.fromMillis(Date.UTC(2026, 10, 1));
const entree = (pseudo, temps) => ({ pseudo, temps, date: serverTimestamp() });
const resultat = (uid, champs = {}) => ({
  uid,
  nom: "Léa Tremblay",
  temps: 2712.4,
  epreuves: [412.3, 380, 305.5, 420.1, 398, 510.2],
  bonnes: [6, 6, 8, 6, 9, 5],
  reponses: [7, 8, 8, 9, 12, 5],
  verification: false,
  retouchee: false,
  date: serverTimestamp(),
  ...champs,
});

describe("firestore.rules — L'île d'Archimède", { skip: skipReason }, () => {
  let env;

  before(async () => {
    assert.ok(ADMIN, "uid administrateur introuvable dans firestore.rules");
    env = await initializeTestEnvironment({ projectId: "demo-mathpratique", firestore: { rules } });
  });

  beforeEach(async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      // Une entrée au classement pour « ancien » : 10 minutes
      await setDoc(doc(db, `classements/${JEU}/entrees/ancien`), { pseudo: "Renard", temps: 600, date: DATE_EN_PLACE });
      // Un résultat déjà transmis par « eleve », et un par « autre »
      await setDoc(doc(db, `resultatsJeux/${JEU}/parties/eleve_${ID}`), resultat("eleve", { date: DATE_EN_PLACE }));
      await setDoc(doc(db, `resultatsJeux/${JEU}/parties/autre_${ID}`), resultat("autre", { date: DATE_EN_PLACE }));
      // Un compte de niveau « enseignant » (accès valide au calcul différentiel)
      await setDoc(doc(db, "utilisateurs/enseignant/acces/calcul-differentiel"), {
        coursId: "calcul-differentiel", source: "code-classe", niveau: "enseignant",
        dateDebut: Timestamp.fromMillis(Date.now() - 864e5), dateFin: Timestamp.fromMillis(Date.now() + 200 * 864e5),
        aTelecharge: false,
      });
    });
  });

  after(async () => {
    await env?.cleanup();
  });

  const db = (uid) => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();
  const entreeRef = (uid, cible = uid, jeu = JEU) => doc(db(uid), `classements/${jeu}/entrees/${cible}`);
  const partie = (uid, id = `${uid}_${ID}`) => doc(db(uid), `resultatsJeux/${JEU}/parties/${id}`);
  const parties = (uid) => collection(db(uid), `resultatsJeux/${JEU}/parties`);
  const NOUVEAU = "Zz9yXx8wVv7u";

  // --- Classement ---------------------------------------------------------

  test("classement : visiteur sans compte → LIT le top 10", async () => {
    await assertSucceeds(getDocs(query(collection(db(null), `classements/${JEU}/entrees`), orderBy("temps"), limit(10))));
  });

  test("classement : 5 minutes pile → accepté ; 299,9 s → refusé", async () => {
    await assertFails(setDoc(entreeRef("nouveau"), entree("Éclair", 299.9)));
    await assertSucceeds(setDoc(entreeRef("nouveau"), entree("Éclair", 300)));
  });

  test("classement : au-delà de 10 heures → refusé", async () => {
    await assertFails(setDoc(entreeRef("nouveau"), entree("Escargot", 36000.1)));
  });

  test("classement : sans compte, l'entrée d'un autre, un champ en trop → refusés", async () => {
    await assertFails(setDoc(entreeRef(null, "nouveau"), entree("Anonyme", 500)));
    await assertFails(setDoc(entreeRef("nouveau", "quelquun"), entree("Imposteur", 500)));
    await assertFails(setDoc(entreeRef("nouveau"), { ...entree("Loup", 500), admin: true }));
    await assertFails(setDoc(entreeRef("nouveau"), entree("a".repeat(21), 500)));
    await assertFails(setDoc(entreeRef("nouveau"), { pseudo: "Loup", temps: 500, date: Timestamp.fromMillis(Date.UTC(2020, 0, 1)) }));
  });

  test("classement : meilleur temps accepté, moins bon refusé, pseudonyme seul accepté, suppression refusée", async () => {
    await assertFails(setDoc(entreeRef("ancien"), entree("Renard", 700)));
    await assertFails(setDoc(entreeRef("ancien"), entree("Renard", 250)));
    await assertSucceeds(setDoc(entreeRef("ancien"), { pseudo: "Renard roux", temps: 600, date: DATE_EN_PLACE }));
    await assertSucceeds(setDoc(entreeRef("ancien"), entree("Renard", 450)));
    await assertFails(deleteDoc(entreeRef("ancien")));
  });

  test("classement du jardin des dérivées : inchangé (3 minutes suffisent)", async () => {
    await assertSucceeds(setDoc(entreeRef("nouveau", "nouveau", "jardin-des-derivees"), entree("Loup", 200)));
    await assertFails(getDoc(entreeRef(null, "ancien", "autre-jeu")));
  });

  // --- Résultats : création ---------------------------------------------

  test("résultats : élève connecté → AJOUTE son résultat", async () => {
    await assertSucceeds(setDoc(partie("eleve", `eleve_${NOUVEAU}`), resultat("eleve")));
  });

  test("résultats : partie en mode vérification ou retouchée → acceptée aussi (marquée)", async () => {
    await assertSucceeds(setDoc(partie("eleve", `eleve_${NOUVEAU}`), resultat("eleve", { verification: true, retouchee: true })));
  });

  test("résultats : sans compte → refusé", async () => {
    await assertFails(setDoc(partie(null, `eleve_${NOUVEAU}`), resultat("eleve")));
  });

  test("résultats : au nom d'un autre (adresse ou champ uid) → refusé", async () => {
    await assertFails(setDoc(partie("eleve", `autre_${NOUVEAU}`), resultat("eleve")));
    await assertFails(setDoc(partie("eleve", `eleve_${NOUVEAU}`), resultat("autre")));
  });

  test("résultats : adresse mal formée → refusée", async () => {
    for (const id of [`eleve_${NOUVEAU}x`, `eleve_${NOUVEAU.slice(1)}`, `eleve_Ab3dEf6hIj9!`, `eleve${NOUVEAU}`, NOUVEAU]) {
      await assertFails(setDoc(partie("eleve", id), resultat("eleve")), id);
    }
  });

  test("résultats : champ en trop ou manquant → refusé", async () => {
    await assertFails(setDoc(partie("eleve", `eleve_${NOUVEAU}`), { ...resultat("eleve"), note: 100 }));
    const { retouchee, ...sansRetouche } = resultat("eleve");
    assert.equal(retouchee, false);
    await assertFails(setDoc(partie("eleve", `eleve_${NOUVEAU}`), sansRetouche));
  });

  test("résultats : nom vide, fait d'espaces ou de plus de 81 caractères → refusé ; 81 → accepté", async () => {
    for (const nom of ["", "   ", "x".repeat(82), 42]) {
      await assertFails(setDoc(partie("eleve", `eleve_${NOUVEAU}`), resultat("eleve", { nom })));
    }
    await assertSucceeds(setDoc(partie("eleve", `eleve_${NOUVEAU}`), resultat("eleve", { nom: "x".repeat(81) })));
  });

  test("résultats : temps hors bornes → refusés", async () => {
    for (const champs of [{ temps: -1 }, { temps: 360000.1 }, { temps: "2712" },
      { epreuves: [1, 2, 3, 4, 5] }, { epreuves: [1, 2, 3, 4, 5, 6, 7] }, { epreuves: [1, 2, 3, 4, 5, -6] },
      { epreuves: [1, 2, 3, 4, 5, 360001] }, { epreuves: [1, 2, 3, 4, 5, "6"] }]) {
      await assertFails(setDoc(partie("eleve", `eleve_${NOUVEAU}`), resultat("eleve", champs)), JSON.stringify(champs));
    }
  });

  test("résultats : compteurs hors bornes → refusés", async () => {
    for (const champs of [{ bonnes: [6, 6, 8, 6, 9, 6] }, { bonnes: [6, 6, 8, 6, 9, 4.5] }, { bonnes: [6, 6, 8, 6, 9, -1] },
      { reponses: [7, 8, 8, 9, 12, 1001] }, { reponses: [7, 8, 8, 9, 12] }, { bonnes: "beaucoup" }]) {
      await assertFails(setDoc(partie("eleve", `eleve_${NOUVEAU}`), resultat("eleve", champs)), JSON.stringify(champs));
    }
  });

  test("résultats : drapeaux qui ne sont pas des booléens → refusés", async () => {
    await assertFails(setDoc(partie("eleve", `eleve_${NOUVEAU}`), resultat("eleve", { verification: "non" })));
    await assertFails(setDoc(partie("eleve", `eleve_${NOUVEAU}`), resultat("eleve", { retouchee: 0 })));
  });

  test("résultats : date inventée (pas l'heure du serveur) → refusée", async () => {
    await assertFails(setDoc(partie("eleve", `eleve_${NOUVEAU}`), resultat("eleve", { date: Timestamp.fromMillis(Date.UTC(2020, 0, 1)) })));
  });

  // --- Résultats : jamais modifiés ni supprimés ---------------------------

  test("résultats : l'élève ne modifie ni ne réécrit son résultat", async () => {
    await assertFails(updateDoc(partie("eleve"), { temps: 1 }));
    await assertFails(setDoc(partie("eleve"), resultat("eleve")));
  });

  test("résultats : personne ne supprime un résultat, pas même l'administrateur", async () => {
    await assertFails(deleteDoc(partie("eleve")));
    await assertFails(deleteDoc(partie(ADMIN, `eleve_${ID}`)));
    await assertFails(updateDoc(partie(ADMIN, `eleve_${ID}`), { nom: "Autre" }));
  });

  // --- Résultats : lecture -------------------------------------------------

  test("résultats : l'élève relit SON document par son adresse exacte (même absent)", async () => {
    await assertSucceeds(getDoc(partie("eleve")));
    await assertSucceeds(getDoc(partie("eleve", `eleve_${NOUVEAU}`)));
  });

  test("résultats : l'élève ne lit pas le résultat d'un autre", async () => {
    await assertFails(getDoc(partie("eleve", `autre_${ID}`)));
  });

  test("résultats : l'élève ne parcourt pas la collection, même filtrée sur son uid", async () => {
    await assertFails(getDocs(parties("eleve")));
    await assertFails(getDocs(query(parties("eleve"), where("uid", "==", "eleve"))));
  });

  test("résultats : sans compte → aucune lecture", async () => {
    await assertFails(getDoc(partie(null, `eleve_${ID}`)));
    await assertFails(getDocs(parties(null)));
  });

  test("résultats : un compte « enseignant » ne lit rien", async () => {
    await assertFails(getDocs(parties("enseignant")));
    await assertFails(getDoc(partie("enseignant", `eleve_${ID}`)));
  });

  test("résultats : le compte administrateur du site lit tout", async () => {
    const instantane = await assertSucceeds(getDocs(parties(ADMIN)));
    assert.equal(instantane.size, 2);
    await assertSucceeds(getDoc(partie(ADMIN, `eleve_${ID}`)));
  });
});
