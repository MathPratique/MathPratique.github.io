// =====================================================================================================================
// epreuve1-foret.js — Épreuve 1 : le labyrinthe de la forêt (primitives immédiates).
// Un labyrinthe de haies ; six grilles sur le vrai chemin s'ouvrent chacune avec une bonne réponse ; chaque mauvaise
// réponse ajoute une pénalité (config.js) au chronomètre de l'épreuve. Le chiffre attend sur un piédestal à la sortie.
//
// Ce module n'importe rien : Three.js et les outils du jeu arrivent par `ctx` (voir creerContexte dans commun.js).
// genererLabyrinthe et verifierLabyrinthe sont des fonctions pures, testées dans Node (outils/tester-epreuves.mjs).
// =====================================================================================================================

/* --------------------------------------------- Labyrinthe (logique pure) --------------------------------------------- */

// Cellules (i, j) : i = colonne (vers l'est), j = rangée (0 = nord). murE[j][i] : mur entre (i,j) et (i+1,j) ;
// murS[j][i] : mur entre (i,j) et (i,j+1). Les grilles sont des passages du vrai chemin ; des boucles sont ajoutées
// ensuite, mais seulement entre cellules d'une même « zone » (zones = morceaux séparés par les grilles fermées) :
// chaque grille reste donc un passage obligé.
export function genererLabyrinthe(N, h, options = {}) {
  const entree = options.entree ?? { i: 1, j: N - 1 }, sortie = options.sortie ?? { i: N - 2, j: 0 };
  const nbGrilles = options.grilles ?? 6, partBoucles = options.boucles ?? 0;
  const murE = Array.from({ length: N }, () => Array(N).fill(true));
  const murS = Array.from({ length: N }, () => Array(N).fill(true));
  const cle = (i, j) => j * N + i;
  const voisins = (i, j) => [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]].filter(([a, b]) => a >= 0 && b >= 0 && a < N && b < N);
  const ouvrir = (a, b) => {
    if (a.j === b.j) murE[a.j][Math.min(a.i, b.i)] = false; else murS[Math.min(a.j, b.j)][a.i] = false;
  };
  const estOuvert = (a, b) => (a.j === b.j ? !murE[a.j][Math.min(a.i, b.i)] : !murS[Math.min(a.j, b.j)][a.i]);

  // 1. Labyrinthe parfait (exploration en profondeur, version itérative)
  const vu = new Uint8Array(N * N), pile = [entree];
  vu[cle(entree.i, entree.j)] = 1;
  while (pile.length) {
    const c = pile[pile.length - 1];
    const libres = voisins(c.i, c.j).filter(([a, b]) => !vu[cle(a, b)]);
    if (!libres.length) { pile.pop(); continue; }
    const [a, b] = libres[Math.floor(h.r() * libres.length)];
    ouvrir(c, { i: a, j: b });
    vu[cle(a, b)] = 1;
    pile.push({ i: a, j: b });
  }

  // 2. Vrai chemin de l'entrée à la sortie
  const chemin = cheminEntre({ N, murE, murS }, entree, sortie, () => true);

  // 3. Grilles : des passages du chemin répartis régulièrement (ni tout au début, ni tout à la fin)
  const L = chemin.length - 1, grilles = [];
  for (let k = 0; k < nbGrilles; k++) {
    const idx = Math.min(L - 2, Math.max(1, Math.round((k + 1) * L / (nbGrilles + 1))));
    if (grilles.some(g => g.idx === idx)) continue;
    grilles.push({ idx, a: chemin[idx], b: chemin[idx + 1], ordre: grilles.length });
  }

  // 4. Zones quand toutes les grilles sont fermées
  const bloque = (a, b) => grilles.some(g => (g.a.i === a.i && g.a.j === a.j && g.b.i === b.i && g.b.j === b.j) || (g.a.i === b.i && g.a.j === b.j && g.b.i === a.i && g.b.j === a.j));
  const zone = new Int16Array(N * N).fill(-1);
  let nz = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    if (zone[cle(i, j)] >= 0) continue;
    const f = [{ i, j }]; zone[cle(i, j)] = nz;
    while (f.length) {
      const c = f.pop();
      for (const [a, b] of voisins(c.i, c.j)) {
        const d = { i: a, j: b };
        if (zone[cle(a, b)] < 0 && estOuvert(c, d) && !bloque(c, d)) { zone[cle(a, b)] = nz; f.push(d); }
      }
    }
    nz++;
  }

  // 5. Boucles : on ouvre une part des murs intérieurs, seulement à l'intérieur d'une même zone
  const murs = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    if (i < N - 1 && murE[j][i]) murs.push([{ i, j }, { i: i + 1, j }]);
    if (j < N - 1 && murS[j][i]) murs.push([{ i, j }, { i, j: j + 1 }]);
  }
  const aOuvrir = Math.round(partBoucles * murs.length);
  let ouverts = 0;
  for (const [a, b] of h.melanger(murs)) {
    if (ouverts >= aOuvrir) break;
    if (zone[cle(a.i, a.j)] !== zone[cle(b.i, b.j)]) continue;
    // pas de nouvelle ouverture dans les cellules d'une grille : elle reste au fond d'un couloir bien lisible
    if (grilles.some(g => [g.a, g.b].some(c => (c.i === a.i && c.j === a.j) || (c.i === b.i && c.j === b.j)))) continue;
    ouvrir(a, b); ouverts++;
  }
  return { N, murE, murS, entree, sortie, chemin, grilles, zones: nz, boucles: ouverts };
}

// Plus court chemin (liste de cellules) ; `passe(a, b)` dit si un passage ouvert peut être emprunté
export function cheminEntre(lab, depart, arrivee, passe) {
  const { N, murE, murS } = lab, cle = (i, j) => j * N + i;
  const parent = new Int32Array(N * N).fill(-1), f = [depart];
  parent[cle(depart.i, depart.j)] = cle(depart.i, depart.j);
  while (f.length) {
    const c = f.shift();
    if (c.i === arrivee.i && c.j === arrivee.j) break;
    for (const [a, b] of [[c.i + 1, c.j], [c.i - 1, c.j], [c.i, c.j + 1], [c.i, c.j - 1]]) {
      if (a < 0 || b < 0 || a >= N || b >= N || parent[cle(a, b)] >= 0) continue;
      const ouvert = c.j === b ? !murE[b][Math.min(a, c.i)] : !murS[Math.min(b, c.j)][a];
      if (!ouvert || !passe(c, { i: a, j: b })) continue;
      parent[cle(a, b)] = cle(c.i, c.j);
      f.push({ i: a, j: b });
    }
  }
  if (parent[cle(arrivee.i, arrivee.j)] < 0) return null;
  const res = [];
  for (let k = cle(arrivee.i, arrivee.j); ; k = parent[k]) { res.push({ i: k % N, j: Math.floor(k / N) }); if (k === parent[k]) break; }
  return res.reverse();
}

// Contrôles : tout est atteignable, les grilles sont sur le chemin, dans l'ordre, et chacune est un passage obligé
export function verifierLabyrinthe(lab, nbGrilles) {
  const { N, grilles, entree, sortie } = lab;
  const meme = (a, b) => a.i === b.i && a.j === b.j;
  const estGrille = (g, a, b) => (meme(g.a, a) && meme(g.b, b)) || (meme(g.a, b) && meme(g.b, a));
  if (grilles.length !== nbGrilles) return { ok: false, raison: `${grilles.length} grilles au lieu de ${nbGrilles}` };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++)
    if (!cheminEntre(lab, entree, { i, j }, () => true)) return { ok: false, raison: `cellule (${i}, ${j}) inatteignable` };
  const ch = cheminEntre(lab, entree, sortie, () => true);
  let dernier = -1;
  for (const g of grilles) {
    const k = ch.findIndex((c, n) => n < ch.length - 1 && estGrille(g, c, ch[n + 1]));
    if (k < 0) return { ok: false, raison: `grille ${g.ordre + 1} hors du plus court chemin` };
    if (k <= dernier) return { ok: false, raison: 'grilles dans le désordre' };
    dernier = k;
    if (cheminEntre(lab, entree, sortie, (a, b) => !estGrille(g, a, b))) return { ok: false, raison: `la grille ${g.ordre + 1} peut être contournée` };
  }
  // en ouvrant les grilles une à une, dans l'ordre, la suivante est toujours atteignable
  for (let k = 0; k < grilles.length; k++) {
    const fermees = grilles.slice(k);
    const cible = grilles[k].a;
    if (!cheminEntre(lab, entree, cible, (a, b) => !fermees.some(g => estGrille(g, a, b)))) return { ok: false, raison: `grille ${k + 1} inatteignable avec les précédentes ouvertes` };
  }
  return { ok: true, longueur: ch.length };
}

/* --------------------------------------------- Le monde de l'épreuve --------------------------------------------- */

function creer(ctx) {
  const { THREE, regles, outils, sons, joueur } = ctx;
  const N = regles.taille, C = regles.cellule, HAUT = 2.9, EP = 0.9;
  // un vrai chemin d'au moins 30 % des cellules (sinon le labyrinthe est vite traversé)
  let lab;
  for (let essai = 0; essai < 25; essai++) {
    lab = genererLabyrinthe(N, ctx.hasard, { grilles: regles.grilles, boucles: regles.boucles });
    if (lab.chemin.length >= 0.3 * N * N) break;
  }
  const demi = N * C / 2;
  const cx = i => (i - (N - 1) / 2) * C, cz = j => (j - (N - 1) / 2) * C;
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xc9dcc4, 22 * ctx.QUALITE.vue + 10, 120 * ctx.QUALITE.vue);
  const ciel = outils.creerCiel(scene, { horizon: 0xd9ead2, zenith: 0x4f95c9, nuages: 8 });
  const lum = outils.lumieres(scene, { portee: 36, hemi: 1.05, intensite: 2.2 });

  // --- Sol ---
  const texSol = outils.textureCanvas(256, 256, (g, l) => {
    g.fillStyle = '#5f9a45'; g.fillRect(0, 0, l, l);
    const hz = outils.creerHasard(21);
    for (let k = 0; k < 2600; k++) { g.fillStyle = ['#6aa84d', '#558e3d', '#74b057', '#4f8538'][k % 4]; g.fillRect(hz.r() * l, hz.r() * l, 2, 3 + hz.r() * 4); }
  }, { repete: [40, 40] });
  const sol = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshLambertMaterial({ map: texSol }));
  sol.rotation.x = -Math.PI / 2; sol.receiveShadow = true;
  scene.add(sol);
  // allées de terre battue dans les cellules du labyrinthe (une seule texture posée sur le sol)
  const texAllees = outils.textureCanvas(N * 16, N * 16, (g, l) => {
    g.clearRect(0, 0, l, l);
    g.fillStyle = 'rgba(176,146,98,0.55)';
    g.fillRect(0, 0, l, l);
    const hz = outils.creerHasard(4);
    for (let k = 0; k < N * N * 6; k++) { g.fillStyle = `rgba(120,96,60,${0.15 + hz.r() * 0.2})`; g.fillRect(hz.r() * l, hz.r() * l, 2, 2); }
  });
  const allees = new THREE.Mesh(new THREE.PlaneGeometry(N * C, N * C), new THREE.MeshLambertMaterial({ map: texAllees, transparent: true, depthWrite: false }));
  allees.rotation.x = -Math.PI / 2; allees.position.y = 0.02; allees.receiveShadow = true;
  scene.add(allees);

  // --- Haies (un seul maillage ; textures de feuillage répétées au mètre près) ---
  const texHaie = outils.textureCanvas(256, 256, (g, l) => {
    g.fillStyle = '#2d6a2e'; g.fillRect(0, 0, l, l);
    const hz = outils.creerHasard(12);
    const tons = ['#3b7d36', '#4b8f40', '#24572a', '#58a046', '#2f7031'];
    for (let k = 0; k < 1700; k++) {
      g.save(); g.translate(hz.r() * l, hz.r() * l); g.rotate(hz.r() * Math.PI);
      g.fillStyle = tons[k % tons.length]; g.beginPath(); g.ellipse(0, 0, 3 + hz.r() * 4, 1.5 + hz.r() * 2, 0, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  });
  texHaie.wrapS = texHaie.wrapT = THREE.RepeatWrapping;
  const boites = [], rects = [];
  const ajouterHaie = (x0, x1, z0, z1) => {
    const w = x1 - x0, d = z1 - z0;
    const g = new THREE.BoxGeometry(w, HAUT, d);
    const uv = g.attributes.uv;
    const dims = [[d, HAUT], [d, HAUT], [w, d], [w, d], [w, HAUT], [w, HAUT]];
    for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) { const k = f * 4 + v; uv.setXY(k, uv.getX(k) * dims[f][0] / 2, uv.getY(k) * dims[f][1] / 2); }
    boites.push({ g, c: 0xffffff, m: new THREE.Matrix4().makeTranslation((x0 + x1) / 2, HAUT / 2, (z0 + z1) / 2) });
    rects.push({ x0, x1, z0, z1 });
  };
  // murs horizontaux (lignes de z), fusionnés quand ils se suivent
  for (let jl = 0; jl <= N; jl++) {
    let debut = -1;
    for (let i = 0; i <= N; i++) {
      let present = false;
      if (i < N) {
        if (jl === 0) present = !(i === lab.sortie.i);
        else if (jl === N) present = !(i === lab.entree.i);
        else present = lab.murS[jl - 1][i];
      }
      if (present && debut < 0) debut = i;
      if (!present && debut >= 0) {
        const z = -demi + jl * C;
        ajouterHaie(-demi + debut * C - EP / 2, -demi + i * C + EP / 2, z - EP / 2, z + EP / 2);
        debut = -1;
      }
    }
  }
  for (let il = 0; il <= N; il++) {
    let debut = -1;
    for (let j = 0; j <= N; j++) {
      const present = j < N && (il === 0 || il === N || lab.murE[j][il - 1]);
      if (present && debut < 0) debut = j;
      if (!present && debut >= 0) {
        const x = -demi + il * C;
        ajouterHaie(x - EP / 2, x + EP / 2, -demi + debut * C - EP / 2, -demi + j * C + EP / 2);
        debut = -1;
      }
    }
  }
  const geoHaies = outils.fusionner(boites);
  // les pieds des haies plus sombres : un peu de relief à peu de frais
  { const p = geoHaies.attributes.position, c = geoHaies.attributes.color; for (let k = 0; k < p.count; k++) { const y = p.getY(k); const v = y < 0.1 ? 0.55 : y > HAUT - 0.1 ? 1.12 : 1; c.setXYZ(k, v, v, v); } }
  for (const b of boites) b.g.dispose();
  const haies = new THREE.Mesh(geoHaies, new THREE.MeshLambertMaterial({ map: texHaie, vertexColors: true }));
  haies.castShadow = true; haies.receiveShadow = true;
  scene.add(haies);

  // --- Décor fixe : piliers des grilles, arches d'entrée et de sortie, piédestal ---
  const lot = new outils.Lot();
  const pierre = 0xb8ad97, pierreF = 0x8c836f, or = 0xe0b04a;
  const centreGrille = g => {
    const horizontal = g.a.i === g.b.i;        // passage nord-sud → la grille suit une ligne de z
    return horizontal
      ? { x: cx(g.a.i), z: (cz(g.a.j) + cz(g.b.j)) / 2, horizontal }
      : { x: (cx(g.a.i) + cx(g.b.i)) / 2, z: cz(g.a.j), horizontal };
  };
  const grilles = lab.grilles.map(g => ({ ...g, ...centreGrille(g), ouverte: false, anim: 0, attente: null, arme: true, enCours: false }));
  // géométrie d'une grille (le long de x), partagée par les six
  const lotG = new outils.Lot(), largeur = C - EP;
  for (let k = 0; k < 13; k++) {
    const x = -largeur / 2 + 0.12 + k * (largeur - 0.24) / 12;
    lotG.cylindre(0.04, 0.04, 2.5, 0x2d2a26, x, 1.3, 0, 6);
    lotG.ajouter(new THREE.ConeGeometry(0.07, 0.2, 6), or, outils.M4(x, 2.62, 0));
  }
  for (const y of [0.35, 1.3, 2.25]) lotG.boite(largeur - 0.1, 0.08, 0.08, 0x2d2a26, 0, y, 0);
  lotG.boite(0.5, 0.5, 0.06, or, 0, 1.3, 0.05);
  const geoGrille = lotG.maillage().geometry;
  const matGrille = outils.MAT.couleurs();
  const lueurs = [];
  const texLueur = outils.textureCanvas(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,230,150,1)'); gr.addColorStop(1, 'rgba(255,200,80,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
  for (const g of grilles) {
    const m = new THREE.Mesh(geoGrille, matGrille);
    m.position.set(g.x, 0, g.z); m.rotation.y = g.horizontal ? 0 : Math.PI / 2;
    m.castShadow = true;
    scene.add(m); g.maillage = m;
    for (const s of [-1, 1]) {
      const px = g.x + (g.horizontal ? s * C / 2 : 0), pz = g.z + (g.horizontal ? 0 : s * C / 2);
      lot.boite(1.15, HAUT + 0.5, 1.15, pierre, px, (HAUT + 0.5) / 2, pz);
      lot.boite(1.3, 0.25, 1.3, pierreF, px, HAUT + 0.6, pz);
      lot.boite(0.34, 0.4, 0.34, 0xfff0b0, px, HAUT + 0.92, pz);
      const l = new THREE.Sprite(new THREE.SpriteMaterial({ map: texLueur, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 }));
      l.position.set(px, HAUT + 0.95, pz); l.scale.set(1.6, 1.6, 1);
      scene.add(l); lueurs.push(l);
    }
    // l'écriteau numéroté au-dessus de la grille
    const tex = outils.texturePanneau([{ texte: `Grille ${g.ordre + 1}`, taille: 46 }], { l: 256, h: 96, y0: 50 });
    const e = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.52), new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
    e.position.set(g.x, HAUT + 0.35, g.z); e.rotation.y = g.horizontal ? 0 : Math.PI / 2;
    scene.add(e);
    g.rect = g.horizontal ? { x0: g.x - C / 2, x1: g.x + C / 2, z0: g.z - 0.15, z1: g.z + 0.15 } : { x0: g.x - 0.15, x1: g.x + 0.15, z0: g.z - C / 2, z1: g.z + C / 2 };
  }
  // entrée (sud) et sortie (nord) : arches de pierre et écriteaux
  const xE = cx(lab.entree.i), xS = cx(lab.sortie.i);
  for (const [x, z, texte] of [[xE, demi, 'Entrée'], [xS, -demi, 'Sortie']]) {
    for (const s of [-1, 1]) lot.boite(1.0, 4.0, 1.2, pierre, x + s * C / 2, 2.0, z);
    lot.boite(C + 1.4, 0.7, 1.3, pierre, x, 4.3, z);
    const tex = outils.texturePanneau([{ texte, taille: 52 }], { l: 256, h: 96, y0: 50 });
    const e = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.8), new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
    e.position.set(x, 4.3, z + (z > 0 ? 0.7 : -0.7));
    scene.add(e);
  }
  // le piédestal du chiffre, dans une clairière au nord de la sortie
  const piedestal = { x: xS, z: -demi - 6 };
  lot.cylindre(1.6, 1.8, 0.4, pierreF, piedestal.x, 0.2, piedestal.z, 12);
  lot.cylindre(0.55, 0.7, 1.1, pierre, piedestal.x, 0.95, piedestal.z, 10);
  lot.cylindre(0.75, 0.6, 0.18, pierreF, piedestal.x, 1.58, piedestal.z, 10);
  scene.add(lot.maillage());
  const texSymbole = outils.textureCanvas(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(255,240,180,.95)'); gr.addColorStop(1, 'rgba(255,200,80,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#7a4d00'; g.font = 'italic 700 92px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('∫', 64, 66);
  });
  const symbole = new THREE.Sprite(new THREE.SpriteMaterial({ map: texSymbole, transparent: true, depthWrite: false }));
  symbole.position.set(piedestal.x, 2.4, piedestal.z); symbole.scale.set(1.3, 1.3, 1);
  scene.add(symbole);

  // --- Forêt autour, fleurs, pollen ---
  const hz = outils.creerHasard(Math.floor(ctx.hasard.r() * 1e6));
  const sapins = [], feuillus = [], fleurs = [];
  for (let k = 0; k < 900 && sapins.length + feuillus.length < 260; k++) {
    const a = hz.r() * Math.PI * 2, r = demi + 7 + hz.r() * 50;
    const x = Math.cos(a) * r * 1.05, z = Math.sin(a) * r;
    if (Math.abs(x - xE) < 6 && z > demi) continue;          // l'allée de l'entrée reste dégagée
    if (Math.hypot(x - piedestal.x, z - piedestal.z) < 9) continue;
    if (Math.abs(x) < demi + 3 && Math.abs(z) < demi + 3) continue;
    (hz.r() < 0.7 ? sapins : feuillus).push({ x, y: -0.1, z, ry: hz.r() * 6, s: 0.9 + hz.r() * 0.7, t: hz.r() });
  }
  for (let k = 0; k < 260; k++) {
    const i = Math.floor(hz.r() * N), j = Math.floor(hz.r() * N);
    const x = cx(i) + (hz.r() - 0.5) * (C - EP - 0.6), z = cz(j) + (hz.r() < 0.5 ? -1 : 1) * (C / 2 - EP / 2 - 0.2);
    fleurs.push({ x, z, s: 0.7 + hz.r() * 0.6, ry: hz.r() * 6, t: hz.r() });
  }
  scene.add(outils.instancier(outils.geoSapin(), sapins, outils.MAT.couleurs(), { teinte: [0.3, 0.05] }));
  scene.add(outils.instancier(outils.geoFeuillu(), feuillus, outils.MAT.couleurs(), { teinte: [0.25, 0.08] }));
  {
    const l = new outils.Lot();
    l.cylindre(0.015, 0.015, 0.35, 0x4c8a3c, 0, 0.17, 0, 4);
    l.ajouter(new THREE.IcosahedronGeometry(0.07, 0), 0xffffff, outils.M4(0, 0.37, 0));
    const im = new THREE.InstancedMesh(outils.fusionner(l.items), outils.MAT.couleurs(), fleurs.length);
    const couleurs = [0xf4d35e, 0xee6c8f, 0xf7f4ea, 0xa78bfa, 0xff8c42], c = new THREE.Color();
    fleurs.forEach((f, k) => { im.setMatrixAt(k, outils.M4(f.x, 0, f.z, f.ry, f.s)); im.setColorAt(k, c.set(couleurs[k % couleurs.length])); });
    scene.add(im);
  }
  const nbPollen = 220, posPollen = new Float32Array(nbPollen * 3);
  for (let k = 0; k < nbPollen; k++) { posPollen[k * 3] = (hz.r() - 0.5) * N * C; posPollen[k * 3 + 1] = 0.5 + hz.r() * 3.5; posPollen[k * 3 + 2] = (hz.r() - 0.5) * N * C; }
  const geoPollen = new THREE.BufferGeometry(); geoPollen.setAttribute('position', new THREE.BufferAttribute(posPollen, 3));
  const pollen = new THREE.Points(geoPollen, new THREE.PointsMaterial({ color: 0xfff3b0, size: 0.07, transparent: true, opacity: 0.8, depthWrite: false }));
  scene.add(pollen);

  // --- Collisions : rectangles des haies et des grilles fermées, rangés par cases de 4 m ---
  const cases = new Map();
  const ranger = r => { for (let i = Math.floor(r.x0 / 4); i <= Math.floor(r.x1 / 4); i++) for (let j = Math.floor(r.z0 / 4); j <= Math.floor(r.z1 / 4); j++) { const k = i * 1000 + j; if (!cases.has(k)) cases.set(k, []); cases.get(k).push(r); } };
  for (const r of rects) ranger(r);
  for (const g of grilles) { g.rect.grille = g; ranger(g.rect); }
  for (const g of grilles) for (const s of [-1, 1]) {     // piliers
    const px = g.x + (g.horizontal ? s * C / 2 : 0), pz = g.z + (g.horizontal ? 0 : s * C / 2);
    ranger({ x0: px - 0.58, x1: px + 0.58, z0: pz - 0.58, z1: pz + 0.58 });
  }
  function collision(pos, avant, rayon) {
    for (let passe = 0; passe < 2; passe++) {
      const vus = new Set();
      for (let i = Math.floor((pos.x - 1) / 4); i <= Math.floor((pos.x + 1) / 4); i++) for (let j = Math.floor((pos.z - 1) / 4); j <= Math.floor((pos.z + 1) / 4); j++) {
        for (const r of cases.get(i * 1000 + j) || []) {
          if (vus.has(r) || (r.grille && r.grille.ouverte)) continue;
          vus.add(r);
          const qx = Math.min(r.x1, Math.max(r.x0, pos.x)), qz = Math.min(r.z1, Math.max(r.z0, pos.z));
          const dx = pos.x - qx, dz = pos.z - qz, d = Math.hypot(dx, dz);
          if (d >= rayon) continue;
          if (d > 1e-6) { pos.x = qx + dx / d * rayon; pos.z = qz + dz / d * rayon; }
          else { // centre dans le rectangle : on ressort par le côté le plus proche
            const sorties = [[r.x0 - rayon - pos.x, 0], [r.x1 + rayon - pos.x, 0], [0, r.z0 - rayon - pos.z], [0, r.z1 + rayon - pos.z]];
            sorties.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
            pos.x += sorties[0][0]; pos.z += sorties[0][1];
          }
        }
      }
    }
    // on ne s'éloigne pas trop : l'entrée au sud, la clairière au nord
    pos.x = Math.max(-demi - 2, Math.min(demi + 2, pos.x));
    pos.z = Math.max(-demi - 11, Math.min(demi + 6, pos.z));
    if (pos.z < -demi - 0.5 && Math.abs(pos.x - xS) > 8) pos.x = xS + Math.sign(pos.x - xS) * 8;
    if (pos.z > demi + 0.5 && Math.abs(pos.x - xE) > 3) pos.x = xE + Math.sign(pos.x - xE) * 3;
    void avant;
  }

  // --- Déroulement ---
  let actif = false, fini = false, temps = 0, penalites = 0, ouvertes = 0, tAnim = 0;
  const chronoTexte = () => `${ctx.formatTemps(temps + penalites)}<small>Grilles ouvertes : ${ouvertes} / ${grilles.length}${penalites ? ` · pénalités +${penalites} s` : ''}</small>`;

  async function poserQuestion(g) {
    if (g.enCours || g.ouverte || fini) return;
    g.enCours = true;
    const r = await ctx.question({
      notion: ctx.def.notion, niveau: regles.niveaux[g.ordre] ?? 3, q: g.attente,
      info: `Grille ${g.ordre + 1} sur ${grilles.length}`, texteErreur: `+${regles.penalite} s au chronomètre.`,
      onMauvaise: () => { penalites += regles.penalite; ctx.flashPenalite(`+${regles.penalite} s`); },
    });
    g.enCours = false;
    if (r.juste) {
      g.ouverte = true; g.attente = null; g.anim = 0; ouvertes++;
      sons.grille();
      ctx.message(ouvertes < grilles.length ? `La grille ${g.ordre + 1} s'ouvre !` : 'La dernière grille s’ouvre : trouve la sortie !', 2200);
    } else if (r.annule) {
      g.attente = r.q || g.attente;
      g.arme = false;
    }
  }
  const grilleProche = (d = 1.5) => grilles.find(g => !g.ouverte && Math.hypot(joueur.pos.x - g.x, joueur.pos.z - g.z) < d);

  const monde = {
    id: 'foret', scene, ambiance: 'foret', sol: 'herbe',
    hauteur: () => 0, collision,
    depart: { x: xE, z: demi + 3.5, yaw: 0 },
    consigne: `<p>Trouve la sortie du labyrinthe de haies. <b>${grilles.length} grilles</b> bloquent le vrai chemin : chacune s'ouvre avec une bonne réponse sur les <b>primitives</b>.</p>
      <p>Chaque mauvaise réponse ajoute <b>${regles.penalite} secondes</b> à ton chronomètre, puis une nouvelle question s'affiche. Tu peux reculer et revenir à une grille : sa question t'attendra.</p>
      <p>Une grille trouvée veut dire que tu es sur le bon chemin. Le chiffre t'attend au-delà de la sortie.</p>`,
    texteDepart: 'Entrer dans le labyrinthe',
    demarrer() { actif = true; ctx.chrono(chronoTexte()); },
    maj(dt) {
      tAnim += dt;
      ciel.maj(dt, ctx.camera); lum.suivre(joueur.pos);
      symbole.position.y = 2.4 + Math.sin(tAnim * 2) * 0.15; symbole.material.rotation = Math.sin(tAnim) * 0.1;
      for (const g of grilles) if (g.ouverte && g.anim < 1) { g.anim = Math.min(1, g.anim + dt / 1.1); g.maillage.position.y = 2.7 * g.anim * g.anim * (3 - 2 * g.anim); }
      const p = geoPollen.attributes.position;
      for (let k = 0; k < nbPollen; k++) { p.array[k * 3 + 1] += Math.sin(tAnim + k) * dt * 0.08; p.array[k * 3] += Math.cos(tAnim * 0.5 + k * 1.7) * dt * 0.1; }
      p.needsUpdate = true;
      if (!actif || fini) return;
      temps += dt;            // le chronomètre tourne aussi pendant les questions
      ctx.chrono(chronoTexte());
      if (!ctx.peutBouger()) return;
      // grille : la question s'ouvre quand on arrive dessus ; après « Reculer », il faut s'éloigner un peu
      for (const g of grilles) if (!g.arme && Math.hypot(joueur.pos.x - g.x, joueur.pos.z - g.z) > 2.6) g.arme = true;
      const g = grilleProche(1.25);
      if (g && g.arme) { poserQuestion(g); return; }
      const proche = grilleProche(2.4);
      ctx.invite(proche ? `Répondre pour ouvrir la grille ${proche.ordre + 1}` : null);
      if (Math.hypot(joueur.pos.x - piedestal.x, joueur.pos.z - piedestal.z) < 1.9) {
        fini = true; ctx.invite(null);
        ctx.reussir({ temps: temps + penalites, penalites });
      }
    },
    agir() { const g = grilleProche(2.4); if (g) poserQuestion(g); },
    // pour les outils d'essai : le chemin le plus court jusqu'au piédestal, grilles comprises
    cheminAuto() {
      const cellule = { i: Math.max(0, Math.min(N - 1, Math.round(joueur.pos.x / C + (N - 1) / 2))), j: Math.max(0, Math.min(N - 1, Math.round(joueur.pos.z / C + (N - 1) / 2))) };
      const pts = [];
      if (joueur.pos.z > demi) pts.push({ x: xE, z: demi - C / 2 });
      const ch = cheminEntre(lab, cellule, lab.sortie, () => true) || [];
      for (const c of ch) pts.push({ x: cx(c.i), z: cz(c.j) });
      pts.push({ x: xS, z: -demi - 1.5 }, { x: piedestal.x, z: piedestal.z + 1.2 });
      return pts;
    },
    carte(g, l, h) {
      const k = l / (N * C + 16), ox = l / 2, oz = h / 2 + 3 * k;
      const X = x => ox + x * k, Z = z => oz + z * k;
      g.fillStyle = '#20391f'; g.fillRect(0, 0, l, h);
      g.fillStyle = '#c9b48a'; g.fillRect(X(-demi), Z(-demi), N * C * k, N * C * k);
      g.strokeStyle = 'rgba(255,214,102,.8)'; g.lineWidth = 3; g.beginPath();
      lab.chemin.forEach((c, n) => (n ? g.lineTo(X(cx(c.i)), Z(cz(c.j))) : g.moveTo(X(cx(c.i)), Z(cz(c.j)))));
      g.stroke();
      g.fillStyle = '#2f6b2f';
      for (const r of rects) g.fillRect(X(r.x0), Z(r.z0), Math.max(1, (r.x1 - r.x0) * k), Math.max(1, (r.z1 - r.z0) * k));
      for (const gr of grilles) {
        g.fillStyle = gr.ouverte ? '#47c27a' : '#ff5a3c';
        g.fillRect(X(gr.rect.x0) - 1, Z(gr.rect.z0) - 1, (gr.rect.x1 - gr.rect.x0) * k + 2, (gr.rect.z1 - gr.rect.z0) * k + 2);
        g.fillStyle = '#fff'; g.font = '700 10px sans-serif'; g.fillText(String(gr.ordre + 1), X(gr.x) + 3, Z(gr.z) - 3);
      }
      g.fillStyle = '#ffd166'; g.beginPath(); g.arc(X(piedestal.x), Z(piedestal.z), 4, 0, Math.PI * 2); g.fill();
      outils.dessinerJoueurCarte(g, X(joueur.pos.x), Z(joueur.pos.z));
    },
    detruire() { actif = false; ctx.chrono(null); ctx.invite(null); },
    // pour les tests
    labyrinthe: lab, grilles,
  };
  return monde;
}

export default { id: 'foret', creer };
