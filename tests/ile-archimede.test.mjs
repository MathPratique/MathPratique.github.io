// L'île d'Archimède : bornes identiques dans le jeu, la page et
// firestore.rules ; pont entre la page et le jeu ; conventions du site ;
// résultats (vérification, bilan par notion, CSV).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  COMPTEUR_MAX, EPREUVES_ILE, NOM_MAX, NOTIONS_ILE, TEMPS_MAX_CLASSEMENT, TEMPS_MAX_RESULTAT, TEMPS_MIN_CLASSEMENT,
  bilanNotions, champCsv, formaterDuree, idResultat, tempsClassementValide, trierResultats, verifierResultat,
  versCsv, versLigneResultat,
} from "../.tmp-test/jeux/ile-archimede/regles.js";
import { JEUX } from "../.tmp-test/data/jeux.js";

const lire = (f) => readFileSync(f, "utf8");
const DOSSIER = "public/jeux/ile-archimede";
const BIBLIOTHEQUES = ["katex.min.js", "three.module.min.js"];
const fichiersDuJeu = () =>
  readdirSync(DOSSIER).filter((f) => /\.(js|html)$/.test(f) && !BIBLIOTHEQUES.includes(f));
const enLigne = () => lire(`${DOSSIER}/en-ligne.js`);
const pont = () => lire("src/jeux/ile-archimede/usePontIle.ts");

// Un résultat comme le jeu l'envoie
const resultat = (champs = {}) => ({
  idPartie: "Ab3dEf6hIj9k",
  nom: "Léa Tremblay",
  temps: 2712.4,
  epreuves: [412.3, 380, 305.5, 420.1, 398, 510.2],
  bonnes: [6, 6, 8, 6, 9, 5],
  reponses: [7, 8, 8, 9, 12, 5],
  verification: false,
  retouchee: false,
  ...champs,
});

test("le classement de l'île : 5 minutes à 10 heures, partout pareil", () => {
  const rules = lire("firestore.rules");
  assert.equal(TEMPS_MIN_CLASSEMENT, 300);
  assert.ok(rules.includes("match /classements/ile-archimede/entrees/{uid}"));
  assert.ok(rules.includes(`e.temps >= ${TEMPS_MIN_CLASSEMENT}`), "temps minimal différent dans firestore.rules");
  assert.ok(rules.includes(`e.temps <= ${TEMPS_MAX_CLASSEMENT}`), "temps maximal différent dans firestore.rules");
  assert.ok(enLigne().includes(`TEMPS_MIN_CLASSEMENT = ${TEMPS_MIN_CLASSEMENT};`), "temps minimal différent dans en-ligne.js");
  assert.ok(enLigne().includes(`TEMPS_MAX_CLASSEMENT = ${TEMPS_MAX_CLASSEMENT};`), "temps maximal différent dans en-ligne.js");
  assert.equal(tempsClassementValide(299.9), false);
  assert.equal(tempsClassementValide(300), true);
  assert.equal(tempsClassementValide(36000), true);
  assert.equal(tempsClassementValide(36000.1), false);
  for (const v of [NaN, Infinity, "400", null, undefined]) assert.equal(tempsClassementValide(v), false);
  // Le bloc du jardin des dérivées n'a pas bougé
  assert.ok(rules.includes("return jeu in ['jardin-des-derivees'];"));
});

test("les résultats : mêmes bornes dans firestore.rules et dans le jeu", () => {
  const rules = lire("firestore.rules");
  assert.ok(rules.includes("match /resultatsJeux/ile-archimede/parties/{partieId}"));
  assert.ok(rules.includes(`r.nom.size() <= ${NOM_MAX}`));
  assert.ok(rules.includes(`r.temps <= ${TEMPS_MAX_RESULTAT}`));
  assert.ok(rules.includes(`l[5] <= ${TEMPS_MAX_RESULTAT}`));
  assert.ok(rules.includes(`t[5] <= ${COMPTEUR_MAX}`));
  assert.ok(rules.includes("partieId.matches(request.auth.uid + '_[A-Za-z0-9]{12}')"));
  // Lecture : l'élève, son propre document par son adresse ; la liste, l'administrateur seul
  assert.ok(rules.includes("allow get: if maPartie() || estAdministrateurSite();"));
  assert.ok(rules.includes("allow list: if estAdministrateurSite();"));
  assert.ok(rules.includes("allow update, delete: if false;"));
  const jeu = enLigne();
  assert.ok(jeu.includes(`const TEMPS_MAX = ${TEMPS_MAX_RESULTAT};`));
  assert.ok(jeu.includes(`nettoyerNom(\`\${d.prenom ?? ''} \${d.nom ?? ''}\`, ${NOM_MAX})`));
  assert.ok(jeu.includes(`Math.min(${COMPTEUR_MAX},`));
});

test("épreuves et notions dans le même ordre que config.js du jeu", async () => {
  const config = await import(pathToFileURL(`${DOSSIER}/config.js`).href);
  assert.deepEqual(EPREUVES_ILE.map((e) => [e.id, e.nom]), config.EPREUVES.map((e) => [e.id, e.nom]));
  assert.deepEqual(NOTIONS_ILE.map((n) => [n.id, n.nom]), Object.entries(config.NOMS_NOTIONS));
});

test("le jeu et la page parlent sur le même canal et vérifient l'origine des messages", () => {
  const jeu = enLigne(), page = pont();
  assert.equal(jeu.match(/const CANAL = '([^']+)';/)[1], page.match(/export const CANAL_ILE = "([^"]+)";/)[1]);
  assert.equal(jeu.match(/const JEU = '([^']+)';/)[1], page.match(/export const JEU_ILE = "([^"]+)";/)[1]);
  assert.ok(jeu.includes("e.origin !== location.origin || e.source !== window.parent"), "le jeu ne vérifie pas l'origine");
  assert.ok(page.includes("e.origin !== window.location.origin"), "la page ne vérifie pas l'origine");
  assert.ok(page.includes("e.source !== fenetre"), "la page ne vérifie pas la fenêtre");
  assert.ok(jeu.includes("postMessage({ canal: CANAL, jeu: JEU, type, ...donnees }, location.origin)"));
  assert.ok(page.includes("window.location.origin);"));
  for (const f of fichiersDuJeu()) assert.ok(!/postMessage\([^)]*['"]\*['"]/.test(lire(`${DOSSIER}/${f}`)), `postMessage vers « * » dans ${f}`);
  // Le jeu ne parle jamais à Firebase lui-même (les commentaires peuvent en parler)
  const sansCommentaires = (t) => t.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\/.*$/gm, "");
  for (const f of fichiersDuJeu()) assert.ok(!/firebase|firestore/i.test(sansCommentaires(lire(`${DOSSIER}/${f}`))), `Firebase dans ${f}`);
});

// --- Transmission d'une partie, avec le vrai en-ligne.js dans un faux navigateur ---------------------------------
// Chaque appel charge une copie neuve du module. La « page » (window.parent) accepte toute demande ; le test lui
// fait dire qui est connecté, comme le ferait PageIleArchimede.
const ORIGINE = "https://mathpratique.ca";
const attendre = (ms = 30) => new Promise((r) => setTimeout(r, ms));
let copie = 0;

async function chargerJeu() {
  const envois = [], sauvegardes = [], elements = new Map();
  const fauxElement = (cache = false) => {
    const ecouteurs = {};
    return {
      hidden: cache, textContent: "", className: "", value: "", ecouteurs,
      tBodies: [{ replaceChildren() {}, append() {} }],
      addEventListener(type, f) { ecouteurs[type] = f; }, replaceChildren() {}, append() {}, focus() {},
    };
  };
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, fauxElement(id === "ecran-classement"));
    return elements.get(id);
  };
  let recevoir = null;
  const parent = {
    postMessage(m) {
      envois.push(m);
      if (m.id) setTimeout(() => recevoir({ origin: ORIGINE, source: parent, data: { canal: m.canal, jeu: m.jeu, type: "reponse", id: m.id, ok: true } }), 0);
    },
  };
  globalThis.window = { parent };
  globalThis.location = { origin: ORIGINE };
  globalThis.addEventListener = (type, f) => { if (type === "message") recevoir = f; };
  globalThis.document = { getElementById: element, createElement: () => fauxElement() };
  const module = await import(`${pathToFileURL(`${DOSSIER}/en-ligne.js`).href}?copie=${++copie}`);
  module.EnLigne.demarrer({ sauver: (d) => sauvegardes.push(structuredClone(d)) });
  const etat = (e) => recevoir({
    origin: ORIGINE, source: parent,
    data: { canal: "mathpratique:jeu", jeu: "ile-archimede", type: "etat", etat: { disponible: true, ...e } },
  });
  const envoisDe = (type) => envois.filter((m) => m.type === type);
  return { ...module, envoisDe, sauvegardes, element, etat };
}

// Une partie gagnée, en 8 minutes, telle que commun.js la garde
async function partieGagnee(champs = {}) {
  const { EPREUVES } = await import(pathToFileURL(`${DOSSIER}/config.js`).href);
  return {
    id: "AbCdEfGhIjKl", prenom: "Léa", nom: "Essai", temps: 480, tempsFinal: 480, terminee: true,
    verification: false, stats: {}, epreuves: Object.fromEntries(EPREUVES.map((e) => [e.id, { reussie: true, temps: 60 }])),
    ...champs,
  };
}

test("ordinateur partagé : la partie d'un joueur non connecté ne part jamais sous le compte suivant", async () => {
  const jeu = await chargerJeu();
  jeu.etat({ connecte: true, compte: "CompteDeB" });
  const d = await partieGagnee();             // laissée dans le navigateur par A, qui n'a rien réclamé
  jeu.EnLigne.rattraper(d);
  await attendre();
  assert.equal(jeu.envoisDe("resultat").length, 0, "résultat de A transmis sous le compte de B");
  assert.equal(jeu.EnLigne.transmission, "sans-compte");
  assert.equal(d.compte, undefined);
  assert.equal(jeu.partieClassable(d), false, "le temps de A pourrait entrer au classement de B");
  assert.match(jeu.element("transmission").textContent, /commencée sans être connecté/);
});

test("le joueur qui réclame sa partie sur l'écran de fin la transmet en se connectant", async () => {
  const avant = await chargerJeu();
  avant.etat({ connecte: false });
  const d = await partieGagnee();
  await avant.EnLigne.finDePartie(d);
  await attendre();
  assert.equal(avant.EnLigne.transmission, "non-connecte");
  assert.equal(avant.element("btn-connexion-fin").hidden, false);
  avant.element("btn-connexion-fin").ecouteurs.click();
  assert.equal(avant.envoisDe("connexion").length, 1);
  const gardee = avant.sauvegardes.at(-1);
  assert.equal(typeof gardee.connexionDemandee, "number");

  // Retour de /connexion : la page recharge le jeu, qui retrouve la partie dans le navigateur
  const apres = await chargerJeu();
  const reprise = structuredClone(gardee);
  apres.EnLigne.rattraper(reprise);
  apres.etat({ connecte: true, compte: "CompteDeA" });
  await attendre();
  const envoyes = apres.envoisDe("resultat");
  assert.equal(envoyes.length, 1);
  assert.equal(envoyes[0].resultat.nom, "Léa Essai");
  assert.equal(reprise.compte, "CompteDeA");
  assert.equal(reprise.connexionDemandee, undefined);
  assert.equal(reprise.transmis, true);
  assert.equal(apres.partieClassable(reprise), true);
});

test("une demande de plus de 30 minutes ne suffit plus", async () => {
  const jeu = await chargerJeu();
  jeu.etat({ connecte: true, compte: "CompteDeB" });
  const d = await partieGagnee({ connexionDemandee: Date.now() - jeu.DELAI_CONNEXION - 60_000 });
  jeu.EnLigne.rattraper(d);
  await attendre();
  assert.equal(jeu.envoisDe("resultat").length, 0);
  assert.equal(jeu.EnLigne.transmission, "sans-compte");
  // Ni une date à venir, ni une valeur qui n'est pas un nombre
  assert.equal(jeu.adopter(await partieGagnee({ connexionDemandee: Date.now() + 60_000 })), false);
  assert.equal(jeu.adopter(await partieGagnee({ connexionDemandee: "maintenant" })), false);
  assert.equal(jeu.adopter(await partieGagnee({ connexionDemandee: Date.now() - 60_000 })), true);
});

test("une partie commencée connecté ne part que sous son propre compte", async () => {
  const autre = await chargerJeu();
  autre.etat({ connecte: true, compte: "CompteDeB" });
  autre.EnLigne.rattraper(await partieGagnee({ compte: "CompteDeA" }));
  await attendre();
  assert.equal(autre.envoisDe("resultat").length, 0);
  assert.equal(autre.EnLigne.transmission, "autre-compte");

  const meme = await chargerJeu();
  meme.etat({ connecte: true, compte: "CompteDeA" });
  meme.EnLigne.rattraper(await partieGagnee({ compte: "CompteDeA" }));
  await attendre();
  assert.equal(meme.envoisDe("resultat").length, 1);
  assert.equal(meme.EnLigne.transmission, "reussie");
});

test("l'administrateur seul : résultats et mode vérification", () => {
  const page = lire("src/pages/ResultatsIleArchimede.tsx");
  assert.ok(page.includes("utilisateur.uid === UID_ADMINISTRATEUR"));
  assert.ok(page.includes("usePagePrivee("));
  assert.ok(pont().includes("compte.uid === UID_ADMINISTRATEUR"));
  // La page des résultats n'est ni pré-rendue ni dans le plan du site
  assert.ok(!lire("scripts/prerendre.mjs").includes('chemin: "/jeux/ile-archimede/resultats"'));
  // Dans le jeu, le mode vérification suit le drapeau « admin » de la page (et, en local, la page ouverte seule)
  const commun = lire(`${DOSSIER}/commun.js`);
  assert.ok(commun.includes("proprietaire = EnLigne.admin || (OUTILS_LOCAUX && !EnLigne.dansLeSite);"));
  assert.ok(commun.includes("const OUTILS_LOCAUX = ['localhost', '127.0.0.1'].includes(location.hostname);"));
});

test("le jeu respecte les conventions du site", () => {
  const html = lire(`${DOSSIER}/jeu.html`);
  assert.ok(html.includes("© 2026 MathPratique.ca"));
  assert.ok(html.includes('<meta name="robots" content="noindex">'));
  assert.ok(html.includes("location.replace('/jeux/ile-archimede')"), "pas de renvoi vers la page du site");
  assert.ok(html.includes('id="ecran-credits"'), "écran Crédits absent");
  assert.ok(!html.includes("Ce jeu se joue à l"), "l'île se joue aussi au doigt");
  assert.ok(lire("src/pages/PageIleArchimede.tsx").includes("<iframe"));
  // Tout est hébergé avec le jeu : aucune adresse externe, aucun CDN
  for (const f of fichiersDuJeu()) assert.deepEqual(lire(`${DOSSIER}/${f}`).match(/https?:\/\/[^\s'"`)]+/g) ?? [], [], f);
  assert.ok(lire(`${DOSSIER}/commun.js`).includes("from './three.module.min.js';"));
  assert.ok(html.includes('<script src="katex.min.js" defer></script>'));
  // Ni claude.ai, ni code de cours, ni nom d'établissement
  const interdits = /window\.claude|claude\.ai|\b201-|\bSN[1-3]\b|\bNYB\b|Maisonneuve|cégep/i;
  const sources = [
    ...fichiersDuJeu().map((f) => `${DOSSIER}/${f}`),
    "src/pages/PageIleArchimede.tsx", "src/pages/ResultatsIleArchimede.tsx",
    "src/jeux/ile-archimede/regles.ts", "src/jeux/ile-archimede/resultats.ts", "src/jeux/ile-archimede/usePontIle.ts",
  ];
  for (const f of sources) assert.equal(lire(f).match(interdits)?.[0], undefined, f);
  // Tutoiement : aucun « vous / votre / vos » dans les textes affichés
  for (const f of [...fichiersDuJeu().map((f) => `${DOSSIER}/${f}`), "src/pages/PageIleArchimede.tsx", "src/pages/ResultatsIleArchimede.tsx"]) {
    assert.deepEqual(lire(f).match(/\b(vous|votre|vos)\b/gi) ?? [], [], f);
  }
  // Les mentions demandées
  assert.ok(lire(`${DOSSIER}/commun.js`).includes("Ton nom et tes résultats seront transmis à ton enseignant."));
  assert.ok(lire(`${DOSSIER}/commun.js`).includes("Tu joues sans être connecté : ton résultat ne sera pas enregistré."));
});

test("la carte du jeu : l'île se joue sur tous les appareils", () => {
  const ile = JEUX.find((j) => j.slug === "ile-archimede");
  assert.ok(ile && ile.classement);
  assert.equal(ile.appareils, "Ordinateur, tablette ou téléphone");
  assert.equal(JEUX.find((j) => j.slug === "jardin-des-derivees").appareils, undefined);
  assert.ok(lire("src/pages/JeuxMatiere.tsx").includes(`{jeu.appareils ?? "À l'ordinateur · clavier et souris"}`));
});

test("un résultat bien formé est accepté, champ par champ", () => {
  const v = verifierResultat({ ...resultat(), admin: true, uid: "quelquun" });
  assert.equal(v.ok, true);
  assert.equal(v.idPartie, "Ab3dEf6hIj9k");
  assert.deepEqual(Object.keys(v.resultat).sort(), ["bonnes", "epreuves", "nom", "reponses", "retouchee", "temps", "verification"]);
  assert.equal(verifierResultat(resultat({ nom: "  Léa   Tremblay " })).resultat.nom, "Léa Tremblay");
  assert.equal(verifierResultat(resultat({ temps: 12, epreuves: [0, 0, 0, 0, 0, 0] })).ok, true, "pas de minimum pour un résultat");
  assert.equal(idResultat("uidEleve", "Ab3dEf6hIj9k"), "uidEleve_Ab3dEf6hIj9k");
});

test("un résultat mal formé est refusé", () => {
  const refus = [
    null, "texte", resultat({ idPartie: "court" }), resultat({ idPartie: "Ab3dEf6hIj9k!" }), resultat({ idPartie: "Ab3d_f6hIj9k" }),
    resultat({ nom: "" }), resultat({ nom: "   " }), resultat({ nom: "x".repeat(NOM_MAX + 1) }), resultat({ nom: 42 }),
    resultat({ temps: -1 }), resultat({ temps: TEMPS_MAX_RESULTAT + 1 }), resultat({ temps: NaN }), resultat({ temps: "300" }),
    resultat({ epreuves: [1, 2, 3, 4, 5] }), resultat({ epreuves: [1, 2, 3, 4, 5, -6] }),
    resultat({ bonnes: [6, 6, 8, 6, 9, 6] }), // 6 bonnes sur 5 réponses
    resultat({ bonnes: [6, 6, 8, 6, 9, 4.5] }), resultat({ reponses: [7, 8, 8, 9, 12, COMPTEUR_MAX + 1] }),
    resultat({ verification: "non" }), resultat({ retouchee: 0 }),
  ];
  for (const r of refus) assert.equal(verifierResultat(r).ok, false, JSON.stringify(r));
  assert.equal(verifierResultat(resultat({ nom: "x".repeat(NOM_MAX) })).ok, true);
});

const ligne = (uid, date, champs = {}) => {
  const { idPartie, ...r } = resultat(champs);
  return versLigneResultat(`${uid}_${idPartie}`, { uid, ...r }, date);
};

test("bilan par notion : dernière partie fiable de chaque élève", () => {
  const lignes = [
    ligne("a", 1000, { bonnes: [1, 6, 8, 6, 9, 5] }),             // ancienne partie de « a » : ignorée
    ligne("a", 2000),                                              // dernière partie de « a »
    ligne("b", 1500, { bonnes: [3, 8, 8, 9, 12, 5], reponses: [7, 8, 8, 9, 12, 5] }),
    ligne("c", 3000, { bonnes: [0, 0, 0, 0, 0, 0], verification: true }),  // mode vérification : ignorée
    ligne("d", 3000, { bonnes: [0, 0, 0, 0, 0, 0], retouchee: true }),     // sauvegarde modifiée : ignorée
  ];
  assert.ok(lignes.every(Boolean));
  const { eleves, notions } = bilanNotions(lignes);
  assert.equal(eleves, 2);
  // Primitives : (6 + 3) / (7 + 7) = 64 % ; « b » est sous 60 % (3/7)
  assert.equal(notions[0].id, "primitives");
  assert.deepEqual([notions[0].bonnes, notions[0].total, notions[0].eleves, notions[0].faibles], [9, 14, 2, 1]);
  // Trié de la moins réussie à la plus réussie
  const taux = notions.map((x) => x.bonnes / x.total);
  assert.deepEqual(taux, [...taux].sort((x, y) => x - y));
  // Tri des parties : les plus récentes d'abord ; au temps, les parties fiables d'abord
  assert.deepEqual(trierResultats(lignes, "recent").map((l) => l.uid).slice(0, 2).sort(), ["c", "d"]);
  const auTemps = trierResultats([ligne("x", 1, { temps: 100, verification: true }), ligne("y", 1, { temps: 900 })], "temps");
  assert.equal(auTemps[0].uid, "y");
});

test("CSV pour Excel : « ; », virgule décimale, accents, aucune formule", () => {
  const csv = versCsv([ligne("a", null, { nom: "=HYPERLINK(\"x\")" }), ligne("b", null)]);
  assert.ok(csv.startsWith("\uFEFF"), "marque UTF-8 absente");
  const rangees = csv.slice(1).trimEnd().split("\r\n");
  assert.equal(rangees.length, 3);
  const entete = rangees[0].split(";");
  assert.equal(entete.length, 1 + 1 + 6 + 2 + 1 + 6 + 2 + 12);
  assert.equal(entete[0], "Nom");
  assert.ok(entete.includes("Intégration par parties : bonnes"));
  assert.ok(rangees[1].startsWith(`"'=HYPERLINK(""x"")"`), "formule non neutralisée");
  assert.ok(rangees[2].startsWith("Léa Tremblay;45:12;6:52;6:20;5:05;7:00;6:38;8:30;;;2712,4;412,3;380,0;"));
  assert.equal(champCsv("+1"), "'+1");
  assert.equal(champCsv("-3"), "'-3");
  assert.equal(champCsv("a;b"), '"a;b"');
  assert.equal(formaterDuree(0), "—");
  assert.equal(formaterDuree(3723.9), "1:02:03");
});
