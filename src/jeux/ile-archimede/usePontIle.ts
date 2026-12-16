// ===========================================================================
//  Pont entre la page /jeux/ile-archimede et le jeu (iframe de même origine).
// ===========================================================================
//
// Même mécanique que usePontJeu (jardin des dérivées), qui n'est pas touché ;
// l'île y ajoute l'identité du joueur et le résultat pour l'enseignant.
// Le jeu (public/jeux/ile-archimede/) ne contient ni configuration ni code
// Firebase. Il demande, par messages entre fenêtres :
//   'pret'        → la page répond 'etat' (connexion, rôle, classement)
//   'classement'  → 'reponse' avec le classement à jour
//   'inscrire'    → { temps, pseudo? } : inscrit un temps (5 minutes au moins)
//   'pseudo'      → { pseudo } : change le pseudonyme
//   'resultat'    → { resultat } : enregistre le résultat d'une partie terminée
//   'connexion'   → la page mène à /connexion, puis ramène au jeu
//   'resultats'   → (administrateur) la page mène à /jeux/ile-archimede/resultats
// et la page lui envoie 'etat' quand la connexion change.
//
// Sécurité : dans les deux sens, un message n'est pris en compte que s'il
// vient de la même origine (event.origin) et de la bonne fenêtre (l'iframe du
// jeu) ; tout le reste est ignoré. Les envois précisent l'origine du site
// comme destinataire. Ce sont les règles Firestore qui décident de ce qui
// s'écrit et de qui lit : un message trafiqué ne peut rien de plus qu'un
// joueur connecté dans la console de son navigateur. Le drapeau « admin »
// envoyé au jeu n'ouvre que le mode vérification du jeu : il ne donne accès
// à aucune donnée.

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { User } from "firebase/auth";
import { useLocation, useNavigate } from "react-router-dom";
import { chargerFirebase } from "../../firebase/config";
import { useAuth } from "../../firebase/useAuth";
import { UID_ADMINISTRATEUR } from "../../devoirs/regles";
import { changerPseudo, inscrireTemps, lireClassement, type DonneesClassement, type ResultatEcriture } from "../classement";
import { idResultat, tempsClassementValide, verifierResultat } from "./regles";
import { envoyerResultat } from "./resultats";

/** Identique dans le jeu (constante CANAL de en-ligne.js) : un test le vérifie. */
export const CANAL_ILE = "mathpratique:jeu";
/** Identifiant du jeu dans les messages, le classement et les résultats. */
export const JEU_ILE = "ile-archimede";

const MESSAGE_ERREUR = "L’inscription n’a pas fonctionné. Réessaie dans un moment.";
const MESSAGE_NON_CONNECTE = "Connecte-toi avec ton compte MathPratique pour enregistrer ton résultat.";
const MESSAGE_ENVOI = "Le serveur n’a pas accepté ton résultat. Réessaie dans un moment.";
const MESSAGE_EN_ATTENTE = "Tu sembles hors ligne : ton résultat partira dès que la connexion Internet reviendra.";

type Message = {
  canal?: unknown; jeu?: unknown; type?: unknown; id?: unknown; temps?: unknown; pseudo?: unknown; resultat?: unknown;
};
type Lecture = { donnees: DonneesClassement | null; erreur: boolean };
type Reponse = { ok: boolean; raison?: string; message?: string };

const estAdmin = (compte: User | null) => compte !== null && compte.uid === UID_ADMINISTRATEUR;

/** Ce que le jeu sait du joueur : rien de plus que ce qu'il lui faut. */
function etatPourLeJeu(disponible: boolean, compte: User | null, classement: DonneesClassement | null) {
  return {
    disponible,
    connecte: compte !== null,
    compte: compte?.uid ?? null,
    nomCompte: compte?.displayName ?? "",
    admin: estAdmin(compte),
    classement,
  };
}

/**
 * Branche le pont pour l'île, affichée dans `iframe`. Lit aussi le classement
 * pour la page elle-même (tableau sous le jeu).
 */
export function usePontIle(iframe: RefObject<HTMLIFrameElement | null>) {
  const { utilisateur, chargement, disponible } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const uid = utilisateur?.uid ?? null;
  const [donnees, setDonnees] = useState<DonneesClassement | null>(null);
  const [erreur, setErreur] = useState(false);
  // Envois de résultats en cours, par document : un deuxième essai attend le premier au lieu d'écrire deux fois
  const envois = useRef(new Map<string, Promise<Reponse>>());

  const envoyer = useCallback(
    (message: Record<string, unknown>) => {
      const fenetre = iframe.current?.contentWindow;
      if (fenetre) fenetre.postMessage({ canal: CANAL_ILE, jeu: JEU_ILE, ...message }, window.location.origin);
    },
    [iframe],
  );

  // Lit le classement avec le compte connecté à l'instant de la lecture (sans toucher à l'état React)
  const lire = useCallback(async (): Promise<Lecture> => {
    const services = await chargerFirebase();
    if (!services) return { donnees: null, erreur: false };
    try {
      return { donnees: await lireClassement(services.db, JEU_ILE, services.auth.currentUser?.uid ?? null), erreur: false };
    } catch (e) {
      console.warn("[classement] lecture impossible", e);
      return { donnees: null, erreur: true };
    }
  }, []);

  // Retient une lecture pour le tableau de la page ; rend le classement lu
  const retenir = useCallback((l: Lecture) => {
    if (l.donnees) setDonnees(l.donnees);
    setErreur(l.erreur);
    return l.donnees;
  }, []);

  // Messages du jeu
  useEffect(() => {
    async function surMessage(e: MessageEvent) {
      if (e.origin !== window.location.origin) return;                       // autre origine : ignoré
      const fenetre = iframe.current?.contentWindow;
      if (!fenetre || e.source !== fenetre) return;                          // autre fenêtre : ignorée
      const m = e.data as Message;
      if (!m || typeof m !== "object" || m.canal !== CANAL_ILE || m.jeu !== JEU_ILE) return;

      if (m.type === "connexion") {
        navigate("/connexion", { state: { retour: pathname } });
        return;
      }
      const services = await chargerFirebase();
      const compte = services?.auth.currentUser ?? null;
      const etat = (classement: DonneesClassement | null) => etatPourLeJeu(!!services, compte, classement);

      if (m.type === "resultats") {
        if (estAdmin(compte)) navigate("/jeux/ile-archimede/resultats");
        return;
      }
      if (m.type === "pret") {
        envoyer({ type: "etat", etat: etat(retenir(await lire())) });
        return;
      }
      if (typeof m.id !== "number") return;
      if (m.type === "classement") {
        const c = retenir(await lire());
        envoyer({ type: "reponse", id: m.id, ok: c !== null, etat: etat(c) });
        return;
      }
      if (m.type === "inscrire" || m.type === "pseudo") {
        let r: ResultatEcriture;
        if (!services || !compte) {
          r = { ok: false, raison: "non-connecte", message: "Connecte-toi avec ton compte MathPratique pour inscrire ton temps." };
        } else if (m.type === "inscrire" && !tempsClassementValide(m.temps)) {
          r = { ok: false, raison: "temps-invalide", message: "Ce temps ne peut pas être inscrit au classement." };
        } else {
          try {
            r = m.type === "inscrire"
              ? await inscrireTemps(services.db, JEU_ILE, compte.uid, m.temps, "pseudo" in m ? m.pseudo : undefined)
              : await changerPseudo(services.db, JEU_ILE, compte.uid, m.pseudo);
          } catch (err) {
            console.warn("[classement] écriture refusée", err);
            r = { ok: false, raison: "erreur", message: MESSAGE_ERREUR };
          }
        }
        envoyer({ type: "reponse", id: m.id, ...r, etat: etat(retenir(await lire())) });
        return;
      }
      if (m.type === "resultat") {
        let r: Reponse;
        const verdict = verifierResultat(m.resultat);
        if (!verdict.ok) r = { ok: false, raison: "invalide", message: verdict.message };
        else if (!services || !compte) r = { ok: false, raison: "non-connecte", message: MESSAGE_NON_CONNECTE };
        else {
          const cle = idResultat(compte.uid, verdict.idPartie);
          let envoi = envois.current.get(cle);
          if (!envoi) {
            envoi = envoyerResultat(services.db, compte.uid, verdict.idPartie, verdict.resultat)
              .then((issue): Reponse =>
                issue === "en-attente" ? { ok: false, raison: "en-attente", message: MESSAGE_EN_ATTENTE } : { ok: true })
              .catch((err): Reponse => {
                console.warn("[résultats] écriture refusée", err);
                return { ok: false, raison: "erreur", message: MESSAGE_ENVOI };
              })
              .finally(() => envois.current.delete(cle));
            envois.current.set(cle, envoi);
          }
          r = await envoi;
        }
        envoyer({ type: "reponse", id: m.id, ...r, etat: etat(null) });
      }
    }
    window.addEventListener("message", surMessage);
    return () => window.removeEventListener("message", surMessage);
  }, [iframe, envoyer, lire, retenir, navigate, pathname]);

  // Connexion connue ou changée : classement relu, et le jeu en est informé
  useEffect(() => {
    if (chargement) return;
    let annule = false;
    lire().then((l) => {
      if (annule) return;
      const c = retenir(l);
      envoyer({ type: "etat", etat: etatPourLeJeu(disponible, utilisateur, c) });
    });
    return () => {
      annule = true;
    };
  }, [uid, utilisateur, chargement, disponible, lire, retenir, envoyer]);

  return { donnees, erreur, disponible, connecte: uid !== null, admin: estAdmin(utilisateur), chargement };
}
