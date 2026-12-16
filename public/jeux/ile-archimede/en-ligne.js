// =====================================================================================================================
// en-ligne.js — tout ce qui passe par MathPratique.ca : le classement des 10 meilleurs temps, le résultat de chaque
// partie transmis à l'enseignant, et l'identité du joueur (connecté ou non, administrateur ou non).
//
// Le jeu ne parle jamais à Firebase lui-même. Il est affiché dans un iframe de même origine par la page du site
// /jeux/ile-archimede (src/pages/PageIleArchimede.tsx), à qui il demande tout par messages (postMessage) :
//   jeu → page : 'pret', 'classement', 'inscrire' { temps, pseudo? }, 'pseudo' { pseudo }, 'resultat' { resultat },
//                'connexion' (mène à /connexion, puis ramène au jeu), 'resultats' (administrateur : page des résultats)
//   page → jeu : 'etat' { disponible, connecte, compte, nomCompte, admin, classement },
//                'reponse' { id, ok, raison?, message?, etat }
// Dans les deux sens, un message n'est pris en compte que s'il vient de la même origine et de la bonne fenêtre ;
// tout le reste est ignoré. Ce sont les règles Firestore qui protègent les données : une page qui mentirait ne
// pourrait écrire que ce que les règles acceptent, et seul le compte administrateur du site lit les résultats.
// Les données reçues de la page sont copiées champ par champ, avec les bons types, et toujours affichées en texte.
// =====================================================================================================================

import { EPREUVES, NOMS_NOTIONS } from './config.js';

const $ = id => document.getElementById(id);
const CANAL = 'mathpratique:jeu';                 // identique dans src/jeux/ile-archimede/usePontIle.ts
const JEU = 'ile-archimede';
const TAILLE_TOP = 10;
export const TEMPS_MIN_CLASSEMENT = 300;          // 5 minutes : même borne que firestore.rules et src/jeux/ile-archimede/regles.ts
export const TEMPS_MIN_EPREUVE = 8;               // en deçà, le temps d'une épreuve n'est pas plausible (secondes)
const TEMPS_MAX_CLASSEMENT = 36000;               // 10 heures
const TEMPS_MAX = 360000;                         // 100 heures : borne des résultats
const NOTIONS = Object.keys(NOMS_NOTIONS);        // ordre fixe : les compteurs sont rangés dans cet ordre
export const DELAI_CONNEXION = 30 * 60 * 1000;    // partie jouée sans être connecté : délai pour la réclamer (ms)

// Sceau : empreinte de la sauvegarde locale. Retouchée à la main, elle ne correspond plus à son sceau : la partie
// reste jouable, mais elle est marquée « retouchée » (pas de classement, mention dans les résultats).
export function sceau(...valeurs) {
  const s = 'ia.ci.2026.sceau|' + JSON.stringify(valeurs);
  let h1 = 0xdeadbeef ^ s.length, h2 = 0x41c6ce57 ^ s.length;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(36) + '-' + (h1 >>> 0).toString(36);
}

// Pseudonyme (20 caractères au plus) ou nom d'élève (81), sans balises ni caractères de contrôle
export function nettoyerNom(texte, max = 20) {
  return String(texte ?? '').replace(/<[^>]*>/g, '').replace(/[<>]/g, '').replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ').trim().slice(0, max).trim();
}

// Identifiant d'une partie : 12 lettres ou chiffres (l'adresse du résultat est <compte>_<identifiant>)
export function nouvelIdPartie() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const octets = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(octets, o => alphabet[o % alphabet.length]).join('');
}

function formatTemps(s) {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}
const texteDate = date => date ? new Date(date).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const rangTexte = n => (n === 1 ? '1er' : `${n}e`);
const arrondi = t => Math.round(t * 10) / 10;

/* ---------------------------------------------- pont avec la page du site ---------------------------------------------- */

const Pont = {
  dansLeSite: window.parent !== window,
  attentes: new Map(), prochainId: 1,

  demarrer() {
    addEventListener('message', e => this.recevoir(e));
    this.envoyer('pret');                     // la page répond par l'état de connexion et le classement
  },
  envoyer(type, donnees = {}) {
    if (this.dansLeSite) window.parent.postMessage({ canal: CANAL, jeu: JEU, type, ...donnees }, location.origin);
  },
  // Demande à la page ; la promesse se résout avec sa réponse (ou un échec après 15 s)
  demander(type, donnees = {}) {
    if (!this.dansLeSite) return Promise.resolve({ ok: false, raison: 'hors-site' });
    const id = this.prochainId++;
    return new Promise(resoudre => {
      const delai = setTimeout(() => { this.attentes.delete(id); resoudre({ ok: false, raison: 'delai' }); }, 15000);
      this.attentes.set(id, reponse => { clearTimeout(delai); resoudre(reponse); });
      this.envoyer(type, { id, ...donnees });
    });
  },
  recevoir(e) {
    if (e.origin !== location.origin || e.source !== window.parent) return;   // autre origine ou autre fenêtre : ignoré
    const m = e.data;
    if (!m || typeof m !== 'object' || m.canal !== CANAL || m.jeu !== JEU) return;
    if (m.etat && typeof m.etat === 'object') prendreEtat(m.etat);
    if (m.type === 'reponse' && this.attentes.has(m.id)) {
      const suite = this.attentes.get(m.id);
      this.attentes.delete(m.id);
      suite({ ok: m.ok === true, raison: typeof m.raison === 'string' ? m.raison : '', message: typeof m.message === 'string' ? m.message.slice(0, 300) : '' });
    }
  },
};

// Ce que la page dit du joueur et du classement ; `connu` passe à vrai au premier état reçu
const Etat = {
  connu: false, disponible: false, connecte: false, compte: null, nomCompte: '', admin: false,
  top: [], moi: null, classementCharge: false,
};
let attenteEtat = null;
const etatConnu = new Promise(r => { attenteEtat = r; });

// Copie défensive de l'état envoyé par la page : seulement les champs attendus, avec les bons types
function prendreEtat(e) {
  const nombre = v => (Number.isFinite(v) ? v : null);
  const avant = { connecte: Etat.connecte, compte: Etat.compte, admin: Etat.admin };
  Etat.disponible = e.disponible === true;
  Etat.connecte = e.connecte === true;
  Etat.compte = Etat.connecte && typeof e.compte === 'string' && /^[A-Za-z0-9]{1,128}$/.test(e.compte) ? e.compte : null;
  Etat.nomCompte = Etat.connecte ? nettoyerNom(e.nomCompte, 81) : '';
  Etat.admin = Etat.connecte && e.admin === true;
  if (e.classement && Array.isArray(e.classement.top)) {
    Etat.top = e.classement.top.slice(0, TAILLE_TOP)
      .map(l => ({ pseudo: nettoyerNom(l?.pseudo) || 'Anonyme', temps: nombre(l?.temps), date: nombre(l?.date), moi: l?.moi === true }))
      .filter(l => l.temps !== null);
    const moi = e.classement.moi;
    Etat.moi = moi && nombre(moi.temps) !== null ? { pseudo: nettoyerNom(moi.pseudo), temps: moi.temps, rang: nombre(moi.rang) } : null;
    Etat.classementCharge = true;
  } else if (!Etat.connecte) Etat.moi = null;
  const premier = !Etat.connu;
  Etat.connu = true;
  attenteEtat();
  if (premier || avant.connecte !== Etat.connecte || avant.compte !== Etat.compte || avant.admin !== Etat.admin) EnLigne.surIdentite?.();
  if (partieFinie) { adopter(partieFinie); classable = partieClassable(partieFinie); }
  // Une partie terminée dont le résultat n'est pas parti : on réessaie dès que le joueur est connecté
  if (Etat.connecte && partieFinie?.terminee && !partieFinie.transmis && ['aucune', 'non-connecte', 'echouee'].includes(Transmission.etat)) transmettre(partieFinie);
  dessinerTout();
}

// Écran ouvert depuis l'écran titre : on cache le titre, et on le remet en sortant
function ouvrirDepuisTitre(id) { $('ecran-titre').hidden = true; $(id).hidden = false; }
function fermerVersTitre(id) { $(id).hidden = true; if (EnLigne.enTitre()) $('ecran-titre').hidden = false; }
function afficherEtat(el, texte) { el.textContent = texte; el.hidden = !texte; }

/* ---------------------------------------------- classement ---------------------------------------------- */

function texteEtatClassement() {
  if (!Pont.dansLeSite) return 'Le classement se consulte sur MathPratique.ca.';
  if (!Etat.connu) return 'Connexion au classement…';
  if (!Etat.disponible) return 'Le classement n’est pas disponible pour le moment. Le jeu fonctionne normalement.';
  if (!Etat.connecte) return 'Pour inscrire tes temps, connecte-toi avec ton compte MathPratique.';
  return '';
}

// Les 10 meilleurs temps ; la ligne du joueur est mise en évidence et, s'il est plus loin, son rang s'affiche dessous
function dessinerTableau(tbody, noteRang) {
  tbody.replaceChildren();
  if (!Etat.top.length) {
    const tr = document.createElement('tr'), td = document.createElement('td');
    td.colSpan = 4; td.className = 'vide';
    td.textContent = Etat.classementCharge ? 'Aucun temps pour l’instant. Ouvre le coffre pour inscrire le tien !' : 'Chargement du classement…';
    tr.append(td); tbody.append(tr);
  }
  Etat.top.forEach((l, k) => {
    const tr = document.createElement('tr');
    if (l.moi) tr.className = 'moi';
    [String(k + 1), l.pseudo, formatTemps(l.temps), texteDate(l.date)].forEach((texte, c) => {
      const td = document.createElement('td');
      td.className = ['rang', 'nom', 'duree', 'date'][c];
      td.textContent = texte;
      tr.append(td);
    });
    tbody.append(tr);
  });
  const horsTop = Etat.moi && !Etat.top.some(l => l.moi) ? Etat.moi : null;
  noteRang.textContent = horsTop && horsTop.rang ? `Ton meilleur temps : ${formatTemps(horsTop.temps)}, sous le pseudonyme « ${horsTop.pseudo} ». Tu es ${rangTexte(horsTop.rang)} au classement.` : '';
  noteRang.hidden = !noteRang.textContent;
}

// Écran titre : pseudonyme du joueur au classement, ou invitation à se connecter
function dessinerInfoTitre() {
  const zone = $('info-classement');
  zone.replaceChildren();
  if (!Pont.dansLeSite || !Etat.connu || !Etat.disponible) { zone.hidden = true; return; }
  zone.hidden = false;
  const texte = document.createElement('span');
  if (!Etat.connecte) {
    texte.textContent = 'Tu n’es pas connecté : tes résultats ne seront pas enregistrés.';
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'lien'; b.textContent = 'Me connecter';
    b.addEventListener('click', () => EnLigne.connexion());
    zone.append(texte, b);
    return;
  }
  if (Etat.moi) {
    texte.textContent = `Ton pseudonyme au classement : ${Etat.moi.pseudo}`;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'lien'; b.textContent = 'Changer';
    b.addEventListener('click', () => ouvrirPseudo('ecran-titre'));
    zone.append(texte, b);
  } else {
    texte.textContent = 'Connecté : ton résultat sera transmis à ton enseignant.';
    zone.append(texte);
  }
}

function dessinerEcranClassement() {
  if ($('ecran-classement').hidden) return;
  dessinerTableau($('tableau-classement').tBodies[0], $('rang-classement'));
  afficherEtat($('etat-classement'), texteEtatClassement());
  $('btn-pseudo-classement').hidden = !(Etat.connecte && Etat.moi);
  $('btn-connexion-classement').hidden = !(Pont.dansLeSite && Etat.connu && Etat.disponible && !Etat.connecte);
}

// Pseudonyme : écran à part (depuis le titre ou le classement) ; on ne change que celui d'un temps déjà inscrit
let retourPseudo = 'ecran-titre';
function ouvrirPseudo(depuis) {
  retourPseudo = depuis;
  $(depuis).hidden = true;
  $('champ-pseudo').value = Etat.moi?.pseudo ?? '';
  $('erreur-pseudo').hidden = true;
  $('ecran-pseudo').hidden = false;
  setTimeout(() => $('champ-pseudo').focus(), 50);
}
function fermerPseudo() {
  $('ecran-pseudo').hidden = true;
  if (retourPseudo === 'ecran-titre' && !EnLigne.enTitre()) return;
  $(retourPseudo).hidden = false;
  dessinerTout();
}

/* ---------------------------------------------- résultat transmis à l'enseignant ---------------------------------------------- */

// Une partie commencée sans être connecté n'appartient à aucun compte. Elle ne revient qu'au compte qui se connecte
// avec le bouton « Me connecter » de SON écran de fin, et dans les 30 minutes. Sans cette condition, sur un
// ordinateur partagé, la partie d'un joueur non connecté, restée dans le navigateur, partirait avec son nom sous le
// compte de la prochaine personne qui se connecte, alors que le jeu lui avait dit que rien ne serait enregistré.
export function adopter(d, maintenant = Date.now()) {
  if (!d || d.compte || !Etat.connecte || !Etat.compte) return false;
  const ecart = maintenant - d.connexionDemandee;
  if (!Number.isFinite(ecart) || ecart < 0 || ecart > DELAI_CONNEXION) return false;
  d.compte = Etat.compte;
  delete d.connexionDemandee;
  EnLigne.sauver?.(d);
  return true;
}

// Une partie compte pour le classement si elle a été jouée sans le mode vérification, sans retouche de la
// sauvegarde, par le compte connecté, avec un temps plausible pour chacune des six épreuves et pour l'ensemble.
// Une partie sans compte peut encore y entrer tant que personne n'est connecté (le joueur est invité à se connecter).
export function partieClassable(d) {
  return !!d && !d.verification && !d.retouchee && (d.compte ? d.compte === Etat.compte : !Etat.connecte)
    && (d.tempsFinal ?? 0) >= TEMPS_MIN_CLASSEMENT && (d.tempsFinal ?? 0) <= TEMPS_MAX_CLASSEMENT
    && EPREUVES.every(e => { const r = d.epreuves[e.id]; return r?.reussie && !r.essai && r.temps >= TEMPS_MIN_EPREUVE; });
}

// Le résultat, tel que la page l'écrit (elle y ajoute le compte et la date du serveur)
export function resultatDe(d) {
  const borne = (v, max) => Math.min(max, Math.max(0, Number.isFinite(v) ? v : 0));
  const entier = v => Math.min(1000, Math.max(0, Math.floor(Number(v) || 0)));
  const bonnes = NOTIONS.map(n => entier(d.stats?.[n]?.bonnes));
  const reponses = NOTIONS.map((n, k) => Math.max(bonnes[k], entier(d.stats?.[n]?.total)));
  return {
    idPartie: d.id,
    nom: nettoyerNom(`${d.prenom ?? ''} ${d.nom ?? ''}`, 81) || 'Sans nom',
    temps: arrondi(borne(d.tempsFinal ?? d.temps, TEMPS_MAX)),
    epreuves: EPREUVES.map(e => { const r = d.epreuves?.[e.id]; return r?.reussie ? arrondi(borne(r.temps, TEMPS_MAX)) : 0; }),
    bonnes, reponses,
    verification: !!d.verification,
    retouchee: !!d.retouchee,
  };
}

// 'aucune' | 'encours' | 'reussie' | 'echouee' | 'non-connecte' | 'sans-compte' | 'autre-compte' | 'hors-site'
const Transmission = { etat: 'aucune', message: '' };

async function transmettre(d) {
  if (!d) return;
  if (d.transmis) { Transmission.etat = 'reussie'; dessinerFin(); return; }
  if (!Pont.dansLeSite) { Transmission.etat = 'hors-site'; dessinerFin(); return; }
  await Promise.race([etatConnu, new Promise(r => setTimeout(r, 5000))]);
  if (!Etat.connecte) { Transmission.etat = 'non-connecte'; dessinerFin(); return; }
  if (adopter(d) && d === partieFinie) classable = partieClassable(d);
  if (!d.compte) { Transmission.etat = 'sans-compte'; dessinerFin(); return; }
  if (d.compte !== Etat.compte) { Transmission.etat = 'autre-compte'; dessinerFin(); return; }
  if (Transmission.etat === 'encours') return;
  if (!/^[A-Za-z0-9]{12}$/.test(d.id ?? '')) { d.id = nouvelIdPartie(); EnLigne.sauver?.(d); }
  Transmission.etat = 'encours'; Transmission.message = ''; dessinerFin();
  const r = await Pont.demander('resultat', { resultat: resultatDe(d) });
  if (r.ok) { d.transmis = true; EnLigne.sauver?.(d); Transmission.etat = 'reussie'; }
  else { Transmission.etat = r.raison === 'non-connecte' ? 'non-connecte' : 'echouee'; Transmission.message = r.message; }
  dessinerFin();
}

/* ---------------------------------------------- écran de fin ---------------------------------------------- */

let partieFinie = null;        // données de la dernière partie gagnée
let classable = false;

async function inscrireTemps(pseudo) {
  if (!partieFinie || !classable || partieFinie.inscrite || !Etat.connecte) return { ok: false };
  const r = await Pont.demander('inscrire', { temps: arrondi(partieFinie.tempsFinal), ...(pseudo !== undefined ? { pseudo } : {}) });
  if (r.ok) { partieFinie.inscrite = true; EnLigne.sauver?.(partieFinie); }
  return r;
}

function dessinerFin() {
  if (!partieFinie) return;
  const p = $('transmission');
  p.className = 'transmission ' + (Transmission.etat === 'reussie' ? 'reussie' : ['echouee', 'non-connecte', 'sans-compte', 'autre-compte', 'hors-site'].includes(Transmission.etat) ? 'echouee' : '');
  p.textContent = {
    aucune: '',
    encours: 'Envoi de ton résultat à ton enseignant…',
    reussie: 'Ton résultat a été transmis à ton enseignant.',
    echouee: `Ton résultat n’a pas pu être transmis. ${Transmission.message || 'Vérifie ta connexion Internet, puis réessaie.'}`,
    'non-connecte': 'Tu n’es pas connecté : ton résultat n’est pas enregistré. Pour le transmettre à ton enseignant, connecte-toi dans les 30 minutes avec le bouton « Me connecter ».',
    'sans-compte': 'Cette partie a été commencée sans être connecté : son résultat n’est pas transmis.',
    'autre-compte': 'Cette partie a été commencée avec un autre compte MathPratique : son résultat n’est pas transmis.',
    'hors-site': 'Ton résultat n’est enregistré que si tu joues sur MathPratique.ca.',
  }[Transmission.etat];
  p.hidden = !p.textContent;
  $('btn-retransmettre').hidden = Transmission.etat !== 'echouee';
  $('btn-connexion-fin').hidden = Transmission.etat !== 'non-connecte';

  const bloc = $('bloc-victoire');
  bloc.hidden = !Pont.dansLeSite;
  $('defile-victoire').hidden = !Etat.disponible;
  $('form-pseudo-fin').hidden = !(classable && Etat.connecte && Etat.disponible && !Etat.moi && !partieFinie.inscrite);
  if (Etat.disponible) dessinerTableau($('tableau-victoire').tBodies[0], $('rang-victoire'));
  else $('rang-victoire').hidden = true;
  let etat = texteEtatClassement();
  if (!classable) {
    etat = partieFinie.verification ? 'Partie en mode vérification : son temps ne va pas au classement.'
      : partieFinie.compte && partieFinie.compte !== Etat.compte ? 'Partie commencée avec un autre compte : son temps ne va pas au classement.'
        : !partieFinie.compte && Etat.connecte ? 'Partie commencée sans être connecté : son temps ne va pas au classement.'
          : 'Cette partie ne peut pas entrer au classement (temps invraisemblable ou sauvegarde modifiée).';
  } else if (partieFinie.inscrite && !etat) etat = 'Ton temps est inscrit au classement.';
  afficherEtat($('etat-victoire'), etat);
}

/* ---------------------------------------------- branchement ---------------------------------------------- */

function dessinerTout() { dessinerInfoTitre(); dessinerEcranClassement(); dessinerFin(); }

export const EnLigne = {
  enTitre: () => true,         // remplacé par commun.js : l'écran titre est-il l'écran courant ?
  sauver: null,                // remplacé par commun.js : enregistre la partie donnée
  surIdentite: null,           // remplacé par commun.js : la connexion ou le rôle a changé

  demarrer({ enTitre, sauver, surIdentite } = {}) {
    if (enTitre) this.enTitre = enTitre;
    if (sauver) this.sauver = sauver;
    if (surIdentite) this.surIdentite = surIdentite;
    brancher();
    Pont.demarrer();
    dessinerTout();
  },

  // Attend l'état de la page (au plus `ms` millisecondes) ; vrai s'il est connu
  async attendreIdentite(ms = 4000) {
    if (!Pont.dansLeSite) return false;
    await Promise.race([etatConnu, new Promise(r => setTimeout(r, ms))]);
    return Etat.connu;
  },
  connexion() { Pont.envoyer('connexion'); },

  // Le coffre vient de s'ouvrir : résultat à l'enseignant, puis classement si la partie le permet
  async finDePartie(d) {
    partieFinie = d; adopter(d); classable = partieClassable(d);
    Transmission.etat = 'aucune';
    transmettre(d);
    if (classable && Etat.connecte && Etat.moi && !d.inscrite) await inscrireTemps();
    dessinerFin();
  },

  // Écran de fin (après la fête) : redessiné avec l'état de la transmission et le classement
  afficherFin(d) {
    if (partieFinie !== d) { partieFinie = d; adopter(d); classable = partieClassable(d); if (!d.transmis && Transmission.etat === 'aucune') transmettre(d); }
    dessinerFin();
  },

  // Partie gagnée dont le résultat n'est pas parti (page fermée pendant la fête, réseau, connexion) : nouvel essai
  rattraper(d) { if (d?.terminee && !d.transmis) { partieFinie = d; adopter(d); classable = partieClassable(d); transmettre(d); } },

  get dansLeSite() { return Pont.dansLeSite; },
  get connecte() { return Etat.connecte; },
  get compte() { return Etat.compte; },
  get nomCompte() { return Etat.nomCompte; },
  get admin() { return Etat.admin; },
  // pour les essais locaux
  get transmission() { return Transmission.etat; },
  get etat() { return { ...Etat }; },
};

let branche = false;
function brancher() {
  if (branche) return; branche = true;
  $('btn-classement').addEventListener('click', () => {
    ouvrirDepuisTitre('ecran-classement'); dessinerEcranClassement();
    Pont.demander('classement').then(dessinerTout);
  });
  $('btn-retour-classement').addEventListener('click', () => fermerVersTitre('ecran-classement'));
  $('btn-pseudo-classement').addEventListener('click', () => ouvrirPseudo('ecran-classement'));
  $('btn-connexion-classement').addEventListener('click', () => EnLigne.connexion());
  $('btn-annuler-pseudo').addEventListener('click', fermerPseudo);
  $('form-pseudo').addEventListener('submit', async e => {
    e.preventDefault();
    const pseudo = nettoyerNom($('champ-pseudo').value);
    if (!pseudo) { afficherEtat($('erreur-pseudo'), 'Choisis un pseudonyme d’au moins un caractère.'); return; }
    const r = await Pont.demander('pseudo', { pseudo });
    if (r.ok) fermerPseudo();
    else afficherEtat($('erreur-pseudo'), r.message || 'Le pseudonyme n’a pas pu être enregistré. Réessaie dans un moment.');
  });
  $('form-pseudo-fin').addEventListener('submit', async e => {
    e.preventDefault();
    const pseudo = nettoyerNom($('champ-pseudo-fin').value);
    if (!pseudo || !partieFinie) return;
    const r = await inscrireTemps(pseudo);
    afficherEtat($('erreur-pseudo-fin'), r.ok ? '' : r.message || 'Ton temps n’a pas pu être inscrit. Réessaie dans un moment.');
    dessinerFin();
  });
  $('btn-retransmettre').addEventListener('click', () => { if (partieFinie) transmettre(partieFinie); });
  // Le joueur réclame lui-même, depuis l'écran de fin de sa partie, qu'elle soit transmise : elle reviendra au
  // compte qui se connecte dans les 30 minutes (voir adopter)
  $('btn-connexion-fin').addEventListener('click', () => {
    if (partieFinie && !partieFinie.compte && !partieFinie.transmis) {
      partieFinie.connexionDemandee = Date.now();
      EnLigne.sauver?.(partieFinie);
    }
    EnLigne.connexion();
  });
  $('btn-resultats').addEventListener('click', () => { if (Etat.admin) Pont.envoyer('resultats'); });
}
