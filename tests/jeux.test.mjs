// Jeux : règles du classement (pseudonymes, temps), cohérence avec
// firestore.rules, avec le pré-rendu et avec le jeu lui-même.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PSEUDO_MAX, TEMPS_MAX, TEMPS_MIN, MESSAGE_PSEUDO_REFUSE, formaterTemps, rangTexte, tempsValide, verifierPseudo,
} from "../.tmp-test/jeux/regles.js";
import { JEUX, MATIERES_JEUX, jeuxDeMatiere, matiereJeux } from "../.tmp-test/data/jeux.js";

const lire = (f) => readFileSync(f, "utf8");

test("pseudonymes ordinaires acceptés, espaces nettoyés", () => {
  for (const p of ["Loup des bois", "Marie_23", "Élodie", "Question", "Seconde", "Calcul", "Computer", "Constance",
    "Sébastien", "Festival", "Escargot", "Hancock", "Scunthorpe", "Cocotte", "x".repeat(PSEUDO_MAX)]) {
    const v = verifierPseudo(p);
    assert.ok(v.ok, `« ${p} » devrait être accepté`);
  }
  assert.deepEqual(verifierPseudo("  Loup   des  bois "), { ok: true, pseudo: "Loup des bois" });
});

test("pseudonymes vides, trop longs ou invisibles refusés", () => {
  for (const p of ["", "   ", "x".repeat(PSEUDO_MAX + 1), 42, null, undefined, "Loup​Blanc", "a\u0007b"]) {
    assert.equal(verifierPseudo(p).ok, false, `« ${String(p)} » devrait être refusé`);
  }
});

test("mots inappropriés refusés, même déguisés, avec un message poli", () => {
  for (const p of ["connard", "Le Connard", "C0nn4rd", "s.a.l.o.p.e", "fils de pute", "PUTAIN", "con", "c o n",
    "pute", "Gros cul", "FUCK you", "tabarnak", "ostie", "nazi", "MathPratique", "Admin", "Modérateur"]) {
    const v = verifierPseudo(p);
    assert.equal(v.ok, false, `« ${p} » devrait être refusé`);
    assert.equal(v.message, MESSAGE_PSEUDO_REFUSE);
  }
  assert.match(MESSAGE_PSEUDO_REFUSE, /s’il te plaît/);
});

test("temps : de 3 minutes à 10 heures seulement", () => {
  assert.equal(tempsValide(TEMPS_MIN - 0.1), false);
  assert.equal(tempsValide(TEMPS_MIN), true);
  assert.equal(tempsValide(TEMPS_MAX), true);
  assert.equal(tempsValide(TEMPS_MAX + 0.1), false);
  for (const v of [NaN, Infinity, "300", null]) assert.equal(tempsValide(v), false);
  assert.equal(formaterTemps(462.3), "07:42,3");
  assert.equal(formaterTemps(180), "03:00,0");
  assert.equal(rangTexte(1), "1er");
  assert.equal(rangTexte(14), "14e");
});

test("firestore.rules applique les mêmes bornes que src/jeux/regles.ts", () => {
  const rules = lire("firestore.rules");
  assert.ok(rules.includes(`e.temps >= ${TEMPS_MIN}`), "temps minimal différent");
  assert.ok(rules.includes(`e.temps <= ${TEMPS_MAX}`), "temps maximal différent");
  assert.ok(rules.includes(`e.pseudo.size() <= ${PSEUDO_MAX}`), "longueur du pseudonyme différente");
  // Dans jeuConnu(), ou dans un bloc à lui (l'île d'Archimède : 5 minutes au moins)
  for (const j of JEUX.filter((x) => x.classement)) {
    assert.ok(rules.includes(`'${j.slug}'`) || rules.includes(`match /classements/${j.slug}/entrees/{uid}`),
      `${j.slug} absent des règles du classement`);
  }
});

test("chaque jeu : page pré-rendue avec ses titre et description, fichier présent", () => {
  const prerendu = lire("scripts/prerendre.mjs");
  for (const j of JEUX) {
    assert.ok(prerendu.includes(`chemin: "/jeux/${j.slug}"`), `/jeux/${j.slug} n'est pas pré-rendu`);
    assert.ok(prerendu.includes(`titre: "${j.titrePage}"`), `titre de ${j.slug} différent dans prerendre.mjs`);
    assert.ok(prerendu.includes(`"${j.descriptionPage}"`), `description de ${j.slug} différente dans prerendre.mjs`);
    assert.ok(lire(`public${j.fichier}`).startsWith("<!DOCTYPE html>"), `${j.fichier} absent`);
  }
  const page = lire("src/pages/Jeux.tsx");
  const titre = page.match(/const TITRE = "([^"]+)";/)[1];
  const description = page.match(/const DESCRIPTION =\s*"([^"]+)";/)[1];
  assert.ok(prerendu.includes(`titre: "${titre}"`), "titre de /jeux différent dans prerendre.mjs");
  assert.ok(prerendu.includes(`"${description}"`), "description de /jeux différente dans prerendre.mjs");
});

test("chaque jeu a sa matière, et chaque matière ses adresses", () => {
  // Les mêmes matières, dans le même ordre, que les cartes de la page Exercices
  const ids = [...lire("src/data/topics.ts").matchAll(/^    id: "([^"]+)"/gm)].map((m) => m[1]);
  assert.deepEqual(MATIERES_JEUX.map((m) => m.topicId), ids);
  for (const j of JEUX) assert.ok(matiereJeux(j.matiere), `${j.slug} : matière « ${j.matiere} » inconnue`);
  // Aucun jeu perdu, aucun compté deux fois
  assert.equal(MATIERES_JEUX.reduce((n, m) => n + jeuxDeMatiere(m.topicId).length, 0), JEUX.length);
  // Matières et jeux partagent /jeux/<slug> : une matière cacherait un jeu du même nom
  const slugs = [...MATIERES_JEUX, ...JEUX].map((x) => x.slug);
  assert.equal(new Set(slugs).size, slugs.length, "deux pages à la même adresse");
});

test("les adresses des jeux déjà en ligne ne changent pas", () => {
  for (const slug of ["jardin-des-derivees", "ile-archimede"]) {
    assert.ok(JEUX.some((j) => j.slug === slug), `/jeux/${slug} a disparu : ajouter une redirection`);
  }
});

test("page d'une matière : pré-rendue si elle a un jeu, avec ses titre et description", () => {
  const prerendu = lire("scripts/prerendre.mjs");
  for (const m of MATIERES_JEUX) {
    const present = prerendu.includes(`chemin: "/jeux/${m.slug}"`);
    assert.equal(present, jeuxDeMatiere(m.topicId).length > 0, `/jeux/${m.slug} : pré-rendu et nombre de jeux ne concordent pas`);
    if (!present) continue;
    assert.ok(prerendu.includes(`titre: "${m.titre} — MathPratique"`), `titre de ${m.slug} différent dans prerendre.mjs`);
    assert.ok(prerendu.includes(`"${m.descriptionPage}"`), `description de ${m.slug} différente dans prerendre.mjs`);
  }
});

test("la page Jeux est liée au pied de page", () => {
  assert.ok(lire("src/components/layout/Footer.tsx").includes('{ to: "/jeux", label: "Jeux" }'));
});

test("la page Jeux est dans la barre du haut et le menu mobile, à sa place", () => {
  const barre = lire("src/components/layout/Navbar.tsx");
  const liens = [...barre.match(/const liensDeBase: Lien\[\] = \[([\s\S]*?)\];/)[1].matchAll(/to: "([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(liens, [
    "/", "/practice", "/custom-quiz", "/jeux", "/outils/note-examen-final", "/boutique", "/enseignants",
  ]);
  // Une seule liste pour la barre en ligne et le menu déroulant.
  assert.equal(barre.match(/\{links\.map\(/g).length, 2);
  // Actif aussi sur /jeux/<slug> : seul l'accueil exige l'adresse exacte.
  assert.equal(barre.match(/end=\{link\.to === "\/"\}/g).length, 2);
  // Marges serrées sous 1280 px (sinon « Accueil » touche le logo à 1024 px),
  // et menu défilant quand il dépasse l'écran.
  assert.ok(barre.includes("px-2 py-2 text-sm xl:px-3"), "marges de la barre");
  assert.ok(/max-h-\[calc\(100dvh-[\d.]+rem\)\][^"]*overflow-y-auto/.test(barre), "menu mobile non défilant");
});

test("le jeu et la page parlent sur le même canal et vérifient l'origine des messages", () => {
  const jeu = lire("public/jeux/jardin-des-derivees/jeu.html");
  const pont = lire("src/jeux/usePontJeu.ts");
  const canalJeu = jeu.match(/const CANAL = '([^']+)';/)[1];
  const canalPage = pont.match(/export const CANAL_JEU = "([^"]+)";/)[1];
  assert.equal(canalJeu, canalPage);
  assert.ok(jeu.includes("e.origin !== location.origin || e.source !== window.parent"), "le jeu ne vérifie pas l'origine");
  assert.ok(pont.includes("e.origin !== window.location.origin"), "la page ne vérifie pas l'origine");
  assert.ok(pont.includes("e.source !== fenetre"), "la page ne vérifie pas la fenêtre");
  // Les envois désignent l'origine du site, jamais « * »
  assert.ok(!/postMessage\([^)]*['"]\*['"]/.test(jeu + pont), "postMessage vers « * »");
});

test("le jeu respecte les conventions du site", () => {
  const jeu = lire("public/jeux/jardin-des-derivees/jeu.html");
  assert.ok(jeu.includes("© 2026 MathPratique.ca"));
  assert.ok(jeu.includes('<meta name="robots" content="noindex">'));
  assert.ok(jeu.includes("Ce jeu se joue à l’ordinateur, avec un clavier et une souris."));
  // Tutoiement : aucun « vous / votre / vos » dans les textes du jeu
  const textes = jeu.replace(/<script type="module">[\s\S]*<\/script>/, "");
  assert.deepEqual(textes.match(/\b(vous|votre|vos)\b/gi) ?? [], []);
  // Plus aucun ancien niveau, ni l'ancien classement de claude.ai
  for (const ancien of ["Saint-Égaré", "maison hantée", "window.claude", "Extrême"]) assert.ok(!jeu.includes(ancien), ancien);
  // Les outils de test (joueur automatique) n'existent que sur localhost
  assert.ok(jeu.includes("if (OUTILS_TEST) window.LABY = LABY;"));
});
