// =====================================================================================================================
// questions.js — modèles de questions par notion, et vérification mathématique de chaque question générée.
//
// Module pur, sans dépendance : le jeu l'importe, et les tests Node aussi (outils/tester-questions.mjs).
//
// Une question :
//   { notion, niveau, modele, type, texte, formule, choix: [{ tex, bon, erreur, … }], methode }
//   - texte et methode : texte avec des formules entre $…$ ; formule : TeX affiché en grand ; choix[].tex : TeX.
//   - type 'primitive'  : choix[].F(x), q.f(x) l'intégrande. Vérifié par dérivation numérique.
//   - type 'valeur'     : choix[].valeur (fraction exacte), q.direct() recalcule la réponse par un autre chemin.
//   - type 'expression' : choix[].e(i, n), q.reference(i, n) la définition. Vérifié sur une grille de (i, n).
//   - type 'sigma'      : choix[] = { debut, fin, A, B } pour la somme de (A i + B) ; q.termes la suite affichée.
//   Chaque distracteur porte le nom de l'erreur d'élève qu'il représente (choix[].erreur), affiché après une
//   mauvaise réponse.
//
// Ajouter une notion : écrire ses modèles (fonction generer(h, niveau) qui rend une question ou null), les inscrire
// dans NOTIONS, puis la nommer dans config.js. Le moteur et la vérification ne changent pas.
// =====================================================================================================================

const T = String.raw;

// ------------------------------------------------- Hasard reproductible ---------------------------------------------

export function creerHasard(graine = (Math.random() * 2 ** 32) >>> 0) {
  let a = graine >>> 0;
  const r = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const h = {
    r,
    ent: (min, max) => min + Math.floor(r() * (max - min + 1)),
    choix: liste => liste[Math.floor(r() * liste.length)],
    signe: () => (r() < 0.5 ? -1 : 1),
    melanger(liste) {
      const l = liste.slice();
      for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
      return l;
    },
    pondere(liste) {   // liste d'objets { poids }
      const total = liste.reduce((s, o) => s + (o.poids ?? 1), 0);
      let x = r() * total;
      for (const o of liste) { x -= o.poids ?? 1; if (x < 0) return o; }
      return liste[liste.length - 1];
    },
  };
  return h;
}

// ------------------------------------------------- Fractions exactes ------------------------------------------------

function pgcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a || 1; }

export class Fr {
  constructor(n, d = 1) {
    if (d === 0) throw new Error('fraction : division par zéro');
    if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d)) throw new Error('fraction : entiers trop grands');
    if (d < 0) { n = -n; d = -d; }
    const g = pgcd(n, d);
    this.n = n / g; this.d = d / g;
  }
  static de(x) { return x instanceof Fr ? x : new Fr(x, 1); }
  plus(b) { b = Fr.de(b); return new Fr(this.n * b.d + b.n * this.d, this.d * b.d); }
  moins(b) { b = Fr.de(b); return new Fr(this.n * b.d - b.n * this.d, this.d * b.d); }
  fois(b) { b = Fr.de(b); return new Fr(this.n * b.n, this.d * b.d); }
  div(b) { b = Fr.de(b); return new Fr(this.n * b.d, this.d * b.n); }
  puiss(k) { let r = new Fr(1); for (let i = 0; i < k; i++) r = r.fois(this); return r; }
  neg() { return new Fr(-this.n, this.d); }
  abs() { return new Fr(Math.abs(this.n), this.d); }
  get v() { return this.n / this.d; }
  egal(b) { b = Fr.de(b); return this.n === b.n && this.d === b.d; }
  estEntier() { return this.d === 1; }
  estNul() { return this.n === 0; }
  tex() {
    if (this.d === 1) return String(this.n);
    return (this.n < 0 ? '-' : '') + T`\frac{${Math.abs(this.n)}}{${this.d}}`;
  }
}
const fr = (n, d = 1) => new Fr(n, d);

// Coefficient (positif) écrit devant une fonction : 1 → rien, 5 → 5, 8/3 → \frac{8}{3}
function coefTex(c) {
  if (c.n === 1 && c.d === 1) return '';
  return c.d === 1 ? String(c.n) : T`\frac{${c.n}}{${c.d}}`;
}

// ------------------------------------------------- Termes et sommes de termes ---------------------------------------
// Un terme = coefficient exact × « base » (fonction de x qui sait s'écrire en TeX avec son coefficient).

function xPuiss(r) {           // x^r pour r > 0
  if (r.egal(1)) return 'x';
  if (r.estEntier()) return `x^{${r.n}}`;
  if (r.egal(fr(1, 2))) return T`\sqrt{x}`;
  return `x^{${r.n}/${r.d}}`;
}
const cdot = (c, corps) => (coefTex(c) === '' ? corps : coefTex(c) + T`\cdot ` + corps);
const fracCoef = (c, num, den) => {   // \frac{c.n · num}{c.d · den}
  const haut = num === '' ? String(c.n) : (c.n === 1 ? num : `${c.n}` + (/^[0-9]/.test(num) ? T`\cdot ` : '') + num);
  const bas = c.d === 1 ? den : `${c.d}` + den;
  return T`\frac{${haut}}{${bas}}`;
};

export const B = {
  puiss(r) {
    r = Fr.de(r);
    return {
      cle: `p${r.n}/${r.d}`, r,
      exact: (b, v) => exactPuiss(r, b, v),
      f: x => (r.estEntier() ? x ** r.n : (x > 0 ? Math.pow(x, r.v) : NaN)),
      tex(c) {
        if (r.n === 0) return c.tex();
        // comme dans les notes : \frac{3x^{5}}{5} pour une puissance entière, \frac{4}{3}x^{3/2} sinon
        if (r.n > 0 && r.estEntier() && c.d > 1) return T`\frac{${c.n === 1 ? '' : c.n}${xPuiss(r)}}{${c.d}}`;
        if (r.n > 0) return coefTex(c) + xPuiss(r);
        const den = (c.d === 1 ? '' : String(c.d)) + xPuiss(r.abs());
        return T`\frac{${c.n}}{${den}}`;
      },
    };
  },
  lnAbs: { cle: 'lnabs', f: x => Math.log(Math.abs(x)), tex: c => coefTex(c) + T`\ln|x|` },
  sin: { cle: 'sin', f: Math.sin, tex: c => coefTex(c) + T`\sin(x)` },
  cos: { cle: 'cos', f: Math.cos, tex: c => coefTex(c) + T`\cos(x)` },
  exp: { cle: 'exp', f: Math.exp, tex: c => coefTex(c) + 'e^{x}' },
  arctan: { cle: 'atan', f: Math.atan, tex: c => coefTex(c) + T`\arctan(x)` },
  arcsin: { cle: 'asin', f: Math.asin, tex: c => coefTex(c) + T`\arcsin(x)` },
  arccos: { cle: 'acos', f: Math.acos, tex: c => coefTex(c) + T`\arccos(x)` },
  expA: a => ({ cle: `a${a}`, f: x => a ** x, tex: c => cdot(c, `${a}^{x}`) }),
  expASurLn: a => ({ cle: `aln${a}`, f: x => a ** x / Math.log(a), tex: c => fracCoef(c, `${a}^{x}`, T`\ln(${a})`) }),
  expAFoisLn: a => ({ cle: `axln${a}`, f: x => a ** x * Math.log(a), tex: c => cdot(c, T`${a}^{x}\ln(${a})`) }),
  expPuiss: a => ({   // a^{x+1}/(x+1), a = 'e' ou un entier
    cle: `ap${a}`,
    f: x => (a === 'e' ? Math.exp(x + 1) : a ** (x + 1)) / (x + 1),
    tex: c => fracCoef(c, `${a}^{x+1}`, c.d === 1 ? 'x+1' : '(x+1)'),
    exact: b => (a === 'e' && b.q && b.q.estEntier() && b.q.n !== -1 ? Ex.exp(b.q.n + 1, fr(1, b.q.n + 1)) : null),
  }),
  xExpMoins1: { cle: 'xem1', f: x => x * Math.exp(x - 1), tex: c => coefTex(c) + 'xe^{x-1}', exact: b => (b.q && b.q.estEntier() ? Ex.exp(b.q.n - 1, b.q.n) : null) },
  lnXn: n => ({
    cle: `lnx${n}`, f: x => Math.log(Math.abs(x ** n)), tex: c => coefTex(c) + (n % 2 ? T`\ln|x^{${n}}|` : T`\ln(x^{${n}})`),
    exact: b => (b.q && !b.q.estNul() ? Ex.ln(b.q.abs().puiss(n)) : b.e != null ? Ex.de(n * b.e) : null),
  }),
  ln1px2: { cle: 'ln1px2', f: x => Math.log(1 + x * x), tex: c => coefTex(c) + T`\ln(1+x^{2})` },
  inv1px2: { cle: 'inv1px2', f: x => 1 / (1 + x * x), tex: c => fracCoef(c, '', c.d === 1 ? '1+x^{2}' : '(1+x^{2})') },
  invRac: { cle: 'invrac', f: x => 1 / Math.sqrt(1 - x * x), tex: c => fracCoef(c, '', T`\sqrt{1-x^{2}}`) },
};

const terme = (coef, base) => ({ coef: Fr.de(coef), base });

// Somme de termes : les termes de même base sont regroupés, les termes nuls retirés
function regrouper(termes) {
  const res = [];
  for (const t of termes) {
    const deja = res.find(u => u.base.cle === t.base.cle);
    if (deja) deja.coef = deja.coef.plus(t.coef); else res.push({ coef: t.coef, base: t.base });
  }
  return res.filter(t => !t.coef.estNul());
}
export function texSomme(termes) {
  let s = '';
  for (const t of regrouper(termes)) {
    const neg = t.coef.n < 0, corps = t.base.tex(t.coef.abs());
    s += s === '' ? (neg ? '-' : '') + corps : (neg ? ' - ' : ' + ') + corps;
  }
  return s || '0';
}
function fonctionSomme(termes) {
  const l = regrouper(termes).map(t => [t.coef.v, t.base.f]);
  return x => l.reduce((s, [c, f]) => s + c * f(x), 0);
}

// ------------------------------------------------- Notion 1 : primitives immédiates --------------------------------
// Chaque sorte de terme de l'intégrande connaît sa primitive, sa dérivée et les erreurs typiques d'élèves.

const PRIM = {
  puiss: {
    primitive: (c, r) => terme(c.div(r.plus(1)), B.puiss(r.plus(1))),
    derivee: (c, r) => (r.estNul() ? null : terme(c.fois(r), B.puiss(r.moins(1)))),
    formule: T`$\int x^{n}\,dx = \frac{x^{n+1}}{n+1} + C$`,
    erreurs: (c, r) => {
      const e = [];
      const nouv = r.plus(1);
      if (r.estNul()) return e;
      if (!r.egal(1)) e.push({ id: 'ancien', erreur: `divise par l'ancien exposant ($${r.tex()}$) au lieu du nouveau ($${nouv.tex()}$)`, t: terme(c.div(r), B.puiss(nouv)) });
      e.push({ id: 'sansdiv', erreur: `augmente l'exposant sans diviser par le nouvel exposant ($${nouv.tex()}$)`, t: terme(c, B.puiss(nouv)) });
      if (!r.egal(1)) e.push({ id: 'derivee', erreur: 'dérive ce terme au lieu de l’intégrer', t: terme(c.fois(r), B.puiss(r.moins(1))) });
      if (r.n < 0) e.push({ id: 'moinsun', erreur: `fait passer l'exposant de $${r.tex()}$ à $${r.moins(1).tex()}$ au lieu de $${nouv.tex()}$`, t: terme(c.div(r.moins(1)), B.puiss(r.moins(1))) });
      if (nouv.n < 0) e.push({ id: 'signe', erreur: 'oublie que diviser par un exposant négatif change le signe', t: terme(c.div(nouv).neg(), B.puiss(nouv)) });
      e.push({ id: 'multnouv', erreur: `multiplie par le nouvel exposant ($${nouv.tex()}$) au lieu de diviser`, t: terme(c.fois(nouv), B.puiss(nouv)) });
      if (r.egal(-2) || r.egal(-3)) e.push({ id: 'log', erreur: T`croit que $\int \frac{1}{x^{${-r.n}}}\,dx$ donne un logarithme`, t: terme(c, B.lnXn(-r.n)) });
      return e;
    },
  },
  inv: {
    primitive: c => terme(c, B.lnAbs),
    derivee: c => terme(c.neg(), B.puiss(-2)),
    formule: T`$\int \frac{1}{x}\,dx = \ln|x| + C$`,
    erreurs: c => [
      { id: 'derivee', erreur: T`dérive $\frac{1}{x}$ au lieu de l’intégrer`, t: terme(c.neg(), B.puiss(-2)) },
      { id: 'moinsun', erreur: T`traite $\frac{1}{x} = x^{-1}$ comme une puissance en descendant l'exposant`, t: terme(c.div(-2), B.puiss(-2)) },
    ],
  },
  sin: {
    primitive: c => terme(c.neg(), B.cos),
    derivee: c => terme(c, B.cos),
    formule: T`$\int \sin(x)\,dx = -\cos(x) + C$`,
    erreurs: c => [{ id: 'signe', erreur: T`croit que $\int \sin(x)\,dx = \cos(x)$ (erreur de signe)`, t: terme(c, B.cos) }],
  },
  cos: {
    primitive: c => terme(c, B.sin),
    derivee: c => terme(c.neg(), B.sin),
    formule: T`$\int \cos(x)\,dx = \sin(x) + C$`,
    erreurs: c => [{ id: 'signe', erreur: T`croit que $\int \cos(x)\,dx = -\sin(x)$ (erreur de signe)`, t: terme(c.neg(), B.sin) }],
  },
  exp: {
    primitive: c => terme(c, B.exp),
    derivee: c => terme(c, B.exp),
    formule: T`$\int e^{x}\,dx = e^{x} + C$`,
    erreurs: c => [
      { id: 'puissance', erreur: T`applique la règle de la puissance à $e^{x}$`, t: terme(c, B.expPuiss('e')) },
      { id: 'derivpuiss', erreur: T`dérive $e^{x}$ comme si c'était une puissance de $x$`, t: terme(c, B.xExpMoins1) },
    ],
  },
  expA: {
    primitive: (c, a) => terme(c, B.expASurLn(a)),
    derivee: null,
    formule: T`$\int a^{x}\,dx = \frac{a^{x}}{\ln(a)} + C$`,
    erreurs: (c, a) => [
      { id: 'multln', erreur: T`multiplie par $\ln(${a})$ au lieu de diviser par $\ln(${a})$`, t: terme(c, B.expAFoisLn(a)) },
      { id: 'puissance', erreur: T`applique la règle de la puissance à $${a}^{x}$`, t: terme(c, B.expPuiss(a)) },
      { id: 'commeexp', erreur: T`croit que $\int ${a}^{x}\,dx = ${a}^{x}$, comme pour $e^{x}$`, t: terme(c, B.expA(a)) },
    ],
  },
  atan: {
    primitive: c => terme(c, B.arctan),
    derivee: null,
    formule: T`$\int \frac{1}{1+x^{2}}\,dx = \arctan(x) + C$`,
    erreurs: c => [
      { id: 'ln', erreur: T`croit que $\int \frac{1}{1+x^{2}}\,dx = \ln(1+x^{2})$`, t: terme(c, B.ln1px2) },
      { id: 'arcsin', erreur: T`confond avec $\int \frac{1}{\sqrt{1-x^{2}}}\,dx = \arcsin(x)$`, t: terme(c, B.arcsin) },
    ],
  },
  asin: {
    primitive: c => terme(c, B.arcsin),
    derivee: null,
    formule: T`$\int \frac{1}{\sqrt{1-x^{2}}}\,dx = \arcsin(x) + C$`,
    erreurs: c => [
      { id: 'arctan', erreur: T`confond avec $\int \frac{1}{1+x^{2}}\,dx = \arctan(x)$`, t: terme(c, B.arctan) },
      { id: 'arccos', erreur: T`écrit $\arccos(x)$ au lieu de $\arcsin(x)$`, t: terme(c, B.arccos) },
    ],
  },
};

// Base de chaque sorte de terme dans l'intégrande
function baseIntegrande(sorte, p) {
  switch (sorte) {
    case 'puiss': return B.puiss(p);
    case 'inv': return B.puiss(-1);
    case 'sin': return B.sin;
    case 'cos': return B.cos;
    case 'exp': return B.exp;
    case 'expA': return B.expA(p);
    case 'atan': return B.inv1px2;
    case 'asin': return B.invRac;
  }
  throw new Error('sorte inconnue ' + sorte);
}

// Points où l'on compare les dérivées (on garde ceux où toutes les fonctions sont définies)
const POINTS_PRIMITIVES = [-2.7, -2.1, -1.6, -1.3, -0.9, -0.62, -0.31, 0.2, 0.36, 0.5, 0.61, 0.73, 0.86, 0.93, 1.27, 1.7, 2.2, 2.9];

export function deriveeNum(F, x) {
  const h = 1e-5 * Math.max(1, Math.abs(x));
  return (F(x + h) - F(x - h)) / (2 * h);
}
const proche = (a, b, tol) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
const fini = v => Number.isFinite(v);

// Compte des refus (questions régénérées, candidats écartés), lu par les tests
export const STATS = { generees: 0, rejets: {}, ecartes: {} };
const compter = (table, raison) => { STATS[table][raison] = (STATS[table][raison] || 0) + 1; };
export function remettreStats() { STATS.generees = 0; STATS.rejets = {}; STATS.ecartes = {}; }

// Choisit 5 distracteurs parmi les candidats : variés (un terme différent à tour de rôle), TeX différents, et
// numériquement distincts de la bonne réponse et entre eux (sinon le candidat est écarté).
function choisirDistracteurs(h, candidats, bon, distincts) {
  const groupes = new Map();
  for (const c of h.melanger(candidats)) {
    const k = c.groupe ?? 'global';
    if (!groupes.has(k)) groupes.set(k, []);
    groupes.get(k).push(c);
  }
  const files = h.melanger([...groupes.values()]);
  const ordre = [];
  while (files.some(f => f.length)) for (const f of files) if (f.length) ordre.push(f.shift());
  // 1er passage : des sortes d'erreurs toutes différentes ; 2e passage : on complète au besoin
  const pris = [], vus = new Set();
  for (const passage of [1, 2]) {
    for (const c of ordre) {
      if (pris.length === 5) break;
      if (pris.includes(c) || c._ecarte) continue;
      if (passage === 1 && c.sorte && vus.has(c.sorte)) continue;
      if (c.tex === bon.tex || pris.some(p => p.tex === c.tex)) { c._ecarte = true; compter('ecartes', 'même écriture'); continue; }
      if (!distincts(c, bon) || pris.some(p => !distincts(c, p))) { c._ecarte = true; compter('ecartes', 'équivalent à un autre choix'); continue; }
      pris.push(c); if (c.sorte) vus.add(c.sorte);
    }
  }
  return pris.length === 5 ? pris : null;
}

// Question de primitive à partir d'une liste de termes [{ sorte, c (Fr), p }]
function questionPrimitive(h, niveau, modele, termesI, options = {}) {
  const integrande = termesI.map(t => terme(t.c, baseIntegrande(t.sorte, t.p)));
  const f = fonctionSomme(integrande);
  const prim = termesI.map(t => PRIM[t.sorte].primitive(t.c, t.p));
  const bonTermes = prim;
  const bon = { tex: texSomme(bonTermes) + ' + C', F: fonctionSomme(bonTermes), bon: true };

  const candidats = [];
  termesI.forEach((t, k) => {
    for (const e of PRIM[t.sorte].erreurs(t.c, t.p)) {
      const ts = prim.slice(); ts[k] = e.t;
      // terme erroné de même forme qu'un autre (−24x et −7x donneraient −31x) : l'erreur ne se verrait plus, on l'écarte
      const cles = ts.map(u => u.base.cle);
      if (new Set(cles).size < cles.length) { compter('ecartes', 'erreur fondue dans un autre terme'); continue; }
      candidats.push({ tex: texSomme(ts) + ' + C', F: fonctionSomme(ts), erreur: e.erreur, groupe: k, sorte: e.id });
    }
  });
  // Erreur globale : dérive tout au lieu d'intégrer (seulement si chaque terme sait se dériver simplement)
  if (termesI.every(t => PRIM[t.sorte].derivee)) {
    const ts = termesI.map(t => PRIM[t.sorte].derivee(t.c, t.p)).filter(Boolean);
    if (ts.length) candidats.push({ tex: texSomme(ts) + ' + C', F: fonctionSomme(ts), erreur: 'dérive au lieu d’intégrer', groupe: 'derive' });
  }
  for (const c of options.autresCandidats || []) candidats.push(c);

  // On compare les dérivées là où les deux fonctions sont définies (au moins 5 points en commun)
  const points = POINTS_PRIMITIVES.filter(x => fini(f(x)) && fini(bon.F(x)) && fini(deriveeNum(bon.F, x)));
  if (points.length < 5) return null;
  const sig = c => (c._d ||= points.map(x => deriveeNum(c.F, x)));
  const distincts = (a, b) => {
    const da = sig(a), db = sig(b);
    const communs = da.map((v, j) => j).filter(j => fini(da[j]) && fini(db[j]));
    if (communs.length < 5) return false;   // trop souvent hors domaine : on écarte
    return communs.some(j => !proche(da[j], db[j], 1e-3));
  };
  const distr = choisirDistracteurs(h, candidats, bon, distincts);
  if (!distr) return null;

  const formules = [...new Set(termesI.map(t => PRIM[t.sorte].formule))];
  const methode = (options.prefixeMethode || '') + 'On intègre terme à terme : ' + formules.join(' et ') + '.';
  return {
    modele, niveau, type: 'primitive', notion: 'primitives',
    texte: 'Trouve la primitive.',
    formule: options.formule || T`\displaystyle\int ${integrande.length > 1 ? T`\left({${texSomme(integrande)}}\right)` : texSomme(integrande)}\,dx`,
    f,
    choix: [bon, ...distr.map(d => ({ tex: d.tex, F: d.F, erreur: d.erreur, bon: false }))],
    methode,
  };
}

// Coefficient « joli » pour une puissance : souvent un multiple du nouvel exposant
function coefPuissance(h, r, joli = 0.75) {
  const nouv = r.plus(1);
  if (h.r() < joli) {
    // c = (nouvel exposant) × k, en entier
    const k = h.ent(1, 4) * h.signe();
    const c = nouv.fois(k);
    if (c.estEntier()) return c;
    return nouv.fois(k * nouv.d);   // rend entier
  }
  return fr(h.ent(1, 9) * h.signe());
}

const MODELES_PRIMITIVES = [
  {
    id: 'polynome', niveaux: [1], poids: 1,
    generer(h, niveau) {
      const exps = h.melanger([1, 2, 3, 4]).slice(0, h.ent(2, 3)).sort((a, b) => b - a);
      const termes = exps.map(e => ({ sorte: 'puiss', p: fr(e), c: coefPuissance(h, fr(e)) }));
      if (termes.length === 2 || h.r() < 0.5) termes.push({ sorte: 'puiss', p: fr(0), c: fr(h.ent(1, 9) * h.signe()) });
      return questionPrimitive(h, niveau, this.id, termes);
    },
  },
  {
    id: 'mixte', niveaux: [2], poids: 1,
    generer(h, niveau) {
      const e = h.ent(2, 4);
      const speciale = h.choix(['m2', 'm3', 'inv', 'r12', 'rm12']);
      const termes = [{ sorte: 'puiss', p: fr(e), c: coefPuissance(h, fr(e)) }];
      if (speciale === 'inv') termes.push({ sorte: 'inv', c: fr(h.ent(1, 7) * h.signe()) });
      else {
        const r = { m2: fr(-2), m3: fr(-3), r12: fr(1, 2), rm12: fr(-1, 2) }[speciale];
        termes.push({ sorte: 'puiss', p: r, c: coefPuissance(h, r, 0.85) });
      }
      termes.push({ sorte: h.choix(['sin', 'cos', 'exp', 'sin', 'cos']), c: fr(h.ent(1, 6) * h.signe()) });
      return questionPrimitive(h, niveau, this.id, h.r() < 0.5 ? termes : [termes[0], termes[2], termes[1]]);
    },
  },
  {
    id: 'speciales', niveaux: [3], poids: 1.2,
    generer(h, niveau) {
      const sp = h.choix(['expA', 'atan', 'asin']);
      const t1 = sp === 'expA' ? { sorte: 'expA', p: h.choix([2, 3, 5, 10]), c: fr(h.ent(1, 5) * h.signe()) }
        : { sorte: sp, c: fr(h.ent(1, 6) * h.signe()) };
      const autre = h.choix(['inv', 'm2', 'r12', 'sin', 'cos', 'exp']);
      let t2;
      if (autre === 'inv') t2 = { sorte: 'inv', c: fr(h.ent(1, 7) * h.signe()) };
      else if (autre === 'm2') t2 = { sorte: 'puiss', p: fr(-2), c: coefPuissance(h, fr(-2)) };
      else if (autre === 'r12') t2 = { sorte: 'puiss', p: fr(1, 2), c: coefPuissance(h, fr(1, 2), 0.9) };
      else t2 = { sorte: autre, c: fr(h.ent(1, 6) * h.signe()) };
      const e = h.ent(1, 3);
      const t3 = { sorte: 'puiss', p: fr(e), c: coefPuissance(h, fr(e)) };
      return questionPrimitive(h, niveau, this.id, h.melanger([t1, t2, t3]));
    },
  },
  {
    // Quotient ou produit à réécrire en puissances de x avant d'intégrer
    id: 'reecrire', niveaux: [3], poids: 1,
    generer(h, niveau) {
      const forme = h.choix(['quotientx', 'quotientrac', 'produitrac', 'carre', 'cubesurcarre']);
      let termes, formule, reecrit, autre = null;
      if (forme === 'quotientx') {            // (a x^2 + b x + c)/x
        const a = h.ent(1, 6) * h.signe(), b = h.ent(1, 6) * h.signe(), c = h.ent(1, 6) * h.signe();
        termes = [{ sorte: 'puiss', p: fr(1), c: fr(a) }, { sorte: 'puiss', p: fr(0), c: fr(b) }, { sorte: 'inv', c: fr(c) }];
        formule = T`\displaystyle\int \frac{${texPoly([[a, 2], [b, 1], [c, 0]], 'x')}}{x}\,dx`;
      } else if (forme === 'quotientrac') {   // (a x + b)/√x
        const a = h.ent(1, 6) * h.signe(), b = h.ent(1, 6) * h.signe();
        termes = [{ sorte: 'puiss', p: fr(1, 2), c: fr(a) }, { sorte: 'puiss', p: fr(-1, 2), c: fr(b) }];
        formule = T`\displaystyle\int \frac{${texPoly([[a, 1], [b, 0]], 'x')}}{\sqrt{x}}\,dx`;
        // ∫num / ∫den : (a x²/2 + b x) / ((2/3) x^{3/2})
        autre = {
          tex: T`\frac{${texSomme([terme(fr(a, 2), B.puiss(2)), terme(fr(b), B.puiss(1))])}}{\frac{2}{3}x^{3/2}} + C`,
          F: x => (a * x * x / 2 + b * x) / (2 / 3 * Math.pow(x, 1.5)),
          erreur: 'intègre le numérateur et le dénominateur séparément (il n’y a pas de règle du quotient)', groupe: 'quotient',
        };
      } else if (forme === 'produitrac') {    // √x (a x + b)
        const a = h.ent(1, 6) * h.signe(), b = h.ent(1, 6) * h.signe();
        termes = [{ sorte: 'puiss', p: fr(3, 2), c: fr(a) }, { sorte: 'puiss', p: fr(1, 2), c: fr(b) }];
        formule = T`\displaystyle\int \sqrt{x}\left({${texPoly([[a, 1], [b, 0]], 'x')}}\right)\,dx`;
        autre = {
          tex: T`\frac{2}{3}x^{3/2}\left({${texSomme([terme(fr(a, 2), B.puiss(2)), terme(fr(b), B.puiss(1))])}}\right) + C`,
          F: x => 2 / 3 * Math.pow(x, 1.5) * (a * x * x / 2 + b * x),
          erreur: 'intègre chaque facteur séparément (il n’y a pas de règle du produit)', groupe: 'produit',
        };
      } else if (forme === 'carre') {         // (x^2 + b)^2 / x^2 = x^2 + 2b + b^2 x^{-2}
        const b = h.ent(1, 4) * h.signe();
        termes = [{ sorte: 'puiss', p: fr(2), c: fr(1) }, { sorte: 'puiss', p: fr(0), c: fr(2 * b) }, { sorte: 'puiss', p: fr(-2), c: fr(b * b) }];
        formule = T`\displaystyle\int \frac{(${texPoly([[1, 2], [b, 0]], 'x')})^{2}}{x^{2}}\,dx`;
      } else {                                 // (a x^3 + b)/x^2 = a x + b x^{-2}
        const a = h.ent(1, 6) * h.signe(), b = h.ent(1, 6) * h.signe();
        termes = [{ sorte: 'puiss', p: fr(1), c: fr(a) }, { sorte: 'puiss', p: fr(-2), c: fr(b) }];
        formule = T`\displaystyle\int \frac{${texPoly([[a, 3], [b, 0]], 'x')}}{x^{2}}\,dx`;
      }
      reecrit = texSomme(termes.map(t => terme(t.c, baseIntegrande(t.sorte, t.p))));
      return questionPrimitive(h, niveau, this.id, termes, {
        formule,
        autresCandidats: autre ? [autre] : [],
        prefixeMethode: `On réécrit d'abord l'intégrande en puissances de $x$ : $${reecrit}$. `,
      });
    },
  },
];

// ------------------------------------------------- Polynômes (affichage) --------------------------------------------

// [[coef, puissance], …] en TeX, variable v : texPoly([[3,2],[-2,1],[1,0]], 'i') → 3i^{2} - 2i + 1
export function texPoly(termes, v) {
  let s = '';
  for (const [c, p] of termes) {
    if (c === 0) continue;
    const a = Math.abs(c);
    const corps = p === 0 ? String(a) : (a === 1 ? '' : String(a)) + (p === 1 ? v : `${v}^{${p}}`);
    s += s === '' ? (c < 0 ? '-' : '') + corps : (c < 0 ? ' - ' : ' + ') + corps;
  }
  return s || '0';
}
const nbTermes = termes => termes.filter(([c]) => c !== 0).length;
const sigmaTex = (debut, fin, poly, v = 'i') =>
  T`\sum_{${v}=${debut}}^{${fin}} ` + (nbTermes(poly) > 1 ? T`\left({${texPoly(poly, v)}}\right)` : texPoly(poly, v));

// Évaluation exacte d'un polynôme [[c, p], …] en un rationnel, et intégrale exacte entre deux rationnels
const polyFr = (poly, x) => poly.reduce((s, [c, p]) => s.plus(Fr.de(x).puiss(p).fois(c)), fr(0));
const polyNum = (poly, x) => poly.reduce((s, [c, p]) => s + c * x ** p, 0);
function integralePoly(poly, a, b) {
  const F = x => poly.reduce((s, [c, p]) => s.plus(Fr.de(x).puiss(p + 1).fois(fr(c, p + 1))), fr(0));
  return F(b).moins(F(a));
}

// ------------------------------------------------- Notion 2 : sommations --------------------------------------------

const s1 = n => n, si = n => n * (n + 1) / 2, si2 = n => n * (n + 1) * (2 * n + 1) / 6;

// Question à réponse numérique : candidats [{ valeur (Fr), erreur }], bon : Fr
function questionValeur(h, base, bonne, candidats) {
  const bon = { tex: bonne.tex(), valeur: bonne, bon: true };
  const cands = candidats.filter(c => c && c.valeur).map((c, k) => ({ tex: c.valeur.tex(), valeur: c.valeur, erreur: c.erreur, groupe: c.groupe ?? k, sorte: c.sorte }));
  const distincts = (a, b) => !a.valeur.egal(b.valeur) && Math.abs(a.valeur.v - b.valeur.v) > 1e-9;
  const distr = choisirDistracteurs(h, cands, bon, distincts);
  if (!distr) return null;
  return { ...base, type: 'valeur', choix: [bon, ...distr.map(d => ({ tex: d.tex, valeur: d.valeur, erreur: d.erreur, bon: false }))] };
}

const MODELES_SOMMATIONS = [
  {
    id: 'developper', niveaux: [1], poids: 1.1,
    generer(h, niveau) {
      const n = h.ent(4, 7), a = h.ent(1, 5), b = h.ent(1, 6) * h.signe();
      const poly = [[a, 1], [b, 0]];
      const S = a * si(n) + b * n;
      const dernier = a * n + b;
      return questionValeur(h, {
        modele: this.id, niveau, notion: 'sommations',
        texte: 'Calcule la somme.',
        formule: T`\displaystyle${sigmaTex(1, n, poly)}`,
        direct: () => { let s = 0; for (let i = 1; i <= n; i++) s += a * i + b; return s; },
        methode: T`On additionne les termes obtenus pour $i = 1, 2, \ldots, ${n}$, ou on utilise $\sum_{i=1}^{${n}} i = \frac{${n}(${n + 1})}{2}$ et $\sum_{i=1}^{n} b = nb$.`,
      }, fr(S), [
        { valeur: fr(a * si(n) + b), erreur: T`écrit $\sum_{i=1}^{n} b = b$ au lieu de $nb$` },
        { valeur: fr(dernier), erreur: 'calcule seulement le dernier terme' },
        { valeur: fr(S + b), erreur: 'commence à $i = 0$ : un terme de trop' },
        { valeur: fr(S - dernier), erreur: T`s'arrête à $i = ${n - 1}$ : un terme de moins` },
        { valeur: fr(n * dernier), erreur: T`multiplie le dernier terme par $n$` },
        { valeur: fr(a * si(n)), erreur: 'oublie le terme constant' },
        { valeur: fr(n * (a + b)), erreur: T`multiplie le premier terme par $n$` },
      ]);
    },
  },
  {
    id: 'constante', niveaux: [1], poids: 0.45,
    generer(h, niveau) {
      const n = h.ent(5, 15), k = h.ent(2, 9);
      return questionValeur(h, {
        modele: this.id, niveau, notion: 'sommations',
        texte: 'Calcule la somme.',
        formule: T`\displaystyle\sum_{i=1}^{${n}} ${k}`,
        direct: () => { let s = 0; for (let i = 1; i <= n; i++) s += k; return s; },
        methode: T`On additionne ${n} fois la constante : $\sum_{i=1}^{n} k = nk = ${n}\cdot ${k}$.`,
      }, fr(n * k), [
        { valeur: fr(k), erreur: T`écrit $\sum_{i=1}^{n} k = k$` },
        { valeur: fr(n), erreur: 'compte seulement le nombre de termes' },
        { valeur: fr(k * si(n)), erreur: T`traite la constante comme si elle dépendait de $i$ : $k\sum i$` },
        { valeur: fr((n + 1) * k), erreur: 'commence à $i = 0$ : un terme de trop' },
        { valeur: fr(n + k), erreur: T`additionne $n$ et $k$ au lieu de les multiplier` },
        { valeur: fr((n - 1) * k), erreur: T`s'arrête à $i = ${n - 1}$ : un terme de moins` },
      ]);
    },
  },
  {
    id: 'notation', niveaux: [1], poids: 1,
    generer(h, niveau) {
      const k = h.ent(6, 12), p = h.ent(1, 6), d = h.ent(2, 5);
      const termes = Array.from({ length: k }, (_, j) => p + j * d);
      const dernier = termes[k - 1];
      const somme = (debut, fin, A, Bc) => { let s = 0; for (let i = debut; i <= fin; i++) s += A * i + Bc; return s; };
      const sig = (debut, fin, A, Bc) => ({ debut, fin, A, B: Bc, tex: sigmaTex(debut, fin, [[A, 1], [Bc, 0]]), valeur: somme(debut, fin, A, Bc) });
      const bon = { ...sig(1, k, d, p - d), bon: true };
      const cands = [
        { ...sig(1, k, d, p), erreur: T`décale le terme général : pour $i = 1$, il donne $${p + d}$ au lieu de $${p}$` },
        { ...sig(1, dernier, d, p - d), erreur: 'prend le dernier terme comme borne supérieure au lieu du nombre de termes' },
        { ...sig(1, k - 1, d, p - d), erreur: 'compte un terme de moins' },
        { ...sig(1, k + 1, d, p - d), erreur: 'compte un terme de trop' },
        { ...sig(1, k, 1, p - 1), erreur: T`oublie que les termes augmentent de $${d}$` },
        { ...sig(0, k, d, p - d), erreur: 'commence à $i = 0$ : un terme de trop' },
        { ...sig(1, k, p, d), erreur: 'inverse le premier terme et l’écart entre les termes' },
      ].filter(c => c.fin >= c.debut && !(c.A === bon.A && c.B === bon.B && c.debut === bon.debut && c.fin === bon.fin))
        .map((c, j) => ({ ...c, groupe: j }));
      const distincts = (a, b2) => a.valeur !== b2.valeur;
      const distr = choisirDistracteurs(h, cands, bon, distincts);
      if (!distr) return null;
      const affiche = `${termes[0]} + ${termes[1]} + ${termes[2]} + \\cdots + ${dernier}`;
      return {
        modele: this.id, niveau, notion: 'sommations', type: 'sigma',
        texte: 'Quelle notation sigma correspond à cette somme ?',
        formule: affiche,
        termes,
        choix: [bon, ...distr.map(c => ({ tex: c.tex, debut: c.debut, fin: c.fin, A: c.A, B: c.B, valeur: c.valeur, erreur: c.erreur, bon: false }))],
        methode: T`Le terme général $${texPoly([[d, 1], [p - d, 0]], 'i')}$ donne $${p}$ pour $i = 1$ et augmente de $${d}$ à chaque terme ; la somme compte $${k}$ termes.`,
      };
    },
  },
  {
    id: 'formules', niveaux: [2], poids: 1.4,
    generer(h, niveau) {
      const n = h.ent(6, 20), a = h.ent(1, 4), b = h.ent(1, 6) * h.signe(), c = h.ent(1, 8) * h.signe();
      const poly = [[a, 2], [b, 1], [c, 0]];
      const S = (m, f2 = si2, f1 = si, f0 = s1) => a * f2(m) + b * f1(m) + c * f0(m);
      return questionValeur(h, {
        modele: this.id, niveau, notion: 'sommations',
        texte: 'Calcule la somme à l’aide des formules de sommation.',
        formule: T`\displaystyle${sigmaTex(1, n, poly)}`,
        direct: () => { let s = 0; for (let i = 1; i <= n; i++) s += a * i * i + b * i + c; return s; },
        methode: T`$\sum (ai^{2}+bi+c) = a\sum i^{2} + b\sum i + cn$, avec $\sum_{i=1}^{n} i^{2} = \frac{n(n+1)(2n+1)}{6}$ et $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ ; ici $n = ${n}$.`,
      }, fr(S(n)), [
        { valeur: fr(S(n, si2, si, () => 1)), erreur: T`écrit $\sum_{i=1}^{n} ${Math.abs(c)} = ${Math.abs(c)}$ au lieu de $${n}\cdot ${Math.abs(c)}$` },
        { valeur: fr(S(n, m => si(m) ** 2)), erreur: T`remplace $\sum i^{2}$ par $\left(\sum i\right)^{2}$` },
        { valeur: fr(S(n, si2, m => m * (m + 1))), erreur: T`utilise $\sum i = n(n+1)$ en oubliant de diviser par 2` },
        { valeur: fr(a * n * n + b * n + c), erreur: 'calcule seulement le dernier terme' },
        { valeur: fr(S(n, m => m * (m + 1) * (2 * m + 1) / 2)), erreur: T`divise par 2 au lieu de 6 dans la formule de $\sum i^{2}$` },
        { valeur: fr(S(n - 1)), erreur: T`s'arrête à $i = ${n - 1}$ : un terme de moins` },
      ]);
    },
  },
  {
    id: 'produit', niveaux: [2], poids: 0.7,
    generer(h, niveau) {
      const n = h.ent(5, 15), b = h.ent(1, 5);
      const S = m => si2(m) + b * si(m);
      return questionValeur(h, {
        modele: this.id, niveau, notion: 'sommations',
        texte: 'Calcule la somme.',
        formule: T`\displaystyle\sum_{i=1}^{${n}} i(i+${b})`,
        direct: () => { let s = 0; for (let i = 1; i <= n; i++) s += i * (i + b); return s; },
        methode: T`On développe d'abord : $i(i+${b}) = i^{2} + ${b}i$, puis $\sum i^{2} = \frac{n(n+1)(2n+1)}{6}$ et $\sum i = \frac{n(n+1)}{2}$ avec $n = ${n}$.`,
      }, fr(S(n)), [
        { valeur: fr(si(n) * (si(n) + b * n)), erreur: 'remplace la somme d’un produit par le produit des sommes' },
        { valeur: fr(n * (n + b)), erreur: 'calcule seulement le dernier terme' },
        { valeur: fr(si2(n) + b * n * (n + 1)), erreur: T`utilise $\sum i = n(n+1)$ en oubliant de diviser par 2` },
        { valeur: fr(n * (n + 1) * (2 * n + 1) / 2 + b * si(n)), erreur: T`divise par 2 au lieu de 6 dans la formule de $\sum i^{2}$` },
        { valeur: fr(si(n) ** 2 + b * si(n)), erreur: T`remplace $\sum i^{2}$ par $\left(\sum i\right)^{2}$` },
        { valeur: fr(si2(n) + b * n), erreur: T`développe mal : $i(i+${b}) = i^{2} + ${b}$` },
        { valeur: fr(S(n - 1)), erreur: T`s'arrête à $i = ${n - 1}$ : un terme de moins` },
      ]);
    },
  },
  {
    id: 'riemannSn', niveaux: [3], poids: 1.2,
    generer(h, niveau) {
      const poly = h.choix(FONCTIONS_RIEMANN)(h);
      const a = h.ent(0, 2), w = h.choix([1, 2, 2, 3]), n = h.choix([3, 4, 4, 5]);
      const b = a + w, dx = fr(w, n);
      for (let j = 0; j <= 40; j++) if (polyNum(poly, a + w * j / 40) < 0) return { rejet: 'f négative sur l’intervalle (on parle d’aire)' };
      const S = (debut, fin, decal, largeur, origine) => {
        let s = fr(0);
        for (let i = debut; i <= fin; i++) s = s.plus(polyFr(poly, Fr.de(origine).plus(largeur.fois(fr(i).plus(decal)))).fois(largeur));
        return s;
      };
      const bonne = S(1, n, fr(0), dx, a);
      return questionValeur(h, {
        modele: this.id, niveau, notion: 'sommations',
        texte: `On approxime l'aire sous $f(x) = ${texPoly(poly, 'x')}$ sur $[${a}, ${b}]$ par une somme de Riemann à droite avec $n = ${n}$ sous-intervalles. Que vaut $S_{${n}}$ ?`,
        formule: '',
        direct: () => { let s = 0; const d = w / n; for (let i = 1; i <= n; i++) s += polyNum(poly, a + i * d) * d; return s; },
        methode: T`$\Delta x = \frac{b-a}{n} = ${dx.tex()}$ et $x_{i} = a + i\,\Delta x$, puis $S_{${n}} = \sum_{i=1}^{${n}} f(x_{i})\,\Delta x$.`,
      }, bonne, [
        { valeur: bonne.div(dx), erreur: T`oublie de multiplier par $\Delta x$` },
        { valeur: S(0, n - 1, fr(0), dx, a), erreur: 'prend les extrémités gauches au lieu des extrémités droites' },
        w !== 1 ? { valeur: S(1, n, fr(0), fr(1, n), a), erreur: T`prend $\Delta x = \frac{1}{n}$ au lieu de $\frac{b-a}{n}$` } : null,
        a !== 0 ? { valeur: S(1, n, fr(0), dx, 0), erreur: T`écrit $x_{i} = i\,\Delta x$ en oubliant $a$` } : null,
        { valeur: integralePoly(poly, a, b), erreur: T`calcule l'intégrale exacte au lieu de $S_{${n}}$` },
        { valeur: S(1, n, fr(-1, 2), dx, a), erreur: 'prend le milieu de chaque sous-intervalle' },
        { valeur: (() => { let s = fr(0); for (let i = 1; i <= n; i++) s = s.plus(fr(a).plus(dx.fois(i)).fois(dx)); return s; })(),
          erreur: T`oublie d'appliquer $f$ : additionne les $x_{i}\,\Delta x$` },
      ]);
    },
  },
  {
    id: 'riemannXi', niveaux: [3], poids: 0.8,
    generer(h, niveau) {
      const a = h.ent(1, 4) * h.signe(), w = h.ent(2, 5), b = a + w;
      const sousI = h.r() < 0.65;
      const frac = (num, den) => T`\frac{${num}}{${den}}`;
      const plus = (x, reste) => (x === 0 ? reste : `${x}+${reste}`);
      const wi = w === 1 ? 'i' : `${w}i`;
      let choix, reference, texte, methode;
      if (sousI) {
        reference = (i, n) => a + i * (b - a) / n;
        texte = `On partage $[${a}, ${b}]$ en $n$ sous-intervalles de même largeur. Que vaut $x_{i}$, l'extrémité droite du $i$-ième ?`;
        methode = T`$\Delta x = \frac{b-a}{n} = \frac{${w}}{n}$ et $x_{i} = a + i\,\Delta x = ${plus(a, frac(wi, 'n'))}$.`;
        choix = [
          { tex: plus(a, frac(wi, 'n')), e: (i, n) => a + w * i / n, bon: true },
          { tex: frac(wi, 'n'), e: (i, n) => w * i / n, erreur: T`oublie $a$ : écrit $x_{i} = i\,\Delta x$` },
          { tex: plus(a, frac('i', 'n')), e: (i, n) => a + i / n, erreur: T`prend $\Delta x = \frac{1}{n}$ au lieu de $\frac{b-a}{n}$` },
          { tex: plus(a, frac(w, 'n')), e: (i, n) => a + w / n, erreur: T`oublie le facteur $i$` },
          { tex: plus(b, frac(wi, 'n')), e: (i, n) => b + w * i / n, erreur: T`part de $b$ au lieu de $a$` },
          { tex: plus(a, frac(`${w}n`, 'i')), e: (i, n) => a + w * n / i, erreur: T`inverse $i$ et $n$` },
          a + b > 1 && a + b !== w
            ? { tex: plus(a, frac(`${a + b}i`, 'n')), e: (i, n) => a + (a + b) * i / n, erreur: T`prend $\Delta x = \frac{a+b}{n}$ au lieu de $\frac{b-a}{n}$` } : null,
        ].filter(Boolean);
      } else {
        reference = (i, n) => (b - a) / n;
        texte = `On partage $[${a}, ${b}]$ en $n$ sous-intervalles de même largeur. Que vaut $\\Delta x$ ?`;
        methode = T`$\Delta x = \frac{b-a}{n} = \frac{${b}-${a < 0 ? `(${a})` : a}}{n} = \frac{${w}}{n}$.`;
        choix = [
          { tex: frac(w, 'n'), e: (i, n) => w / n, bon: true },
          { tex: frac(1, 'n'), e: (i, n) => 1 / n, erreur: 'oublie la longueur de l’intervalle' },
          a + b > 1 && a + b !== w ? { tex: frac(a + b, 'n'), e: (i, n) => (a + b) / n, erreur: 'additionne les bornes au lieu de les soustraire' } : null,
          { tex: frac('n', w), e: (i, n) => n / w, erreur: 'inverse la fraction' },
          { tex: String(w), e: () => w, erreur: T`oublie de diviser par $n$` },
          b > 1 && b !== w ? { tex: frac(b, 'n'), e: (i, n) => b / n, erreur: T`oublie de soustraire $a$` } : null,
          { tex: frac(w, 'n-1'), e: (i, n) => w / (n - 1), erreur: T`divise par $n-1$ au lieu de $n$` },
        ].filter(Boolean);
      }
      const grille = [];
      for (const i of [1, 2, 3, 5, 7]) for (const n of [6, 8, 10, 13]) grille.push([i, n]);
      const sig = c => (c._s ||= grille.map(([i, n]) => c.e(i, n)));
      const distincts = (x, y) => sig(x).some((v, j) => Math.abs(v - sig(y)[j]) > 1e-9);
      const bon = choix[0];
      const distr = choisirDistracteurs(h, choix.slice(1).map((c, j) => ({ ...c, groupe: j })), bon, distincts);
      if (!distr) return null;
      return {
        modele: this.id, niveau, notion: 'sommations', type: 'expression', texte, formule: '', reference, grille,
        choix: [{ tex: bon.tex, e: bon.e, bon: true }, ...distr.map(c => ({ tex: c.tex, e: c.e, erreur: c.erreur, bon: false }))],
        methode,
      };
    },
  },
  {
    id: 'riemannLimite', niveaux: [3], poids: 1,
    generer(h, niveau) {
      const poly = h.choix(FONCTIONS_RIEMANN)(h);
      // a = 0 donnerait ∫ de 0 à 1 deux fois (b = a + 1 et « toujours de 0 à 1 ») : on le laisse de côté
      const a = h.choix([-1, 1, 1, 2]), w = h.ent(2, 3), b = a + w;
      const I = integralePoly(poly, a, b);
      const X = a === 0 ? T`\frac{${w}i}{n}` : T`${a}+\frac{${w}i}{n}`;
      const morceaux = poly.filter(([c]) => c !== 0).map(([c, p]) => {
        const k = Math.abs(c);
        let corps;
        if (p === 0) corps = String(k);
        else if (p === 1) corps = (k === 1 ? '' : String(k)) + (a === 0 && k === 1 ? X : T`\left({${X}}\right)`);
        else corps = (k === 1 ? '' : String(k)) + T`\left({${X}}\right)^{${p}}`;
        return [c < 0, corps];
      });
      let fX = '';
      morceaux.forEach(([neg, corps], j) => { fX += j === 0 ? (neg ? '-' : '') + corps : (neg ? ' - ' : ' + ') + corps; });
      const somme = morceaux.length > 1 ? T`\left[${fX}\right]` : fX;
      const F0 = x => integralePoly(poly, 0, x);
      return questionValeur(h, {
        modele: this.id, niveau, notion: 'sommations',
        texte: 'Que vaut cette limite d’une somme de Riemann ?',
        formule: T`\displaystyle\lim_{n\to\infty}\sum_{i=1}^{n} ${somme}\,\frac{${w}}{n}`,
        direct: () => { const n = 200000; let s = 0; for (let i = 1; i <= n; i++) s += polyNum(poly, a + w * i / n) * w / n; return s; },
        directTolerance: 1e-3,
        methode: T`On reconnaît $\Delta x = \frac{${w}}{n}$ et $x_{i} = ${a} + i\,\Delta x$ : la limite vaut $\int_{${a}}^{${b}} \left({${texPoly(poly, 'x')}}\right)dx = ${I.tex()}$.`,
      }, I, [
        a !== 0 ? { valeur: integralePoly(poly, 0, w), erreur: T`prend les bornes $0$ et $${w}$ en oubliant $a = ${a}$` } : null,
        { valeur: integralePoly(poly, a, a + 1), erreur: T`prend $b = a + 1$, comme si $\Delta x$ valait $\frac{1}{n}$` },
        { valeur: integralePoly(poly, 0, 1), erreur: 'croit que la limite donne toujours une intégrale de 0 à 1' },
        { valeur: I.fois(w), erreur: T`multiplie encore le résultat par la largeur $${w}$` },
        { valeur: I.div(w), erreur: T`prend $\Delta x = \frac{1}{n}$ au lieu de $\frac{${w}}{n}$` },
        { valeur: polyFr(poly, b).fois(w), erreur: 'garde un seul rectangle ($n = 1$)' },
        a !== 0 ? { valeur: F0(b), erreur: T`oublie de soustraire $F(a)$` } : null,
      ]);
    },
  },
];

// Fonctions des sommes de Riemann : polynômes simples [[coef, puissance], …]
const FONCTIONS_RIEMANN = [
  () => [[1, 2]],
  h => [[1, 2], [h.ent(1, 3), 0]],
  h => [[h.ent(2, 4), 1], [h.ent(1, 3), 0]],
  h => [[2, 2], [h.ent(-2, 2) || 1, 1]],
  h => [[-1, 2], [h.ent(5, 9), 0]],
  () => [[1, 3]],
];

// ------------------------------------------------- Nombres exacts (π, e, ln, racines) -------------------------------
// Combinaison à coefficients rationnels de constantes : 1, π^k, e^k, ln(p) (p premier) et √m (m sans facteur carré).
// Sert aux réponses des intégrales définies : 2\ln(3), \frac{\pi}{4}, e^{2} - 1, \frac{\sqrt{3}}{2}… Même interface que
// Fr (v, egal, tex), ce qui permet de réutiliser questionValeur et la vérification des questions à réponse numérique.

function facteursPremiers(n) {
  const m = new Map();
  let k = n;
  for (let p = 2; p * p <= k; p++) while (k % p === 0) { m.set(p, (m.get(p) || 0) + 1); k /= p; }
  if (k > 1) m.set(k, (m.get(k) || 0) + 1);
  return m;
}
function valeurConstante(cle) {
  if (cle === '1') return 1;
  const [t, a] = cle.split(':'), k = Number(a);
  return t === 'pi' ? Math.PI ** k : t === 'e' ? Math.exp(k) : t === 'ln' ? Math.log(k) : Math.sqrt(k);
}
function texConstante(cle) {
  const [t, a] = cle.split(':');
  if (t === 'pi') return a === '1' ? T`\pi` : T`\pi^{${a}}`;
  if (t === 'e') return a === '1' ? 'e' : `e^{${a}}`;
  return T`\sqrt{${a}}`;
}
// e^{2} avant e, π² avant π, puis les racines ; les logarithmes et la partie rationnelle viennent à la fin
const ordreConstante = cle => { const [t, a] = cle.split(':'), k = Number(a); return t === 'e' ? -k : t === 'pi' ? 100 - k : 200 + k; };

export class Ex {
  constructor(m = new Map()) { this.m = m; for (const [k, v] of [...m]) if (v.estNul()) m.delete(k); }
  static de(x) { return x instanceof Ex ? x : new Ex(new Map([['1', Fr.de(x)]])); }
  static k(cle, c = 1) { return new Ex(new Map([[cle, Fr.de(c)]])); }
  static pi(c = 1, k = 1) { return k === 0 ? Ex.de(c) : Ex.k(`pi:${k}`, c); }          // c·π^k
  static exp(k, c = 1) { return k === 0 ? Ex.de(c) : Ex.k(`e:${k}`, c); }              // c·e^k
  static ln(r, c = 1) {                                                                // c·ln(r), r rationnel > 0
    r = Fr.de(r); c = Fr.de(c);
    if (r.n <= 0) return null;
    let e = new Ex();
    for (const [p, a] of facteursPremiers(r.n)) e = e.plus(Ex.k(`ln:${p}`, c.fois(a)));
    for (const [p, a] of facteursPremiers(r.d)) e = e.plus(Ex.k(`ln:${p}`, c.fois(-a)));
    return e;
  }
  static rac(n, c = 1) {                                                               // c·√n, n entier ≥ 0
    if (n < 0) return null;
    let s = 1, m = n;
    for (let p = 2; p * p <= m; p++) while (m % (p * p) === 0) { m /= p * p; s *= p; }
    const coef = Fr.de(c).fois(s);
    return m <= 1 ? Ex.de(m === 0 ? fr(0) : coef) : Ex.k(`r:${m}`, coef);
  }
  plus(b) { b = Ex.de(b); const m = new Map(this.m); for (const [k, v] of b.m) m.set(k, (m.get(k) || fr(0)).plus(v)); return new Ex(m); }
  moins(b) { return this.plus(Ex.de(b).neg()); }
  fois(c) { c = Fr.de(c); const m = new Map(); for (const [k, v] of this.m) m.set(k, v.fois(c)); return new Ex(m); }  // c rationnel
  div(c) { return this.fois(fr(1).div(Fr.de(c))); }
  neg() { return this.fois(-1); }
  get v() { let s = 0; for (const [k, c] of this.m) s += c.v * valeurConstante(k); return s; }
  egal(b) { return this.moins(b).m.size === 0; }
  estNul() { return this.m.size === 0; }
  rationnel() { if (!this.m.size) return fr(0); return this.m.size === 1 && this.m.has('1') ? this.m.get('1') : null; }
  tex() {
    if (!this.m.size) return '0';
    const morceaux = [];
    const cles = [...this.m.keys()];
    for (const k of cles.filter(k => k !== '1' && !k.startsWith('ln:')).sort((a, b) => ordreConstante(a) - ordreConstante(b))) {
      const c = this.m.get(k), a = c.abs(), K = texConstante(k);
      morceaux.push([c.n < 0, a.d === 1 ? (a.n === 1 ? '' : a.n) + K : T`\frac{${a.n === 1 ? '' : a.n}${K}}{${a.d}}`]);
    }
    // les logarithmes en un seul : k·ln(R), R > 1, k le plus grand possible (6\ln(2), \frac{1}{2}\ln\left(\frac{7}{4}\right))
    const lns = cles.filter(k => k.startsWith('ln:'));
    if (lns.length) {
      let L = 1, g = 0;
      for (const k of lns) { const d = this.m.get(k).d; L = L / pgcd(L, d) * d; }
      for (const k of lns) g = pgcd(g, this.m.get(k).fois(L).n);
      let num = 1, den = 1;
      for (const k of lns) { const p = Number(k.slice(3)), e = this.m.get(k).fois(L).n / g; if (e > 0) num *= p ** e; else den *= p ** -e; }
      let coef = fr(g, L);
      if (num < den) { [num, den] = [den, num]; coef = coef.neg(); }
      const R = new Fr(num, den);
      morceaux.push([coef.n < 0, coefTex(coef.abs()) + (R.d === 1 ? T`\ln(${R.n})` : T`\ln\left(\frac{${R.n}}{${R.d}}\right)`)]);
    }
    if (this.m.has('1')) { const c = this.m.get('1'); morceaux.push([c.n < 0, c.abs().tex()]); }
    // un terme positif d'abord : 3 - e plutôt que -e + 3
    const pos = morceaux.findIndex(([neg]) => !neg);
    if (pos > 0) morceaux.unshift(...morceaux.splice(pos, 1));
    let s = '';
    morceaux.forEach(([neg, corps], j) => { s += j === 0 ? (neg ? '-' : '') + corps : (neg ? ' - ' : ' + ') + corps; });
    return s;
  }
}

// sin(kπ) exact pour k multiple de 1/6 ou de 1/4 (sinon null)
const SIN_PREMIER_QUADRANT = [fr(0), null, fr(1, 2), 'r2', 'r3', null, fr(1)];   // sin(t·15°), t = 0…6
function sinExact(k) {
  const t12 = k.fois(12);
  if (!t12.estEntier()) return null;
  let t = ((t12.n % 24) + 24) % 24;
  const signe = t < 12 ? 1 : -1;
  t %= 12; if (t > 6) t = 12 - t;
  const v = SIN_PREMIER_QUADRANT[t];
  if (v == null) return null;
  return (v === 'r2' ? Ex.rac(2, fr(1, 2)) : v === 'r3' ? Ex.rac(3, fr(1, 2)) : Ex.de(v)).fois(signe);
}
const cosExact = k => sinExact(k.plus(fr(1, 2)));

// Une borne d'intégration : sa valeur, son écriture et sa forme exacte (rationnel q, multiple de π, e^k, ln(n), racine)
export const borne = {
  fr(q) { return { v: q.v, tex: q.d === 1 ? String(q.n) : `${q.n < 0 ? '-' : ''}${Math.abs(q.n)}/${q.d}`, q, angle: q.estNul() ? fr(0) : null }; },
  q(n, d = 1) { return borne.fr(fr(n, d)); },
  pi(n, d = 1) {
    const k = fr(n, d);
    if (k.estNul()) return borne.q(0);
    const num = Math.abs(k.n) === 1 ? T`\pi` : T`${Math.abs(k.n)}\pi`;
    return { v: k.v * Math.PI, tex: (k.n < 0 ? '-' : '') + (k.d === 1 ? num : `${num}/${k.d}`), angle: k };
  },
  e: k => ({ v: Math.exp(k), tex: k === 1 ? 'e' : `e^{${k}}`, e: k }),
  ln: n => ({ v: Math.log(n), tex: T`\ln(${n})`, ln: n }),
  rac: (cle, v, tex) => ({ v, tex, cle }),   // √3, √3/3, √2/2, √3/2
};
const R3 = borne.rac('r3', Math.sqrt(3), T`\sqrt{3}`), R3S3 = borne.rac('r3/3', Math.sqrt(3) / 3, T`\sqrt{3}/3`);
const R2S2 = borne.rac('r2/2', Math.SQRT1_2, T`\sqrt{2}/2`), R3S2 = borne.rac('r3/2', Math.sqrt(3) / 2, T`\sqrt{3}/2`);
const cleBorne = b => b.cle ?? (b.q ? `${b.q.n}/${b.q.d}` : null);

function racineFr(q) { const a = Math.round(Math.sqrt(q.n)), b = Math.round(Math.sqrt(q.d)); return a * a === q.n && b * b === q.d ? fr(a, b) : null; }

// Valeur exacte de x^r en une borne. v = 'carre' : l'erreur (−1)² lu comme −1² (borne négative sans parenthèses).
function exactPuiss(r, b, v) {
  if (r.estNul()) return Ex.de(1);
  if (b.q) {
    const q = b.q;
    if (q.estNul()) return r.n > 0 ? Ex.de(0) : r.n === 0 ? Ex.de(1) : null;
    if (r.estEntier()) {
      let val = q.abs().puiss(Math.abs(r.n));
      if (r.n < 0) val = fr(1).div(val);
      let neg = q.n < 0 && Math.abs(r.n) % 2 === 1;
      if (v === 'carre' && q.n < 0 && r.n > 0 && r.n % 2 === 0) neg = true;
      return Ex.de(neg ? val.neg() : val);
    }
    if (r.d === 2 && q.n > 0) {
      const s = racineFr(q);
      if (s) { let val = s.puiss(Math.abs(r.n)); if (r.n < 0) val = fr(1).div(val); return Ex.de(val); }
      if (q.d !== 1) return null;
      const p = q.n ** Math.abs(r.n);
      if (!Number.isSafeInteger(p)) return null;
      return r.n > 0 ? Ex.rac(p) : Ex.rac(p, fr(1, p));
    }
    return null;
  }
  if (b.angle && r.estEntier() && r.n > 0) return Ex.pi(b.angle.puiss(r.n), r.n);
  if (b.e != null && r.estEntier()) return Ex.exp(b.e * r.n);
  if (b.ln != null && r.egal(1)) return Ex.ln(b.ln);
  return null;
}
// Les autres fonctions de base. Variantes de lecture : 'ln1' (ln(1) = 1), 'exp0' (e^0 = 0), 'cos0' (cos(0) = 0),
// 'echange' (valeurs de sin et de cos échangées), 'degres' (angles des fonctions arc en degrés).
B.lnAbs.exact = (b, v) => {
  if (b.q) return b.q.estNul() ? null : v === 'ln1' && b.q.abs().egal(1) ? Ex.de(1) : Ex.ln(b.q.abs());
  return b.e != null ? Ex.de(b.e) : null;
};
B.exp.exact = (b, v) => {
  if (b.q && b.q.estEntier()) return v === 'exp0' && b.q.estNul() ? Ex.de(0) : Ex.exp(b.q.n);
  return b.ln != null ? Ex.de(b.ln) : null;
};
B.sin.exact = (b, v) => (!b.angle ? null : v === 'echange' && !b.angle.estNul() ? cosExact(b.angle) : sinExact(b.angle));
B.cos.exact = (b, v) => {
  if (!b.angle) return null;
  if (v === 'cos0' && b.angle.estNul()) return Ex.de(0);
  return v === 'echange' && !b.angle.estNul() ? sinExact(b.angle) : cosExact(b.angle);
};
const TABLE_ARC = {   // angle en multiples de π
  atan: { '0/1': [0, 1], '1/1': [1, 4], '-1/1': [-1, 4], r3: [1, 3], 'r3/3': [1, 6] },
  asin: { '0/1': [0, 1], '1/2': [1, 6], '-1/2': [-1, 6], 'r2/2': [1, 4], 'r3/2': [1, 3], '1/1': [1, 2] },
  acos: { '0/1': [1, 2], '1/2': [1, 3], '-1/2': [2, 3], 'r2/2': [1, 4], 'r3/2': [1, 6], '1/1': [0, 1] },
};
function arcExact(nom, b, v) {
  const t = TABLE_ARC[nom][cleBorne(b)];
  if (!t) return null;
  const k = fr(t[0], t[1]);
  return v === 'degres' ? Ex.de(k.fois(180)) : Ex.pi(k);
}
B.arctan.exact = (b, v) => arcExact('atan', b, v);
B.arcsin.exact = (b, v) => arcExact('asin', b, v);
B.arccos.exact = (b, v) => arcExact('acos', b, v);
B.ln1px2.exact = b => (b.q ? Ex.ln(fr(1).plus(b.q.fois(b.q))) : ({ r3: 4, 'r3/3': fr(4, 3) }[b.cle] ? Ex.ln({ r3: 4, 'r3/3': fr(4, 3) }[b.cle]) : null));
B.inv1px2.exact = b => (b.q ? Ex.de(fr(1).div(fr(1).plus(b.q.fois(b.q)))) : ({ r3: fr(1, 4), 'r3/3': fr(3, 4) }[b.cle] ? Ex.de({ r3: fr(1, 4), 'r3/3': fr(3, 4) }[b.cle]) : null));
B.invRac.exact = b => {
  const k = cleBorne(b);
  if (k === '0/1') return Ex.de(1);
  if (k === '1/2' || k === '-1/2') return Ex.rac(3, fr(2, 3));
  if (k === 'r2/2') return Ex.rac(2);
  if (k === 'r3/2') return Ex.de(2);
  return null;
};

// Somme de termes évaluée exactement en une borne (null si une valeur n'a pas de forme exacte)
function evalExact(termes, b, v) {
  let s = Ex.de(0);
  for (const t of regrouper(termes)) {
    const e = t.base.exact ? t.base.exact(b, v) : null;
    if (e == null) return null;
    s = s.plus(e.fois(t.coef));
  }
  return s;
}

export function simpson(f, a, b, n = 1000) {
  const pas = (b - a) / n;
  let s = f(a) + f(b);
  for (let i = 1; i < n; i++) s += f(a + i * pas) * (i % 2 ? 4 : 2);
  return s * pas / 3;
}
// Intégrale numérique robuste aux bornes : x = a + (b − a)(1 − cos πs)/2 rend lisses les singularités en racine
// carrée (√x, 1/√x en 0), que Simpson seul approche mal.
export function integrer(f, a, b, n = 2000) {
  const g = s => {
    const w = (b - a) * Math.PI / 2 * Math.sin(Math.PI * s);
    return w === 0 ? 0 : f(a + (b - a) * (1 - Math.cos(Math.PI * s)) / 2) * w;
  };
  return simpson(g, 0, 1, n);
}

// ------------------------------------------------- Notion 3 : intégrale définie ------------------------------------

const texIntegrale = (a, b, corps, v = 'x') => T`\displaystyle\int_{${a.tex}}^{${b.tex}} ${corps}\,d${v}`;
const VARIANTES_LECTURE = [
  {
    v: 'carre', si: (a, b) => (a.q && a.q.n < 0) || (b.q && b.q.n < 0),
    erreur: (a, b) => { const n = a.q && a.q.n < 0 ? a : b; return T`oublie les parenthèses autour de la borne négative : calcule $(${n.tex})^{2}$ comme $${n.tex}^{2}$`; },
  },
  { v: 'cos0', erreur: () => T`croit que $\cos(0) = 0$` },
  { v: 'exp0', erreur: () => T`croit que $e^0 = 0$` },
  { v: 'ln1', erreur: () => T`croit que $\ln(1) = 1$` },
  { v: 'echange', erreur: () => 'confond les valeurs du sinus et du cosinus d’un angle remarquable' },
];

// Intégrale définie d'une somme de termes [{ sorte, c, p }] (sortes de la notion 1) : réponse exacte, et les erreurs
// typiques (primitive fausse, F(a) − F(b), signe mal distribué, f(b) − f(a), lectures fautives des bornes…).
function questionDefinie(h, niveau, modele, termesI, a, b, options = {}) {
  const integ = termesI.map(t => terme(t.c, baseIntegrande(t.sorte, t.p)));
  const prim = termesI.map(t => PRIM[t.sorte].primitive(t.c, t.p));
  const Fb = evalExact(prim, b), Fa = evalExact(prim, a);
  if (!Fb || !Fa) return { rejet: 'valeur exacte introuvable aux bornes' };
  const I = Fb.moins(Fa);
  const cands = [];
  const ajouter = (valeur, erreur, sorte) => { if (valeur) cands.push({ valeur, erreur, sorte }); };
  const ecart = (termes, v) => { const vb = evalExact(termes, b, v), va = evalExact(termes, a, v); return vb && va ? vb.moins(va) : null; };
  termesI.forEach((t, k) => {
    for (const e of PRIM[t.sorte].erreurs(t.c, t.p)) {
      const ts = prim.slice(); ts[k] = e.t;
      if (new Set(ts.map(u => u.base.cle)).size < ts.length) continue;
      ajouter(ecart(ts), e.erreur, 'prim-' + e.id);
    }
  });
  ajouter(Fa.moins(Fb), T`calcule $F(${a.tex}) - F(${b.tex})$ au lieu de $F(${b.tex}) - F(${a.tex})$`, 'inverse');
  if (!Fa.estNul()) ajouter(Fb, T`oublie de soustraire $F(${a.tex})$`, 'oubliea');
  const morceauxA = regrouper(prim).map(t => t.base.exact(a).fois(t.coef)).filter(e => !e.estNul());
  if (morceauxA.length >= 2) {
    const reste = morceauxA.slice(1).reduce((s, e) => s.plus(e), Ex.de(0));
    ajouter(Fb.moins(morceauxA[0]).plus(reste), T`ne distribue pas le signe $-$ sur tous les termes de $F(${a.tex})$`, 'distribue');
  }
  ajouter(ecart(integ), T`calcule $f(${b.tex}) - f(${a.tex})$ au lieu de passer par une primitive`, 'sansprim');
  for (const L of VARIANTES_LECTURE) {
    if (L.si && !L.si(a, b)) continue;
    const w = ecart(prim, L.v);
    if (w && !w.egal(I)) ajouter(w, L.erreur(a, b), L.v);
  }
  if (!Fa.estNul()) ajouter(Fb.plus(Fa), T`additionne $F(${b.tex})$ et $F(${a.tex})$ au lieu de les soustraire`, 'additionne');
  const k0 = termesI.find(t => t.sorte === 'puiss' && t.p.estNul());
  if (k0) {
    const w = ecart([terme(k0.c, B.puiss(1))]);
    if (w) ajouter(I.moins(w), T`intègre la constante $${k0.c.tex()}$ en $${k0.c.tex()}$ au lieu de $${texSomme([terme(k0.c, B.puiss(1))])}$`, 'constante');
  }
  if (termesI.length === 1 && !termesI[0].c.abs().egal(1)) ajouter(I.div(termesI[0].c), T`oublie le coefficient $${termesI[0].c.tex()}$`, 'coef');
  for (const t of termesI) {
    // e^b − e^a lu comme e^{b−a} ; ln(b) − ln(a) lu comme ln(b − a)
    if (t.sorte === 'exp' && a.q && b.q && a.q.estEntier() && b.q.estEntier() && !a.q.estNul()) {
      const reste = ecart(prim.filter(u => u.base.cle !== 'exp'));
      if (reste) ajouter(reste.plus(Ex.exp(b.q.n - a.q.n, t.c)), T`écrit $e^{${b.tex}} - e^{${a.tex}} = e^{${b.q.n - a.q.n}}$`, 'expdiff');
    }
    if (t.sorte === 'inv' && a.q && b.q && a.q.egal(1) && b.q.estEntier() && b.q.n > 2) {
      const reste = ecart(prim.filter(u => u.base.cle !== 'lnabs'));
      if (reste) ajouter(reste.plus(Ex.ln(b.q.n - 1, t.c)), T`écrit $\ln(${b.tex}) - \ln(1) = \ln(${b.q.n - 1})$`, 'lndiff');
    }
  }
  if (options.degres) ajouter(ecart(prim, 'degres'), 'donne les angles en degrés au lieu de radians', 'degres');
  for (const c of options.extras ? options.extras(I, prim) : []) ajouter(c.valeur, c.erreur, c.sorte);
  const f = fonctionSomme(integ);
  const corps = integ.length > 1 ? T`\left({${texSomme(integ)}}\right)` : texSomme(integ);
  return questionValeur(h, {
    modele, niveau, notion: 'definie',
    texte: options.texte || 'Calcule l’intégrale définie.',
    formule: texIntegrale(a, b, corps),
    direct: () => integrer(f, a.v, b.v), directTolerance: 1e-7,
    methode: (options.prefixeMethode || '') + T`Une primitive est $F(x) = ${texSomme(prim)}$, donc l'intégrale vaut $F(${b.tex}) - F(${a.tex}) = ${I.tex()}$.`,
  }, I, cands);
}

// Monôme c·x^p (variable v) : écriture et valeur
function mono(c, p, v = 'x') {
  const corps = p === 0 ? '' : p === 1 ? v : `${v}^{${p}}`;
  return {
    c, p, v, f: x => c * x ** p,
    tex: p === 0 ? String(c) : (c === 1 ? '' : c === -1 ? '-' : String(c)) + corps,
    puiss: k => mono(c ** k, p * k, v),
  };
}
// Intégrandes g(t) du théorème fondamental (première partie) ; m : la borne, monôme en x (ou t)
const G_TFC = [
  {
    id: 'sin', g: Math.sin, G: t => -Math.cos(t), seul: m => T`\sin(${m.tex})`, facteur: m => T`\sin(${m.tex})`,
    valeur: a => (a === 0 ? null : T`\sin(${a})`),
    derivee: (u, up) => ({ tex: up.tex + T`\cos(${u.tex})`, f: x => up.f(x) * Math.cos(u.f(x)) }),
    integre: (u, a) => (a === 0 ? T`1 - \cos(${u.tex})` : T`-\cos(${u.tex}) + \cos(${a})`),
  },
  {
    id: 'cos', g: Math.cos, G: Math.sin, seul: m => T`\cos(${m.tex})`, facteur: m => T`\cos(${m.tex})`,
    valeur: a => (a === 0 ? '1' : T`\cos(${a})`),
    derivee: (u, up) => ({ tex: '-' + up.tex + T`\sin(${u.tex})`, f: x => -up.f(x) * Math.sin(u.f(x)) }),
    integre: (u, a) => (a === 0 ? T`\sin(${u.tex})` : T`\sin(${u.tex}) - \sin(${a})`),
  },
  {
    id: 'exp', g: Math.exp, G: Math.exp, seul: m => `e^{${m.tex}}`, facteur: m => `e^{${m.tex}}`,
    valeur: a => ['1', 'e', 'e^{2}'][a],
    integre: (u, a) => `e^{${u.tex}} - ${['1', 'e', 'e^{2}'][a]}`,
  },
  {
    id: 'rac', g: t => Math.sqrt(1 + t * t), seul: m => T`\sqrt{1+${m.puiss(2).tex}}`, facteur: m => T`\sqrt{1+${m.puiss(2).tex}}`,
    valeur: a => ['1', T`\sqrt{2}`, T`\sqrt{5}`][a],
  },
  {
    id: 'ln', g: t => Math.log(1 + t * t), seul: m => T`\ln(1+${m.puiss(2).tex})`, facteur: m => T`\ln(1+${m.puiss(2).tex})`,
    valeur: a => [null, T`\ln(2)`, T`\ln(5)`][a],
  },
  {
    id: 'cube', g: t => t ** 3 + 1, seul: m => `${m.puiss(3).tex}+1`, facteur: m => `(${m.puiss(3).tex}+1)`,
    valeur: a => String(a ** 3 + 1),
    derivee: (u, up) => { const d = mono(3 * u.c ** 2 * up.c, 2 * u.p + up.p); return { tex: d.tex, f: d.f }; },
  },
];

const ANGLES_DEBUT = [[0, 1], [1, 6], [1, 4], [1, 3]];
const ANGLES_FIN = [[1, 3], [1, 2], [2, 3], [3, 4], [1, 1], [3, 2]];

const MODELES_DEFINIE = [
  {
    id: 'polynome', niveaux: [1], poids: 1,
    generer(h, niveau) {
      const a = h.choix([-2, -1, -1, 0, 0, 1]), b = a + h.ent(1, 3);
      const exps = h.melanger([1, 2, 3]).slice(0, h.ent(1, 2)).sort((x, y) => y - x);
      const termes = exps.map(e => ({ sorte: 'puiss', p: fr(e), c: fr((e + 1) * h.ent(1, 3) * h.signe()) }));
      termes.push({ sorte: 'puiss', p: fr(0), c: fr(h.ent(1, 6) * h.signe()) });
      return questionDefinie(h, niveau, this.id, termes, borne.q(a), borne.q(b));
    },
  },
  {
    id: 'puissances', niveaux: [2], poids: 1,
    generer(h, niveau) {
      const [a, b] = h.choix([[1, 4], [1, 4], [1, 9], [4, 9], [0, 4], [0, 1]]);
      const r = h.choix(a === 0 ? [fr(1, 2), fr(3, 2)] : [fr(1, 2), fr(-1, 2), fr(3, 2)]);
      const autre = h.choix(a === 0 ? ['p1', 'p0'] : ['m2', 'p1', 'p0', 'm2']);
      const termes = [{ sorte: 'puiss', p: r, c: coefPuissance(h, r, 0.8) }];
      if (autre === 'm2') termes.push({ sorte: 'puiss', p: fr(-2), c: fr(h.ent(1, 6) * h.signe()) });
      else termes.push({ sorte: 'puiss', p: fr(autre === 'p1' ? 1 : 0), c: fr(h.ent(1, 4) * h.signe() * (autre === 'p1' ? 2 : 1)) });
      return questionDefinie(h, niveau, this.id, h.r() < 0.5 ? termes : termes.reverse(), borne.q(a), borne.q(b), {
        prefixeMethode: 'On réécrit d’abord les racines en puissances de $x$. ',
      });
    },
  },
  {
    id: 'trig', niveaux: [2], poids: 1,
    generer(h, niveau) {
      const A = h.choix(ANGLES_DEBUT), Bf = h.choix(ANGLES_FIN.filter(([n, d]) => n / d > A[0] / A[1]));
      const termes = [{ sorte: h.choix(['sin', 'cos']), c: fr(h.ent(1, 4) * h.signe()) }];
      // ∫ cos à partir de 0 seul : F(0) = 0, trop peu d'erreurs distinctes ; on ajoute un terme
      if ((A[0] === 0 && termes[0].sorte === 'cos') || h.r() < 0.45) termes.push({ sorte: 'puiss', p: fr(h.choix([0, 1])), c: fr(h.ent(1, 3) * h.signe()) });
      return questionDefinie(h, niveau, this.id, h.melanger(termes), borne.pi(A[0], A[1]), borne.pi(Bf[0], Bf[1]), { prefixeMethode: 'Les bornes sont en radians. ' });
    },
  },
  {
    id: 'logexp', niveaux: [2], poids: 1,
    generer(h, niveau) {
      const forme = h.choix(['ln', 'ln', 'exp', 'expln']);
      let a, b, termes;
      if (forme === 'ln') {
        a = borne.q(1); b = h.r() < 0.3 ? borne.e(h.choix([1, 2])) : borne.q(h.choix([2, 3, 5, 6, 7]));
        termes = [{ sorte: 'inv', c: fr(h.ent(1, 6) * h.signe()) }];
        if (h.r() < 0.6) termes.push({ sorte: 'puiss', p: fr(h.choix([0, 1])), c: fr(h.ent(1, 4) * h.signe()) });
      } else if (forme === 'exp') {
        [a, b] = h.choix([[0, 1], [0, 2], [1, 2], [0, 1]]).map(x => borne.q(x));
        termes = [{ sorte: 'exp', c: fr(h.ent(1, 5) * h.signe()) }];
        if (h.r() < 0.6) termes.push({ sorte: 'puiss', p: fr(h.choix([0, 1])), c: fr(h.ent(1, 4) * h.signe()) });
      } else {
        a = borne.q(0); b = borne.ln(h.ent(2, 5));
        termes = [{ sorte: 'exp', c: fr(h.ent(1, 5) * h.signe()) }];
        if (h.r() < 0.5) termes.push({ sorte: 'puiss', p: fr(0), c: fr(h.ent(1, 4) * h.signe()) });
      }
      return questionDefinie(h, niveau, this.id, h.melanger(termes), a, b);
    },
  },
  {
    id: 'speciales', niveaux: [2, 3], poids: 0.8,
    generer(h, niveau) {
      const sp = h.choix(['atan', 'asin']);
      const [a, b] = sp === 'atan'
        ? h.choix([[borne.q(0), borne.q(1)], [borne.q(0), R3], [borne.q(-1), borne.q(1)], [borne.q(0), R3S3], [R3S3, R3], [borne.q(1), R3]])
        : h.choix([[borne.q(0), borne.q(1, 2)], [borne.q(0), R2S2], [borne.q(0), R3S2], [borne.q(1, 2), R3S2], [borne.q(-1, 2), borne.q(1, 2)]]);
      const k = fr(h.ent(2, 6) * (h.r() < 0.8 ? 1 : -1));
      return questionDefinie(h, niveau, this.id, [{ sorte: sp, c: k }], a, b, {
        degres: true,
        extras: () => {
          const l = [];
          if (sp === 'asin') {
            // traite (1 − x²)^{−1/2} comme une simple puissance : 2√(1 − x²)
            const rac = x => { const q = x.q ?? { 'r2/2': fr(1, 2), 'r3/2': fr(3, 4) }[x.cle]; if (!q) return null; const w = fr(1).moins(x.q ? q.fois(q) : q); return Ex.rac(w.n * w.d, fr(1, w.d)); };
            const rb = rac(b), ra = rac(a);
            if (rb && ra) l.push({ valeur: rb.moins(ra).fois(k.fois(2)), erreur: T`intègre $(1-x^{2})^{-1/2}$ comme une simple puissance : $2\sqrt{1-x^{2}}$`, sorte: 'puissance' });
          }
          return l;
        },
      });
    },
  },
  {
    // Linéarité, avec des intégrales connues
    id: 'proprietes', niveaux: [2], poids: 0.8,
    generer(h, niveau) {
      const a = h.ent(0, 2), b = a + h.ent(2, 4), L = b - a;
      const A = h.ent(1, 9) * h.signe(), Bv = h.ent(1, 9) * h.signe();
      const k = h.ent(2, 5), m = h.ent(1, 4), n = h.ent(1, 5) * h.signe();
      const bonne = fr(k * A - m * Bv + n * L), par = x => (x < 0 ? `(${x})` : String(x));
      const mg = `${m === 1 ? '' : m}g(x)`;
      return questionValeur(h, {
        modele: this.id, niveau, notion: 'definie',
        texte: T`On sait que $\int_{${a}}^{${b}} f(x)\,dx = ${A}$ et que $\int_{${a}}^{${b}} g(x)\,dx = ${Bv}$. Que vaut l'intégrale ?`,
        formule: T`\displaystyle\int_{${a}}^{${b}} \left({${k}f(x) - ${mg} ${n < 0 ? '-' : '+'} ${Math.abs(n)}}\right)\,dx`,
        direct: () => simpson(() => k * A / L - m * Bv / L + n, a, b, 10),
        methode: T`On sépare l'intégrale (linéarité) : $${k} \cdot ${par(A)} - ${m} \cdot ${par(Bv)} + ${par(n)} \cdot (${b} - ${a}) = ${bonne.tex()}$, car l'intégrale de la constante $${n}$ vaut $${par(n)} \cdot (${b} - ${a})$.`,
      }, bonne, [
        { valeur: fr(k * A - m * Bv + n), erreur: T`intègre la constante $${n}$ en $${n}$ au lieu de $${par(n)} \cdot (${b} - ${a})$` },
        { valeur: fr(k * A + m * Bv + n * L), erreur: T`perd le signe $-$ devant $${mg}$` },
        { valeur: fr(A - Bv + n * L), erreur: m === 1 ? T`oublie la constante $${k}$ devant $f(x)$` : T`oublie les constantes $${k}$ et $${m}$ devant $f(x)$ et $g(x)$` },
        { valeur: fr(k * A - m * Bv), erreur: T`oublie le terme constant $${n}$` },
        a !== 0 ? { valeur: fr(k * A - m * Bv + n * b), erreur: T`calcule l'intégrale de la constante $${n}$ comme $${par(n)} \cdot ${b}$, sans soustraire la borne inférieure` } : null,
        { valeur: fr(k * A - m * Bv - n * L), erreur: T`change le signe du terme constant` },
      ]);
    },
  },
  {
    // Relation de Chasles avec une intégrale aux bornes « à l'envers »
    id: 'chasles', niveaux: [3], poids: 0.7,
    generer(h, niveau) {
      const a = h.ent(0, 2), c = a + h.ent(1, 2), b = c + h.ent(1, 3);
      const A = h.ent(2, 12) * h.signe(), Bv = h.ent(1, 9) * h.signe(), k = h.ent(2, 4);
      const bonne = fr(k * (A + Bv)), par = x => (x < 0 ? `(${x})` : String(x));
      return questionValeur(h, {
        modele: this.id, niveau, notion: 'definie',
        texte: T`On sait que $\int_{${a}}^{${b}} f(x)\,dx = ${A}$ et que $\int_{${b}}^{${c}} f(x)\,dx = ${Bv}$. Que vaut l'intégrale ?`,
        formule: T`\displaystyle\int_{${a}}^{${c}} ${k}f(x)\,dx`,
        direct: () => {
          // une fonction constante par morceaux qui respecte les données
          const beta = -Bv / (b - c), alpha = (A - beta * (b - c)) / (c - a);
          return k * simpson(() => alpha, a, c, 10);
        },
        methode: T`Relation de Chasles : $\int_{${a}}^{${c}} f(x)\,dx = \int_{${a}}^{${b}} f(x)\,dx + \int_{${b}}^{${c}} f(x)\,dx = ${A} + ${par(Bv)}$, puis on multiplie par $${k}$.`,
      }, bonne, [
        { valeur: fr(k * (A - Bv)), erreur: T`soustrait $\int_{${b}}^{${c}} f(x)\,dx$ au lieu de l'additionner (confusion avec $\int_{${c}}^{${b}} f(x)\,dx$)` },
        { valeur: fr(A + Bv), erreur: T`oublie le facteur $${k}$` },
        { valeur: fr(k * A + Bv), erreur: T`multiplie seulement la première intégrale par $${k}$` },
        { valeur: fr(-k * (A + Bv)), erreur: 'inverse le signe du résultat' },
        { valeur: fr(k * (Bv - A)), erreur: T`calcule $\int_{${b}}^{${c}} f(x)\,dx - \int_{${a}}^{${b}} f(x)\,dx$` },
        { valeur: fr(k * A), erreur: T`ne garde que $\int_{${a}}^{${b}} f(x)\,dx$` },
      ]);
    },
  },
  {
    // Dérivée d'une intégrale dont une borne dépend de x
    id: 'tfc1', niveaux: [3], poids: 1.2,
    generer(h, niveau) {
      const G = h.choix(G_TFC);
      const [cu, pu] = h.choix([[1, 2], [1, 2], [1, 3], [2, 1], [3, 1], [2, 2]]);
      const u = mono(cu, pu), up = mono(cu * pu, pu - 1), X = mono(1, 1), Tt = mono(1, 1, 't');
      const a = h.choix([0, 1, 2]);
      const bas = h.r() < 0.3, s = bas ? -1 : 1, sg = bas ? '-' : '';
      const gu = x => G.g(u.f(x));
      const S = m => (bas ? G.facteur(m) : G.seul(m));   // −(x³ + 1) et non −x³ + 1
      const choix = [
        { tex: sg + up.tex + G.facteur(u), e: x => s * up.f(x) * gu(x), bon: true },
        { tex: sg + S(u), e: x => s * gu(x), erreur: T`oublie de multiplier par la dérivée de la borne $${u.tex}$ (dérivation en chaîne)` },
        { tex: sg + S(X), e: x => s * G.g(x), erreur: T`remplace $t$ par $x$ au lieu de la borne $${u.tex}$` },
        { tex: sg + up.tex + G.facteur(X), e: x => s * up.f(x) * G.g(x), erreur: T`remplace $t$ par $x$ au lieu de $${u.tex}$, puis multiplie par $${up.tex}$` },
        { tex: sg + u.tex + G.facteur(u), e: x => s * u.f(x) * gu(x), erreur: T`multiplie par la borne $${u.tex}$ au lieu de sa dérivée $${up.tex}$` },
      ];
      if (bas) choix.push({ tex: up.tex + G.facteur(u), e: x => up.f(x) * gu(x), erreur: T`oublie le signe $-$ : la variable $x$ est dans la borne inférieure` });
      const ga = G.valeur(a);
      if (!bas && ga) choix.push({ tex: `${up.tex}${G.facteur(u)} - ${ga}`, e: x => up.f(x) * gu(x) - G.g(a), erreur: T`soustrait la valeur de l'intégrande à la borne $${a}$, comme pour une intégrale évaluée` });
      if (G.derivee) {
        const d = G.derivee(u, up);
        const neg = (s < 0) !== d.tex.startsWith('-');
        choix.push({ tex: (neg ? '-' : '') + d.tex.replace(/^-/, ''), e: x => s * d.f(x), erreur: 'dérive l’intégrande au lieu de seulement le remplacer à la borne' });
      }
      if (!bas && G.integre) choix.push({ tex: G.integre(u, a), e: x => G.G(u.f(x)) - G.G(a), erreur: 'calcule l’intégrale au lieu de la dériver' });
      const points = [0.25, 0.4, 0.55, 0.7, 0.85, 1.0, 1.15, 1.3, 1.45];
      const sigs = c => (c._s ||= points.map(c.e));
      const distincts = (x, y) => sigs(x).some((v, j) => !proche(v, sigs(y)[j], 1e-3));
      const bon = choix[0];
      const distr = choisirDistracteurs(h, choix.slice(1).map((c, j) => ({ ...c, groupe: j, sorte: 'e' + j })), bon, distincts);
      if (!distr) return null;
      const H = x => s * simpson(G.g, a, u.f(x), 600);
      const integrale = bas ? T`\int_{${u.tex}}^{${a}} ${G.facteur(Tt)}\,dt` : T`\int_{${a}}^{${u.tex}} ${G.facteur(Tt)}\,dt`;
      return {
        modele: this.id, niveau, notion: 'definie', type: 'fonction',
        texte: 'Trouve la dérivée.',
        formule: T`\displaystyle\frac{d}{dx}${integrale}`,
        H, reference: x => (H(x + 1e-4) - H(x - 1e-4)) / 2e-4, points, domaine: [0.2, 1.5],
        choix: [{ tex: bon.tex, e: bon.e, bon: true }, ...distr.map(c => ({ tex: c.tex, e: c.e, erreur: c.erreur, bon: false }))],
        methode: T`Théorème fondamental (première partie) et dérivation en chaîne : on remplace $t$ par $${u.tex}$, puis on multiplie par la dérivée de la borne, $${up.tex}$.`
          + (bas ? T` Comme $x$ est dans la borne inférieure, $\int_{${u.tex}}^{${a}} = -\int_{${a}}^{${u.tex}}$ : on change le signe.` : ''),
      };
    },
  },
  {
    // Fonction définie par morceaux : on coupe l'intégrale (Chasles)
    id: 'morceaux', niveaux: [3], poids: 1,
    generer(h, niveau) {
      const a = h.choix([-2, -1, 0, 0]), c = a + h.ent(1, 2), b = c + h.ent(1, 2);
      const p1 = h.r() < 0.5 ? [[h.ent(1, 3) * h.signe(), 2], [h.ent(1, 3) * h.signe(), 0]] : [[2 * h.ent(1, 3) * h.signe(), 1], [h.ent(1, 4) * h.signe(), 0]];
      const p2 = h.r() < 0.5 ? [[2 * h.ent(1, 2) * h.signe(), 1], [h.ent(1, 5) * h.signe(), 0]] : [[h.ent(1, 6) * h.signe(), 0]];
      const I1 = integralePoly(p1, a, c), I2 = integralePoly(p2, c, b), I = I1.plus(I2);
      const prim = (poly, x) => integralePoly(poly, 0, x);
      const par = q => (q.n < 0 ? `\\left({${q.tex()}}\\right)` : q.tex());
      const t1 = texPoly(p1, 'x'), t2 = texPoly(p2, 'x');
      const ent = p => (nbTermes(p) > 1 ? T`\left({${texPoly(p, 'x')}}\right)` : texPoly(p, 'x'));
      return questionValeur(h, {
        modele: this.id, niveau, notion: 'definie',
        texte: T`Calcule $\int_{${a}}^{${b}} f(x)\,dx$ pour la fonction définie par morceaux ci-dessous.`,
        formule: T`f(x) = \begin{cases} ${t1} & \text{si } x < ${c} \\ ${t2} & \text{si } x \geq ${c} \end{cases}`,
        direct: () => simpson(x => polyNum(p1, x), a, c) + simpson(x => polyNum(p2, x), c, b),
        directTolerance: 1e-8,
        methode: T`On coupe en $x = ${c}$ (relation de Chasles) : $\int_{${a}}^{${c}} ${ent(p1)}\,dx + \int_{${c}}^{${b}} ${ent(p2)}\,dx = ${I1.tex()} + ${par(I2)} = ${I.tex()}$.`,
      }, I, [
        { valeur: integralePoly(p1, a, b), erreur: 'utilise la première expression sur tout l’intervalle', sorte: 'p1' },
        { valeur: integralePoly(p2, a, b), erreur: 'utilise la deuxième expression sur tout l’intervalle', sorte: 'p2' },
        { valeur: integralePoly(p2, a, c).plus(integralePoly(p1, c, b)), erreur: 'échange les deux morceaux', sorte: 'echange' },
        { valeur: I1.moins(I2), erreur: 'soustrait les deux morceaux au lieu de les additionner', sorte: 'soustrait' },
        { valeur: I1, erreur: T`oublie le morceau entre $${c}$ et $${b}$`, sorte: 'oubli2' },
        { valeur: I2, erreur: T`oublie le morceau entre $${a}$ et $${c}$`, sorte: 'oubli1' },
        { valeur: prim(p2, b).moins(prim(p1, a)), erreur: T`calcule $F_{2}(${b}) - F_{1}(${a})$ sans couper l'intégrale en $x = ${c}$`, sorte: 'melange' },
      ]);
    },
  },
];

// ------------------------------------------------- Notion 4 : changement de variable -------------------------------

// Un facteur d'un produit : son écriture seul, et quand il est multiplié (avec des parenthèses au besoin)
const facteur = (seul, fois = seul) => ({ seul, fois });
// c (Fr ≥ 0) × facteurs du numérateur / du dénominateur. devant : coefficient écrit devant (\frac{2}{3}(x+1)^{3/2})
// plutôt qu'en fraction (\frac{(x+1)^{5}}{10}), comme dans les notes.
function texFacteurs(c, num, den, devant = false) {
  const nSeul = num.length === 1, n = num.map(f => f.fois).join('');
  if (!den.length) {
    if (!num.length) return c.tex();
    if (c.d === 1 || devant) return coefTex(c) + (nSeul && c.egal(1) ? num[0].seul : n);
    return T`\frac{${c.n === 1 ? (nSeul ? num[0].seul : n) : c.n + n}}{${c.d}}`;
  }
  const haut = !num.length ? String(c.n) : c.n === 1 ? (nSeul ? num[0].seul : n) : c.n + n;
  const bas = c.d === 1 && den.length === 1 ? den[0].seul : (c.d === 1 ? '' : c.d) + den.map(f => f.fois).join('');
  return T`\frac{${haut}}{${bas}}`;
}
// « Parties » d'un terme : facteurs, fonction (sans le coefficient), coefficient devant ou non
const pw = (v, r) => (r.estEntier() ? v ** r.n : v > 0 ? Math.pow(v, r.v) : NaN);
const P = {
  puiss: (I, r) => (r.n > 0 ? { num: [I.puiss(r)], den: [], f: x => pw(I.f(x), r), devant: !r.estEntier() }
    : { num: [], den: [I.puiss(r.abs())], f: x => pw(I.f(x), r), devant: false }),
  ln: I => ({ num: [facteur(I.positif ? T`\ln(${I.t})` : T`\ln|${I.t}|`)], den: [], f: x => Math.log(Math.abs(I.f(x))), devant: true }),
  exp: I => ({ num: [facteur(`e^{${I.t}}`)], den: [], f: x => Math.exp(I.f(x)), devant: true }),
  sin: I => ({ num: [facteur(T`\sin(${I.t})`)], den: [], f: x => Math.sin(I.f(x)), devant: true }),
  cos: I => ({ num: [facteur(T`\cos(${I.t})`)], den: [], f: x => Math.cos(I.f(x)), devant: true }),
  expPuiss: I => ({ num: [facteur(`e^{${I.tPlus1}}`)], den: [facteur(I.tPlus1, `(${I.tPlus1})`)], f: x => Math.exp(I.f(x) + 1) / (I.f(x) + 1), devant: false }),
  expDivU: I => ({ num: [facteur(`e^{${I.t}}`)], den: [facteur(I.t, I.tFois)], f: x => Math.exp(I.f(x)) / I.f(x), devant: false }),
  x: p => ({ num: [facteur(p === 1 ? 'x' : `x^{${p}}`)], den: [], f: x => x ** p, devant: false }),
  fn: (tex, f) => ({ num: [facteur(tex)], den: [], f, devant: true }),
  surx: { num: [], den: [facteur('x')], f: x => 1 / x, devant: false },
  fois: (A, Bp) => ({ num: [...A.num, ...Bp.num], den: [...A.den, ...Bp.den], f: x => A.f(x) * Bp.f(x), devant: A.devant || Bp.devant }),
};
function termeP(c, p) {
  const cle = p.num.map(x => x.fois).join('·') + '/' + p.den.map(x => x.fois).join('·');
  return terme(c, { cle, f: p.f, tex: k => texFacteurs(k, p.num, p.den, p.devant) });
}

// Fonctions intérieures u(x)
function interieurPoly(t, f, positif = false) {
  const par = t.includes('\\frac') ? T`\left({${t}}\right)` : `(${t})`;   // grandes parenthèses autour d'une fraction
  return {
    t, tFois: par, f, positif, tPlus1: `${t}+1`,
    puiss(r) {
      if (r.egal(1)) return facteur(t, par);
      if (r.estEntier()) return facteur(`${par}^{${r.n}}`);
      if (r.egal(fr(1, 2))) return facteur(T`\sqrt{${t}}`);
      return facteur(`${par}^{${r.n}/${r.d}}`);
    },
  };
}
function interieurFonction(nom, f) {          // sin(x), cos(x), ln(x)
  const t = `\\${nom}(x)`;
  return {
    t, tFois: t, f, positif: false, tPlus1: `${t}+1`,
    puiss(r) {
      if (r.egal(1)) return facteur(t);
      if (r.estEntier()) return facteur(nom === 'ln' ? `(${t})^{${r.n}}` : `\\${nom}^{${r.n}}(x)`);
      if (r.egal(fr(1, 2))) return facteur(T`\sqrt{${t}}`);
      return facteur(`(${t})^{${r.n}/${r.d}}`);
    },
  };
}
function interieurLin(a, b) {                 // ax + b (constante d'abord si a < 0 : 5 - 2x)
  const tex = (a0, b0) => (a0 < 0 && b0 > 0 ? texPoly([[b0, 0], [a0, 1]], 'x') : texPoly([[a0, 1], [b0, 0]], 'x'));
  return { ...interieurPoly(tex(a, b), x => a * x + b), a, b, tPlus1: tex(a, b + 1) };
}

// u(x) des changements de variable « en chaîne » : du = λ·m(x) dx ; M = primitive de m (pour l'erreur du produit)
const INTERIEURS = {
  x2c: h => { const c = h.ent(1, 9); return { id: 'x2c', ...interieurPoly(texPoly([[1, 2], [c, 0]], 'x'), x => x * x + c, true), c, lambda: 2, m: P.x(1), mTex: 'x', M: P.x(2), Mc: fr(1, 2), du: T`2x\,dx`, mDevant: true, uExact: q => q.fois(q).plus(c) }; },
  x3c: h => { const c = h.ent(1, 8); return { id: 'x3c', ...interieurPoly(texPoly([[1, 3], [c, 0]], 'x'), x => x ** 3 + c), c, lambda: 3, m: P.x(2), mTex: 'x^{2}', M: P.x(3), Mc: fr(1, 3), du: T`3x^{2}\,dx`, mDevant: true, domaine: [Math.cbrt(-c) + 0.3, 2.4], uExact: q => q.puiss(3).plus(c) }; },
  x2: () => ({ id: 'x2', ...interieurPoly('x^{2}', x => x * x), tFois: 'x^{2}', lambda: 2, m: P.x(1), mTex: 'x', M: P.x(2), Mc: fr(1, 2), du: T`2x\,dx`, mDevant: true, domaine: [-2, 2], uExact: q => q.fois(q) }),
  x3: () => ({ id: 'x3', ...interieurPoly('x^{3}', x => x ** 3), tFois: 'x^{3}', lambda: 3, m: P.x(2), mTex: 'x^{2}', M: P.x(3), Mc: fr(1, 3), du: T`3x^{2}\,dx`, mDevant: true, domaine: [-1.6, 1.6] }),
  sin: () => ({ id: 'sin', ...interieurFonction('sin', Math.sin), lambda: 1, m: P.fn(T`\cos(x)`, Math.cos), mTex: T`\cos(x)`, M: P.fn(T`\sin(x)`, Math.sin), Mc: fr(1), du: T`\cos(x)\,dx`, mDevant: false, domaine: [0.2, 2.9], mLn: P.fn(T`\ln|\cos(x)|`, x => Math.log(Math.abs(Math.cos(x)))) }),
  cos: () => ({ id: 'cos', ...interieurFonction('cos', Math.cos), lambda: -1, m: P.fn(T`\sin(x)`, Math.sin), mTex: T`\sin(x)`, M: P.fn(T`\cos(x)`, Math.cos), Mc: fr(-1), du: T`-\sin(x)\,dx`, mDevant: false, domaine: [-1.3, 1.3], mLn: P.fn(T`\ln|\sin(x)|`, x => Math.log(Math.abs(Math.sin(x)))) }),
  ln: () => ({ id: 'ln', ...interieurFonction('ln', Math.log), lambda: 1, m: P.surx, mTex: T`\frac{1}{x}`, M: P.fn(T`\ln(x)`, Math.log), Mc: fr(1), du: T`\frac{1}{x}\,dx`, mDevant: true, domaine: [0.2, 3] }),
  expc: h => { const c = h.ent(1, 5); return { id: 'expc', ...interieurPoly(T`e^{x} + ${c}`, x => Math.exp(x) + c, true), c, lambda: 1, m: P.fn('e^{x}', Math.exp), mTex: 'e^{x}', M: P.fn('e^{x}', Math.exp), Mc: fr(1), du: T`e^{x}\,dx`, mDevant: true, mLn: P.x(1) }; },
};
INTERIEURS.x2c.positif = true;

// Fonctions extérieures g(u) : primitive G (coefficient et parties) et erreurs typiques sur G
function exterieur(nom, h, I) {
  const R = (n, d = 1) => fr(n, d);
  switch (nom) {
    case 'puiss': {
      const n = h.ent(2, I.id === 'ln' ? 3 : 4);
      return {
        g: P.puiss(I, R(n)), gU: `u^{${n}}`, G: { c: R(1, n + 1), p: P.puiss(I, R(n + 1)) }, n,
        Gu: { c: R(1, n + 1), base: B.puiss(n + 1) },
        erreurs: [
          { id: 'ancien', erreur: `divise par l'ancien exposant ($${n}$) au lieu du nouveau ($${n + 1}$)`, c: R(1, n), p: P.puiss(I, R(n + 1)), base: B.puiss(n + 1) },
          { id: 'sansdiv', erreur: `augmente l'exposant sans diviser par $${n + 1}$`, c: R(1), p: P.puiss(I, R(n + 1)), base: B.puiss(n + 1) },
          { id: 'multnouv', erreur: `multiplie par le nouvel exposant ($${n + 1}$) au lieu de diviser`, c: R(n + 1), p: P.puiss(I, R(n + 1)), base: B.puiss(n + 1) },
          { id: 'derivee', erreur: 'dérive la puissance au lieu de l’intégrer', c: R(n), p: P.puiss(I, R(n - 1)), base: B.puiss(n - 1) },
        ],
      };
    }
    case 'rac': return {
      g: P.puiss(I, R(1, 2)), gU: T`\sqrt{u}`, G: { c: R(2, 3), p: P.puiss(I, R(3, 2)) }, Gu: { c: R(2, 3), base: B.puiss(R(3, 2)) },
      erreurs: [
        { id: 'mult32', erreur: T`multiplie par $\frac{3}{2}$ au lieu de diviser par $\frac{3}{2}$`, c: R(3, 2), p: P.puiss(I, R(3, 2)), base: B.puiss(R(3, 2)) },
        { id: 'sansdiv', erreur: T`augmente l'exposant à $\frac{3}{2}$ sans diviser par $\frac{3}{2}$`, c: R(1), p: P.puiss(I, R(3, 2)), base: B.puiss(R(3, 2)) },
        { id: 'ancien', erreur: T`divise par l'ancien exposant ($\frac{1}{2}$) au lieu du nouveau ($\frac{3}{2}$)`, c: R(2), p: P.puiss(I, R(3, 2)), base: B.puiss(R(3, 2)) },
        { id: 'derivee', erreur: 'dérive la racine au lieu de l’intégrer', c: R(1, 2), p: P.puiss(I, R(-1, 2)), base: B.puiss(R(-1, 2)) },
      ],
    };
    case 'invrac': return {
      g: P.puiss(I, R(-1, 2)), gU: T`\frac{1}{\sqrt{u}}`, G: { c: R(2), p: P.puiss(I, R(1, 2)) },
      erreurs: [
        { id: 'demi', erreur: T`multiplie par $\frac{1}{2}$ au lieu de diviser par $\frac{1}{2}$`, c: R(1, 2), p: P.puiss(I, R(1, 2)) },
        { id: 'moinsun', erreur: T`fait passer l'exposant de $-\frac{1}{2}$ à $-\frac{3}{2}$ au lieu de $\frac{1}{2}$`, c: R(-2, 3), p: P.puiss(I, R(-3, 2)) },
        { id: 'log', erreur: T`croit que $\int \frac{1}{\sqrt{u}}\,du$ donne un logarithme`, c: R(1), p: P.ln(I) },
      ],
    };
    case 'inv': return {
      g: P.puiss(I, R(-1)), gU: T`\frac{1}{u}`, G: { c: R(1), p: P.ln(I) }, Gu: { c: R(1), base: B.lnAbs },
      erreurs: [
        { id: 'derivee', erreur: T`dérive $\frac{1}{u}$ au lieu de l’intégrer`, c: R(-1), p: P.puiss(I, R(-2)), base: B.puiss(-2) },
        { id: 'moinsun', erreur: T`traite $\frac{1}{u} = u^{-1}$ comme une puissance en descendant l'exposant`, c: R(-1, 2), p: P.puiss(I, R(-2)), base: B.puiss(-2) },
        { id: 'signe', erreur: T`croit que $\int \frac{1}{u}\,du = -\ln|u|$`, c: R(-1), p: P.ln(I), base: B.lnAbs },
      ],
    };
    case 'inv2': return {
      g: P.puiss(I, R(-2)), gU: T`\frac{1}{u^{2}}`, G: { c: R(-1), p: P.puiss(I, R(-1)) },
      erreurs: [
        { id: 'signe', erreur: T`oublie le signe $-$ de $\int u^{-2}\,du = -u^{-1}$`, c: R(1), p: P.puiss(I, R(-1)) },
        { id: 'derivee', erreur: T`dérive $\frac{1}{u^{2}}$ au lieu de l’intégrer`, c: R(-2), p: P.puiss(I, R(-3)) },
        { id: 'moinsun', erreur: T`fait passer l'exposant de $-2$ à $-3$ au lieu de $-1$`, c: R(-1, 3), p: P.puiss(I, R(-3)) },
        { id: 'log', erreur: T`croit que $\int \frac{1}{u^{2}}\,du$ donne un logarithme`, c: R(1), p: P.ln(I) },
      ],
    };
    case 'exp': return {
      g: P.exp(I), gU: 'e^{u}', G: { c: R(1), p: P.exp(I) }, Gu: { c: R(1), base: B.exp },
      erreurs: [
        { id: 'puissance', erreur: T`applique la règle de la puissance à $e^{u}$`, c: R(1), p: P.expPuiss(I), base: B.expPuiss('e') },
        { id: 'divu', erreur: T`divise $e^{u}$ par son exposant au lieu de le garder tel quel`, c: R(1), p: P.expDivU(I) },
      ],
    };
    case 'cos': return {
      g: P.cos(I), gU: T`\cos(u)`, G: { c: R(1), p: P.sin(I) },
      erreurs: [{ id: 'signe', erreur: T`croit que $\int \cos(u)\,du = -\sin(u)$`, c: R(-1), p: P.sin(I) }],
    };
    case 'sin': return {
      g: P.sin(I), gU: T`\sin(u)`, G: { c: R(-1), p: P.cos(I) },
      erreurs: [{ id: 'signe', erreur: T`croit que $\int \sin(u)\,du = \cos(u)$`, c: R(1), p: P.cos(I) }],
    };
  }
  throw new Error('fonction extérieure inconnue ' + nom);
}
const COMPAT_CHAINE = {
  puiss: ['x2c', 'x3c', 'sin', 'cos', 'ln', 'expc'],
  rac: ['x2c', 'x3c', 'cos'],
  invrac: ['x2c', 'x3c', 'cos'],
  inv: ['x2c', 'x3c', 'sin', 'cos', 'ln', 'expc'],
  inv2: ['x2c', 'x3c', 'sin', 'cos', 'ln'],
  exp: ['x2', 'x3', 'cos'],
  cos: ['x2', 'x3'],
  sin: ['x2', 'x3'],
};
const coefSigneTex = c => (c.egal(1) ? '' : c.egal(-1) ? '-' : (c.n < 0 ? '-' : '') + coefTex(c.abs()));

// Domaine où l'intégrande et les primitives sont lisses (points de comparaison)
function pointsDomaine(dom) { return dom ? Array.from({ length: 18 }, (_, i) => dom[0] + (dom[1] - dom[0]) * (i + 0.5) / 18) : POINTS_PRIMITIVES; }

// Question de primitive à partir de la bonne réponse (termes) et de candidats complets [{ termes, erreur, groupe, sorte }]
function questionPrimitiveLibre(h, base, f, bonnes, candidats, domaine = null) {
  const bon = { tex: texSomme(bonnes) + ' + C', F: fonctionSomme(bonnes), bon: true };
  const cands = candidats.map((c, k) => ({ tex: texSomme(c.termes) + ' + C', F: fonctionSomme(c.termes), erreur: c.erreur, groupe: c.groupe ?? k, sorte: c.sorte }));
  const pts = pointsDomaine(domaine).filter(x => fini(f(x)) && fini(bon.F(x)) && fini(deriveeNum(bon.F, x)));
  if (pts.length < 5) return null;
  const sig = c => (c._d ||= pts.map(x => deriveeNum(c.F, x)));
  const distincts = (a, b) => {
    const da = sig(a), db = sig(b);
    const communs = da.map((v, j) => j).filter(j => fini(da[j]) && fini(db[j]));
    if (communs.length < 5) return false;
    return communs.some(j => !proche(da[j], db[j], 1e-3));
  };
  const distr = choisirDistracteurs(h, cands, bon, distincts);
  if (!distr) return null;
  return {
    ...base, type: 'primitive', f, points: pts, domaine,
    choix: [bon, ...distr.map(d => ({ tex: d.tex, F: d.F, erreur: d.erreur, bon: false }))],
  };
}
// Même chose pour une somme de termes { integrande, primitive, erreurs: [{ id, erreur, t }] } : une erreur à la fois
function questionTermes(h, niveau, modele, termes, o = {}) {
  const integ = termes.map(t => t.integrande), prim = termes.map(t => t.primitive);
  const cands = [];
  termes.forEach((t, k) => {
    for (const e of t.erreurs) {
      const ts = prim.slice(); ts[k] = e.t;
      if (new Set(ts.map(u => u.base.cle)).size < ts.length) { compter('ecartes', 'erreur fondue dans un autre terme'); continue; }
      cands.push({ termes: ts, erreur: e.erreur, groupe: k, sorte: e.id });
    }
  });
  if (termes.length > 1) {
    const ts = termes.map(t => t.erreurs.find(e => e.id === 'oublia')?.t);
    if (ts.every(Boolean)) cands.push({ termes: ts, erreur: 'oublie partout de diviser par la dérivée de la fonction intérieure', groupe: 'tous', sorte: 'oubliatous' });
  }
  const corps = integ.length > 1 ? T`\left({${texSomme(integ)}}\right)` : texSomme(integ);
  return questionPrimitiveLibre(h, {
    modele, niveau, notion: 'substitution', texte: 'Trouve la primitive.',
    formule: T`\displaystyle\int ${corps}\,dx`, methode: o.methode,
  }, fonctionSomme(integ), prim, cands, o.domaine);
}

// Un terme k·g(ax + b) et ses erreurs typiques
function termeLineaire(sorte, k, L, n = 2) {
  const a = fr(L.a), A = L.a;
  const oublia = T`oublie de diviser par $${A}$, la dérivée de $${L.t}$`, multa = T`multiplie par $${A}$ au lieu de diviser par $${A}$`;
  if (sorte === 'puiss' || sorte === 'rac') {
    const r = sorte === 'rac' ? fr(1, 2) : fr(n), nouv = r.plus(1);
    const Lint = interieurPoly(texSomme([terme(a.div(2), B.puiss(2)), terme(L.b, B.puiss(1))]), x => A * x * x / 2 + L.b * x);
    return {
      integrande: termeP(k, P.puiss(L, r)),
      primitive: termeP(k.div(a.fois(nouv)), P.puiss(L, nouv)),
      erreurs: [
        { id: 'oublia', erreur: oublia, t: termeP(k.div(nouv), P.puiss(L, nouv)) },
        { id: 'multa', erreur: multa, t: termeP(k.fois(a).div(nouv), P.puiss(L, nouv)) },
        sorte === 'rac' ? { id: 'mult32', erreur: T`multiplie par $\frac{3}{2}$ au lieu de diviser par $\frac{3}{2}$`, t: termeP(k.fois(nouv).div(a), P.puiss(L, nouv)) }
          : { id: 'ancien', erreur: `divise par l'ancien exposant ($${r.tex()}$) au lieu du nouveau ($${nouv.tex()}$)`, t: termeP(k.div(a.fois(r)), P.puiss(L, nouv)) },
        { id: 'derivee', erreur: 'dérive au lieu d’intégrer', t: termeP(k.fois(r).fois(a), P.puiss(L, r.moins(1))) },
        r.n > 0 ? { id: 'interieur', erreur: 'intègre aussi l’intérieur de la parenthèse', t: termeP(k.div(nouv), P.puiss(Lint, nouv)) } : null,
        nouv.n < 0 ? { id: 'signe', erreur: 'oublie que diviser par un exposant négatif change le signe', t: termeP(k.div(a.fois(nouv)).neg(), P.puiss(L, nouv)) } : null,
        r.n < 0 ? { id: 'moinsun', erreur: `fait passer l'exposant de $${r.tex()}$ à $${r.moins(1).tex()}$ au lieu de $${nouv.tex()}$`, t: termeP(k.div(a.fois(r.moins(1))), P.puiss(L, r.moins(1))) } : null,
      ].filter(Boolean),
    };
  }
  if (sorte === 'exp') return {
    integrande: termeP(k, P.exp(L)), primitive: termeP(k.div(a), P.exp(L)),
    erreurs: [
      { id: 'oublia', erreur: oublia, t: termeP(k, P.exp(L)) },
      { id: 'multa', erreur: multa, t: termeP(k.fois(a), P.exp(L)) },
      { id: 'puissance', erreur: T`applique la règle de la puissance à $e^{${L.t}}$`, t: termeP(k, P.expPuiss(L)) },
      { id: 'divu', erreur: T`divise par l'exposant $${L.t}$ au lieu de sa dérivée $${A}$`, t: termeP(k, P.expDivU(L)) },
    ],
  };
  if (sorte === 'cos') return {
    integrande: termeP(k, P.cos(L)), primitive: termeP(k.div(a), P.sin(L)),
    erreurs: [
      { id: 'oublia', erreur: oublia, t: termeP(k, P.sin(L)) },
      { id: 'multa', erreur: multa, t: termeP(k.fois(a), P.sin(L)) },
      { id: 'signe', erreur: T`croit que $\int \cos(u)\,du = -\sin(u)$`, t: termeP(k.div(a).neg(), P.sin(L)) },
      { id: 'derivee', erreur: 'dérive au lieu d’intégrer', t: termeP(k.fois(a).neg(), P.sin(L)) },
    ],
  };
  if (sorte === 'sin') return {
    integrande: termeP(k, P.sin(L)), primitive: termeP(k.div(a).neg(), P.cos(L)),
    erreurs: [
      { id: 'oublia', erreur: oublia, t: termeP(k.neg(), P.cos(L)) },
      { id: 'multa', erreur: multa, t: termeP(k.fois(a).neg(), P.cos(L)) },
      { id: 'signe', erreur: T`croit que $\int \sin(u)\,du = \cos(u)$`, t: termeP(k.div(a), P.cos(L)) },
      { id: 'derivee', erreur: 'dérive au lieu d’intégrer', t: termeP(k.fois(a), P.cos(L)) },
    ],
  };
  if (sorte === 'inv') return {
    integrande: termeP(k, P.puiss(L, fr(-1))), primitive: termeP(k.div(a), P.ln(L)),
    erreurs: [
      { id: 'oublia', erreur: oublia, t: termeP(k, P.ln(L)) },
      { id: 'multa', erreur: multa, t: termeP(k.fois(a), P.ln(L)) },
      { id: 'derivee', erreur: 'dérive au lieu d’intégrer', t: termeP(k.fois(a).neg(), P.puiss(L, fr(-2))) },
      { id: 'moinsun', erreur: T`traite $\frac{1}{u} = u^{-1}$ comme une puissance en descendant l'exposant`, t: termeP(k.div(a.fois(-2)), P.puiss(L, fr(-2))) },
    ],
  };
  throw new Error('sorte inconnue ' + sorte);
}

// Changement de variable « en chaîne » : un terme k·m(x)·g(u(x)) et ses erreurs
function termeChaine(h, I, g, k) {
  const lam = fr(I.lambda);
  const integ = I.mDevant ? P.fois(I.m, g.g) : P.fois(g.g, I.m);
  const kl = k.div(lam);
  const erreurs = [];
  if (I.id === 'sin') erreurs.push({ id: 'lambda', erreur: T`croit que la dérivée de $\sin(x)$ est $-\cos(x)$`, t: termeP(k.neg().fois(g.G.c), g.G.p) });
  if (I.lambda === -1) erreurs.push({ id: 'lambda', erreur: T`oublie le signe $-$ venant de $du = ${I.du}$`, t: termeP(k.fois(g.G.c), g.G.p) });
  else if (I.lambda !== 1) {
    erreurs.push({ id: 'lambda', erreur: T`oublie le facteur $\frac{1}{${I.lambda}}$ venant de $du = ${I.du}$`, t: termeP(k.fois(g.G.c), g.G.p) });
    erreurs.push({ id: 'multlambda', erreur: T`multiplie par $${I.lambda}$ au lieu de diviser par $${I.lambda}$`, t: termeP(k.fois(lam).fois(g.G.c), g.G.p) });
  }
  erreurs.push({ id: 'melange', erreur: T`garde $${I.mTex}$ comme une constante au lieu de le remplacer par $du$ (mélange de $x$ et de $u$)`, t: termeP(k.fois(g.G.c), P.fois(I.m, g.G.p)) });
  // Pas pour sin, cos et ln (la primitive du facteur serait la fonction intérieure elle-même : sin(x)·sin⁴(x)), sauf
  // devant e^{cos(x)} ; ni pour e^x + c (identique au « mélange »).
  const produitOk = !['sin', 'cos', 'ln', 'expc'].includes(I.id) || (I.id === 'cos' && g.gU === 'e^{u}');
  if (produitOk) erreurs.push({ id: 'produit', erreur: 'intègre chaque facteur séparément (il n’y a pas de règle du produit)', t: termeP(k.fois(g.G.c).fois(I.Mc), P.fois(I.M, g.G.p)) });
  for (const e of g.erreurs) erreurs.push({ id: e.id, erreur: e.erreur, t: termeP(kl.fois(e.c), e.p) });
  if (g.gU === T`\frac{1}{u}` && I.mLn) erreurs.push({ id: 'num', erreur: 'prend le logarithme du numérateur au lieu de celui du dénominateur', t: termeP(kl, I.mLn) });
  if (g.gU === T`\frac{1}{u}` && I.id === 'ln') erreurs.push({ id: 'lnden', erreur: 'prend le logarithme de tout le dénominateur', t: termeP(kl, P.fn(T`\ln|x\ln(x)|`, x => Math.log(Math.abs(x * Math.log(x))))) });
  return { integrande: termeP(k, integ), primitive: termeP(kl.fois(g.G.c), g.G.p), erreurs };
}

const MODELES_SUBSTITUTION = [
  {
    // ∫ g(ax + b) dx : on divise par a
    id: 'lineaire', niveaux: [1], poids: 1,
    generer(h, niveau) {
      const termes = [];
      let domaine = null;
      const aPos = () => h.choix([2, 3, 4, 5]), bDe = () => h.ent(1, 7) * h.signe();
      if (h.r() < 0.45) termes.push(termeLineaire('puiss', fr(h.ent(1, 3)), interieurLin(aPos(), bDe()), h.ent(2, 6)));
      else {
        const rang = s => (['exp', 'cos', 'sin'].includes(s) ? 1 : 0);
        // le terme à domaine restreint (puissance, racine, 1/u) d'abord : il fixe le domaine
        const sortes = h.melanger(['exp', 'cos', 'sin', h.choix(['puiss', 'rac', 'inv', 'puissneg'])]).slice(0, 2).sort((s, t) => rang(s) - rang(t));
        for (const s of sortes) {
          if (s === 'exp' || s === 'cos' || s === 'sin') {
            const a = h.choix(s === 'exp' ? [2, 3, 4, 5, -2, -3] : [2, 3, 4, 5]);
            let b = h.r() < 0.7 ? 0 : h.ent(1, 3) * (a < 0 ? 1 : h.signe());
            if (s === 'exp' && domaine) {
              // e^{ax+b} doit rester modérée sur le domaine : sinon l'autre terme devient invisible dans les calculs
              b = -Math.round(a * (domaine[0] + domaine[1]) / 2);
              const lim = [(-2.5 - b) / a, (2.5 - b) / a].sort((p, q) => p - q);
              domaine = [Math.max(domaine[0], lim[0]), Math.min(domaine[1], lim[1])];
              if (domaine[1] - domaine[0] < 0.6) return { rejet: 'domaine trop étroit' };
            }
            termes.push(termeLineaire(s, fr(h.ent(1, 5) * h.signe()), interieurLin(a, b)));
          } else {
            const a = aPos(), b = bDe(), L = interieurLin(a, b);
            domaine = [(0.4 - b) / a, (6 - b) / a];
            termes.push(termeLineaire(s === 'puissneg' ? 'puiss' : s, fr(h.ent(1, 5) * h.signe()), L, s === 'puissneg' ? h.choix([-2, -3]) : h.ent(2, 4)));
          }
        }
        if (h.r() < 0.5) termes.reverse();
      }
      return questionTermes(h, niveau, this.id, termes, {
        domaine,
        methode: T`Pour un terme de la forme $g(ax+b)$, on pose $u = ax+b$ : $du = a\,dx$, donc $dx = \frac{1}{a}\,du$. On intègre $g(u)$ comme d'habitude, puis on divise par $a$.`,
      });
    },
  },
  {
    // ∫ k·m(x)·g(u(x)) dx, où du = λ·m(x) dx
    id: 'chaine', niveaux: [2], poids: 1,
    generer(h, niveau) {
      const nomG = h.choix(['puiss', 'puiss', 'rac', 'invrac', 'inv', 'inv', 'inv2', 'exp', 'cos', 'sin']);
      const idI = h.choix(COMPAT_CHAINE[nomG]);
      const I = INTERIEURS[idI](h), g = exterieur(nomG, h, I);
      const k = fr(h.ent(1, 6) * (h.r() < 0.8 ? 1 : -1));
      let domaine = I.domaine ?? null;
      if (idI === 'ln') domaine = nomG === 'puiss' ? [0.2, 3] : [1.3, 4];
      const t = termeChaine(h, I, g, k);
      const coefU = coefSigneTex(k.div(fr(I.lambda)));
      return questionTermes(h, niveau, this.id, [t], {
        domaine,
        methode: T`On pose $u = ${I.t}$, d'où $du = ${I.du}$. L'intégrale devient $${coefU}\int ${g.gU}\,du$ ; on intègre en $u$, puis on revient à $x$.`,
      });
    },
  },
  {
    // ∫ x·(x + c)^r dx : il reste un x, qu'on exprime en fonction de u (x = u − c)
    id: 'retourx', niveaux: [3], poids: 0.8,
    generer(h, niveau) {
      const c = h.choix([-3, -2, -1, 1, 2, 3]);
      const r = h.choix([fr(2), fr(3), fr(4), fr(1, 2), fr(-1), fr(-1, 2), fr(-2)]);
      const U = interieurLin(1, c), X = P.x(1);
      const Pu = (s, coef) => (s.egal(-1) ? termeP(coef, P.ln(U)) : termeP(coef.div(s.plus(1)), P.puiss(U, s.plus(1))));
      const quotient = r.egal(-1);
      // u^{r+1} − c u^r, intégrés ; pour r = −1, u − c ln|u| s'écrit x − c ln|x + c| (la constante c rejoint C)
      const premier = coef => (quotient ? terme(coef, B.puiss(1)) : Pu(r.plus(1), coef));
      const bonnes = [premier(fr(1)), Pu(r, fr(-c))];
      const integ = termeP(fr(1), P.fois(X, P.puiss(U, r)));
      const Gr = Pu(r, fr(1));      // ∫ u^r du
      const xm = c > 0 ? `u - ${c}` : `u + ${-c}`, xp = c > 0 ? `u + ${c}` : `u - ${-c}`;
      const cands = [
        { termes: [premier(fr(1)), Pu(r, fr(c))], erreur: T`écrit $x = ${xp}$ au lieu de $x = ${xm}$`, sorte: 'signe' },
        { termes: [premier(fr(1))], erreur: T`remplace $x$ par $u$ au lieu de $${xm}$`, sorte: 'remplace' },
        { termes: [termeP(Gr.coef, P.fois(X, quotient ? P.ln(U) : P.puiss(U, r.plus(1))))], erreur: T`laisse $x$ devant comme une constante et n'intègre que le reste`, sorte: 'laissex' },
        { termes: [termeP(Gr.coef.div(2), P.fois(P.x(2), quotient ? P.ln(U) : P.puiss(U, r.plus(1))))], erreur: 'intègre chaque facteur séparément (il n’y a pas de règle du produit)', sorte: 'produit' },
      ];
      if (!r.plus(1).estNul() && !r.estNul() && !r.egal(-1) && !r.egal(-2)) {
        cands.push({ termes: [termeP(fr(1).div(r.plus(1)), P.puiss(U, r.plus(2))), termeP(fr(-c).div(r), P.puiss(U, r.plus(1)))], erreur: 'divise par l’ancien exposant au lieu du nouveau', sorte: 'ancien' });
      }
      if (r.egal(-2)) {
        cands.push({ termes: [termeP(fr(-1, 2), P.puiss(U, fr(-2))), Pu(r, fr(-c))], erreur: T`intègre $\frac{1}{u}$ comme une puissance en descendant l'exposant, au lieu de $\ln|u|$`, sorte: 'moinsun' });
      }
      if (quotient) {
        cands.push({ termes: [termeP(fr(1), P.ln(U))], erreur: T`ignore le $x$ du numérateur`, sorte: 'ignorex' });
        if (Math.abs(c) !== 1) cands.push({ termes: [terme(fr(1), B.puiss(1)), termeP(fr(-Math.sign(c)), P.ln(U))], erreur: T`oublie le facteur $${Math.abs(c)}$ devant le logarithme`, sorte: 'oublic' });
      }
      return questionPrimitiveLibre(h, {
        modele: this.id, niveau, notion: 'substitution', texte: 'Trouve la primitive.',
        formule: T`\displaystyle\int ${texSomme([integ])}\,dx`,
        methode: T`On pose $u = ${U.t}$, d'où $du = dx$ et $x = ${xm}$. On remplace $x$, on distribue, puis on intègre chaque puissance de $u$ avant de revenir à $x$.`,
      }, fonctionSomme([integ]), bonnes, cands, [-c + 0.3, -c + 3.3]);
    },
  },
  {
    // Intégrale définie : on change les bornes et on ne revient pas à x
    id: 'bornes', niveaux: [3], poids: 1.2,
    generer(h, niveau) {
      const cas = h.choix([
        { I: 'x2c', g: 'puiss', b: () => [borne.q(0), borne.q(h.ent(1, 2))] },
        { I: 'x2c', g: 'rac', b: () => [borne.q(0), borne.q(h.ent(1, 2))] },
        { I: 'x2c', g: 'inv', b: () => { const a = h.ent(0, 1); return [borne.q(a), borne.q(a + h.ent(1, 2))]; } },
        { I: 'x2', g: 'exp', b: () => [borne.q(0), borne.q(h.ent(1, 2))] },
        { I: 'x3c', g: h.choix(['puiss', 'rac', 'inv']), b: () => [borne.q(0), borne.q(h.ent(1, 2))] },
        { I: 'lin', g: h.choix(['puiss', 'rac', 'inv', 'exp']), b: () => [borne.q(0), borne.q(h.ent(1, 2))] },
        { I: 'sin', g: 'puiss', b: () => h.choix([[0, 1, 1, 2], [0, 1, 1, 6], [1, 6, 1, 2]]).reduce((l, v, i, t) => (i % 2 ? [...l, borne.pi(t[i - 1], v)] : l), []) },
        { I: 'cos', g: 'puiss', b: () => h.choix([[0, 1, 1, 2], [0, 1, 1, 3], [1, 3, 1, 2]]).reduce((l, v, i, t) => (i % 2 ? [...l, borne.pi(t[i - 1], v)] : l), []) },
        { I: 'ln', g: 'puiss', b: () => [borne.q(1), borne.e(h.choix([1, 2]))] },
        { I: 'expc', g: h.choix(['inv', 'puiss']), b: () => [borne.q(0), borne.ln(h.ent(2, 3))] },
      ]);
      let I;
      if (cas.I === 'lin') { const a = h.ent(2, 3), b0 = h.ent(1, 3); I = { id: 'lin', ...interieurLin(a, b0), lambda: a, m: { num: [], den: [], f: () => 1, devant: false }, mTex: '', du: T`${a}\,dx`, mDevant: true, uExact: q => q.fois(a).plus(b0) }; }
      else I = INTERIEURS[cas.I](h);
      const g = exterieur(cas.g, h, I);
      const [a, b] = cas.b();
      // valeurs de u aux bornes (rationnelles)
      const uDe = x => {
        if (cas.I === 'sin' || cas.I === 'cos') { const e = (cas.I === 'sin' ? sinExact : cosExact)(x.angle); return e ? e.rationnel() : null; }
        if (cas.I === 'ln') return x.q ? (x.q.egal(1) ? fr(0) : null) : x.e != null ? fr(x.e) : null;
        if (cas.I === 'expc') return x.q && x.q.estNul() ? fr(1 + I.c) : x.ln != null ? fr(x.ln + I.c) : null;
        return x.q ? I.uExact(x.q) : null;
      };
      const qa = uDe(a), qb = uDe(b);
      if (!qa || !qb) return { rejet: 'bornes en u non rationnelles' };
      const ua = borne.fr(qa), ub = borne.fr(qb);
      const k = fr(h.ent(1, 4) * (h.r() < 0.85 ? 1 : -1)), lam = fr(I.lambda), kl = k.div(lam);
      if (!g.Gu) return { rejet: 'primitive sans valeur exacte' };
      const Gt = [terme(g.Gu.c, g.Gu.base)];
      const dG = (t, x0, x1) => { const v1 = evalExact(t, x1), v0 = evalExact(t, x0); return v1 && v0 ? v1.moins(v0) : null; };
      const dGu = dG(Gt, ua, ub);
      if (!dGu) return { rejet: 'valeur exacte introuvable aux bornes' };
      const valeur = dGu.fois(kl);
      const cands = [];
      const ajouter = (v, erreur, sorte) => { if (v) cands.push({ valeur: v, erreur, sorte }); };
      const dx = dG(Gt, a, b);
      ajouter(dx && dx.fois(kl), T`change de variable sans changer les bornes : garde $${a.tex}$ et $${b.tex}$ comme bornes en $u$`, 'bornesx');
      if (I.lambda === -1) ajouter(dGu.fois(k), T`oublie le signe $-$ venant de $du = ${I.du}$`, 'lambda');
      else if (I.lambda !== 1) {
        ajouter(dGu.fois(k), T`oublie le facteur $\frac{1}{${I.lambda}}$ venant de $du = ${I.du}$`, 'lambda');
        ajouter(dGu.fois(k.fois(lam)), T`multiplie par $${I.lambda}$ au lieu de diviser par $${I.lambda}$`, 'multlambda');
      }
      ajouter(valeur.neg(), T`calcule $G(${ua.tex}) - G(${ub.tex})$ : bornes en $u$ inversées`, 'inverse');
      const Gua = evalExact(Gt, ua);
      if (Gua && !Gua.estNul()) ajouter(evalExact(Gt, ub)?.fois(kl), T`oublie de soustraire la valeur en $u = ${ua.tex}$`, 'oubliea');
      for (const e of g.erreurs) if (e.base) { const w = dG([terme(e.c, e.base)], ua, ub); ajouter(w && w.fois(kl), e.erreur, e.id); }
      if (cas.g === 'inv' && cas.I === 'expc') ajouter(Ex.ln(b.ln).fois(kl), 'prend le logarithme du numérateur au lieu de celui du dénominateur', 'num');
      const integ = termeP(k, I.mDevant ? P.fois(I.m, g.g) : P.fois(g.g, I.m));
      const fI = integ.base.f, kv = k.v;
      return questionValeur(h, {
        modele: this.id, niveau, notion: 'substitution',
        texte: 'Calcule l’intégrale définie.',
        formule: texIntegrale(a, b, texSomme([integ])),
        direct: () => integrer(x => kv * fI(x), a.v, b.v), directTolerance: 1e-7,
        methode: T`On pose $u = ${I.t}$, d'où $du = ${I.du}$. Bornes : $x = ${a.tex} \Rightarrow u = ${ua.tex}$ et $x = ${b.tex} \Rightarrow u = ${ub.tex}$. L'intégrale devient $${coefSigneTex(kl)}\int_{${ua.tex}}^{${ub.tex}} ${g.gU}\,du = ${valeur.tex()}$, sans revenir à $x$.`,
      }, valeur, cands);
    },
  },
];

// ------------------------------------------------- Notion 5 : intégration par parties ------------------------------
// ∫ u dv = uv − ∫ v du. Les réponses sont des sommes de termes c·x^p·g(ax), écrits comme dans les notes :
// \frac{x}{2}e^{2x} - \frac{1}{4}e^{2x}, \frac{x^{2}}{2}\ln(x) - \frac{x^{2}}{4}.

const texLin = a => (a === 1 ? 'x' : a === -1 ? '-x' : `${a}x`);
const FONCTIONS_G = {
  exp: a => ({ tex: `e^{${texLin(a)}}`, f: x => Math.exp(a * x) }),
  sin: a => ({ tex: T`\sin(${texLin(a)})`, f: x => Math.sin(a * x) }),
  cos: a => ({ tex: T`\cos(${texLin(a)})`, f: x => Math.cos(a * x) }),
  ln: () => ({ tex: T`\ln(x)`, f: Math.log }),
  ln2: () => ({ tex: T`(\ln(x))^{2}`, f: x => Math.log(x) ** 2 }),
  atan: () => ({ tex: T`\arctan(x)`, f: Math.atan }),
  ln1px2: () => ({ tex: T`\ln(1+x^{2})`, f: x => Math.log(1 + x * x) }),
  un: () => ({ tex: '', f: () => 1 }),
};
// Produit de deux valeurs exactes quand l'une des deux est rationnelle (sinon null)
function produitEx(u, w) {
  if (!u || !w) return null;
  const r = u.rationnel();
  if (r) return w.fois(r);
  const s = w.rationnel();
  return s ? u.fois(s) : null;
}
// g(ax) en une borne, avec les mêmes variantes de lecture que l'intégrale définie (exp0, cos0, ln1, echange)
function exactG(g, a, b, v) {
  switch (g) {
    case 'un': return Ex.de(1);
    case 'exp':
      if (b.q && b.q.estEntier()) return v === 'exp0' && b.q.estNul() ? Ex.de(0) : Ex.exp(a * b.q.n);
      if (b.ln != null) return Ex.de(a >= 0 ? fr(b.ln).puiss(a) : fr(1).div(fr(b.ln).puiss(-a)));
      return null;
    case 'sin': case 'cos': {
      if (!b.angle) return null;
      const k = b.angle.fois(a);
      if (g === 'cos' && v === 'cos0' && k.estNul()) return Ex.de(0);
      const echange = v === 'echange' && !k.estNul();
      return (g === 'sin') !== echange ? sinExact(k) : cosExact(k);
    }
    case 'ln': return B.lnAbs.exact(b, v);
    case 'ln2': { const l = B.lnAbs.exact(b, v), r = l && l.rationnel(); return r ? Ex.de(r.fois(r)) : null; }
    case 'atan': return B.arctan.exact(b);
    case 'ln1px2': return B.ln1px2.exact(b);
  }
  return null;
}
// La fonction x^p·g(ax), écrite avec son coefficient
function BP(p, g, a = 1) {
  const G = FONCTIONS_G[g](a);
  const xp = p === 0 ? '' : p === 1 ? 'x' : `x^{${p}}`;
  return {
    cle: `bp:${p}:${g}:${a}`,
    f: x => x ** p * G.f(x),
    exact: (b, v) => produitEx(exactPuiss(fr(p), b, v), exactG(g, a, b, v)),
    tex(c) {
      if (g === 'un') return B.puiss(p).tex(c);
      if (p === 0 || c.d === 1) return coefTex(c) + xp + G.tex;
      return T`\frac{${c.n === 1 ? '' : c.n}${xp}}{${c.d}}` + G.tex;
    },
  };
}
const tBP = (c, p, g, a = 1) => terme(c, BP(p, g, a));

// Une primitive de c·g(ax), g ∈ {exp, sin, cos}. Erreurs : o.sansDiv (oublie de diviser par a), o.signeTrig (prend
// ∫ sin = cos et ∫ cos = −sin).
function primG(G, a, o = {}) {
  const k = o.sansDiv ? G.c : G.c.div(a), s = o.signeTrig ? -1 : 1;
  if (G.g === 'exp') return { g: 'exp', c: k };
  if (G.g === 'sin') return { g: 'cos', c: k.neg().fois(s) };
  return { g: 'sin', c: k.fois(s) };
}
const deriveeG = (G, a) => (G.g === 'exp' ? { g: 'exp', c: G.c.fois(a) } : G.g === 'sin' ? { g: 'cos', c: G.c.fois(a) } : { g: 'sin', c: G.c.fois(-a) });

// ∫ k·x^n·g(ax) dx par parties répétées (u = x^n, dv = g(ax) dx) : somme des (−1)^j · (dérivée j-ième de x^n) ·
// (primitive (j+1)-ième de g). Erreurs : o.signe(j), o.etape(j) (options de primG), o.sansCoef (dérive x^n sans
// descendre l'exposant en coefficient).
function partiesRepetees(k, n, g, a, o = {}) {
  const res = [];
  let G = { g, c: Fr.de(k) }, D = fr(1);
  for (let j = 0; j <= n; j++) {
    G = primG(G, a, o.etape ? o.etape(j) : {});
    const s = o.signe ? o.signe(j) : (j % 2 ? -1 : 1);
    res.push(tBP(D.fois(G.c).fois(s), n - j, G.g, a));
    D = D.fois(o.sansCoef ? 1 : n - j);
  }
  return res;
}
const sortirConstante = K => (K.egal(1) ? '' : T`On sort la constante $${K.tex()}$. `);

// ∫ k·x^n·g(ax) dx, n = 1 ou 2, g ∈ {exp, sin, cos} : bonne réponse, distracteurs nommés et méthode
function partiesXg(k, n, g, a) {
  const K = Fr.de(k), t = texLin(a), gt = FONCTIONS_G[g](a).tex;
  const R = o => partiesRepetees(K, n, g, a, o);
  const G1 = primG({ g, c: K }, a), dG = deriveeG({ g, c: K }, a);
  const cands = [];
  const ajouter = (termes, erreur, sorte) => cands.push({ termes, erreur, sorte });
  ajouter(R({ signe: () => 1 }), n === 1 ? T`écrit $uv + \int v\,du$ au lieu de $uv - \int v\,du$` : T`écrit $uv + \int v\,du$ aux deux passages`, 'signe');
  if (a !== 1) ajouter(R({ etape: () => ({ sansDiv: true }) }), g === 'exp' ? T`croit que $\int e^{${t}}\,dx = e^{${t}}$` : T`oublie de diviser par $${a}$ en intégrant $${gt}$`, 'oublia');
  if (Math.abs(a) !== 1) ajouter(R({ etape: j => ({ sansDiv: j > 0 }) }), n === 1 ? T`oublie de diviser par $${a}$ en calculant $\int v\,du$` : T`oublie de diviser par $${a}$ après la première intégration`, 'oublia2');
  if (g === 'sin') ajouter(R({ etape: j => ({ signeTrig: j === 0 }) }), T`croit que $\int \sin(u)\,du = \cos(u)$ en calculant $v$`, 'signetrig');
  if (g === 'cos') ajouter(R({ etape: j => ({ signeTrig: j === 0 }) }), T`croit que $\int \cos(u)\,du = -\sin(u)$ en calculant $v$`, 'signetrig');
  ajouter([tBP(G1.c.div(n + 1), n + 1, G1.g, a)], 'intègre chaque facteur séparément (il n’y a pas de règle du produit)', 'produit');
  ajouter([tBP(K.fois(n), n - 1, g, a), tBP(dG.c, n, dG.g, a)], 'dérive le produit au lieu de l’intégrer', 'derive');
  ajouter([tBP(G1.c, n, G1.g, a), tBP(K.neg(), n, 'un')], T`calcule $\int du$ au lieu de $\int v\,du$`, 'sansv');
  ajouter([R()[0]], T`oublie de soustraire $\int v\,du$`, 'uvseul');
  if (n === 1) {
    ajouter([tBP(dG.c, 1, dG.g, a), tBP(K.neg(), 0, g, a)], T`dérive $dv$ au lieu de l’intégrer pour trouver $v$`, 'derivedv');
    ajouter(R().slice(1), T`oublie le terme $uv$`, 'oubliuv');
  } else {
    ajouter(R({ signe: j => (j === 2 ? -1 : 1) }), T`écrit $uv + \int v\,du$ au premier passage`, 'signe1');
    ajouter(R({ signe: j => (j === 0 ? 1 : -1) }), T`écrit $uv + \int v\,du$ au deuxième passage`, 'signe2');
    ajouter(R({ sansCoef: true }), T`oublie le facteur $2$ de $du = 2x\,dx$`, 'sanscoef');
    const G2 = primG(G1, a);
    ajouter([tBP(G1.c, 2, G1.g, a), tBP(G2.c.neg(), 0, G2.g, a)], T`oublie $du = 2x\,dx$ : calcule $\int v\,dx$ au lieu de $\int v\,du$`, 'sansdu');
  }
  const v1 = primG({ g, c: fr(1) }, a), vtex = texSomme([tBP(v1.c, 0, v1.g, a)]);
  const integ = tBP(K, n, g, a);
  return {
    integTex: texSomme([integ]), f: fonctionSomme([integ]), bonnes: R(), cands, domaine: null,
    methode: sortirConstante(K) + (n === 1
      ? T`On pose $u = x$ et $dv = ${gt}\,dx$, d'où $du = dx$ et $v = ${vtex}$. Alors $\int u\,dv = uv - \int v\,du$, et il reste une intégrale immédiate.`
      : T`On pose $u = x^{2}$ et $dv = ${gt}\,dx$, d'où $du = 2x\,dx$ et $v = ${vtex}$. La nouvelle intégrale contient encore $x$ : on intègre par parties une deuxième fois, avec $u = x$.`),
  };
}

// ∫ k·x^n·ln(x) dx (u = ln(x), dv = x^n dx)
function partiesLn(k, n) {
  const K = Fr.de(k), n1 = n + 1;
  const L = (c, p = n1) => tBP(c, p, 'ln'), X = (c, p = n1) => tBP(c, p, 'un');
  const cands = [];
  const ajouter = (termes, erreur, sorte) => cands.push({ termes, erreur, sorte });
  ajouter([L(K.div(n1)), X(K.div(n1 * n1))], T`écrit $uv + \int v\,du$ au lieu de $uv - \int v\,du$`, 'signe');
  ajouter([L(K.div(n1)), X(K.div(n1 * (n1 + 1)).neg(), n1 + 1)], T`oublie $du = \frac{1}{x}\,dx$ : calcule $\int v\,dx$ au lieu de $\int v\,du$`, 'sansdu');
  ajouter([L(K.div(n1))], T`oublie de soustraire $\int v\,du$`, 'uvseul');
  ajouter([L(K.div(n1)), L(K.neg(), 0)], T`calcule $\int du$ au lieu de $\int v\,du$`, 'sansv');
  if (n >= 1) {
    ajouter([L(K.div(n1)), X(K.div(n1).neg())], T`intègre $v\,du$ sans diviser par le nouvel exposant $${n1}$`, 'oubliediv');
    ajouter([L(K), X(K.div(n1).neg())], T`oublie de diviser par $${n1}$ en calculant $v$`, 'sansdiv');
  }
  if (n >= 2) {
    ajouter([L(K.div(n)), X(K.div(n * n1).neg())], T`divise par l'ancien exposant ($${n}$) au lieu du nouveau ($${n1}$) en calculant $v$`, 'ancien');
    ajouter([L(K.fois(n), n - 1), X(K.fois(n).div(n - 1).neg(), n - 1)], T`dérive $dv$ au lieu de l’intégrer pour trouver $v$`, 'derivedv');
  }
  if (n === 0) {
    ajouter([terme(K, B.puiss(-1))], T`croit que la primitive de $\ln(x)$ est sa dérivée, $\frac{1}{x}$`, 'derivee');
    ajouter([tBP(K.div(2), 0, 'ln2')], T`confond avec $\int \frac{\ln(x)}{x}\,dx = \frac{(\ln(x))^{2}}{2}$`, 'lncarre');
  }
  const integ = L(K, n), xn = n === 1 ? 'x' : `x^{${n}}`;
  return {
    integTex: texSomme([integ]), f: fonctionSomme([integ]), bonnes: [L(K.div(n1)), X(K.div(n1 * n1).neg())], cands, domaine: [0.2, 3],
    methode: sortirConstante(K) + (n === 0
      ? T`Le cas $dv = dx$ : on pose $u = \ln(x)$ et $dv = dx$, d'où $du = \frac{1}{x}\,dx$ et $v = x$. Il reste $\int x \cdot \frac{1}{x}\,dx = \int 1\,dx = x$.`
      : T`Le logarithme passe avant le polynôme : $u = \ln(x)$ et $dv = ${xn}\,dx$, d'où $du = \frac{1}{x}\,dx$ et $v = ${texSomme([X(fr(1, n1))])}$. Il reste $\int v\,du = \int ${texSomme([X(fr(1, n1), n)])}\,dx$.`),
  };
}

// ∫ k·arctan(x) dx (u = arctan(x), dv = dx)
function partiesArctan(k) {
  const K = Fr.de(k), A = tBP(K, 1, 'atan'), Lg = c => tBP(c, 0, 'ln1px2');
  const frac = T`$\frac{x}{1+x^{2}}$`;
  const integ = tBP(K, 0, 'atan');
  return {
    integTex: texSomme([integ]), f: fonctionSomme([integ]), bonnes: [A, Lg(K.div(2).neg())], domaine: null,
    cands: [
      { termes: [A, Lg(K.div(2))], erreur: T`écrit $uv + \int v\,du$ au lieu de $uv - \int v\,du$`, sorte: 'signe' },
      { termes: [A, Lg(K.neg())], erreur: T`oublie le facteur $\frac{1}{2}$ en intégrant ${frac}`, sorte: 'demi' },
      { termes: [A, Lg(K.fois(-2))], erreur: T`multiplie par $2$ au lieu de diviser par $2$ en intégrant ${frac}`, sorte: 'mult2' },
      { termes: [A, tBP(K.neg(), 0, 'atan')], erreur: T`calcule $\int du$ au lieu de $\int v\,du$`, sorte: 'sansv' },
      { termes: [A], erreur: T`oublie de soustraire $\int v\,du$`, sorte: 'uvseul' },
      { termes: [A, tBP(K.div(2).neg(), 2, 'un')], erreur: T`oublie $du = \frac{1}{1+x^{2}}\,dx$ : calcule $\int v\,dx$ au lieu de $\int v\,du$`, sorte: 'sansdu' },
    ],
    methode: sortirConstante(K) + T`Le cas $dv = dx$ : on pose $u = \arctan(x)$ et $dv = dx$, d'où $du = \frac{1}{1+x^{2}}\,dx$ et $v = x$. Il reste $\int \frac{x}{1+x^{2}}\,dx = \frac{1}{2}\ln(1+x^{2})$, par changement de variable ($w = 1+x^{2}$).`,
  };
}

// ∫ (bx + c)·g(ax) dx (u = bx + c, du = b dx)
function partiesLineaire(b, c, g, a) {
  const gt = FONCTIONS_G[g](a).tex, ut = texPoly([[b, 1], [c, 0]], 'x');
  const uv = G => [tBP(G.c.fois(b), 1, G.g, a), tBP(G.c.fois(c), 0, G.g, a)];
  const moins = (G, coef) => tBP(G.c.fois(coef), 0, G.g, a);
  const un = { g, c: fr(1) }, G1 = primG(un, a), G2 = primG(G1, a);
  const cands = [];
  const ajouter = (termes, erreur, sorte) => cands.push({ termes, erreur, sorte });
  ajouter([...uv(G1), moins(G2, b)], T`écrit $uv + \int v\,du$ au lieu de $uv - \int v\,du$`, 'signe');
  if (b !== 1) ajouter([...uv(G1), moins(G2, -1)], T`oublie le facteur $${b}$ de $du = ${b}\,dx$`, 'oublib');
  if (a !== 1) {
    const G1n = primG(un, a, { sansDiv: true });
    ajouter([...uv(G1n), moins(primG(G1n, a, { sansDiv: true }), -b)], g === 'exp' ? T`croit que $\int ${gt}\,dx = ${gt}$` : T`oublie de diviser par $${a}$ en intégrant $${gt}$`, 'oublia');
  }
  if (Math.abs(a) !== 1) ajouter([...uv(G1), moins(primG(G1, a, { sansDiv: true }), -b)], T`oublie de diviser par $${a}$ en calculant $\int v\,du$`, 'oublia2');
  if (g !== 'exp') {
    const G1s = primG(un, a, { signeTrig: true });
    ajouter([...uv(G1s), moins(primG(G1s, a), -b)], g === 'sin' ? T`croit que $\int \sin(u)\,du = \cos(u)$ en calculant $v$` : T`croit que $\int \cos(u)\,du = -\sin(u)$ en calculant $v$`, 'signetrig');
  }
  ajouter([tBP(G1.c.fois(fr(b, 2)), 2, G1.g, a), tBP(G1.c.fois(c), 1, G1.g, a)], 'intègre chaque facteur séparément (il n’y a pas de règle du produit)', 'produit');
  ajouter([tBP(G1.c.fois(b), 1, G1.g, a), moins(G2, -b)], T`oublie le terme constant $${c}$ de $u$ dans le produit $uv$`, 'sansc');
  const dG = deriveeG(un, a);
  ajouter([tBP(fr(b), 0, g, a), ...uv(dG)], 'dérive le produit au lieu de l’intégrer', 'derive');
  ajouter([...uv(G1)], T`oublie de soustraire $\int v\,du$`, 'uvseul');
  const vtex = texSomme([tBP(G1.c, 0, G1.g, a)]);
  const fg = FONCTIONS_G[g](a).f;
  return {
    integTex: T`(${ut})${gt}`, f: x => (b * x + c) * fg(x), bonnes: [...uv(G1), moins(G2, -b)], cands, domaine: null,
    methode: T`Le polynôme se simplifie en dérivant : $u = ${ut}$ et $dv = ${gt}\,dx$, d'où $du = ${b === 1 ? '' : b + T`\,`}dx$ et $v = ${vtex}$. Alors $\int u\,dv = uv - \int v\,du$, et il reste une intégrale immédiate.`,
  };
}

function questionParties(h, niveau, modele, P) {
  const cands = P.cands.filter(c => regrouper(c.termes).length);
  return questionPrimitiveLibre(h, {
    modele, niveau, notion: 'parties', texte: 'Trouve la primitive.',
    formule: T`\displaystyle\int ${P.integTex}\,dx`, methode: P.methode,
  }, P.f, P.bonnes, cands, P.domaine);
}

// La même intégrale, avec des bornes : on évalue la primitive et chaque erreur, plus les erreurs propres aux bornes
function partiesDefinie(h, niveau, modele, P, a, b) {
  const ev = (termes, v) => { const vb = evalExact(termes, b, v), va = evalExact(termes, a, v); return vb && va ? vb.moins(va) : null; };
  const I = ev(P.bonnes);
  if (!I) return { rejet: 'valeur exacte introuvable aux bornes' };
  const Fa = evalExact(P.bonnes, a), Fb = evalExact(P.bonnes, b);
  const cands = [];
  const ajouter = (valeur, erreur, sorte) => { if (valeur) cands.push({ valeur, erreur, sorte }); };
  for (const c of P.cands) if (regrouper(c.termes).length) ajouter(ev(c.termes), c.erreur, c.sorte);
  ajouter(Fa.moins(Fb), T`calcule $F(${a.tex}) - F(${b.tex})$ au lieu de $F(${b.tex}) - F(${a.tex})$`, 'inverse');
  if (!Fa.estNul()) {
    ajouter(Fb, T`oublie de soustraire $F(${a.tex})$`, 'oubliea');
    ajouter(Fb.plus(Fa), T`additionne $F(${b.tex})$ et $F(${a.tex})$ au lieu de les soustraire`, 'additionne');
  }
  for (const L of VARIANTES_LECTURE) {
    if (L.si && !L.si(a, b)) continue;
    const w = ev(P.bonnes, L.v);
    if (w && !w.egal(I)) ajouter(w, L.erreur(a, b), L.v);
  }
  return questionValeur(h, {
    modele, niveau, notion: 'parties', texte: 'Calcule l’intégrale définie.',
    formule: texIntegrale(a, b, P.integTex),
    direct: () => integrer(P.f, a.v, b.v), directTolerance: 1e-7,
    methode: P.methode + T` On évalue ensuite la primitive aux bornes : $F(${b.tex}) - F(${a.tex}) = ${I.tex()}$.`,
  }, I, cands);
}

const MODELES_PARTIES = [
  {
    // ∫ x·e^{ax} dx, ∫ x·sin(ax) dx, ∫ x·cos(ax) dx (exemple du plan : ∫ x e^{2x} dx)
    id: 'xfonction', niveaux: [1, 2], poids: 1.2,
    generer(h, niveau) {
      const g = h.choix(['exp', 'exp', 'sin', 'cos']);
      const a = g === 'exp' ? h.choix([1, 2, 3, 4, -1, -2, -3]) : h.choix([1, 2, 3, 4]);
      const k = niveau === 1 || h.r() < 0.4 ? 1 : h.ent(2, 6) * (h.r() < 0.8 ? 1 : -1);
      return questionParties(h, niveau, this.id, partiesXg(k, 1, g, a));
    },
  },
  {
    // ∫ x^n·ln(x) dx : le logarithme passe avant le polynôme ; n = 0 : le cas dv = dx
    id: 'logarithme', niveaux: [1, 2], poids: 1,
    generer(h, niveau) {
      const n = niveau === 1 ? h.choix([0, 1, 1]) : h.choix([0, 1, 2, 2, 3]);
      const k = niveau === 1 || h.r() < 0.4 ? 1 : h.ent(2, 6);
      return questionParties(h, niveau, this.id, partiesLn(k, n));
    },
  },
  {
    id: 'arctan', niveaux: [2], poids: 0.4,
    generer(h, niveau) { return questionParties(h, niveau, this.id, partiesArctan(h.r() < 0.6 ? 1 : h.ent(2, 4))); },
  },
  {
    // ∫ (bx + c)·g(ax) dx
    id: 'lineaire', niveaux: [2, 3], poids: 0.9,
    generer(h, niveau) {
      const g = h.choix(['exp', 'exp', 'sin', 'cos']);
      const a = g === 'exp' ? h.choix([1, 2, 3, -1, -2]) : h.choix([1, 2, 3]);
      return questionParties(h, niveau, this.id, partiesLineaire(h.ent(1, 3), h.ent(1, 5) * h.signe(), g, a));
    },
  },
  {
    // ∫ x²·g(ax) dx : deux passages
    id: 'xcarre', niveaux: [3], poids: 1,
    generer(h, niveau) {
      const g = h.choix(['exp', 'exp', 'sin', 'cos']);
      const a = g === 'exp' ? h.choix([1, -1, 2, -2]) : h.choix([1, 2]);
      return questionParties(h, niveau, this.id, partiesXg(h.r() < 0.7 ? 1 : h.ent(2, 4), 2, g, a));
    },
  },
  {
    // Intégrale définie par parties
    id: 'definie', niveaux: [3], poids: 1,
    generer(h, niveau) {
      const forme = h.choix(['exp', 'trig', 'ln']);
      if (forme === 'exp') {
        const [a, b] = h.choix([[0, 1], [0, 1], [0, 2], [-1, 0]]).map(x => borne.q(x));
        return partiesDefinie(h, niveau, this.id, partiesXg(1, 1, 'exp', h.choix([1, 2, -1])), a, b);
      }
      if (forme === 'trig') {
        const [a, b] = h.choix([[[0, 1], [1, 2]], [[0, 1], [1, 1]], [[1, 2], [1, 1]]]).map(([n, d]) => borne.pi(n, d));
        return partiesDefinie(h, niveau, this.id, partiesXg(1, 1, h.choix(['sin', 'cos']), h.choix([1, 1, 2])), a, b);
      }
      const n = h.choix([0, 1, 1]);
      return partiesDefinie(h, niveau, this.id, partiesLn(1, n), borne.q(1), h.choix([borne.e(1), borne.e(1), borne.e(2), borne.q(2), borne.q(3)]));
    },
  },
];

// ------------------------------------------------- Notion 6 : aire entre deux courbes ------------------------------
// A = ∫ [courbe du haut − courbe du bas] dx entre les points d'intersection (ou des droites verticales données). Les
// polynômes s'écrivent [[c, p], …] (coefficients entiers) ; les courbes, des listes de termes { sorte, c, p } de la
// notion 1, ce qui permet de réutiliser PRIM (primitives et erreurs) et les valeurs exactes aux bornes.

function polyReduit(poly) {
  const m = new Map();
  for (const [c, p] of poly) m.set(p, (m.get(p) || 0) + c);
  return [...m].filter(([, c]) => c !== 0).map(([p, c]) => [c, p]).sort((u, w) => w[1] - u[1]);
}
const polyPlus = (P1, P2) => polyReduit([...P1, ...P2]);
const polyMoins = (P1, P2) => polyReduit([...P1, ...P2.map(([c, p]) => [-c, p])]);
const polyFois = (P1, k) => polyReduit(P1.map(([c, p]) => [c * k, p]));
// Ordre d'écriture : puissances décroissantes, sauf 4 - x^{2} plutôt que -x^{2} + 4
function polyOrdre(poly) {
  const r = polyReduit(poly);
  return r.length === 2 && r[0][0] < 0 && r[1][0] > 0 ? [r[1], r[0]] : r;
}
const texCourbe = (poly, v = 'x') => texPoly(polyOrdre(poly), v);
const termesPoly = poly => polyOrdre(poly).map(([c, p]) => ({ sorte: 'puiss', c: fr(c), p: fr(p) }));
const opposes = termes => termes.map(t => ({ ...t, c: t.c.neg() }));
const texTermes = termes => texSomme(termes.map(t => terme(t.c, baseIntegrande(t.sorte, t.p))));
function fusionTermes(termes) {
  const res = [];
  for (const t of termes) {
    const cle = t.sorte + ':' + (t.p ? t.p.tex() : '');
    const deja = res.find(u => u.cle === cle);
    if (deja) deja.c = deja.c.plus(t.c); else res.push({ ...t, cle });
  }
  return res.filter(t => !t.c.estNul());
}
// ∫_a^b d'une somme de termes : valeur exacte (Ex) ou null ; v : variante de lecture des bornes
function integraleTermes(termes, a, b, v) {
  const prim = termes.map(t => PRIM[t.sorte].primitive(t.c, t.p));
  const Fb = evalExact(prim, b, v), Fa = evalExact(prim, a, v);
  return Fb && Fa ? Fb.moins(Fa) : null;
}
// Facteur (x − r) écrit : x, (x - 2), (x + 3)
const facteurRacine = (r, v = 'x') => (r === 0 ? v : r > 0 ? `(${v} - ${r})` : `(${v} + ${-r})`);
const entre = (poly, v = 'x') => (polyReduit(poly).length > 1 || texCourbe(poly, v).startsWith('-') ? T`\left(${texCourbe(poly, v)}\right)` : texCourbe(poly, v));

// Vérification indépendante : changements de signe de D sur [lo, hi] (dichotomie), puis ∫ |D| en coupant à chacun
function racinesNumeriques(D, lo, hi, n = 2400) {
  const r = [];
  let x0 = lo, v0 = D(lo);
  if (v0 === 0) r.push(lo);
  for (let i = 1; i <= n; i++) {
    const x1 = lo + (hi - lo) * i / n, v1 = D(x1);
    if (v1 === 0) r.push(x1);
    else if (v0 !== 0 && (v0 < 0) !== (v1 < 0)) {
      let g = x0, d = x1;
      for (let k = 0; k < 80; k++) { const m = (g + d) / 2; if ((D(m) < 0) === (D(g) < 0)) g = m; else d = m; }
      r.push((g + d) / 2);
    }
    x0 = x1; v0 = v1;
  }
  return r;
}
export function aireNumerique(D, a, b) {
  const coupes = [a, ...racinesNumeriques(D, a, b).filter(x => x > a && x < b), b];
  let s = 0;
  for (let i = 0; i + 1 < coupes.length; i++) s += Math.abs(integrer(D, coupes[i], coupes[i + 1]));
  return s;
}

// Erreurs typiques pour une région d'un seul morceau : haut au-dessus de bas sur [a, b] (bornes : objets borne).
// mots : textes propres au découpage (inverse, hautSeul) ; texBas : écriture de la courbe du bas.
function erreursRegion({ a, b, haut, bas, mots = {}, texBas }) {
  const D = fusionTermes([...haut, ...opposes(bas)]);
  const I = (termes, v) => integraleTermes(termes, a, b, v);
  const A = I(D);
  const l = [];
  const ajouter = (valeur, erreur, sorte, groupe) => { if (valeur) l.push({ valeur, erreur, sorte, groupe }); };
  ajouter(A.neg(), mots.inverse || 'calcule la courbe du bas moins la courbe du haut', 'bashaut');
  if (bas.length >= 2) ajouter(I([...haut, ...opposes([bas[0]]), ...bas.slice(1)]), T`ne distribue pas le signe $-$ sur tous les termes de $${texBas ?? texTermes(bas)}$`, 'distribue');
  if (haut.length && bas.length) {
    ajouter(I(haut), mots.hautSeul || 'calcule seulement l’aire sous la courbe du haut', 'hautseul');
    ajouter(I([...haut, ...bas]), 'additionne les deux courbes au lieu de les soustraire', 'somme');
  }
  for (const L of VARIANTES_LECTURE) {
    if (L.si && !L.si(a, b)) continue;
    const w = I(D, L.v);
    if (w && !w.egal(A)) ajouter(w, L.erreur(a, b), L.v);
  }
  // erreurs de primitive, une à la fois, toutes dans le même groupe (en général une seule par question)
  const prim = D.map(t => PRIM[t.sorte].primitive(t.c, t.p));
  D.forEach((t, k) => {
    for (const e of PRIM[t.sorte].erreurs(t.c, t.p)) {
      const ts = prim.slice(); ts[k] = e.t;
      if (new Set(ts.map(u => u.base.cle)).size < ts.length) continue;
      const vb = evalExact(ts, b), va = evalExact(ts, a);
      if (vb && va) ajouter(vb.moins(va), e.erreur, 'prim-' + e.id, 'prim');
    }
    if (t.sorte === 'puiss' && t.p.estNul() && a.q && b.q) {
      ajouter(A.moins(Ex.de(t.c.fois(b.q.moins(a.q)))), T`intègre la constante $${t.c.tex()}$ en $${t.c.tex()}$ au lieu de $${texSomme([terme(t.c, B.puiss(1))])}$`, 'prim-constante', 'prim');
    }
  });
  return { A, l };
}

// Deux courbes polynomiales qui se coupent en v = r1 et v = r2 (haut au-dessus entre les deux). v = 'y' : découpage
// horizontal (courbes x = …, « haut » = droite). o : mots, extras, formule, texte, methode, prefixe.
function questionDeuxCourbes(h, niveau, modele, haut, bas, r1, r2, o = {}) {
  const v = o.v || 'x', w = v === 'x' ? 'y' : 'x';
  const R = erreursRegion({ a: borne.q(r1), b: borne.q(r2), haut: termesPoly(haut), bas: termesPoly(bas), mots: o.mots, texBas: texCourbe(bas, v) });
  const D = polyMoins(haut, bas);
  const I = (x0, x1) => Ex.de(integralePoly(D, x0, x1));
  const cands = [...R.l];
  if (r1 !== -r2) cands.push({ valeur: I(-r2, -r1), erreur: T`se trompe de signe en factorisant : prend $${v} = ${-r2}$ et $${v} = ${-r1}$ comme bornes`, sorte: 'racines' });
  if (r1 < 0 && r2 > 0) cands.push({ valeur: I(0, r2), erreur: T`prend $${v} = 0$ comme borne inférieure au lieu de $${v} = ${r1}$`, sorte: 'zero' });
  cands.push(...(o.extras || []));
  const Dpos = D[0][0] < 0 ? polyFois(D, -1) : D, k = Dpos[0][0];
  const eq = T`${texPoly(Dpos, v)} = 0`, fact = (k === 1 ? '' : k) + [r1, r2].map(r => facteurRacine(r, v)).sort((s, t) => s.length - t.length).join('');
  const [c1, c2] = h.r() < 0.5 ? [haut, bas] : [bas, haut];
  const Dn = t => polyNum(haut, t) - polyNum(bas, t);
  return questionValeur(h, {
    modele, niveau, notion: 'aire',
    texte: o.texte || 'Calcule l’aire de la région bornée par les deux courbes.',
    formule: o.formule || T`${w} = ${texCourbe(c1, v)} \qquad\text{et}\qquad ${w} = ${texCourbe(c2, v)}`,
    direct: () => { const rs = racinesNumeriques(Dn, -15, 15); return rs.length === 2 ? aireNumerique(Dn, rs[0], rs[1]) : NaN; },
    directTolerance: 1e-8,
    methode: o.methode || ((o.prefixe || '') + T`On égale les deux courbes : $${eq}$, soit $${fact} = 0$, d'où $${v} = ${r1}$ ou $${v} = ${r2}$. Un point test entre les deux montre que $${w} = ${texCourbe(haut, v)}$ est ${o.mots?.dessus || 'au-dessus'} : $A = \int_{${r1}}^{${r2}} \left[${entre(haut, v)} - ${entre(bas, v)}\right]d${v} = ${R.A.tex()}$.`),
  }, R.A, cands);
}

// Région coupée en morceaux là où les courbes se croisent (D = f1 − f2 change de signe en chaque point de coupe).
// Rend l'aire exacte et les erreurs « on ne coupe pas ».
function erreursCroisement(D, coupes, noms) {
  const I = (x0, x1, v) => integraleTermes(termesPoly(D), borne.q(x0), borne.q(x1), v);
  const morceaux = coupes.slice(1).map((x, j) => I(coupes[j], x));
  const signes = morceaux.map(m => (m.v < 0 ? -1 : 1));
  const A = morceaux.reduce((s, m, j) => s.plus(m.fois(signes[j])), Ex.de(0));
  const a = coupes[0], b = coupes[coupes.length - 1], tout = I(a, b);
  const l = [];
  const ajouter = (valeur, erreur, sorte, groupe) => { if (valeur) l.push({ valeur, erreur, sorte, groupe }); };
  ajouter(tout.fois(signes[0]), T`fait un seul point test et garde la même courbe du haut sur tout l'intervalle (ne coupe pas l'intégrale en ${noms.coupe})`, 'untest');
  ajouter(tout.fois(-signes[0]), T`ne coupe pas l'intégrale en ${noms.coupe} et soustrait dans l'ordre du deuxième morceau`, 'untest2');
  morceaux.forEach((m, j) => { if (morceaux.length === 2) ajouter(m.fois(signes[j]), T`oublie le morceau entre $x = ${coupes[1 - j]}$ et $x = ${coupes[2 - j]}$`, 'morceau' + j); });
  if (morceaux.length === 2) ajouter(morceaux[0].fois(signes[0]).moins(morceaux[1].fois(signes[1])), 'soustrait les deux morceaux au lieu de les additionner', 'soustrait');
  ajouter(A.neg(), 'calcule la courbe du bas moins la courbe du haut sur chaque morceau', 'bashaut');
  // erreurs de primitive, appliquées aux deux morceaux
  const tD = termesPoly(D), prim = tD.map(t => PRIM[t.sorte].primitive(t.c, t.p));
  tD.forEach((t, k) => {
    for (const e of PRIM[t.sorte].erreurs(t.c, t.p)) {
      const ts = prim.slice(); ts[k] = e.t;
      if (new Set(ts.map(u => u.base.cle)).size < ts.length) continue;
      let s = Ex.de(0), ok = true;
      coupes.slice(1).forEach((x, j) => { const vb = evalExact(ts, borne.q(x)), va = evalExact(ts, borne.q(coupes[j])); if (vb && va) s = s.plus(vb.moins(va).fois(signes[j])); else ok = false; });
      if (ok) ajouter(s, e.erreur, 'prim-' + e.id, 'prim');
    }
  });
  for (const L of VARIANTES_LECTURE.filter(L => L.v === 'carre')) {
    if (a >= 0) continue;
    let s = Ex.de(0);
    coupes.slice(1).forEach((x, j) => { s = s.plus(I(coupes[j], x, 'carre').fois(signes[j])); });
    if (!s.egal(A)) ajouter(s, L.erreur(borne.q(a), borne.q(b)), 'carre');
  }
  return { A, l, morceaux, signes };
}

const MODELES_AIRE = [
  {
    // Sous une courbe positive, entre deux droites verticales
    id: 'sousCourbe', niveaux: [1], poids: 0.8,
    generer(h, niveau) {
      const a = h.choix([0, 0, 1, -1]), b = a + h.ent(1, 3);
      const forme = h.choix(['carre', 'droite', 'trinome']);
      const f = polyReduit(forme === 'carre' ? [[h.ent(1, 3), 2], [h.ent(0, 4), 0]]
        : forme === 'droite' ? [[h.ent(1, 3), 1], [h.ent(1, 6), 0]]
          : [[h.choix([1, 3]), 2], [2 * h.ent(-2, 2), 1], [h.ent(1, 6), 0]]);
      for (let j = 0; j <= 40; j++) if (polyNum(f, a + (b - a) * j / 40) <= 0) return { rejet: 'courbe sous l’axe sur l’intervalle' };
      const A_ = borne.q(a), B_ = borne.q(b), tf = termesPoly(f);
      const R = erreursRegion({ a: A_, b: B_, haut: tf, bas: [], mots: { inverse: T`calcule $F(${a}) - F(${b})$ au lieu de $F(${b}) - F(${a})$` } });
      const prim = tf.map(t => PRIM.puiss.primitive(t.c, t.p));
      const Fa = evalExact(prim, A_), Fb = evalExact(prim, B_);
      const cands = [...R.l];
      if (!Fa.estNul()) {
        cands.push({ valeur: Fb, erreur: T`oublie de soustraire $F(${a})$`, sorte: 'oubliea' });
        cands.push({ valeur: Fb.plus(Fa), erreur: T`additionne $F(${b})$ et $F(${a})$ au lieu de les soustraire`, sorte: 'additionne' });
      }
      cands.push({ valeur: Ex.de(polyFr(f, b).moins(polyFr(f, a))), erreur: T`calcule $f(${b}) - f(${a})$ au lieu de passer par une primitive`, sorte: 'sansprim' });
      cands.push({ valeur: Ex.de(polyFr(f, b).fois(b - a)), erreur: T`calcule l'aire d'un rectangle de hauteur $f(${b})$ au lieu d'intégrer`, sorte: 'rectangle' });
      return questionValeur(h, {
        modele: this.id, niveau, notion: 'aire',
        texte: T`Calcule l'aire de la région bornée par la courbe, l'axe des $x$ et les droites $x = ${a}$ et $x = ${b}$.`,
        formule: T`y = ${texCourbe(f)}`,
        direct: () => aireNumerique(x => polyNum(f, x), a, b), directTolerance: 1e-8,
        methode: T`La courbe est au-dessus de l'axe des $x$ sur $[${a}, ${b}]$ : $A = \int_{${a}}^{${b}} ${entre(f)}\,dx$. Une primitive est $F(x) = ${texSomme(prim)}$, donc $A = F(${b}) - F(${a}) = ${R.A.tex()}$.`,
      }, R.A, cands);
    },
  },
  {
    // Une parabole et une droite qui se coupent en deux points entiers (exemple du plan : y = 4 − x² et y = x + 2)
    id: 'paraboleDroite', niveaux: [1, 2], poids: 1.3,
    generer(h, niveau) {
      const r1 = h.ent(-3, 1), r2 = r1 + (niveau === 1 ? h.ent(2, 3) : h.ent(1, 4));
      const k = niveau === 1 ? 1 : h.choix([1, 1, 2]);
      const D = polyFois([[1, 2], [-(r1 + r2), 1], [r1 * r2, 0]], -k);   // haut − bas, positif entre r1 et r2
      const beta = niveau === 1 ? 0 : h.choix([0, 0, -2, -1, 1, 2]), gamma = h.ent(-4, 6);
      let haut, bas;
      if (h.r() < 0.6) { haut = polyReduit([[-k, 2], [beta, 1], [gamma, 0]]); bas = polyMoins(haut, D); }   // parabole au-dessus
      else { bas = polyReduit([[k, 2], [beta, 1], [gamma, 0]]); haut = polyPlus(bas, D); }                   // parabole en dessous
      const droite = haut.some(([, p]) => p === 2) ? bas : haut;
      if (!droite.length || droite.some(([c]) => Math.abs(c) > 9)) return { rejet: 'droite trop compliquée' };
      return questionDeuxCourbes(h, niveau, this.id, haut, bas, r1, r2);
    },
  },
  {
    // Deux paraboles
    id: 'deuxParaboles', niveaux: [2], poids: 0.8,
    generer(h, niveau) {
      const r1 = h.ent(-3, 1), r2 = r1 + h.ent(1, 4);
      const D = polyFois([[1, 2], [-(r1 + r2), 1], [r1 * r2, 0]], -2);
      const haut = polyReduit([[-1, 2], [h.choix([0, 0, -2, 2, 1, -1]), 1], [h.ent(-3, 6), 0]]);
      const bas = polyMoins(haut, D);
      if (bas.some(([c]) => Math.abs(c) > 9)) return { rejet: 'courbe trop compliquée' };
      return questionDeuxCourbes(h, niveau, this.id, haut, bas, r1, r2);
    },
  },
  {
    // Une parabole et l'axe des x : au-dessus de l'axe, ou en dessous (l'intégrale est alors négative, pas l'aire)
    id: 'axe', niveaux: [2], poids: 0.8,
    generer(h, niveau) {
      const r1 = h.ent(-3, 1), r2 = r1 + h.ent(1, 4), k = h.choix([1, 1, 2, 3]);
      const sous = h.r() < 0.6;
      const f = polyFois([[1, 2], [-(r1 + r2), 1], [r1 * r2, 0]], sous ? k : -k);
      const haut = sous ? [] : f, bas = sous ? f : [];
      const fp = sous ? f : polyFois(f, -1), fact = (k === 1 ? '' : k) + [r1, r2].map(r => facteurRacine(r)).sort((s, t) => s.length - t.length).join('');
      return questionDeuxCourbes(h, niveau, this.id, haut, bas, r1, r2, {
        texte: 'Calcule l’aire de la région bornée par la courbe et l’axe des $x$.',
        formule: T`y = ${texCourbe(f)}`,
        mots: { inverse: sous ? T`calcule $\int_{${r1}}^{${r2}} f(x)\,dx$, qui est négative parce que la région est sous l'axe : une aire est positive` : T`calcule $0 - f(x)$ au lieu de $f(x) - 0$` },
        methode: T`La courbe coupe l'axe des $x$ là où $${texCourbe(fp)} = 0$, soit $${fact} = 0$ : en $x = ${r1}$ et en $x = ${r2}$. Entre les deux, la courbe est ${sous ? 'sous' : 'au-dessus de'} l'axe, donc ${sous ? T`$A = \int_{${r1}}^{${r2}} \left[0 - ${entre(f)}\right]dx` : T`$A = \int_{${r1}}^{${r2}} ${entre(f)}\,dx`} = ${aireAxeTex(f, r1, r2, sous)}$.`,
      });
    },
  },
  {
    // Sinus et cosinus, ou sinus (cosinus) et une droite horizontale
    id: 'trig', niveaux: [2], poids: 0.7,
    generer(h, niveau) {
      const k = h.r() < 0.6 ? 1 : h.ent(2, 3);
      const S = c => ({ sorte: 'sin', c: fr(c) }), C = c => ({ sorte: 'cos', c: fr(c) }), K = c => ({ sorte: 'puiss', c: fr(c), p: fr(0) });
      const cas = h.choix(['sincos1', 'sincos2', 'sinconst', 'cosconst']);
      let haut, bas, a, b, formule, texte;
      const ks = k === 1 ? '' : k;
      if (cas === 'sincos1' || cas === 'sincos2') {
        [haut, bas] = cas === 'sincos1' ? [[C(k)], [S(k)]] : [[S(k)], [C(k)]];
        [a, b] = cas === 'sincos1' ? [borne.pi(0), borne.pi(1, 4)] : [borne.pi(1, 4), borne.pi(1, 2)];
        formule = T`y = ${ks}\sin(x) \qquad\text{et}\qquad y = ${ks}\cos(x)`;
        texte = T`Calcule l'aire de la région comprise entre les deux courbes, de $x = ${a.tex}$ à $x = ${b.tex}$.`;
      } else {
        // 2 sin(x) = 1 en π/6 et 5π/6 ; 2 cos(x) = 1 en −π/3 et π/3
        const sinus = cas === 'sinconst';
        haut = [sinus ? S(2 * k) : C(2 * k)]; bas = [K(k)];
        [a, b] = sinus ? [borne.pi(1, 6), borne.pi(5, 6)] : [borne.pi(-1, 3), borne.pi(1, 3)];
        formule = T`y = ${2 * k}${sinus ? T`\sin(x)` : T`\cos(x)`} \qquad\text{et}\qquad y = ${k}`;
        texte = sinus ? T`Calcule l'aire de la région bornée par les deux courbes, pour $0 \le x \le \pi$.` : T`Calcule l'aire de la région bornée par les deux courbes, pour $-\pi/2 \le x \le \pi/2$.`;
      }
      const R = erreursRegion({ a, b, haut, bas });
      const cands = [...R.l];
      const D = fusionTermes([...haut, ...opposes(bas)]), prim = D.map(t => PRIM[t.sorte].primitive(t.c, t.p));
      const Fa = evalExact(prim, a), Fb = evalExact(prim, b);
      if (!Fa.estNul()) {
        cands.push({ valeur: Fb, erreur: T`oublie de soustraire $F(${a.tex})$`, sorte: 'oubliea' });
        cands.push({ valeur: Fb.plus(Fa), erreur: T`additionne $F(${b.tex})$ et $F(${a.tex})$ au lieu de les soustraire`, sorte: 'additionne' });
      }
      if (k !== 1) cands.push({ valeur: R.A.div(k), erreur: T`oublie le coefficient $${k}$`, sorte: 'coef' });
      const fD = fonctionSomme(D.map(t => terme(t.c, baseIntegrande(t.sorte, t.p))));
      const bornesTexte = cas.startsWith('sincos') ? T`De $x = ${a.tex}$ à $x = ${b.tex}$` : T`Les courbes se croisent en $x = ${a.tex}$ et $x = ${b.tex}$ ; entre les deux`;
      return questionValeur(h, {
        modele: this.id, niveau, notion: 'aire', texte, formule,
        // les bornes qui ne sont pas des droites données doivent être des points de croisement
        direct: () => ((cas === 'sincos1' || Math.abs(fD(a.v)) < 1e-12) && (cas === 'sincos2' || Math.abs(fD(b.v)) < 1e-12) ? aireNumerique(fD, a.v, b.v) : NaN),
        directTolerance: 1e-8,
        methode: T`${bornesTexte}, $y = ${texTermes(haut)}$ est au-dessus : $A = \int_{${a.tex}}^{${b.tex}} \left(${texTermes(D)}\right)dx$. Une primitive est $F(x) = ${texSomme(prim)}$, donc $A = F(${b.tex}) - F(${a.tex}) = ${R.A.tex()}$.`,
      }, R.A, cands);
    },
  },
  {
    // Exponentielle et droite horizontale ; le croisement est en x = ln(c)
    id: 'exponentielle', niveaux: [2], poids: 0.6,
    generer(h, niveau) {
      const c = h.ent(2, 5), dessus = h.r() < 0.5;
      const E = { sorte: 'exp', c: fr(1) }, K = { sorte: 'puiss', c: fr(dessus ? c : 1), p: fr(0) };
      const [haut, bas] = dessus ? [[K], [E]] : [[E], [K]];
      const a = borne.q(0), b = borne.ln(c);
      const R = erreursRegion({ a, b, haut, bas });
      const cands = [...R.l];
      const D = fusionTermes([...haut, ...opposes(bas)]), prim = D.map(t => PRIM[t.sorte].primitive(t.c, t.p));
      const Fa = evalExact(prim, a), Fb = evalExact(prim, b);
      cands.push({ valeur: Fb, erreur: T`oublie de soustraire $F(0)$`, sorte: 'oubliea' });
      cands.push({ valeur: Fb.plus(Fa), erreur: T`additionne $F(\ln(${c}))$ et $F(0)$ au lieu de les soustraire`, sorte: 'additionne' });
      const Fc = evalExact(prim, borne.q(c));
      if (Fc) cands.push({ valeur: Fc.moins(Fa), erreur: T`résout $e^{x} = ${c}$ en $x = ${c}$ au lieu de $x = \ln(${c})$`, sorte: 'bornec' });
      const fD = x => (dessus ? c - Math.exp(x) : Math.exp(x) - 1);
      return questionValeur(h, {
        modele: this.id, niveau, notion: 'aire',
        texte: 'Calcule l’aire de la région bornée par les courbes et la droite ci-dessous.',
        formule: dessus ? T`y = e^{x} \qquad y = ${c} \qquad x = 0` : T`y = e^{x} \qquad y = 1 \qquad x = \ln(${c})`,
        // dessus : de la droite x = 0 au croisement ; dessous : du croisement à la droite x = ln(c)
        direct: () => { const rs = racinesNumeriques(fD, -5, 5); return rs.length !== 1 ? NaN : dessus ? aireNumerique(fD, 0, rs[0]) : aireNumerique(fD, rs[0], Math.log(c)); },
        directTolerance: 1e-8,
        methode: T`Les courbes $y = e^{x}$ et $y = ${dessus ? c : 1}$ se croisent en $x = ${dessus ? T`\ln(${c})` : '0'}$. De $x = 0$ à $x = \ln(${c})$, $y = ${texTermes(haut)}$ est au-dessus : $A = \int_{0}^{\ln(${c})} \left(${texTermes(D)}\right)dx = F(\ln(${c})) - F(0)$ avec $F(x) = ${texSomme(prim)}$, donc $A = ${R.A.tex()}$.`,
      }, R.A, cands);
    },
  },
  {
    // Les courbes se croisent à l'intérieur de l'intervalle donné : il faut couper l'intégrale
    id: 'croisement', niveaux: [3], poids: 1,
    generer(h, niveau) {
      const c = h.ent(-1, 2), a = c - h.ent(1, 2), b = c + h.ent(1, 2);
      const d = h.r() < 0.5 ? a - h.ent(0, 2) : b + h.ent(0, 2);     // l'autre croisement, hors de ]a, b[
      const s = h.signe();
      const D = polyFois([[1, 2], [-(c + d), 1], [c * d, 0]], s);  // f1 − f2
      const alpha = h.r() < 0.7 ? s : -s;
      const f1 = polyReduit([[alpha, 2], [h.choix([0, 0, 1, -1]), 1], [h.ent(-3, 4), 0]]), f2 = polyMoins(f1, D);
      if (f2.some(([k]) => Math.abs(k) > 9)) return { rejet: 'courbe trop compliquée' };
      const X = erreursCroisement(D, [a, c, b], { coupe: T`$x = ${c}$` });
      const cands = [...X.l];
      if (d !== a && d !== b) {
        const [u, w] = [Math.min(c, d), Math.max(c, d)];
        cands.push({ valeur: Ex.de(integralePoly(D, u, w).abs()), erreur: T`prend les points d'intersection $x = ${u}$ et $x = ${w}$ comme bornes au lieu de $x = ${a}$ et $x = ${b}$`, sorte: 'intersections' });
      }
      const [g1, g2] = h.r() < 0.5 ? [f1, f2] : [f2, f1];
      const haut1 = X.signes[0] > 0 ? f1 : f2, bas1 = X.signes[0] > 0 ? f2 : f1;
      return questionValeur(h, {
        modele: this.id, niveau, notion: 'aire',
        texte: T`Calcule l'aire de la région comprise entre les deux courbes, de $x = ${a}$ à $x = ${b}$.`,
        formule: T`y = ${texCourbe(g1)} \qquad\text{et}\qquad y = ${texCourbe(g2)}`,
        direct: () => aireNumerique(x => polyNum(D, x), a, b), directTolerance: 1e-8,
        methode: T`Les courbes se croisent en $x = ${c}$ (et en $x = ${d}$, hors de l'intervalle) : la courbe du haut change en $x = ${c}$, il faut couper l'intégrale. $A = \int_{${a}}^{${c}} \left[${entre(haut1)} - ${entre(bas1)}\right]dx + \int_{${c}}^{${b}} \left[${entre(bas1)} - ${entre(haut1)}\right]dx = ${X.morceaux[0].fois(X.signes[0]).tex()} + ${X.morceaux[1].fois(X.signes[1]).tex()} = ${X.A.tex()}$.`,
      }, X.A, cands);
    },
  },
  {
    // Une cubique et une droite (ou l'axe des x) : trois points d'intersection, la courbe du haut change en x = 0
    id: 'cubique', niveaux: [3], poids: 1,
    generer(h, niveau) {
      const p = -h.ent(1, 3), q = h.ent(1, 3), m = h.choix([0, 0, 1, 2, -1, -2]);
      const D = polyReduit([[1, 3], [-(p + q), 2], [p * q, 1]]);   // x(x − p)(x − q) : positif sur ]p, 0[
      const f = polyPlus(D, [[m, 1]]), g = polyReduit([[m, 1]]);
      if (f.some(([k]) => Math.abs(k) > 9)) return { rejet: 'courbe trop compliquée' };
      const X = erreursCroisement(D, [p, 0, q], { coupe: '$x = 0$' });
      const cands = [...X.l];
      if (p !== -q) {
        const j = h.r() < 0.5 ? 0 : 1;
        cands.push({ valeur: X.morceaux[j].fois(X.signes[j] * 2), erreur: 'double l’aire d’un seul morceau, comme si la région était symétrique', sorte: 'double' });
      }
      const [g1, g2] = h.r() < 0.5 ? [f, g] : [g, f];
      const nom = poly => (poly.length ? T`y = ${texCourbe(poly)}` : T`\text{l'axe des } x`);
      const fp = g.length ? T`${texCourbe(f)} = ${texCourbe(g)}` : T`${texCourbe(f)} = 0`;
      return questionValeur(h, {
        modele: this.id, niveau, notion: 'aire',
        texte: g.length ? 'Calcule l’aire de la région bornée par les deux courbes.' : 'Calcule l’aire de la région bornée par la courbe et l’axe des $x$.',
        formule: T`${nom(g1)} \qquad\text{et}\qquad ${nom(g2)}`,
        direct: () => { const Dn = x => polyNum(f, x) - polyNum(g, x), rs = racinesNumeriques(Dn, -15, 15); return rs.length === 3 ? aireNumerique(Dn, rs[0], rs[2]) : NaN; },
        directTolerance: 1e-8,
        methode: T`On égale : $${fp}$ donne $${texCourbe(D)} = 0$, soit $x(x + ${-p})(x - ${q}) = 0$ : $x = ${p}$, $x = 0$ ou $x = ${q}$. La courbe du haut change en $x = 0$ (point test de chaque côté) : $A = \int_{${p}}^{0} \left[${entre(f)} - ${entre(g)}\right]dx + \int_{0}^{${q}} \left[${entre(g)} - ${entre(f)}\right]dx = ${X.morceaux[0].tex()} + ${X.morceaux[1].neg().tex()} = ${X.A.tex()}$.`,
      }, X.A, cands);
    },
  },
  {
    // Découpage horizontal : courbes x = … en fonction de y (exemple des notes : x = y² et x = y + 2)
    id: 'horizontal', niveaux: [3], poids: 0.8,
    generer(h, niveau) {
      const r1 = h.ent(-3, 1), r2 = r1 + h.ent(2, 4);
      const D = polyFois([[1, 2], [-(r1 + r2), 1], [r1 * r2, 0]], -1);   // droite − gauche, positif entre r1 et r2
      const gamma = h.ent(-3, 4);
      let droite, gauche;
      if (h.r() < 0.6) { gauche = polyReduit([[1, 2], [gamma, 0]]); droite = polyPlus(gauche, D); }
      else { droite = polyReduit([[-1, 2], [gamma, 0]]); gauche = polyMoins(droite, D); }
      const ligne = gauche.some(([, p]) => p === 2) ? droite : gauche;
      if (!ligne.length || ligne.some(([k]) => Math.abs(k) > 9)) return { rejet: 'droite trop compliquée' };
      const x1 = polyNum(ligne, r1), x2 = polyNum(ligne, r2);
      const extras = [];
      if (Math.min(x1, x2) !== r1 || Math.max(x1, x2) !== r2) {
        extras.push({ valeur: Ex.de(integralePoly(D, Math.min(x1, x2), Math.max(x1, x2))), erreur: T`prend les abscisses des points d'intersection ($x = ${Math.min(x1, x2)}$ et $x = ${Math.max(x1, x2)}$) comme bornes au lieu de leurs ordonnées`, sorte: 'abscisses' });
      }
      return questionDeuxCourbes(h, niveau, this.id, droite, gauche, r1, r2, {
        v: 'y', extras,
        texte: 'Calcule l’aire de la région bornée par les deux courbes (découpage horizontal).',
        mots: { inverse: 'calcule la courbe de gauche moins la courbe de droite', hautSeul: 'intègre seulement la courbe de droite', dessus: 'à droite' },
        prefixe: 'Les courbes sont des fonctions de $y$ : on découpe en bandes horizontales. ',
      });
    },
  },
];
// Valeur exacte de l'aire entre une parabole et l'axe (pour la méthode du modèle « axe »)
function aireAxeTex(f, r1, r2, sous) { const I = integralePoly(f, r1, r2); return (sous ? I.neg() : I).tex(); }

// ------------------------------------------------- Registre des notions ---------------------------------------------

export const NOTIONS = {
  primitives: { modeles: MODELES_PRIMITIVES },
  sommations: { modeles: MODELES_SOMMATIONS },
  definie: { modeles: MODELES_DEFINIE },
  substitution: { modeles: MODELES_SUBSTITUTION },
  parties: { modeles: MODELES_PARTIES },
  aire: { modeles: MODELES_AIRE },
};

// ------------------------------------------------- Vérification -----------------------------------------------------
// Refait tous les contrôles demandés, indépendamment du générateur. Rend { ok, raison }.
// options.points : autres points de comparaison pour les primitives (les tests Node en tirent au hasard).

export function verifierQuestion(q, options = {}) {
  const ch = q.choix;
  if (!ch || ch.length !== 6) return { ok: false, raison: 'il faut 6 choix' };
  if (ch.filter(c => c.bon).length !== 1) return { ok: false, raison: 'il faut exactement une bonne réponse' };
  if (new Set(ch.map(c => c.tex)).size !== 6) return { ok: false, raison: 'deux choix s’écrivent pareil' };
  if (ch.some(c => !c.bon && !c.erreur)) return { ok: false, raison: 'distracteur sans erreur nommée' };
  if (q.type === 'primitive') {
    if (ch.some(c => !/ \+ C$/.test(c.tex))) return { ok: false, raison: 'un choix ne se termine pas par + C' };
    const candidats = options.points || q.points || POINTS_PRIMITIVES;
    const pts = candidats.filter(x => fini(q.f(x)) && ch.every(c => fini(c.F(x)) && fini(deriveeNum(c.F, x))));
    if (pts.length < 5) return { ok: false, raison: 'trop peu de points où tous les choix sont définis' };
    const d = ch.map(c => pts.map(x => deriveeNum(c.F, x)));
    const cible = pts.map(q.f);
    for (let k = 0; k < 6; k++) {
      const colle = d[k].every((v, j) => proche(v, cible[j], 1e-6));
      if (ch[k].bon && !colle) return { ok: false, raison: 'la dérivée de la bonne réponse ne redonne pas l’intégrande' };
      const loin = d[k].some((v, j) => !proche(v, cible[j], 1e-3));
      if (!ch[k].bon && !loin) return { ok: false, raison: 'un distracteur est aussi une primitive' };
    }
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++)
      if (!d[i].some((v, k) => !proche(v, d[j][k], 1e-3))) return { ok: false, raison: 'deux choix ne diffèrent que par une constante' };
    return { ok: true };
  }
  if (q.type === 'valeur') {
    const bon = ch.find(c => c.bon);
    const direct = q.direct();
    if (!proche(direct, bon.valeur.v, q.directTolerance ?? 1e-9)) return { ok: false, raison: 'le calcul direct ne confirme pas la bonne réponse' };
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++)
      if (ch[i].valeur.egal(ch[j].valeur) || proche(ch[i].valeur.v, ch[j].valeur.v, 1e-9)) return { ok: false, raison: 'deux choix ont la même valeur' };
    for (const c of ch) if (c.tex !== c.valeur.tex()) return { ok: false, raison: 'un choix ne s’affiche pas comme sa valeur' };
    return { ok: true };
  }
  if (q.type === 'expression') {
    const val = ch.map(c => q.grille.map(([i, n]) => c.e(i, n)));
    const ref = q.grille.map(([i, n]) => q.reference(i, n));
    for (let k = 0; k < 6; k++) {
      const egal = val[k].every((v, j) => Math.abs(v - ref[j]) < 1e-9);
      if (ch[k].bon !== egal) return { ok: false, raison: ch[k].bon ? 'la bonne réponse ne suit pas la définition' : 'un distracteur suit la définition' };
    }
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++)
      if (val[i].every((v, k) => Math.abs(v - val[j][k]) < 1e-9)) return { ok: false, raison: 'deux choix sont équivalents' };
    return { ok: true };
  }
  if (q.type === 'fonction') {
    // dérivée d'une intégrale : chaque choix est comparé à la dérivée numérique de H(x) = ∫ (référence)
    const pts = options.points || q.points;
    const ref = pts.map(q.reference), val = ch.map(c => pts.map(c.e));
    if (ref.some(v => !fini(v)) || val.some(l => l.some(v => !fini(v)))) return { ok: false, raison: 'un choix n’est pas défini sur le domaine' };
    for (let k = 0; k < 6; k++) {
      if (ch[k].bon && !val[k].every((v, j) => proche(v, ref[j], 1e-5))) return { ok: false, raison: 'la bonne réponse ne redonne pas la dérivée de l’intégrale' };
      if (!ch[k].bon && !val[k].some((v, j) => !proche(v, ref[j], 1e-3))) return { ok: false, raison: 'un distracteur est aussi la bonne dérivée' };
    }
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++)
      if (!val[i].some((v, k) => !proche(v, val[j][k], 1e-3))) return { ok: false, raison: 'deux choix sont équivalents' };
    return { ok: true };
  }
  if (q.type === 'sigma') {
    const suite = c => { const s = []; for (let i = c.debut; i <= c.fin; i++) s.push(c.A * i + c.B); return s; };
    const bon = ch.find(c => c.bon), sb = suite(bon);
    if (sb.length !== q.termes.length || sb.some((v, j) => v !== q.termes[j])) return { ok: false, raison: 'la bonne notation ne redonne pas la somme affichée' };
    const sommes = ch.map(c => suite(c).reduce((s, v) => s + v, 0));
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) if (sommes[i] === sommes[j]) return { ok: false, raison: 'deux notations donnent la même somme' };
    return { ok: true };
  }
  return { ok: false, raison: 'type inconnu' };
}

// ------------------------------------------------- Génération -------------------------------------------------------

export function modelesDisponibles(notion, niveau) {
  const N = NOTIONS[notion];
  if (!N) return [];
  const exacts = N.modeles.filter(m => m.niveaux.includes(niveau));
  if (exacts.length) return exacts;
  // pas de modèle à ce niveau : le plus proche en dessous, sinon au-dessus
  for (let d = 1; d < 4; d++) {
    const l = N.modeles.filter(m => m.niveaux.includes(niveau - d) || m.niveaux.includes(niveau + d));
    if (l.length) return l;
  }
  return [];
}

// Rend une question vérifiée, choix mélangés. Une question refusée est régénérée (motif compté dans STATS.rejets).
export function genererQuestion(notion, niveau, h = creerHasard(), options = {}) {
  const modeles = modelesDisponibles(notion, niveau);
  if (!modeles.length) throw new Error(`aucun modèle pour la notion « ${notion} »`);
  for (let essai = 0; essai < 60; essai++) {
    const m = options.modele ? modeles.find(x => x.id === options.modele) : h.pondere(modeles);
    let q;
    try { q = m.generer(h, niveau); } catch (e) { compter('rejets', 'exception : ' + e.message); continue; }
    if (!q) { compter('rejets', `${m.id} : moins de 5 distracteurs valables`); continue; }
    if (q.rejet) { compter('rejets', `${m.id} : ${q.rejet}`); continue; }
    const v = verifierQuestion(q);
    if (!v.ok) { compter('rejets', `${m.id} : ${v.raison}`); continue; }
    q.choix = h.melanger(q.choix);
    q.id = `${notion}-${m.id}-${(h.r() * 1e9) | 0}`;
    STATS.generees++;
    return q;
  }
  throw new Error(`impossible de générer une question valide (${notion}, niveau ${niveau})`);
}
