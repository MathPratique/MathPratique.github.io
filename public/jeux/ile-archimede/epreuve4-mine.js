// =====================================================================================================================
// epreuve4-mine.js — Épreuve 4 : la mine abandonnée (changement de variable).
// Le joueur est assis dans un chariot de mine qui roule tout seul ; il regarde librement autour de lui. Six salles se
// suivent vers le nord (−z). Dans chaque salle, le chariot s'arrête à un aiguillage : six voies en éventail mènent à six
// tunnels numérotés de 1 à 6. Le numéro de la réponse choisie est celui de la voie. Bonne voie : le tunnel mène à la
// salle suivante. Mauvaise voie : le tunnel tourne en rond et le chariot ressort par le tunnel « Retour », sur le mur de
// gauche, jusqu'à l'aiguillage ; une nouvelle question s'affiche. Après le sixième aiguillage : la salle du trésor.
// Les tunnels sont noirs à l'intérieur : c'est là que le chariot passe d'une salle à l'autre.
//
// Ce module n'importe rien : Three.js et les outils du jeu arrivent par `ctx` (voir creerContexte dans commun.js).
// planMine et les trajets sont des fonctions pures, testées dans Node.
// =====================================================================================================================

/* --------------------------------------------- Plan de la mine (logique pure) ------------------------------------ */

export const MINE = {
  ecart: 40,                 // d'une salle à la suivante (m)
  demiLargeur: 12, sud: 16, nord: -10, hauteur: 7.5,     // salle : x ∈ [−12, 12], z ∈ [zC − 10, zC + 16]
  aiguillage: 6,             // z de l'aiguillage, par rapport au centre zC
  pasPortails: 2.4,          // d'un tunnel numéroté au suivant
  profondeur: 6,             // profondeur des tunnels noirs
  retourZ: 12,               // tunnel de retour, sur le mur ouest
};

export const zSalle = k => -k * MINE.ecart;
export const xPortail = j => (j - 2.5) * MINE.pasPortails;

// Courbe de Bézier cubique échantillonnée (points { x, z })
function bezier(p0, p1, p2, p3, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push({ x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x, z: u * u * u * p0.z + 3 * u * u * t * p1.z + 3 * u * t * t * p2.z + t * t * t * p3.z });
  }
  return pts;
}
function droite(a, b, pas = 1) {
  const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / pas)), pts = [];
  for (let i = 0; i <= n; i++) pts.push({ x: a.x + (b.x - a.x) * i / n, z: a.z + (b.z - a.z) * i / n });
  return pts;
}
// Une suite de morceaux devient un trajet : points, abscisse curviligne cumulée, longueur
function trajet(...morceaux) {
  const pts = [];
  for (const m of morceaux) for (const p of m) { const d = pts.length ? Math.hypot(p.x - pts[pts.length - 1].x, p.z - pts[pts.length - 1].z) : 1; if (d > 1e-6) pts.push(p); }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  return { pts, cum, L: cum[cum.length - 1] };
}
// Du fond du tunnel d'entrée (au sud) jusqu'à l'aiguillage
export function trajetEntree(zC) {
  return trajet(droite({ x: 0, z: zC + MINE.sud + 3.5 }, { x: 0, z: zC + MINE.aiguillage }));
}
// De l'aiguillage jusqu'au fond du tunnel j
export function trajetVoie(zC, j) {
  const S = { x: 0, z: zC + MINE.aiguillage }, xj = xPortail(j), P = { x: xj, z: zC + MINE.nord };
  return trajet(bezier(S, { x: 0, z: S.z - 5 }, { x: xj, z: P.z + 6 }, P, 24), droite(P, { x: xj, z: P.z - 3.5 }, 0.7));
}
// Du fond du tunnel de retour (mur ouest) jusqu'à l'aiguillage, en arrivant par le sud
export function trajetRetour(zC) {
  const A = { x: -MINE.demiLargeur - 3.5, z: zC + MINE.retourZ }, B = { x: -MINE.demiLargeur + 1, z: zC + MINE.retourZ }, S = { x: 0, z: zC + MINE.aiguillage };
  return trajet(droite(A, B, 0.7), bezier(B, { x: -5, z: B.z }, { x: 0, z: S.z + 4.5 }, S, 24));
}
// Position et cap (en angle de lacet du joueur : 0 = vers −z) à l'abscisse s
export function surTrajet(t, s) {
  s = Math.max(0, Math.min(t.L, s));
  let i = 1;
  while (i < t.cum.length - 1 && t.cum[i] < s) i++;
  const a = t.pts[i - 1], b = t.pts[i], f = (s - t.cum[i - 1]) / Math.max(1e-9, t.cum[i] - t.cum[i - 1]);
  return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, yaw: Math.atan2(-(b.x - a.x), -(b.z - a.z)) };
}

/* --------------------------------------------- Le monde de l'épreuve --------------------------------------------- */

function creer(ctx) {
  const { THREE, regles, outils, sons, joueur } = ctx;
  const { M4, lerp, clamp } = outils;
  const N = regles.aiguillages, SALLES = N + 1;          // la dernière salle est celle du trésor
  const hz = outils.creerHasard(Math.floor(ctx.hasard.r() * 1e6));
  const bruit = outils.creerBruit(4711);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050403);
  scene.fog = new THREE.Fog(0x0a0806, 10, 46 * ctx.QUALITE.vue);
  scene.add(new THREE.HemisphereLight(0x8c7a64, 0x1c140d, 0.65));
  const lumSalle = new THREE.PointLight(0xffd29a, 60, 36, 1.5);
  scene.add(lumSalle);

  // --- Salles : une coque de roche irrégulière, la même pour toutes (maillage instancié) ---
  const H = MINE.hauteur, LX = 2 * MINE.demiLargeur, LZ = MINE.sud - MINE.nord;
  const geoSalle = (() => {
    const g = new THREE.BoxGeometry(LX, H, LZ, 18, 6, 20);
    const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
    const roche = new THREE.Color(0x5b4a3a), rocheC = new THREE.Color(0x7c6a55), solC = new THREE.Color(0x3a3027);
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const n = bruit(x * 0.21 + z * 0.13, y * 0.25 + z * 0.17), sol = y < -H / 2 + 0.01;
      if (!sol) {
        const k = 0.15 + n * 0.85;
        if (Math.abs(x) > LX / 2 - 0.01) x += Math.sign(x) * k; if (Math.abs(z) > LZ / 2 - 0.01) z += Math.sign(z) * k;
        if (y > H / 2 - 0.01) y += k * 0.8;
        p.setXYZ(i, x, y, z);
      }
      c.copy(sol ? solC : roche).lerp(sol ? roche : rocheC, sol ? n * 0.25 : n);
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.translate(0, H / 2, (MINE.sud + MINE.nord) / 2);
    g.computeVertexNormals();
    return g;
  })();
  const salles = new THREE.InstancedMesh(geoSalle, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.BackSide }), SALLES);
  for (let k = 0; k < SALLES; k++) salles.setMatrixAt(k, M4(0, 0, zSalle(k)));
  salles.receiveShadow = false; scene.add(salles);

  // --- Tunnels noirs (entrée, six voies, retour) : boîtes noires, de l'intérieur comme de l'extérieur ---
  const noir = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide, fog: false });
  const tunnels = [];
  const boiteNoire = (x, z, lx, lz, hy = 2.7) => tunnels.push({ x, z, lx, lz, hy });
  for (let k = 0; k < SALLES; k++) {
    const zC = zSalle(k);
    boiteNoire(0, zC + MINE.sud - 0.1 + MINE.profondeur / 2, 2.6, MINE.profondeur);
    if (k === SALLES - 1) continue;
    for (let j = 0; j < 6; j++) boiteNoire(xPortail(j), zC + MINE.nord + 0.1 - MINE.profondeur / 2, 1.8, MINE.profondeur);
    boiteNoire(-MINE.demiLargeur + 0.1 - MINE.profondeur / 2, zC + MINE.retourZ, MINE.profondeur, 2.6);
  }
  {
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), noir, tunnels.length);
    tunnels.forEach((t, i) => im.setMatrixAt(i, M4(t.x, t.hy / 2, t.z, 0, new THREE.Vector3(t.lx, t.hy, t.lz))));
    im.renderOrder = -1; scene.add(im);
  }

  // --- Voies : rails (un maillage fusionné) et traverses (instanciées) ---
  const trajets = [];
  for (let k = 0; k < SALLES; k++) {
    const zC = zSalle(k);
    trajets.push(trajetEntree(zC));
    if (k < SALLES - 1) { for (let j = 0; j < 6; j++) trajets.push(trajetVoie(zC, j)); trajets.push(trajetRetour(zC)); }
  }
  const lotRails = new outils.Lot(), traverses = [];
  for (const t of trajets) {
    for (let i = 1; i < t.pts.length; i++) {
      const a = t.pts[i - 1], b = t.pts[i], lg = Math.hypot(b.x - a.x, b.z - a.z), ry = Math.atan2(b.x - a.x, b.z - a.z);
      const nx = Math.cos(ry), nz = -Math.sin(ry);
      for (const s of [-0.5, 0.5]) lotRails.boite(0.07, 0.09, lg + 0.02, 0x8d8a86, (a.x + b.x) / 2 + nx * s, 0.13, (a.z + b.z) / 2 + nz * s, ry);
    }
    for (let s = 0.3; s < t.L; s += 0.75) { const p = surTrajet(t, s); traverses.push({ x: p.x, y: 0.04, z: p.z, ry: p.yaw }); }
  }
  scene.add(lotRails.maillage(outils.MAT.couleurs(), false));
  scene.add(outils.instancier(outils.fusionner([{ g: new THREE.BoxGeometry(1.45, 0.08, 0.22), c: 0x5a4330 }]), traverses, outils.MAT.couleurs(), { ombres: false }));

  // --- Charpente, cadres des tunnels, lanternes, caisses et tonneaux ---
  const lot = new outils.Lot(), bois = 0x6d5137, boisF = 0x4f3a27;
  const lanternes = [], cristaux = [], lueursCristaux = [], rochers = [];
  const couleursCristaux = [0x6fd3ff, 0xb48cff, 0x7dffb0, 0xff8fd1];
  const cadre = (x, z, ry, larg) => {
    const dx = Math.cos(ry) * (larg / 2 + 0.12), dz = -Math.sin(ry) * (larg / 2 + 0.12);
    lot.boite(0.24, 2.9, 0.24, bois, x + dx, 1.45, z + dz, ry); lot.boite(0.24, 2.9, 0.24, bois, x - dx, 1.45, z - dz, ry);
    lot.boite(larg + 0.6, 0.26, 0.28, boisF, x, 2.95, z, ry);
  };
  for (let k = 0; k < SALLES; k++) {
    const zC = zSalle(k), dernier = k === SALLES - 1;
    cadre(0, zC + MINE.sud - 0.1, 0, 2.6);
    if (!dernier) {
      for (let j = 0; j < 6; j++) cadre(xPortail(j), zC + MINE.nord + 0.1, 0, 1.8);
      cadre(-MINE.demiLargeur + 0.1, zC + MINE.retourZ, Math.PI / 2, 2.6);
    }
    // poutres du plafond et poteaux le long des murs
    for (let z = zC + MINE.nord + 3; z < zC + MINE.sud - 2; z += 6) {
      for (const s of [-1, 1]) lot.boite(0.3, H - 0.6, 0.3, bois, s * (MINE.demiLargeur - 0.4), (H - 0.6) / 2, z);
      lot.boite(LX - 0.6, 0.32, 0.34, boisF, 0, H - 0.75, z);
      for (const s of [-1, 1]) lanternes.push({ x: s * (MINE.demiLargeur - 0.75), y: 3.1, z: z + 0.6 });
    }
    // caisses, tonneaux, éboulis
    for (let i = 0; i < 5; i++) {
      const s = hz.r() < 0.5 ? -1 : 1, x = s * (8 + hz.r() * 3), z = zC + MINE.nord + 4 + hz.r() * (LZ - 8);
      if (Math.abs(z - zC - MINE.retourZ) < 2.5 && s < 0) continue;
      if (hz.r() < 0.5) lot.boite(0.9, 0.9, 0.9, 0x8a6a45, x, 0.45, z, hz.r() * 2);
      else { lot.cylindre(0.42, 0.42, 1.0, 0x6e4a2c, x, 0.5, z, 10); lot.cylindre(0.44, 0.44, 0.08, 0x3d3d3d, x, 0.3, z, 10); lot.cylindre(0.44, 0.44, 0.08, 0x3d3d3d, x, 0.75, z, 10); }
    }
    for (let i = 0; i < 14; i++) { const s = hz.r() < 0.5 ? -1 : 1; rochers.push({ x: s * (9 + hz.r() * 3), y: 0, z: zC + MINE.nord + 1 + hz.r() * (LZ - 2), ry: hz.r() * 6, s: 0.25 + hz.r() * 0.6 }); }
    // cristaux : grappes accrochées aux murs
    for (let i = 0; i < (dernier ? 16 : 8); i++) {
      const s = hz.r() < 0.5 ? -1 : 1, x = s * (MINE.demiLargeur - 0.2), y = 0.3 + hz.r() * 5.5, z = zC + MINE.nord + 2 + hz.r() * (LZ - 4), c = couleursCristaux[(k + i) % 4];
      for (let q = 0; q < 4; q++) cristaux.push({ x: x - s * hz.r() * 0.3, y: y + hz.r() * 0.3, z: z + (hz.r() - 0.5) * 0.6, rz: -s * (0.4 + hz.r() * 0.9), rx: (hz.r() - 0.5) * 0.8, s: 0.25 + hz.r() * 0.35, c });
      lueursCristaux.push({ x: x - s * 0.4, y: y + 0.2, z, c });
    }
  }
  for (const l of lanternes) { lot.boite(0.22, 0.3, 0.22, 0x2b2117, l.x, l.y, l.z); lot.boite(0.15, 0.2, 0.15, 0xffcf73, l.x, l.y, l.z); lot.boite(0.06, 0.5, 0.06, 0x2b2117, l.x, l.y + 0.35, l.z); }
  // salle du trésor : coffre et socle
  const zT = zSalle(SALLES - 1);
  lot.boite(2.4, 0.5, 1.6, 0x6e6a60, 0, 0.25, zT - 4);
  lot.boite(1.5, 0.75, 0.95, 0x7a4a22, 0, 0.88, zT - 4); lot.boite(1.56, 0.12, 1.0, 0xd8a840, 0, 1.1, zT - 4);
  lot.boite(1.5, 0.35, 0.95, 0x7a4a22, 0, 1.38, zT - 4.25, 0, -0.9);
  scene.add(lot.maillage());
  scene.add(outils.instancier(outils.geoRocher(3), rochers, outils.MAT.couleurs(), { ombres: false }));
  {
    const g = new THREE.OctahedronGeometry(0.5, 0); g.scale(0.35, 1.3, 0.35);
    const im = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff }), cristaux.length);
    const c = new THREE.Color();
    cristaux.forEach((q, i) => { im.setMatrixAt(i, M4(q.x, q.y, q.z, 0, q.s, q.rx, q.rz)); im.setColorAt(i, c.set(q.c)); });
    scene.add(im);
  }

  // --- Lueurs (lanternes, cristaux, trésor) et poussière ---
  const texLueur = outils.textureCanvas(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 1, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  });
  const lueurs = (liste, couleur, taille, opacite) => {
    const g = new THREE.BufferGeometry(), c = new THREE.Color();
    g.setAttribute('position', new THREE.Float32BufferAttribute(liste.flatMap(l => [l.x, l.y, l.z]), 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(liste.flatMap(l => c.set(l.c ?? couleur).toArray()), 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ map: texLueur, size: taille, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: opacite }));
    scene.add(p); return p;
  };
  lueurs(lanternes, 0xffb85a, 1.6, 0.75);
  lueurs(lueursCristaux, 0xffffff, 1.4, 0.55);
  const nbPoussiere = 160, posP = new Float32Array(nbPoussiere * 3), grains = [];
  for (let i = 0; i < nbPoussiere; i++) grains.push({ x: (hz.r() - 0.5) * 20, y: hz.r() * 6, z: (hz.r() - 0.5) * 22, v: 0.05 + hz.r() * 0.15, p: hz.r() * 10 });
  const geoP = new THREE.BufferGeometry(); geoP.setAttribute('position', new THREE.BufferAttribute(posP, 3));
  const poussiere = new THREE.Points(geoP, new THREE.PointsMaterial({ color: 0xd9c7a8, size: 0.04, transparent: true, opacity: 0.55, depthWrite: false }));
  poussiere.frustumCulled = false; scene.add(poussiere);
  const texSymbole = outils.textureCanvas(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(255,235,170,.95)'); gr.addColorStop(1, 'rgba(255,190,60,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#6a3d00'; g.font = 'italic 700 90px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('∫', 64, 68);
  });
  const symbole = new THREE.Sprite(new THREE.SpriteMaterial({ map: texSymbole, transparent: true, depthWrite: false }));
  symbole.position.set(0, 2.6, zT - 4); symbole.scale.set(1.5, 1.5, 1); scene.add(symbole);

  // --- Numéros au-dessus des tunnels (un maillage par numéro) et panneaux « Retour » ---
  const plaque = (texte, l = 128) => outils.textureCanvas(l, 128, (g, w, h) => {
    g.fillStyle = '#2c2217'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#c99a45'; g.lineWidth = 8; g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = '#ffd98a'; g.font = `800 ${texte.length > 1 ? 54 : 84}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(texte, w / 2, h / 2 + 5);
  });
  for (let j = 0; j < 6; j++) {
    const tex = plaque(String(j + 1));
    const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.8, 0.8), new THREE.MeshLambertMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.45 }), N);
    for (let k = 0; k < N; k++) im.setMatrixAt(k, M4(xPortail(j), 3.55, zSalle(k) + MINE.nord + 0.45));
    scene.add(im);
  }
  {
    const tex = plaque('Retour', 256);
    const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.6, 0.8), new THREE.MeshLambertMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.45 }), N);
    for (let k = 0; k < N; k++) im.setMatrixAt(k, M4(-MINE.demiLargeur + 0.45, 3.55, zSalle(k) + MINE.retourZ, Math.PI / 2));
    scene.add(im);
  }

  // --- Levier de l'aiguillage (un seul, déplacé de salle en salle) ---
  const levier = new THREE.Group(), bras = new THREE.Group();
  {
    const l = new outils.Lot();
    l.boite(0.5, 0.3, 0.5, 0x3d3d3d, 0, 0.15, 0); l.cylindre(0.05, 0.05, 0.25, 0x555555, 0, 0.42, 0, 6, 0, 0, Math.PI / 2);
    levier.add(l.maillage());
    const b = new outils.Lot(); b.cylindre(0.035, 0.035, 1.1, 0x8a8a8a, 0, 0.55, 0, 6); b.ajouter(new THREE.SphereGeometry(0.09, 8, 6), 0xc0392b, M4(0, 1.12, 0));
    bras.add(b.maillage()); bras.position.y = 0.42; bras.rotation.x = -0.5; levier.add(bras);
  }
  scene.add(levier);

  // --- Le chariot, sa lanterne ---
  const chariot = new THREE.Group();
  {
    const l = new outils.Lot(), metal = 0x5d5a55, rouille = 0x7a4a2a;   // roues posées sur les rails (dessus à 0,175 m)
    l.boite(1.3, 0.1, 1.8, rouille, 0, 0.6, 0);
    for (const s of [-1, 1]) { l.boite(0.08, 0.62, 1.8, metal, s * 0.65, 0.94, 0); l.boite(1.3, 0.62, 0.08, metal, 0, 0.94, s * 0.9); }
    for (const s of [-1, 1]) l.boite(1.42, 0.06, 0.1, rouille, 0, 1.27, s * 0.9);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) l.cylindre(0.22, 0.22, 0.1, 0x2e2e2e, sx * 0.5, 0.4, sz * 0.6, 12, 0, 0, Math.PI / 2);
    // lanterne sur une perche, au coin arrière : elle éclaire sans cacher la vue
    l.cylindre(0.025, 0.025, 1.0, 0x2e2e2e, 0.6, 1.75, 0.85, 5);
    l.boite(0.18, 0.24, 0.18, 0x2b2117, 0.6, 2.25, 0.85); l.boite(0.12, 0.16, 0.12, 0xffd27a, 0.6, 2.25, 0.85);
    chariot.add(l.maillage(outils.MAT.couleurs(), false));
  }
  const lanterne = new THREE.PointLight(0xffc27a, 9, 18, 1.5);
  lanterne.position.set(0.6, 2.4, 0.6); chariot.add(lanterne);
  scene.add(chariot);

  // --- Bande lumineuse sur la voie choisie ---
  let bande = null;
  function eclairerVoie(t, couleur) {
    effacerVoie();
    const pos = [], idx = [];
    t.pts.forEach((p, i) => {
      const q = t.pts[Math.min(i + 1, t.pts.length - 1)], r = t.pts[Math.max(i - 1, 0)], dx = q.x - r.x, dz = q.z - r.z, l = Math.hypot(dx, dz) || 1;
      pos.push(p.x - dz / l * 0.28, 0.19, p.z + dx / l * 0.28, p.x + dz / l * 0.28, 0.19, p.z - dx / l * 0.28);
      if (i) idx.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i, 2 * i - 1, 2 * i + 1);
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    bande = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: couleur, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    scene.add(bande);
  }
  function effacerVoie() { if (bande) { scene.remove(bande); bande.geometry.dispose(); bande.material.dispose(); bande = null; } }

  // --- Déroulement ---
  let phase = 'attente', salle = 0, ecoule = 0, tAnim = 0, erreurs = 0, attenteFin = 0;
  let course = null;                     // { t (trajet), s, v, fin }
  let yawChariot = 0;
  const VMAX = 6, ACC = 3.2;
  const S0 = 4.8;      // départ : à la sortie du tunnel d'entrée, la salle devant soi
  const depart = (() => { const p = surTrajet(trajetEntree(zSalle(0)), S0); return { x: p.x, z: p.z, yaw: 0 }; })();
  const chronoTexte = () => `${ctx.formatTemps(ecoule)}<small>${salle < N ? `Aiguillage ${salle + 1} / ${N}` : 'Salle du trésor'}${erreurs ? ` · ${erreurs} détour${erreurs > 1 ? 's' : ''}` : ''}</small>`;

  function placerChariot(p) {
    chariot.position.set(p.x, 0, p.z); chariot.rotation.y = p.yaw;
    let d = p.yaw - yawChariot; d = Math.atan2(Math.sin(d), Math.cos(d));
    joueur.yaw += d; yawChariot = p.yaw;          // la vue suit les virages ; la souris reste libre
    const secousse = course ? Math.sin(course.s * 7.3) * 0.012 * (course.v / VMAX) : 0;
    joueur.pos.set(p.x, 1.62 + secousse, p.z);
  }
  function rouler(t, fin, s0 = 0) { course = { t, s: s0, v: course?.v ?? 0, fin }; phase = 'roule'; }
  function preparerSalle(k) {
    salle = k;
    const zC = zSalle(k);
    lumSalle.position.set(0, 5.6, zC + 2);
    lumSalle.color.set(k === SALLES - 1 ? 0xffc864 : 0xffd29a);
    levier.position.set(1.4, 0, zC + MINE.aiguillage + 0.6); bras.rotation.x = -0.5;
    levier.visible = k < SALLES - 1;      // pas d'aiguillage dans la salle du trésor
    effacerVoie();
  }
  // Passage d'une salle à l'autre au fond d'un tunnel noir : le cap ne change pas (nord → nord)
  function entrerSalle(k) { preparerSalle(k); rouler(trajetEntree(zSalle(k)), arriveeAiguillage); }
  function arriveeAiguillage() {
    course.v = 0;
    if (salle === SALLES - 1) { phase = 'tresor'; attenteFin = 1.4; ctx.message('La salle du trésor !', 2200); return; }
    poserQuestion();
  }
  async function poserQuestion() {
    phase = 'question';
    const r = await ctx.questionUnique({
      notion: ctx.def.notion, niveau: regles.niveaux[salle] ?? 3, fermable: false,
      info: `Aiguillage ${salle + 1} sur ${N} · choisis ta voie`,
      texteErreur: 'Ce tunnel ne mène pas à la salle suivante…', texteSuivante: 'Continuer',
    });
    if (phase !== 'question' || r.annule) return;
    aiguiller(r.choix ?? 0, !!r.juste);
  }
  function aiguiller(j, bon) {
    phase = 'aiguillage';
    sons.aiguillage();
    const zC = zSalle(salle), t = trajetVoie(zC, j);
    eclairerVoie(t, bon ? 0x7dff9a : 0xffb347);
    ctx.message(bon ? `Voie ${j + 1} : en route vers la salle suivante !` : `Voie ${j + 1}… ce tunnel tourne en rond !`, 2200);
    if (!bon) erreurs++;
    const debut = tAnim;
    course = null;
    const attendre = () => {
      if (phase !== 'aiguillage') return;
      bras.rotation.x = lerp(-0.5, 0.5, clamp((tAnim - debut) / 0.35, 0, 1));
      if (tAnim - debut < 0.6) return;
      rouler(t, () => (bon ? entrerSalle(salle + 1) : ressortirParLeRetour()));
    };
    attenteAiguillage = attendre;
  }
  let attenteAiguillage = null;
  function ressortirParLeRetour() {
    effacerVoie();
    ctx.message('Retour à l’aiguillage : nouvelle question !', 2000);
    const t = trajetRetour(zSalle(salle));
    rouler(t, arriveeAiguillage);
  }

  const monde = {
    id: 'mine', scene, ambiance: 'mine', sol: 'pierre', facteurVitesse: 0,
    hauteur: () => 0,
    collision() { /* assis dans le chariot : aucun déplacement libre */ },
    depart,
    consigne: `<p>Installe-toi dans le chariot : il roule tout seul, et tu peux regarder autour de toi${ctx.TACTILE ? ' en glissant le doigt' : ' avec la souris'}.</p>
      <p>Dans chacune des <b>${N} salles</b>, le chariot s'arrête à un aiguillage. Six voies mènent à six tunnels numérotés de 1 à 6. Une question sur le <b>changement de variable</b> s'affiche : le numéro de ta réponse est celui de la voie que prend le chariot.</p>
      <p>Bonne voie : le tunnel mène à la salle suivante. Mauvaise voie : le tunnel tourne en rond et te ramène à l'aiguillage par le tunnel « Retour », où une nouvelle question t'attend.</p>
      <p>Pas de compte à rebours : ton temps est simplement noté.</p>
      <p class="petit">Garde un crayon et une feuille à portée de main pour les calculs.</p>`,
    texteDepart: 'En voiture !',
    demarrer() {
      ctx.chrono(chronoTexte());
      const t = trajetEntree(zSalle(0));
      yawChariot = surTrajet(t, 0).yaw;
      rouler(t, arriveeAiguillage, S0);
    },
    maj(dt) {
      tAnim += dt;
      // poussière qui flotte dans la salle courante
      const zC = zSalle(salle);
      grains.forEach((g, i) => { posP.set([g.x + Math.sin(tAnim * 0.3 + g.p) * 0.4, (g.y + tAnim * g.v) % 6.5, zC + 3 + g.z + Math.cos(tAnim * 0.25 + g.p) * 0.4], i * 3); });
      geoP.attributes.position.needsUpdate = true;
      symbole.position.y = 2.6 + Math.sin(tAnim * 2) * 0.12;
      lanterne.intensity = 9 + Math.sin(tAnim * 13) * 0.4 + Math.sin(tAnim * 7.1) * 0.3;
      if (bande) bande.material.opacity = 0.4 + 0.2 * Math.sin(tAnim * 6);
      if (phase === 'attente') { placerChariot({ ...depart, yaw: 0 }); return; }
      if (phase === 'fini') { sons.roulement(0); return; }
      ecoule += dt;
      ctx.chrono(chronoTexte());
      if (phase === 'aiguillage' && attenteAiguillage) attenteAiguillage();
      if (phase === 'roule' && course) {
        const c = course, reste = c.t.L - c.s, freiner = c.fin === arriveeAiguillage;
        const vCible = freiner ? Math.min(VMAX, Math.sqrt(2 * ACC * Math.max(0, reste)) + 0.4) : VMAX;
        c.v = c.v < vCible ? Math.min(vCible, c.v + ACC * dt) : vCible;
        c.s += c.v * dt;
        placerChariot(surTrajet(c.t, c.s));
        sons.roulement(c.v);
        if (c.s >= c.t.L) { const fin = c.fin; c.s = c.t.L; fin(); }
        return;
      }
      sons.roulement(0);
      if (course) placerChariot(surTrajet(course.t, course.s));
      if (phase === 'tresor') {
        attenteFin -= dt;
        if (attenteFin <= 0) { phase = 'fini'; ctx.reussir({ temps: ecoule, essais: erreurs + 1 }); }
      }
    },
    agir() {},
    cheminAuto() { return []; },
    carte(g, l, h) {
      const z0 = MINE.sud + 8, z1 = zSalle(SALLES - 1) + MINE.nord - 4, k = h / (z0 - z1), X = x => l / 2 + x * k, Z = z => (z0 - z) * k;
      g.fillStyle = '#120d09'; g.fillRect(0, 0, l, h);
      for (let s = 0; s < SALLES; s++) {
        const zC = zSalle(s);
        g.fillStyle = s === salle ? '#6b5236' : '#3a2c1f';
        g.fillRect(X(-MINE.demiLargeur), Z(zC + MINE.sud), LX * k, LZ * k);
      }
      g.strokeStyle = '#8d8a86'; g.lineWidth = 1;
      for (const t of trajets) { g.beginPath(); t.pts.forEach((p, i) => (i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z)))); g.stroke(); }
      outils.dessinerJoueurCarte(g, X(joueur.pos.x), Z(joueur.pos.z));
    },
    detruire() { phase = 'fini'; sons.roulement(0); ctx.chrono(null); ctx.invite(null); },
    // pour les tests
    get salle() { return salle; },
    get phase() { return phase; },
    get erreurs() { return erreurs; },
  };
  preparerSalle(0);
  return monde;
}

export default { id: 'mine', creer };
