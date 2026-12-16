// ===========================================================================
//  L'île d'Archimède — résultats pour l'enseignant (couche Firestore).
// ===========================================================================
//
// Un document par partie terminée :
//   resultatsJeux/ile-archimede/parties/{uid}_{idPartie}
//   = { uid, nom, temps, epreuves[6], bonnes[6], reponses[6], verification, retouchee, date }
// Les règles Firestore (bloc « L'île d'Archimède : résultats ») laissent
// l'élève connecté AJOUTER ses propres résultats et relire un de ses
// documents par son adresse exacte (pour ne pas l'envoyer deux fois). Il ne
// peut ni les modifier, ni les supprimer, ni parcourir la collection. Seul le
// compte administrateur du site les lit tous.

import type { Firestore, Unsubscribe } from "firebase/firestore";
import { idResultat, versLigneResultat, type LigneResultat, type ResultatIle } from "./regles";

const COLLECTION = ["resultatsJeux", "ile-archimede", "parties"] as const;

export type Envoi = "cree" | "deja" | "en-attente";

/**
 * Écrit le résultat d'une partie. Si le document existe déjà (même partie
 * renvoyée après une coupure), rien n'est réécrit : les règles refuseraient
 * d'ailleurs toute modification. « en-attente » : le document n'existe pour
 * l'instant que dans le cache du navigateur (hors ligne), il partira au retour
 * de la connexion.
 */
export async function envoyerResultat(db: Firestore, uid: string, idPartie: string, resultat: ResultatIle): Promise<Envoi> {
  const { doc, getDoc, serverTimestamp, setDoc } = await import("firebase/firestore");
  const ref = doc(db, ...COLLECTION, idResultat(uid, idPartie));
  try {
    const s = await getDoc(ref);
    if (s.exists()) return s.metadata.hasPendingWrites ? "en-attente" : "deja";
  } catch {
    // Hors ligne sans copie en cache : on tente l'écriture, qui attendra la connexion
  }
  await setDoc(ref, { uid, ...resultat, date: serverTimestamp() });
  return "cree";
}

/** Écoute en direct toute la collection (compte administrateur seulement). */
export async function abonnerResultats(
  db: Firestore,
  rappel: (lignes: LigneResultat[], depuisLeServeur: boolean) => void,
  surErreur: (e: unknown) => void,
): Promise<Unsubscribe> {
  const { collection, onSnapshot } = await import("firebase/firestore");
  return onSnapshot(
    collection(db, ...COLLECTION),
    { includeMetadataChanges: true },
    (instantane) => {
      const lignes: LigneResultat[] = [];
      for (const d of instantane.docs) {
        const data = d.data({ serverTimestamps: "estimate" });
        const date = data.date && typeof data.date.toMillis === "function" ? data.date.toMillis() : null;
        const l = versLigneResultat(d.id, data, date);
        if (l) lignes.push(l);
      }
      rappel(lignes, !instantane.metadata.fromCache);
    },
    surErreur,
  );
}
