// =====================================================================================================================
// epreuve6-ruines.js — Épreuve 6 : les ruines de la montagne (aire entre deux courbes).
// Un plateau au sommet de la montagne : un vieux temple sur son podium (colonnade, cella, autel), un portique, cinq
// maisons en ruine, un puits, des oliviers et des cyprès. Cinq parchemins sont cachés à des endroits tirés au hasard
// parmi une vingtaine de cachettes ; une colonne de poussière dorée trahit chacun d'eux. En s'approchant d'un parchemin,
// une question s'affiche : bonne réponse, on le garde ; mauvaise réponse, il garde son secret et pose une nouvelle
// question. Les cinq parchemins réunis, on les porte à l'autel du temple.
//
// Ce module n'importe rien : Three.js et les outils du jeu arrivent par `ctx` (voir creerContexte dans commun.js).
// planRuines, collisionRuines, grilleRuines et cheminRuines sont des fonctions pures, testées dans Node.
// =====================================================================================================================

/* --------------------------------------------- Plan des ruines (logique pure) ------------------------------------ */

export const RUINES = {
  rayon: 41.5,                                      // le joueur reste à moins de 41,5 m du centre du plateau
  podium: { x0: -8, x1: 8, z0: -32, z1: -20, h: 1.0 },
  rampe: { x0: -4, x1: 4, z: -17.2 },               // marches du temple : de z = −20 (en haut) à −17,2 (au sol)
  cella: { x0: -4, x1: 4, z0: -29.5, z1: -23, porte: 1.3 },
  autel: { x: 0, z: -27.2 },
  devantAutel: { x: 0, z: -25.3 },
  depart: { x: 0, z: 36, yaw: 0 },
  ecartMin: 12,                                     // distance minimale entre deux parchemins
  epMur: 0.3,                                       // demi-épaisseur des murs
};
// Maisons en ruine : centre, dimensions, rotation (rad), côté de la porte (n, s, e, o) dans le repère de la maison
export const MAISONS = [
  { x: -20, z: -6, lx: 6.4, lz: 5.2, a: 0.25, porte: 'e' },
  { x: 21, z: -10, lx: 5.6, lz: 5.6, a: -0.35, porte: 's' },
  { x: -24, z: 15, lx: 5.2, lz: 6.4, a: 0.5, porte: 'e' },
  { x: 24, z: 15, lx: 6.4, lz: 5.2, a: -0.15, porte: 'o' },
  { x: 13, z: 27, lx: 5.2, lz: 4.8, a: 0.3, porte: 'n' },
];
export const ARBRES = [
  { x: -14, z: 27, sorte: 'olivier' }, { x: 18, z: 2, sorte: 'olivier' }, { x: 29, z: -20, sorte: 'cypres' },
  { x: -14, z: -22, sorte: 'cypres' }, { x: 33, z: 4, sorte: 'olivier' }, { x: -31, z: 24, sorte: 'olivier' },
  { x: 5, z: -38, sorte: 'cypres' }, { x: -7, z: 12, sorte: 'olivier' }, { x: 32, z: -10, sorte: 'cypres' },
  { x: -20, z: -28, sorte: 'olivier' }, { x: 14, z: -34, sorte: 'cypres' }, { x: -36, z: 6, sorte: 'cypres' },
];
const PUITS = { x: 6, z: 6, r: 1.0 };
const PANNEAU = { x: -2.3, z: 32.4, ry: 0.5, demi: 0.95 };   // panneau d'arrivée (ses deux poteaux arrêtent le joueur)
export const STOA = { x0: -33, x1: -27.5, z0: -23, z1: 7 };     // portique : sol aplani

// Repère d'une maison : (u, v) local → monde (rotation d'angle a autour de y, comme rotation.y de Three.js)
const versMonde = (m, u, v) => ({ x: m.x + u * Math.cos(m.a) + v * Math.sin(m.a), z: m.z - u * Math.sin(m.a) + v * Math.cos(m.a) });
const LARGEUR_PORTE = 2.0;

// Les murs d'une maison, en segments (porte ouverte au milieu du côté voulu), et ses deux coins du fond (cachettes)
function mursMaison(m) {
  const hx = m.lx / 2, hz = m.lz / 2, d = LARGEUR_PORTE / 2;
  const cotes = {
    n: [[-hx, -hz], [hx, -hz]], s: [[-hx, hz], [hx, hz]], o: [[-hx, -hz], [-hx, hz]], e: [[hx, -hz], [hx, hz]],
  };
  const segs = [];
  for (const [nom, [a, b]] of Object.entries(cotes)) {
    if (nom !== m.porte) { segs.push([a, b]); continue; }
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, lx = b[0] - a[0], lz = b[1] - a[1], l = Math.hypot(lx, lz);
    segs.push([a, [mx - lx / l * d, mz - lz / l * d]], [[mx + lx / l * d, mz + lz / l * d], b]);
  }
  const n = { n: [0, -1], s: [0, 1], o: [-1, 0], e: [1, 0] }[m.porte], ret = 1.05;
  const fond = n[0] ? [[-n[0] * (hx - ret), hz - ret], [-n[0] * (hx - ret), -hz + ret]] : [[hx - ret, -n[1] * (hz - ret)], [-hx + ret, -n[1] * (hz - ret)]];
  return {
    murs: segs.map(([a, b]) => { const p = versMonde(m, a[0], a[1]), q = versMonde(m, b[0], b[1]); return { ax: p.x, az: p.z, bx: q.x, bz: q.z, e: RUINES.epMur }; }),
    coins: fond.map(([u, v]) => versMonde(m, u, v)),
  };
}

// Plan complet : obstacles (murs en segments épais, cercles), colonnes, cachettes et les parchemins de la partie
export function planRuines(hz, nParchemins = 5) {
  const murs = [], cercles = [], colonnes = [];
  const seg = (ax, az, bx, bz, e = RUINES.epMur, sorte = 'mur') => { const s = { ax, az, bx, bz, e, sorte }; murs.push(s); return s; };
  // temple : bords du podium (on n'y monte que par les marches), colonnade, cella, autel
  const P = RUINES.podium, R = RUINES.rampe, C = RUINES.cella;
  seg(P.x0, P.z0, P.x1, P.z0, 0.05, 'bord'); seg(P.x0, P.z0, P.x0, P.z1, 0.05, 'bord'); seg(P.x1, P.z0, P.x1, P.z1, 0.05, 'bord');
  seg(P.x0, P.z1, R.x0, P.z1, 0.05, 'bord'); seg(R.x1, P.z1, P.x1, P.z1, 0.05, 'bord');
  seg(R.x0, P.z1, R.x0, R.z, 0.05, 'bord'); seg(R.x1, P.z1, R.x1, R.z, 0.05, 'bord');
  const zCol = [-31.2, -28.6, -26, -23.4, -20.8];
  for (const z of zCol) for (const x of [-7.2, 7.2]) colonnes.push({ x, z, lieu: x > 0 ? 'est' : 'ouest' });
  for (const x of [-4.6, -2, 0, 2, 4.6]) colonnes.push({ x, z: -31.2, lieu: 'fond' });
  for (const x of [-4.6, -2, 2, 4.6]) colonnes.push({ x, z: -20.8, lieu: 'facade' });
  seg(C.x0, C.z0, C.x1, C.z0); seg(C.x0, C.z0, C.x0, C.z1); seg(C.x1, C.z0, C.x1, C.z1);
  seg(C.x0, C.z1, -C.porte, C.z1); seg(C.porte, C.z1, C.x1, C.z1);
  seg(RUINES.autel.x - 0.6, RUINES.autel.z, RUINES.autel.x + 0.6, RUINES.autel.z, 0.55, 'autel');
  // portique (stoa) à l'ouest : sept colonnes devant un long mur
  for (let i = 0; i < 7; i++) colonnes.push({ x: -29, z: -20 + 4 * i, lieu: 'stoa' });
  seg(-32.5, -22, -32.5, 6); seg(-32.5, -22, -30.2, -22); seg(-32.5, 6, -30.2, 6);
  // maisons
  const coinsMaisons = [];
  for (const m of MAISONS) { const r = mursMaison(m); murs.push(...r.murs.map(s => ({ ...s, sorte: 'maison' }))); coinsMaisons.push(...r.coins); }
  // colonnes tombées, tambours, puits, arbres
  seg(9.9, -24, 14.1, -24, 0.45, 'tombee'); seg(-12, -14, -9.2, -11.2, 0.42, 'tombee');
  cercles.push({ x: -5, z: -14, r: 0.5, sorte: 'tambour' }, { x: 14, z: -30, r: 0.5, sorte: 'tambour' }, { x: 27, z: -27, r: 0.5, sorte: 'tambour' });
  cercles.push({ x: PUITS.x, z: PUITS.z, r: PUITS.r, sorte: 'puits' });
  for (const a of ARBRES) cercles.push({ x: a.x, z: a.z, r: 0.45, sorte: a.sorte });
  for (const c of colonnes) cercles.push({ x: c.x, z: c.z, r: 0.48, sorte: 'colonne' });
  for (const s of [-1, 1]) cercles.push({ x: PANNEAU.x + s * PANNEAU.demi * Math.cos(PANNEAU.ry), z: PANNEAU.z - s * PANNEAU.demi * Math.sin(PANNEAU.ry), r: 0.12, sorte: 'poteau' });
  // cachettes possibles
  const candidats = [
    ...coinsMaisons,
    { x: -31, z: -14 }, { x: -31, z: -2 },                 // derrière le portique
    { x: -4, z: -34.5 }, { x: 5, z: -34.5 },               // derrière le temple
    { x: 5.5, z: -26.5 }, { x: -5.6, z: -30.4 },           // sous la colonnade, sur le podium
    { x: 8.2, z: 7.6 },                                    // près du puits
    { x: -8.6, z: 10.8 }, { x: 31.6, z: 5.4 },             // sous des oliviers
    { x: 11, z: -22.6 },                                   // contre une colonne tombée
  ];
  // tirage : cachettes assez éloignées les unes des autres
  let choix = [];
  for (let essai = 0; essai < 60 && choix.length < nParchemins; essai++) {
    choix = [];
    for (const c of hz.melanger(candidats)) if (choix.every(d => Math.hypot(c.x - d.x, c.z - d.z) >= RUINES.ecartMin)) { choix.push(c); if (choix.length === nParchemins) break; }
  }
  if (choix.length < nParchemins) for (const c of hz.melanger(candidats)) { if (choix.length >= nParchemins) break; if (!choix.includes(c)) choix.push(c); }
  return { murs, cercles, colonnes, candidats, parchemins: choix.map(c => ({ x: c.x, z: c.z })) };
}

function surSegment(s, x, z) {
  const vx = s.bx - s.ax, vz = s.bz - s.az, l2 = vx * vx + vz * vz;
  const t = l2 ? Math.max(0, Math.min(1, ((x - s.ax) * vx + (z - s.az) * vz) / l2)) : 0;
  return { x: s.ax + vx * t, z: s.az + vz * t };
}
// Distance du point (x, z) au plus proche obstacle (bord du plateau compris, sauf si bord = false)
export function distanceObstacles(plan, x, z, bord = true) {
  let d = bord ? RUINES.rayon - Math.hypot(x, z) : 50;
  for (const c of plan.cercles) { const dx = x - c.x, dz = z - c.z; if (Math.abs(dx) < d + c.r && Math.abs(dz) < d + c.r) d = Math.min(d, Math.hypot(dx, dz) - c.r); }
  for (const s of plan.murs) { const q = surSegment(s, x, z); d = Math.min(d, Math.hypot(x - q.x, z - q.z) - s.e); }
  return d;
}
// Repousse le joueur (cercle de rayon r) hors des obstacles et le garde sur le plateau
export function collisionRuines(plan, p, r, avant = p) {
  for (let iter = 0; iter < 2; iter++) {
    for (const c of plan.cercles) {
      const dx = p.x - c.x, dz = p.z - c.z, m = c.r + r;
      if (Math.abs(dx) >= m || Math.abs(dz) >= m) continue;
      const d = Math.hypot(dx, dz);
      if (d < m && d > 1e-9) { p.x = c.x + dx / d * m; p.z = c.z + dz / d * m; }
    }
    for (const s of plan.murs) {
      const q = surSegment(s, p.x, p.z), dx = p.x - q.x, dz = p.z - q.z, m = s.e + r, d = Math.hypot(dx, dz);
      if (d >= m) continue;
      if (d > 1e-9) { p.x = q.x + dx / d * m; p.z = q.z + dz / d * m; continue; }
      // exactement sur l'axe du mur : on repart du côté d'où l'on venait
      let nx = -(s.bz - s.az), nz = s.bx - s.ax; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
      if ((avant.x - q.x) * nx + (avant.z - q.z) * nz < 0) { nx = -nx; nz = -nz; }
      p.x = q.x + nx * m; p.z = q.z + nz * m;
    }
  }
  const d = Math.hypot(p.x, p.z);
  if (d > RUINES.rayon) { p.x *= RUINES.rayon / d; p.z *= RUINES.rayon / d; }
}

// Grille de passage pour le pilote automatique et les tests : cellule libre si le joueur y tient avec une marge
export function grilleRuines(plan, pas = 0.25, degagement = 0.42) {
  const x0 = -RUINES.rayon, N = Math.floor(2 * RUINES.rayon / pas) + 1, libre = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) libre[j * N + i] = distanceObstacles(plan, x0 + i * pas, x0 + j * pas) >= degagement ? 1 : 0;
  return { x0, N, pas, libre };
}
// Chemin (A*, 8 voisins, sans couper les coins), lissé par lignes de vue ; null si la cible est inaccessible
export function cheminRuines(G, a, b) {
  const { x0, N, pas, libre } = G;
  const proche = (x, z) => {
    const i0 = Math.round((x - x0) / pas), j0 = Math.round((z - x0) / pas);
    for (let r = 0; r < 16; r++) {
      let best = -1, bd = Infinity;
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const i = i0 + di, j = j0 + dj;
        if (i < 0 || j < 0 || i >= N || j >= N || !libre[j * N + i]) continue;
        const d = di * di + dj * dj; if (d < bd) { bd = d; best = j * N + i; }
      }
      if (best >= 0) return best;
    }
    return -1;
  };
  const s = proche(a.x, a.z), t = proche(b.x, b.z);
  if (s < 0 || t < 0) return null;
  const g = new Float32Array(N * N).fill(Infinity), de = new Int32Array(N * N).fill(-1), ferme = new Uint8Array(N * N);
  const ti = t % N, tj = (t / N) | 0;
  const h = id => { const dx = Math.abs(id % N - ti), dz = Math.abs(((id / N) | 0) - tj); return Math.max(dx, dz) + 0.41421356 * Math.min(dx, dz); };
  // tas binaire (ids, priorités)
  const tasId = [], tasF = [];
  const pousser = (id, f) => {
    let k = tasId.length; tasId.push(id); tasF.push(f);
    while (k > 0) { const p = (k - 1) >> 1; if (tasF[p] <= f) break; tasId[k] = tasId[p]; tasF[k] = tasF[p]; k = p; }
    tasId[k] = id; tasF[k] = f;
  };
  const extraire = () => {
    const id = tasId[0], dernierId = tasId.pop(), dernierF = tasF.pop();
    if (tasId.length) {
      let k = 0;
      for (;;) { let c = 2 * k + 1; if (c >= tasId.length) break; if (c + 1 < tasId.length && tasF[c + 1] < tasF[c]) c++; if (tasF[c] >= dernierF) break; tasId[k] = tasId[c]; tasF[k] = tasF[c]; k = c; }
      tasId[k] = dernierId; tasF[k] = dernierF;
    }
    return id;
  };
  g[s] = 0; pousser(s, h(s));
  const V = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  let trouve = false;
  while (tasId.length) {
    const u = extraire();
    if (ferme[u]) continue;
    ferme[u] = 1;
    if (u === t) { trouve = true; break; }
    const ui = u % N, uj = (u / N) | 0;
    for (const [di, dj, c] of V) {
      const i = ui + di, j = uj + dj;
      if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const v = j * N + i;
      if (!libre[v] || ferme[v]) continue;
      if (di && dj && (!libre[uj * N + i] || !libre[j * N + ui])) continue;
      const gv = g[u] + c;
      if (gv < g[v]) { g[v] = gv; de[v] = u; pousser(v, gv + h(v)); }
    }
  }
  if (!trouve) return null;
  const cellules = [];
  for (let v = t; v >= 0; v = de[v]) cellules.push(v);
  cellules.reverse();
  const pt = id => ({ x: x0 + (id % N) * pas, z: x0 + ((id / N) | 0) * pas });
  const vue = (p, q) => {
    const l = Math.hypot(q.x - p.x, q.z - p.z), n = Math.max(1, Math.ceil(l / (pas * 0.4)));
    for (let k = 0; k <= n; k++) {
      const i = Math.round((p.x + (q.x - p.x) * k / n - x0) / pas), j = Math.round((p.z + (q.z - p.z) * k / n - x0) / pas);
      if (i < 0 || j < 0 || i >= N || j >= N || !libre[j * N + i]) return false;
    }
    return true;
  };
  const pts = [], longueur = g[t] * pas;
  let ancre = pt(cellules[0]), k = 0;
  while (k < cellules.length - 1) {
    let m = k + 1;
    while (m + 1 < cellules.length && vue(ancre, pt(cellules[m + 1]))) m++;
    ancre = pt(cellules[m]); pts.push(ancre); k = m;
  }
  pts.longueur = longueur;
  return pts;
}

/* --------------------------------------------- Le monde de l'épreuve --------------------------------------------- */

function creer(ctx) {
  const { THREE, regles, outils, sons, joueur } = ctx;
  const { M4, clamp, lerp, lisse } = outils;
  const N = regles.parchemins;
  const hz = outils.creerHasard(Math.floor(ctx.hasard.r() * 1e6));
  const plan = planRuines(hz, N);
  const bruit = outils.creerBruit(3003);
  const vue = ctx.QUALITE.vue;
  const P = RUINES.podium, R = RUINES.rampe, C = RUINES.cella;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xcfe0ea, 140 * vue, 950 * vue);
  const ciel = outils.creerCiel(scene, { horizon: 0xdbe9f0, zenith: 0x4a8fd0, nuages: 14, graineNuages: 77 });
  const mer = outils.creerMer(scene, { niveau: -150, opacite: 0.95 });
  const lum = outils.lumieres(scene, { portee: 40, hemi: 1.05 });

  // --- Relief : plateau doux, aplani autour du temple ; rebord rocheux, puis la pente de la montagne ---
  const distRect = (x, z, x0, x1, z0, z1) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
  const distTemple = (x, z) => distRect(x, z, P.x0, P.x1, P.z0, R.z);
  const terrain = (x, z) => {
    const r = Math.hypot(x, z), b = bruit(x * 0.045 + 3, z * 0.045 + 7) - 0.5;
    let y = 1.4 * b * lisse(2, 10, distTemple(x, z)) * lisse(1.5, 7, distRect(x, z, STOA.x0, STOA.x1, STOA.z0, STOA.z1));
    const encoche = z > 30 ? lisse(3, 7, Math.abs(x)) : 1;                     // le sentier d'arrivée entaille le rebord
    y += lisse(41, 45, r) * (1.2 + 1.5 * bruit(x * 0.2, z * 0.2)) * encoche;   // rebord rocheux
    return lerp(y, -42, lisse(47, 78, r));                                     // la montagne descend
  };
  const hauteur = (x, z) => {
    if (x > P.x0 && x < P.x1 && z > P.z0 && z < P.z1) return P.h;
    if (x > R.x0 && x < R.x1 && z >= P.z1 && z < R.z) return P.h * (R.z - z) / (R.z - P.z1);
    return terrain(x, z);
  };
  {
    const g = new THREE.PlaneGeometry(172, 172, 96, 96);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
    const herbe = new THREE.Color(0x9aa25a), herbe2 = new THREE.Color(0x7f9149), terre = new THREE.Color(0xb59a6c), roche = new THREE.Color(0x8b8378);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z), y = terrain(x, z);
      p.setY(i, y);
      c.copy(herbe).lerp(herbe2, bruit(x * 0.15, z * 0.15));
      c.lerp(terre, 0.75 * lisse(3, 0, distTemple(x, z)) + 0.5 * lisse(2.5, 0, Math.abs(x)) * lisse(-16, -10, z) * lisse(40, 34, z));   // parvis et sentier
      c.lerp(roche, lisse(40, 44, r));
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
    m.receiveShadow = true; scene.add(m);
    const flanc = new THREE.Mesh(new THREE.CylinderGeometry(85, 300, 120, 40, 1, true), new THREE.MeshLambertMaterial({ color: 0x6f6a5e }));
    flanc.position.y = -100; scene.add(flanc);
    const lIle = new outils.Lot();
    for (const [x, z, sx, sy, sz, c2] of [[260, 300, 190, 46, 120, 0x4f7a45], [160, 420, 120, 30, 80, 0x557f48], [380, 200, 110, 26, 70, 0x4a7242], [250, 280, 240, 10, 150, 0xd9c79a]]) {
      const ig = new THREE.IcosahedronGeometry(1, 1); ig.scale(sx, sy, sz); lIle.ajouter(ig, c2, M4(x, -150, z));
    }
    scene.add(lIle.maillage(outils.MAT.couleurs(), false));
  }

  // --- Pierres : temple, portique, maisons, puits, colonnes tombées (un seul maillage) ---
  const lot = new outils.Lot();
  const marbre = 0xe4dccb, marbreF = 0xcfc5b1, pierre = 0xb3a58c, pierreF = 0x968a74;
  // podium et marches
  lot.boite(P.x1 - P.x0, P.h + 0.6, P.z1 - P.z0, marbreF, (P.x0 + P.x1) / 2, (P.h - 0.6) / 2, (P.z0 + P.z1) / 2);
  lot.boite(P.x1 - P.x0 + 0.3, 0.12, P.z1 - P.z0 + 0.3, marbre, (P.x0 + P.x1) / 2, P.h - 0.02, (P.z0 + P.z1) / 2);
  const nMarches = 5, prof = (R.z - P.z1) / nMarches;
  for (let s = 0; s < nMarches; s++) {
    const yTop = P.h * (s + 0.5) / nMarches, z1 = R.z - s * prof;
    lot.boite(R.x1 - R.x0, yTop + 0.6, z1 - P.z1, s % 2 ? marbre : marbreF, 0, (yTop - 0.6) / 2, (z1 + P.z1) / 2);
  }
  // colonnes : intactes à l'est et au portique (architraves), brisées ailleurs
  const colonne = (x, z, base, haut, intacte) => {
    lot.boite(1.0, 0.25, 1.0, marbreF, x, base + 0.12, z);
    lot.cylindre(0.4, 0.45, haut, marbre, x, base + 0.25 + haut / 2, z, 12);
    if (intacte) { lot.boite(0.95, 0.22, 0.95, marbreF, x, base + 0.36 + haut, z); lot.boite(1.1, 0.14, 1.1, marbre, x, base + 0.54 + haut, z); }
    else lot.cylindre(0.4, 0.36, 0.25, marbreF, x, base + 0.25 + haut + 0.1, z, 7, hz.r() * 3, (hz.r() - 0.5) * 0.4, (hz.r() - 0.5) * 0.4);
  };
  const HC = 4.6;
  for (const c of plan.colonnes) {
    const base = c.lieu === 'stoa' ? terrain(c.x, c.z) - 0.1 : P.h;
    const intacte = c.lieu === 'est' || c.lieu === 'stoa' || (c.lieu === 'facade' && c.x > 0) || hz.r() < 0.25;
    colonne(c.x, c.z, base, intacte ? HC : 1.0 + hz.r() * 2.6, intacte);
  }
  lot.boite(1.2, 0.7, 11.6, marbre, 7.2, P.h + HC + 0.95, -26);                       // architrave est
  lot.boite(6.4, 0.7, 1.2, marbre, 4.6, P.h + HC + 0.95, -20.8);                      // architrave de la façade (à droite)
  lot.boite(1.2, 0.7, 25.2, marbre, -29, -0.1 + HC + 0.95, -8);                       // architrave du portique
  // murs : blocs d'environ 1 m, hauteurs inégales (ruines), posés sur le sol
  const murBlocs = (s, hMin, hMax, couleur, base = null) => {
    const dx = s.bx - s.ax, dz = s.bz - s.az, L = Math.hypot(dx, dz), n = Math.max(1, Math.round(L / 1.05)), ry = Math.atan2(-dz, dx);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, x = s.ax + dx * t, z = s.az + dz * t, y0 = base ?? terrain(x, z) - 0.4;
      const hgt = hMin + (hMax - hMin) * (0.35 + 0.65 * Math.abs(Math.sin(k * 1.7 + x))) * (0.6 + 0.4 * hz.r());
      lot.boite(L / n + 0.04, hgt, 2 * s.e + 0.1, k % 2 ? couleur : pierreF, x, y0 + hgt / 2, z, ry);
    }
  };
  for (const s of plan.murs) {
    if (s.sorte === 'maison') murBlocs(s, 0.9, 2.6, pierre);
    else if (s.sorte === 'mur') {
      const surPodium = s.ax >= P.x0 && s.ax <= P.x1 && s.az >= P.z0 && s.az <= P.z1;
      murBlocs(s, surPodium ? 1.6 : 2.2, surPodium ? 3.6 : 3.4, surPodium ? marbre : pierre, surPodium ? P.h - 0.05 : null);
    }
  }
  // autel
  lot.boite(1.8, 1.0, 1.0, marbreF, RUINES.autel.x, P.h + 0.5, RUINES.autel.z);
  lot.boite(2.1, 0.14, 1.25, marbre, RUINES.autel.x, P.h + 1.07, RUINES.autel.z);
  // colonnes tombées et tambours
  for (const s of plan.murs.filter(m => m.sorte === 'tombee')) {
    const dx = s.bx - s.ax, dz = s.bz - s.az, L = Math.hypot(dx, dz), n = 3;
    for (let k = 0; k < n; k++) { const t = (k + 0.5) / n, x = s.ax + dx * t, z = s.az + dz * t; lot.cylindre(0.42, 0.42, L / n - 0.06, marbre, x, terrain(x, z) + 0.32, z, 12, Math.atan2(dx, dz), Math.PI / 2, 0); }
  }
  for (const c of plan.cercles.filter(c => c.sorte === 'tambour')) lot.cylindre(0.45, 0.45, 0.6, marbreF, c.x, terrain(c.x, c.z) + 0.25, c.z, 12, 0, 0.1, 0.05);
  // puits
  { const y = terrain(PUITS.x, PUITS.z); lot.cylindre(1.0, 1.05, 0.8, pierre, PUITS.x, y + 0.35, PUITS.z, 14); lot.cylindre(0.75, 0.75, 0.05, 0x1d2a33, PUITS.x, y + 0.72, PUITS.z, 14);
    for (const s of [-1, 1]) lot.boite(0.14, 1.8, 0.14, 0x6b4a2c, PUITS.x + s * 0.95, y + 1.2, PUITS.z); lot.boite(2.1, 0.12, 0.12, 0x6b4a2c, PUITS.x, y + 2.1, PUITS.z); }
  // escalier d'arrivée, au sud, et socles des parchemins
  { const y0 = terrain(0, 37.8); for (let s = 0; s < 6; s++) lot.boite(3.2, 2.5, 0.9, s % 2 ? pierre : pierreF, 0, y0 - 1.25 - s * 0.45, 38.6 + s * 0.9); }
  for (const p of plan.parchemins) lot.cylindre(0.3, 0.36, 0.7, pierreF, p.x, hauteur(p.x, p.z) + 0.3, p.z, 8, hz.r() * 3);
  scene.add(lot.maillage());

  // --- Arbres, rochers du rebord, touffes d'herbe ---
  {
    const oliviers = [], cypres = [], rochers = [], touffes = [];
    for (const a of ARBRES) (a.sorte === 'olivier' ? oliviers : cypres).push({ x: a.x, y: terrain(a.x, a.z) - 0.1, z: a.z, ry: hz.r() * 6, s: a.sorte === 'olivier' ? 0.75 + hz.r() * 0.2 : 0.62 + hz.r() * 0.15, t: hz.r() });
    for (let i = 0; i < 70; i++) { const a = hz.r() * Math.PI * 2, r = 42.5 + hz.r() * 5; rochers.push({ x: Math.cos(a) * r, y: terrain(Math.cos(a) * r, Math.sin(a) * r) - 0.3, z: Math.sin(a) * r, ry: hz.r() * 6, s: 0.6 + hz.r() * 1.6 }); }
    const nT = Math.round(ctx.QUALITE.herbe * 0.3);
    for (let i = 0; i < nT * 3 && touffes.length < nT; i++) {
      const x = (hz.r() - 0.5) * 82, z = (hz.r() - 0.5) * 82;
      if (Math.hypot(x, z) > 40 || distTemple(x, z) < 1.5 || distanceObstacles(plan, x, z) < 0.6) continue;
      touffes.push({ x, y: terrain(x, z), z, ry: hz.r() * 6, s: 0.8 + hz.r() * 0.8 });
    }
    const geoCypres = (() => {
      const l = new outils.Lot();
      l.cylindre(0.14, 0.2, 1.2, 0x5b3a22, 0, 0.6, 0, 6);
      l.ajouter(new THREE.ConeGeometry(0.85, 6.2, 8), 0x2d5634, M4(0, 4.0, 0));
      l.ajouter(new THREE.ConeGeometry(0.62, 3.0, 8), 0x356440, M4(0, 6.2, 0, 0.4));
      return outils.fusionner(l.items);
    })();
    scene.add(outils.instancier(outils.geoFeuillu(), oliviers, outils.MAT.couleurs(), { teinte: true }));
    scene.add(outils.instancier(geoCypres, cypres, outils.MAT.couleurs(), { teinte: true }));
    scene.add(outils.instancier(outils.geoRocher(8), rochers));
    scene.add(outils.instancier(outils.geoTouffe(), touffes, outils.MAT.couleurs(), { ombres: false }));
  }
  {   // panneau d'arrivée
    const { x, z, ry, demi } = PANNEAU, y = terrain(x, z);
    const l2 = new outils.Lot(); for (const s of [-1, 1]) l2.cylindre(0.08, 0.09, 2.6, 0x5b4329, x + s * demi * Math.cos(ry), y + 1.0, z - s * demi * Math.sin(ry), 6);
    scene.add(l2.maillage());
    const tex = outils.texturePanneau([{ texte: 'Les ruines', taille: 50 }, { texte: `${N} parchemins sont cachés…`, taille: 30, gras: false }], { l: 512, h: 200, y0: 70, fond: '#6b5233' });
    const pan = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.82), new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
    pan.position.set(x, y + 1.85, z); pan.rotation.y = ry; scene.add(pan);
  }

  // --- Parchemins : rouleaux qui flottent au-dessus d'un socle, poussière dorée qui monte ---
  const geoRouleau = (() => {
    const l = new outils.Lot();
    l.cylindre(0.085, 0.085, 0.5, 0xeee2c0, 0, 0, 0, 12, 0, 0, Math.PI / 2);
    l.cylindre(0.022, 0.022, 0.64, 0x6b4a2c, 0, 0, 0, 6, 0, 0, Math.PI / 2);
    for (const s of [-1, 1]) l.ajouter(new THREE.SphereGeometry(0.038, 8, 6), 0x6b4a2c, M4(s * 0.33, 0, 0));
    l.boite(0.05, 0.18, 0.18, 0xb3302a, 0, 0, 0);
    return outils.fusionner(l.items);
  })();
  const rouleaux = new THREE.InstancedMesh(geoRouleau, outils.MAT.couleurs(), N);
  rouleaux.castShadow = true; scene.add(rouleaux);
  const etats = plan.parchemins.map((p, i) => ({ ...p, i, y: hauteur(p.x, p.z) + 0.65, resolu: false, arme: true, attente: null, t: -1 }));
  const texLueur = outils.textureCanvas(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 1, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  });
  const NG = 16, posG = new Float32Array(N * NG * 3), grains = [];
  for (let i = 0; i < N * NG; i++) grains.push({ p: hz.r(), v: 0.25 + hz.r() * 0.35, a: hz.r() * 6.3, r: 0.1 + hz.r() * 0.35 });
  const geoG = new THREE.BufferGeometry(); geoG.setAttribute('position', new THREE.BufferAttribute(posG, 3));
  const poussiere = new THREE.Points(geoG, new THREE.PointsMaterial({ map: texLueur, color: 0xffd36a, size: 0.32, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  poussiere.frustumCulled = false; scene.add(poussiere);
  const posH = new Float32Array(N * 3), geoH = new THREE.BufferGeometry(); geoH.setAttribute('position', new THREE.BufferAttribute(posH, 3));
  const halos = new THREE.Points(geoH, new THREE.PointsMaterial({ map: texLueur, color: 0xffe08a, size: 1.6, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.75 }));
  halos.frustumCulled = false; scene.add(halos);
  // autel : colonne de lumière quand les cinq parchemins sont réunis
  const texColonne = outils.textureCanvas(16, 256, (g, l, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(255,236,170,0)'); gr.addColorStop(1, 'rgba(255,236,170,.55)');
    g.fillStyle = gr; g.fillRect(0, 0, l, h);
  });
  const colonneLumiere = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 40, 16, 1, true), new THREE.MeshBasicMaterial({ map: texColonne, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
  colonneLumiere.position.set(RUINES.autel.x, P.h + 20.5, RUINES.autel.z); colonneLumiere.visible = false; scene.add(colonneLumiere);
  const cache = new THREE.Matrix4().makeScale(0, 0, 0);

  // --- Déroulement ---
  let phase = 'attente', ecoule = 0, tAnim = 0, erreurs = 0, trouves = 0, enCours = false, tFinal = 0, grille = null, lumAutel = 0;
  const pluriel = (k, mot) => `${k} ${mot}${k > 1 ? 's' : ''}`;
  const chronoTexte = () => `${ctx.formatTemps(ecoule)}<small>${trouves < N ? `Parchemins : ${trouves} / ${N}` : 'Va à l’autel du temple'}${erreurs ? ` · ${pluriel(erreurs, 'erreur')}` : ''}</small>`;

  async function questionParchemin(e) {
    if (enCours || e.resolu || phase !== 'jeu') return;
    enCours = true; ctx.invite(null);
    const r = await ctx.question({
      notion: ctx.def.notion, niveau: regles.niveaux[trouves] ?? 3, q: e.attente,
      info: `Parchemin ${trouves + 1} sur ${N}`,
      texteErreur: 'Le parchemin garde son secret : une nouvelle question t’attend.', onMauvaise: () => { erreurs++; },
    });
    enCours = false;
    if (phase !== 'jeu') return;
    if (r.annule) { e.attente = r.q || e.attente; e.arme = false; return; }
    e.attente = null; e.resolu = true; e.t = 0; trouves++;
    sons.parchemin();
    ctx.message(trouves < N ? `Parchemin ${trouves} sur ${N} : il en reste ${N - trouves} à trouver !` : 'Les cinq parchemins sont réunis : porte-les à l’autel, au fond du temple !', 2600);
    if (trouves === N) { colonneLumiere.visible = true; }
    monde.recalculerChemin = true;
  }
  function placerRouleaux() {
    for (const e of etats) {
      let m;
      if (phase === 'final' || phase === 'fini') {
        const u = lisse(0, 1, tFinal - e.i * 0.15);
        m = u > 0 ? M4(RUINES.autel.x - 0.72 + e.i * 0.36, P.h + 1.22 + (1 - u) * 1.2, RUINES.autel.z, Math.PI / 2, u) : cache;
      } else if (!e.resolu) m = M4(e.x, e.y + 0.45 + Math.sin(tAnim * 2 + e.i) * 0.08, e.z, tAnim * 0.8 + e.i);
      else if (e.t < 1) m = M4(e.x, e.y + 0.45 + e.t * 1.6, e.z, tAnim * 6, 1 - e.t);
      else m = cache;
      rouleaux.setMatrixAt(e.i, m);
    }
    rouleaux.instanceMatrix.needsUpdate = true;
  }

  const monde = {
    id: 'ruines', scene, ambiance: 'ruines', sol: 'herbe', facteurVitesse: 1, recalculerChemin: false,
    hauteur,
    collision: (p, avant, r) => collisionRuines(plan, p, r, avant),
    depart: RUINES.depart,
    consigne: `<p>Au sommet de la montagne, les ruines d'un vieux temple cachent <b>${N} parchemins</b>, à des endroits différents à chaque partie. Explore : une poussière dorée s'élève au-dessus de chacun.</p>
      <p>Approche-toi d'un parchemin pour lire sa question sur l'<b>aire entre deux courbes</b>. Bonne réponse : tu le gardes. Mauvaise réponse : il garde son secret et te pose une nouvelle question.</p>
      <p>Quand les ${N} parchemins sont réunis, porte-les à l'autel, au fond du temple.</p>
      <p>Pas de compte à rebours : ton temps est simplement noté.</p>
      <p class="petit">Garde un crayon et une feuille à portée de main pour les calculs.</p>`,
    texteDepart: 'Explorer les ruines',
    demarrer() { phase = 'jeu'; ctx.chrono(chronoTexte()); },
    maj(dt) {
      tAnim += dt;
      ciel.maj(dt, ctx.camera); mer.maj(dt); lum.suivre(joueur.pos);
      // poussière dorée au-dessus des parchemins qui restent, éclat de ceux qu'on vient de lire
      for (const e of etats) {
        if (e.resolu && e.t >= 0 && e.t < 1) e.t = Math.min(1, e.t + dt);
        const visible = !e.resolu || e.t < 1;
        posH.set(visible ? [e.x, e.y + 0.45, e.z] : [0, -999, 0], e.i * 3);
        for (let k = 0; k < NG; k++) {
          const g = grains[e.i * NG + k], o = (e.i * NG + k) * 3;
          if (!visible) { posG.set([0, -999, 0], o); continue; }
          const u = (g.p + tAnim * g.v * 0.25) % 1, rr = e.resolu ? g.r + e.t * 2.2 : g.r;
          posG.set([e.x + Math.cos(g.a + tAnim * 0.6) * rr, e.y + 0.2 + u * (e.resolu ? 1.5 : 3.6), e.z + Math.sin(g.a + tAnim * 0.6) * rr], o);
        }
      }
      geoG.attributes.position.needsUpdate = true; geoH.attributes.position.needsUpdate = true;
      if (colonneLumiere.visible) { lumAutel = Math.min(0.9, lumAutel + dt * 0.5); colonneLumiere.material.opacity = lumAutel * (0.85 + 0.15 * Math.sin(tAnim * 3)); }
      if (phase === 'final' || phase === 'fini') {
        tFinal += dt; placerRouleaux();
        if (phase === 'final') { ecoule += dt; ctx.chrono(chronoTexte()); if (tFinal > 1.9) { phase = 'fini'; ctx.reussir({ temps: ecoule, essais: erreurs + 1 }); } }
        return;
      }
      placerRouleaux();
      if (phase !== 'jeu') return;
      ecoule += dt;
      ctx.chrono(chronoTexte());
      if (!ctx.peutBouger()) return;
      if (trouves === N) {
        ctx.invite(null);
        if (Math.hypot(joueur.pos.x - RUINES.autel.x, joueur.pos.z - RUINES.autel.z) < 2.3) {
          phase = 'final'; tFinal = 0; sons.parchemin();
          ctx.message('Les parchemins reprennent leur place sur l’autel…', 2200);
        }
        return;
      }
      let invite = null;
      for (const e of etats) {
        if (e.resolu) continue;
        const d = Math.hypot(joueur.pos.x - e.x, joueur.pos.z - e.z);
        if (!e.arme && d > 3.2) e.arme = true;
        if (e.arme && d < 1.7) { questionParchemin(e); return; }
        if (!e.arme && d < 3.2) invite = 'Lire le parchemin';
      }
      ctx.invite(invite);
    },
    agir() {
      if (phase !== 'jeu') return;
      const e = etats.find(x => !x.resolu && Math.hypot(joueur.pos.x - x.x, joueur.pos.z - x.z) < 3.2);
      if (e) { e.arme = true; questionParchemin(e); }
    },
    // pilote automatique (outils d'essai) : vers le parchemin restant le plus proche, puis vers l'autel
    cheminAuto() {
      grille ??= grilleRuines(plan);
      const restants = etats.filter(e => !e.resolu);
      const cible = restants.length ? restants.reduce((a, b) => (Math.hypot(a.x - joueur.pos.x, a.z - joueur.pos.z) <= Math.hypot(b.x - joueur.pos.x, b.z - joueur.pos.z) ? a : b)) : RUINES.devantAutel;
      return cheminRuines(grille, joueur.pos, cible) || [];
    },
    carte(g, l, h) {
      const k = Math.min(l, h) / (2 * (RUINES.rayon + 2)), X = x => l / 2 + x * k, Z = z => h / 2 + z * k;
      g.fillStyle = '#5d6b3c'; g.fillRect(0, 0, l, h);
      g.fillStyle = '#7e8a52'; g.beginPath(); g.arc(X(0), Z(0), RUINES.rayon * k, 0, 7); g.fill();
      g.fillStyle = '#cfc5b1'; g.fillRect(X(P.x0), Z(P.z0), (P.x1 - P.x0) * k, (P.z1 - P.z0) * k);
      g.strokeStyle = '#3b3326'; g.lineCap = 'round';
      for (const s of plan.murs) { g.lineWidth = Math.max(1, 2 * s.e * k); g.beginPath(); g.moveTo(X(s.ax), Z(s.az)); g.lineTo(X(s.bx), Z(s.bz)); g.stroke(); }
      g.fillStyle = '#3b3326'; for (const c of plan.cercles) { g.beginPath(); g.arc(X(c.x), Z(c.z), Math.max(1.5, c.r * k), 0, 7); g.fill(); }
      for (const e of etats) { g.fillStyle = e.resolu ? '#8a8a8a' : '#ffd166'; g.beginPath(); g.arc(X(e.x), Z(e.z), 5, 0, 7); g.fill(); }
      g.fillStyle = trouves === N ? '#ffd166' : '#a88f5a'; g.fillRect(X(RUINES.autel.x) - 4, Z(RUINES.autel.z) - 3, 8, 6);
      outils.dessinerJoueurCarte(g, X(joueur.pos.x), Z(joueur.pos.z));
    },
    detruire() { phase = 'fini'; ctx.chrono(null); ctx.invite(null); },
    // pour les tests
    get plan() { return plan; },
    get trouves() { return trouves; },
    get phase() { return phase; },
    get erreurs() { return erreurs; },
  };
  placerRouleaux();
  return monde;
}

export default { id: 'ruines', creer };
