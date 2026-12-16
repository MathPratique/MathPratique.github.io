// ===========================================================================
//  L'île d'Archimède — règles pures (sans Firebase), testées par npm test.
// ===========================================================================
//
// Le jeu (public/jeux/ile-archimede/) transmet deux choses à la page du site :
//   · un temps pour le classement (même collection et même forme que le
//     jardin des dérivées, mais 5 minutes au moins : TEMPS_MIN_CLASSEMENT) ;
//   · le résultat de chaque partie terminée, pour l'enseignant (collection
//     resultatsJeux/ile-archimede/parties, lue par le seul compte
//     administrateur du site).
// Les bornes ci-dessous sont aussi écrites dans firestore.rules (blocs
// « L'île d'Archimède ») et dans en-ligne.js : un test vérifie qu'elles
// restent identiques. Ce fichier ne fait que refuser tôt, avec un message
// clair, ce que les règles refuseraient de toute façon.

/** Le temps de classement le plus court accepté (5 minutes). Le joueur
 *  simulé met au moins 4 min 01 s en courant sans arrêt et en répondant
 *  instantanément aux 41 questions. */
export const TEMPS_MIN_CLASSEMENT = 300;
/** Au-delà de 10 heures, un temps de classement est refusé. */
export const TEMPS_MAX_CLASSEMENT = 36000;
/** Borne des temps d'un résultat (100 heures) : un résultat n'a pas de minimum. */
export const TEMPS_MAX_RESULTAT = 360000;
/** Prénom et nom (40 caractères chacun dans le jeu) et l'espace entre les deux. */
export const NOM_MAX = 81;
/** Borne des compteurs de réponses, par notion. */
export const COMPTEUR_MAX = 1000;
/** Identifiant d'une partie : 12 lettres ou chiffres, tiré au hasard par le jeu. */
export const MOTIF_ID_PARTIE = /^[A-Za-z0-9]{12}$/;

/** Les six épreuves, dans l'ordre du jeu (config.js). */
export const EPREUVES_ILE = [
  { id: "foret", nom: "Le labyrinthe de la forêt", court: "Forêt" },
  { id: "plage", nom: "La course de la plage", court: "Plage" },
  { id: "marecage", nom: "Le pont des marécages", court: "Marais" },
  { id: "mine", nom: "La mine abandonnée", court: "Mine" },
  { id: "phare", nom: "Le phare", court: "Phare" },
  { id: "ruines", nom: "Les ruines de la montagne", court: "Ruines" },
] as const;

/** Les six notions, dans l'ordre des compteurs (NOMS_NOTIONS de config.js). */
export const NOTIONS_ILE = [
  { id: "primitives", nom: "Primitives immédiates" },
  { id: "sommations", nom: "Sommations" },
  { id: "definie", nom: "Intégrale définie" },
  { id: "substitution", nom: "Changement de variable" },
  { id: "parties", nom: "Intégration par parties" },
  { id: "aire", nom: "Aire entre deux courbes" },
] as const;

/** Sous ce taux de réussite, une notion compte comme « pas maîtrisée » par un élève. */
export const SEUIL_MAITRISE = 0.6;

/** Ce que le jeu envoie, une fois vérifié (la page y ajoute le compte et la date). */
export type ResultatIle = {
  nom: string;
  temps: number;
  epreuves: number[];
  bonnes: number[];
  reponses: number[];
  verification: boolean;
  retouchee: boolean;
};

export type VerdictResultat =
  | { ok: true; idPartie: string; resultat: ResultatIle }
  | { ok: false; message: string };

const MESSAGE_RESULTAT = "Ce résultat est incomplet : il n’a pas pu être transmis.";

const nombreDans = (v: unknown, max: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;
const entierDans = (v: unknown, max: number): v is number => nombreDans(v, max) && Number.isInteger(v);

/** Nom d'élève : espaces réduits, sans caractère de contrôle ni caractère invisible. */
export function nettoyerNomEleve(brut: unknown): string | null {
  if (typeof brut !== "string") return null;
  const nom = brut.replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim();
  if (nom.length === 0 || nom.length > NOM_MAX) return null;
  return nom;
}

/**
 * Vérifie le résultat reçu du jeu, champ par champ. Rien d'autre que les
 * champs attendus n'en sort : un message trafiqué ne peut pas ajouter de
 * champ, et les règles Firestore refuseraient de toute façon le reste.
 */
export function verifierResultat(brut: unknown): VerdictResultat {
  if (!brut || typeof brut !== "object") return { ok: false, message: MESSAGE_RESULTAT };
  const r = brut as Record<string, unknown>;
  const idPartie = r.idPartie;
  if (typeof idPartie !== "string" || !MOTIF_ID_PARTIE.test(idPartie)) return { ok: false, message: MESSAGE_RESULTAT };
  const nom = nettoyerNomEleve(r.nom);
  if (!nom) return { ok: false, message: MESSAGE_RESULTAT };
  if (!nombreDans(r.temps, TEMPS_MAX_RESULTAT)) return { ok: false, message: MESSAGE_RESULTAT };
  const six = (l: unknown, valide: (v: unknown) => boolean): l is number[] =>
    Array.isArray(l) && l.length === 6 && l.every(valide);
  if (!six(r.epreuves, (v) => nombreDans(v, TEMPS_MAX_RESULTAT))) return { ok: false, message: MESSAGE_RESULTAT };
  if (!six(r.bonnes, (v) => entierDans(v, COMPTEUR_MAX))) return { ok: false, message: MESSAGE_RESULTAT };
  if (!six(r.reponses, (v) => entierDans(v, COMPTEUR_MAX))) return { ok: false, message: MESSAGE_RESULTAT };
  const bonnes = r.bonnes as number[], reponses = r.reponses as number[];
  if (bonnes.some((b, k) => b > reponses[k])) return { ok: false, message: MESSAGE_RESULTAT };
  if (typeof r.verification !== "boolean" || typeof r.retouchee !== "boolean") return { ok: false, message: MESSAGE_RESULTAT };
  return {
    ok: true,
    idPartie,
    resultat: {
      nom,
      temps: r.temps,
      epreuves: [...(r.epreuves as number[])],
      bonnes: [...bonnes],
      reponses: [...reponses],
      verification: r.verification,
      retouchee: r.retouchee,
    },
  };
}

/** Adresse du résultat : un document par partie, préfixé par le compte (exigé par les règles). */
export function idResultat(uid: string, idPartie: string): string {
  return `${uid}_${idPartie}`;
}

/** Un temps (en secondes) que le bloc de classement de l'île acceptera. */
export function tempsClassementValide(temps: unknown): temps is number {
  return typeof temps === "number" && Number.isFinite(temps) && temps >= TEMPS_MIN_CLASSEMENT && temps <= TEMPS_MAX_CLASSEMENT;
}

// ---------------------------------------------------------------------------
//  Lecture des résultats (page réservée à l'administrateur)
// ---------------------------------------------------------------------------

export type LigneResultat = ResultatIle & { id: string; uid: string; date: number | null };

/**
 * Lecture prudente d'un document de la collection (la date déjà convertie en
 * millisecondes) : un document mal formé est ignoré plutôt que de casser la page.
 */
export function versLigneResultat(id: string, data: Record<string, unknown> | undefined, date: number | null): LigneResultat | null {
  if (!data || typeof data.uid !== "string") return null;
  const verdict = verifierResultat({ ...data, idPartie: id.slice(id.lastIndexOf("_") + 1) });
  if (!verdict.ok) return null;
  return { ...verdict.resultat, id, uid: data.uid, date };
}

/** Une partie qui compte pour le bilan : ni en mode vérification, ni d'une sauvegarde retouchée. */
export const partieFiable = (l: LigneResultat) => !l.verification && !l.retouchee;

export type Tri = "recent" | "temps" | "nom";

export function trierResultats(lignes: LigneResultat[], tri: Tri): LigneResultat[] {
  const l = [...lignes];
  const recent = (a: LigneResultat, b: LigneResultat) => (b.date ?? Infinity) - (a.date ?? Infinity);
  if (tri === "temps") {
    return l.sort((a, b) => Number(partieFiable(b)) - Number(partieFiable(a)) || a.temps - b.temps || recent(a, b));
  }
  if (tri === "nom") {
    return l.sort((a, b) => a.nom.localeCompare(b.nom, "fr-CA", { sensitivity: "base" }) || recent(a, b));
  }
  return l.sort(recent);
}

export type BilanNotion = { id: string; nom: string; bonnes: number; total: number; eleves: number; faibles: number };

/**
 * Notions les moins maîtrisées : pour chaque élève (chaque compte), sa
 * dernière partie fiable ; de la notion la moins réussie à la plus réussie.
 */
export function bilanNotions(lignes: LigneResultat[]): { eleves: number; notions: BilanNotion[] } {
  const derniere = new Map<string, LigneResultat>();
  for (const l of lignes) {
    if (!partieFiable(l)) continue;
    const avant = derniere.get(l.uid);
    if (!avant || (avant.date ?? Infinity) < (l.date ?? Infinity)) derniere.set(l.uid, l);
  }
  const bilan: BilanNotion[] = NOTIONS_ILE.map((n) => ({ id: n.id, nom: n.nom, bonnes: 0, total: 0, eleves: 0, faibles: 0 }));
  for (const l of derniere.values()) {
    l.reponses.forEach((t, k) => {
      if (!t) return;
      const x = bilan[k];
      x.bonnes += l.bonnes[k];
      x.total += t;
      x.eleves++;
      if (l.bonnes[k] / t < SEUIL_MAITRISE) x.faibles++;
    });
  }
  const taux = (x: BilanNotion) => (x.total ? x.bonnes / x.total : 2);
  return { eleves: derniere.size, notions: bilan.sort((a, b) => taux(a) - taux(b)) };
}

/** Pourcentage arrondi, ou null s'il n'y a aucune réponse. */
export function pourcentage(bonnes: number, total: number): number | null {
  return total ? Math.round((100 * bonnes) / total) : null;
}

/** « 12:34 » ou « 1:02:03 » ; « — » pour une épreuve non réussie (0). */
export function formaterDuree(secondes: number): string {
  if (!secondes) return "—";
  const s = Math.floor(secondes);
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = s % 60;
  const deux = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${deux(m)}:${deux(sec)}` : `${m}:${deux(sec)}`;
}

/** « 2026-12-15 14:05 », en heure locale. */
export function dateHeure(ms: number | null): string {
  if (ms === null) return "";
  const d = new Date(ms), deux = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())} ${deux(d.getHours())}:${deux(d.getMinutes())}`;
}

export function mention(l: LigneResultat): string {
  return [l.verification ? "Mode vérification" : "", l.retouchee ? "Sauvegarde modifiée" : ""].filter(Boolean).join(" · ");
}

export const totalBonnes = (l: LigneResultat) => l.bonnes.reduce((s, x) => s + x, 0);
export const totalReponses = (l: LigneResultat) => l.reponses.reduce((s, x) => s + x, 0);

/** Un champ de CSV : jamais de formule exécutée à l'ouverture, guillemets au besoin. */
export function champCsv(valeur: unknown): string {
  let s = String(valeur ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Fichier CSV pour Excel (Québec) : séparateur « ; », virgule décimale,
 * marque UTF-8 au début pour les accents, fins de ligne CRLF.
 */
export function versCsv(lignes: LigneResultat[]): string {
  const secondes = (t: number) => t.toFixed(1).replace(".", ",");
  const entete = [
    "Nom", "Temps total", ...EPREUVES_ILE.map((e) => e.nom), "Date", "Mention",
    "Temps total (secondes)", ...EPREUVES_ILE.map((e) => `${e.nom} (secondes)`),
    "Bonnes réponses", "Réponses",
    ...NOTIONS_ILE.flatMap((n) => [`${n.nom} : bonnes`, `${n.nom} : réponses`]),
  ];
  const rangees = lignes.map((l) => [
    l.nom, formaterDuree(l.temps), ...l.epreuves.map(formaterDuree), dateHeure(l.date), mention(l),
    secondes(l.temps), ...l.epreuves.map(secondes),
    totalBonnes(l), totalReponses(l),
    ...l.bonnes.flatMap((b, k) => [b, l.reponses[k]]),
  ]);
  return "\uFEFF" + [entete, ...rangees].map((r) => r.map(champCsv).join(";")).join("\r\n") + "\r\n";
}
