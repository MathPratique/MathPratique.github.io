// =====================================================================================================================
// epreuve2-plage.js — Épreuve 2 : la course de la plage (sommations, notation sigma, sommes de Riemann).
// Une piste de sable entre deux cordes, le long de la mer. Six points de contrôle fermés par une barrière : chacune se
// lève avec une bonne réponse. Le temps est compté à rebours ; chaque mauvaise réponse en retire (config.js). Temps
// écoulé : on recommence la course depuis le départ.
//
// Ce module n'importe rien : Three.js et les outils du jeu arrivent par `ctx` (voir creerContexte dans commun.js).
// construirePiste, projeter et positionsControles sont des fonctions pures, testées dans Node.
// =====================================================================================================================

/* --------------------------------------------- Piste (logique pure) --------------------------------------------- */

// Ligne centrale échantillonnée au mètre, de s = -marge à L + marge. Cap θ(s) = A·sin(2πs/P) (0 = vers le nord, -z) :
// courbure maximale 2πA/P, soit un rayon d'au moins P/(2πA) ≈ 118 m avec les valeurs par défaut.
export function construirePiste(L, o = {}) {
  const marge = o.marge ?? 60, A = o.amplitude ?? 0.35, P = o.periode ?? 260;
  const pts = [];
  let x = 0, z = 0;
  for (let s = -marge; s <= L + marge; s++) {
    const th = A * Math.sin(2 * Math.PI * s / P);
    pts.push({ s, x, z, th });
    const thMilieu = A * Math.sin(2 * Math.PI * (s + 0.5) / P);
    x += Math.sin(thMilieu); z -= Math.cos(thMilieu);
  }
  const x0 = pts[marge].x, z0 = pts[marge].z;      // s = 0 à l'origine
  for (const p of pts) { p.x -= x0; p.z -= z0; }
  return { L, marge, pts, rayonMin: P / (2 * Math.PI * A) };
}

// Coordonnées de piste d'un point : s (avancement) et l (écart latéral, positif à droite, côté terre)
export function projeter(piste, x, z, indice = null) {
  const pts = piste.pts, n = pts.length;
  let k0 = 0, k1 = n - 1;
  if (indice != null) { k0 = Math.max(0, indice - 30); k1 = Math.min(n - 1, indice + 30); }
  let meilleur = k0, dmin = Infinity;
  for (let k = k0; k <= k1; k++) { const d = (pts[k].x - x) ** 2 + (pts[k].z - z) ** 2; if (d < dmin) { dmin = d; meilleur = k; } }
  if (indice != null && dmin > 400) return projeter(piste, x, z, null);
  const p = pts[meilleur];
  const t = (x - p.x) * Math.sin(p.th) - (z - p.z) * Math.cos(p.th);
  const l = (x - p.x) * Math.cos(p.th) + (z - p.z) * Math.sin(p.th);
  return { s: p.s + t, l, i: meilleur };
}

// Point de la piste à l'abscisse s, décalé de l vers la droite
export function pointPiste(piste, s, l = 0) {
  const k = Math.max(0, Math.min(piste.pts.length - 2, Math.floor(s + piste.marge)));
  const a = piste.pts[k], b = piste.pts[k + 1], f = s + piste.marge - k;
  const x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f, th = a.th + (b.th - a.th) * f;
  return { x: x + Math.cos(th) * l, z: z + Math.sin(th) * l, th };
}

export function positionsControles(L, n) { return Array.from({ length: n }, (_, k) => Math.round((k + 1) * L / (n + 1))); }

// Relief en travers de la plage (l < 0 : la mer ; l > 0 : le sable sec, puis les dunes)
export function profilPlage(l) {
  if (l <= -10) return Math.max(-3.2, -0.3 - (-10 - l) * 0.09);
  if (l <= -4) return -0.3 + (l + 10) / 6 * 0.62;
  if (l <= 4) return 0.32 + (l + 4) / 8 * 0.3;
  if (l <= 12) return 0.62 + (l - 4) / 8 * 0.9;
  if (l <= 32) return 1.52 + (l - 12) / 20 * 2.6;
  return 4.12 + (l - 32) * 0.05;
}

/* --------------------------------------------- Le monde de l'épreuve --------------------------------------------- */

const DEMI_COULOIR = 3.5;

function creer(ctx) {
  const { THREE, regles, outils, sons, joueur } = ctx;
  const L = regles.longueur, piste = construirePiste(L);
  const S = positionsControles(L, regles.pointsControle);
  const bruit = outils.creerBruit(4242);
  const amp = l => 1.5 * outils.lisse(5, 30, l);
  const hauteurSL = (s, l) => profilPlage(l) + (bruit(s * 0.045, l * 0.07) - 0.5) * amp(l);
  let indice = piste.marge;
  const proj = (x, z) => { const r = projeter(piste, x, z, indice); indice = r.i; return r; };

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xd3e6ee, 80 * ctx.QUALITE.vue, 520 * ctx.QUALITE.vue);
  const ciel = outils.creerCiel(scene, { nuages: 14, graineNuages: 31 });
  const mer = outils.creerMer(scene, { opacite: 0.8 });
  const lum = outils.lumieres(scene, { portee: 42 });

  // --- Terrain en ruban le long de la piste ---
  const colonnes = [-70, -52, -40, -31, -24, -18, -14, -11, -9, -7.8, -6.8, -5.8, -4.8, -3.8, -2.6, -1.3, 0, 1.3, 2.6, 3.8, 5, 6.5, 8, 10, 12.5, 15.5, 19, 23, 28, 34, 42, 52, 64, 78];
  const lignes = [];
  for (let s = -piste.marge; s <= L + piste.marge; s += 2) lignes.push(s);
  const nc = colonnes.length, nr = lignes.length;
  const pos = new Float32Array(nr * nc * 3), col = new Float32Array(nr * nc * 3), idx = [];
  const c = new THREE.Color(), cMouille = new THREE.Color(0xc4a875), cSable = new THREE.Color(0xf0d9a4), cPiste = new THREE.Color(0xe2c890),
    cFond = new THREE.Color(0x6fb3a8), cHerbe = new THREE.Color(0x9bb25a), cDune = new THREE.Color(0xe8cf96);
  lignes.forEach((s, r) => colonnes.forEach((l, k) => {
    const p = pointPiste(piste, s, l), h = hauteurSL(s, l), v = (r * nc + k) * 3;
    pos[v] = p.x; pos[v + 1] = h; pos[v + 2] = p.z;
    if (h < -0.15) c.copy(cMouille).lerp(cFond, Math.min(1, (-h - 0.15) / 1.5));
    else if (h < 0.3) c.copy(cMouille).lerp(cSable, (h + 0.15) / 0.45);
    else if (Math.abs(l) < DEMI_COULOIR + 0.3) c.copy(cPiste);
    else if (h > 2.6) c.copy(cDune).lerp(cHerbe, Math.min(1, (h - 2.6) / 1.2) * (0.5 + bruit(s * 0.2, l * 0.2) * 0.6));
    else c.copy(cSable);
    col[v] = c.r; col[v + 1] = c.g; col[v + 2] = c.b;
    if (r < nr - 1 && k < nc - 1) {
      const i00 = r * nc + k, i01 = i00 + 1, i10 = i00 + nc, i11 = i10 + 1;
      idx.push(i00, i01, i10, i10, i01, i11);
    }
  }));
  const geoT = new THREE.BufferGeometry();
  geoT.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geoT.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geoT.setIndex(idx); geoT.computeVertexNormals();
  const terrain = new THREE.Mesh(geoT, new THREE.MeshLambertMaterial({ vertexColors: true }));
  terrain.receiveShadow = true;
  scene.add(terrain);

  // --- Écume au bord de l'eau (ruban animé) ---
  const ecume = (() => {
    const lc = [-9.4, -8.2, -7.0, -5.8], p = [], uv = [], ix = [];
    lignes.forEach((s, r) => lc.forEach((l, k) => {
      const q = pointPiste(piste, s, l); p.push(q.x, 0.035, q.z); uv.push(s, k / (lc.length - 1));
      if (r < lignes.length - 1 && k < lc.length - 1) { const a = r * lc.length + k; ix.push(a, a + 1, a + lc.length, a + lc.length, a + 1, a + lc.length + 1); }
    }));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix);
    const m = new THREE.ShaderMaterial({
      uniforms: { temps: { value: 0 } }, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float temps; varying vec2 vUv;
        void main(){ float vague = 0.5 + 0.32 * sin(temps * 0.9 + vUv.x * 0.05) + 0.08 * sin(vUv.x * 0.31 + temps * 1.7);
          float bord = smoothstep(vague - 0.16, vague, vUv.y) * (1.0 - smoothstep(vague, vague + 0.05, vUv.y));
          float trous = 0.65 + 0.35 * sin(vUv.x * 2.3 + vUv.y * 9.0 + temps * 0.6) * sin(vUv.x * 0.9 - temps * 0.4);
          gl_FragColor = vec4(vec3(1.0), bord * trous * 0.75); }`,
    });
    const e = new THREE.Mesh(g, m); e.renderOrder = 2; scene.add(e);
    return m;
  })();

  // --- Couloir : piquets et cordes des deux côtés ---
  const piquets = [], lotC = new outils.Lot();
  for (let s = -4; s <= L + 10; s += 6) for (const l of [-DEMI_COULOIR - 0.1, DEMI_COULOIR + 0.1]) {
    const p = pointPiste(piste, s, l); piquets.push({ x: p.x, y: hauteurSL(s, l) - 0.1, z: p.z, ry: -p.th });
  }
  for (let k = 0; k + 2 < piquets.length; k++) {
    const a = piquets[k], b = piquets[k + 2];
    const dx = b.x - a.x, dz = b.z - a.z, dy = b.y - a.y, lg = Math.hypot(dx, dz);
    lotC.ajouter(new THREE.BoxGeometry(0.05, 0.05, lg), 0xe8e0c8, outils.M4((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.85, (a.z + b.z) / 2, Math.atan2(dx, dz), 1, -Math.atan2(dy, lg), 0));
  }
  scene.add(lotC.maillage(outils.MAT.couleurs(), false));
  {
    const l = new outils.Lot();
    l.cylindre(0.07, 0.08, 1.1, 0x9c7a50, 0, 0.55, 0, 6);
    l.cylindre(0.09, 0.09, 0.12, 0xd9534f, 0, 0.95, 0, 6);
    scene.add(outils.instancier(outils.fusionner(l.items), piquets));
  }

  // --- Arches des points de contrôle, barrières, départ et arrivée ---
  const lot = new outils.Lot(), bois = 0x9c7a50, boisF = 0x6e5236;
  const arche = (s, texte, couleurs) => {
    for (const l of [-4.4, 4.4]) { const p = pointPiste(piste, s, l); lot.cylindre(0.22, 0.28, 4.4, bois, p.x, hauteurSL(s, l) + 2.0, p.z, 7); }
    const p = pointPiste(piste, s, 0), y = hauteurSL(s, 0);
    lot.boite(9.6, 0.32, 0.32, boisF, p.x, y + 4.25, p.z, -p.th);
    const tex = outils.texturePanneau([{ texte, taille: 64 }], { l: 512, h: 128, y0: 66, fond: couleurs });
    const b = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.05), new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
    b.position.set(p.x, y + 3.55, p.z); b.rotation.y = -p.th;
    scene.add(b);
  };
  arche(0, 'Départ', '#2c7da0');
  const barrieres = S.map((s, k) => {
    arche(s, `Contrôle ${k + 1}`, '#c0703a');
    const pivot = new THREE.Group(), bras = new THREE.Group();
    const p = pointPiste(piste, s, -DEMI_COULOIR - 0.1);
    pivot.position.set(p.x, hauteurSL(s, -DEMI_COULOIR) + 1.0, p.z); pivot.rotation.y = -p.th;
    const lb = new outils.Lot();
    for (let i = 0; i < 8; i++) lb.cylindre(0.08, 0.08, 0.9, i % 2 ? 0xffffff : 0xd9483b, 0.45 + i * 0.9, 0, 0, 8, 0, 0, Math.PI / 2);
    lb.boite(0.5, 0.5, 0.06, 0xf2c14e, DEMI_COULOIR + 0.1, 0, 0.1);
    bras.add(lb.maillage());
    pivot.add(bras); scene.add(pivot);
    // socle de la barrière
    lot.boite(0.5, 1.1, 0.5, 0xd9483b, p.x, hauteurSL(s, -DEMI_COULOIR) + 0.45, p.z, -p.th);
    return { s, ordre: k, ouverte: false, anim: 0, attente: null, arme: true, enCours: false, bras };
  });
  arche(L, 'Arrivée', '#2f8f5b');
  // ligne d'arrivée en damier
  {
    const tex = outils.textureCanvas(256, 32, (g, l, h) => { for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#111' : '#f5f5f5'; g.fillRect(i * 16, j * 16, 16, 16); } });
    for (const s of [0, L]) {
      const p = pointPiste(piste, s, 0);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2 * DEMI_COULOIR, 0.9), new THREE.MeshLambertMaterial({ map: tex, transparent: true, opacity: s ? 1 : 0.6 }));
      m.rotation.x = -Math.PI / 2; m.rotation.z = -p.th; m.position.set(p.x, hauteurSL(s, 0) + 0.03, p.z);
      scene.add(m);
    }
  }
  // château de sable et symbole, au-delà de l'arrivée
  const fin = pointPiste(piste, L + 7, 0), yFin = hauteurSL(L + 7, 0);
  lot.cylindre(1.8, 2.2, 0.8, 0xe6c88c, fin.x, yFin + 0.3, fin.z, 10);
  lot.cylindre(1.1, 1.3, 0.9, 0xe6c88c, fin.x, yFin + 1.1, fin.z, 10);
  for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; lot.cylindre(0.22, 0.26, 0.5, 0xdcbd80, fin.x + Math.cos(a) * 1.85, yFin + 0.95, fin.z + Math.sin(a) * 1.85, 6); }
  const texSymbole = outils.textureCanvas(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(255,240,180,.95)'); gr.addColorStop(1, 'rgba(255,200,80,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#7a4d00'; g.font = '700 84px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Σ', 64, 66);
  });
  const symbole = new THREE.Sprite(new THREE.SpriteMaterial({ map: texSymbole, transparent: true, depthWrite: false }));
  symbole.position.set(fin.x, yFin + 2.6, fin.z); symbole.scale.set(1.4, 1.4, 1);
  scene.add(symbole);
  // rochers qui ferment la plage derrière le départ et après l'arrivée
  const rochers = [];
  for (const s0 of [-9, L + 16]) for (let l = -9; l <= 12; l += 1.6) { const p = pointPiste(piste, s0 + Math.sin(l) * 1.5, l); rochers.push({ x: p.x, y: hauteurSL(s0, l) - 0.4, z: p.z, ry: l * 1.7, s: 1.3 + Math.abs(Math.sin(l * 3.1)) * 1.4 }); }
  // décor : parasols, poste de sauveteur, coquillages, palmiers, rochers épars, voilier
  const hz = outils.creerHasard(Math.floor(ctx.hasard.r() * 1e6));
  for (let k = 0; k < 7; k++) {
    const s = 25 + k * 45 + hz.r() * 20, l = 7 + hz.r() * 6, p = pointPiste(piste, s, l), y = hauteurSL(s, l);
    lot.cylindre(0.04, 0.04, 2.3, 0xeeeeee, p.x, y + 1.1, p.z, 5);
    lot.ajouter(new THREE.ConeGeometry(1.4, 0.6, 8), [0xe4572e, 0x29a19c, 0xf3a712, 0x6a4c93][k % 4], outils.M4(p.x, y + 2.3, p.z, hz.r()));
    lot.boite(0.7, 0.08, 1.6, [0x29a19c, 0xf3a712][k % 2], p.x + 1, y + 0.15, p.z, hz.r() * 3);
  }
  {
    const s = L * 0.55, p = pointPiste(piste, s, 9), y = hauteurSL(s, 9);
    for (const [dx, dz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) lot.boite(0.15, 2.6, 0.15, 0xf4efe6, p.x + dx, y + 1.3, p.z + dz);
    lot.boite(2.4, 1.3, 2.4, 0xd9483b, p.x, y + 3.2, p.z);
    lot.ajouter(new THREE.ConeGeometry(1.9, 0.9, 4), 0xf4efe6, outils.M4(p.x, y + 4.3, p.z, Math.PI / 4));
  }
  scene.add(lot.maillage());
  const palmiers = [], coquillages = [];
  for (let k = 0; k < 200 && palmiers.length < 70; k++) {
    const s = -40 + hz.r() * (L + 80), l = 9 + hz.r() * 40, p = pointPiste(piste, s, l);
    palmiers.push({ x: p.x, y: hauteurSL(s, l) - 0.2, z: p.z, ry: hz.r() * 6, s: 0.8 + hz.r() * 0.5 });
  }
  for (let k = 0; k < 40; k++) { const s = hz.r() * L, l = 5 + hz.r() * 14, p = pointPiste(piste, s, l); rochers.push({ x: p.x, y: hauteurSL(s, l) - 0.35, z: p.z, ry: hz.r() * 6, s: 0.4 + hz.r() * 0.9 }); }
  for (let k = 0; k < 14; k++) { const s = hz.r() * L, l = -16 - hz.r() * 10, p = pointPiste(piste, s, l); rochers.push({ x: p.x, y: -0.9, z: p.z, ry: hz.r() * 6, s: 1.2 + hz.r() * 1.4 }); }
  for (let k = 0; k < 160; k++) { const s = hz.r() * L, l = (hz.r() < 0.5 ? -1 : 1) * (2 + hz.r() * 8), p = pointPiste(piste, s, l); if (l < -6) continue; coquillages.push({ x: p.x, y: hauteurSL(s, l) + 0.02, z: p.z, ry: hz.r() * 6, s: 0.6 + hz.r() * 0.8 }); }
  scene.add(outils.instancier(outils.geoPalmier(), palmiers));
  scene.add(outils.instancier(outils.geoRocher(9), rochers));
  {
    const g = new THREE.IcosahedronGeometry(0.07, 0); g.scale(1, 0.4, 1.3);
    const im = new THREE.InstancedMesh(outils.fusionner([{ g, c: 0xffffff }]), outils.MAT.couleurs(), coquillages.length);
    const couleurs = [0xfff3e2, 0xf7c6a3, 0xe8a87c, 0xfde2e4], cc = new THREE.Color();
    coquillages.forEach((q, k) => { im.setMatrixAt(k, outils.M4(q.x, q.y, q.z, q.ry, q.s)); im.setColorAt(k, cc.set(couleurs[k % 4])); });
    scene.add(im);
  }
  const voilier = (() => {
    const l = new outils.Lot();
    l.boite(1.4, 0.7, 5, 0xf4efe6, 0, 0.35, 0);
    l.cylindre(0.06, 0.06, 6, 0x8a6a3e, 0, 3.5, 0, 5);
    const voile = new THREE.BufferGeometry(); voile.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.9, -0.2, 0, 6.3, -0.1, 0, 0.9, -2.6], 3));
    l.ajouter(voile, 0xffffff);
    const v2 = new THREE.BufferGeometry(); v2.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.9, 0.2, 0, 5.6, 0.1, 0, 0.9, 2.2], 3));
    l.ajouter(v2, 0xf2c14e);
    const m = l.maillage(); m.material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const p = pointPiste(piste, L * 0.3, -170); m.position.set(p.x, 0, p.z); m.scale.setScalar(2.2);
    scene.add(m); return m;
  })();
  // goélands : deux triangles qui battent des ailes
  const goelands = [];
  {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.2, -1, 0.25, 0, 0, 0, -0.25, 0, 0, 0.2, 0, 0, -0.25, 1, 0.25, 0], 3));
    g.computeVertexNormals();
    const m = new THREE.MeshBasicMaterial({ color: 0xf8f8f8, side: THREE.DoubleSide });
    for (let k = 0; k < 5; k++) { const o = new THREE.Mesh(g, m); o.userData = { r: 14 + k * 6, h: 11 + k * 2, v: 0.25 + k * 0.05, s: L * (0.15 + k * 0.17), p: k * 1.3 }; scene.add(o); goelands.push(o); }
  }

  // --- Collisions : rester dans le couloir, ne pas passer une barrière fermée ---
  const limite = DEMI_COULOIR - 0.12;
  function collision(p, avant, rayon) {
    const r = proj(p.x, p.z);
    const pt = pointPiste(piste, r.s, 0);
    const dx = Math.sin(pt.th), dz = -Math.cos(pt.th), rx = Math.cos(pt.th), rz = Math.sin(pt.th);
    const lim = limite - rayon;
    if (Math.abs(r.l) > lim) { const e = r.l - Math.sign(r.l) * lim; p.x -= rx * e; p.z -= rz * e; }
    const prochaine = barrieres.find(b => !b.ouverte);
    const sMax = prochaine ? prochaine.s - 0.12 - rayon : L + 12;
    if (r.s > sMax) { p.x -= dx * (r.s - sMax); p.z -= dz * (r.s - sMax); }
    if (r.s < -3) { p.x += dx * (-3 - r.s); p.z += dz * (-3 - r.s); }
    void avant;
  }

  // --- Déroulement ---
  let phase = 'attente', compte = 0, restant = regles.tempsLimite, essai = 1, tAnim = 0, dernierTic = -1;
  const passes = () => barrieres.filter(b => b.ouverte).length;
  const chronoTexte = () => `${ctx.formatTemps(Math.ceil(restant))}<small>Points de contrôle : ${passes()} / ${barrieres.length}${essai > 1 ? ` · essai ${essai}` : ''}</small>`;
  const depart = (() => { const p = pointPiste(piste, 1.5, 0); return { x: p.x, z: p.z, yaw: -p.th }; })();

  function lancerCompte() {
    phase = 'compte'; compte = 3.999; dernierTic = 4;
    monde.facteurVitesse = 0;
    ctx.chrono(chronoTexte());
  }
  function reinitialiser() {
    for (const b of barrieres) { b.ouverte = false; b.anim = 0; b.bras.rotation.z = 0; b.attente = null; b.arme = true; b.enCours = false; }
    restant = regles.tempsLimite;
    indice = piste.marge;
    joueur.pos.set(depart.x, 0, depart.z); joueur.yaw = depart.yaw; joueur.pitch = 0;
  }
  async function tempsEcoule() {
    phase = 'echec'; restant = 0;
    ctx.annulerQuestion();
    ctx.invite(null);
    sons.mauvaise();
    ctx.chrono(chronoTexte(), true);
    await ctx.info({
      titre: 'Temps écoulé !',
      html: `<p>Tu as franchi ${passes()} point${passes() > 1 ? 's' : ''} de contrôle sur ${barrieres.length}. Les barrières se referment : la course recommence au départ, avec ${ctx.formatTemps(regles.tempsLimite)} au chronomètre.</p><p class="petit">Tes réponses comptent quand même dans ton carnet.</p>`,
      boutons: [{ texte: 'Recommencer la course', principal: true }],
    });
    if (phase !== 'echec') return;
    essai++;
    reinitialiser();
    lancerCompte();
  }
  async function poserQuestion(b) {
    if (b.enCours || b.ouverte || phase !== 'course') return;
    b.enCours = true;
    const essaiQuestion = essai;
    const r = await ctx.question({
      notion: ctx.def.notion, niveau: regles.niveaux[b.ordre] ?? 3, q: b.attente,
      info: `Point de contrôle ${b.ordre + 1} sur ${barrieres.length}`, texteErreur: `−${regles.penalite} s au chronomètre.`,
      onMauvaise: () => { if (phase === 'course') { restant -= regles.penalite; ctx.flashPenalite(`−${regles.penalite} s`); } },
    });
    b.enCours = false;
    if (essaiQuestion !== essai || phase !== 'course') return;     // la course a recommencé entre-temps
    if (r.juste) {
      b.ouverte = true; b.attente = null; b.anim = 0;
      sons.grille();
      ctx.message(passes() < barrieres.length ? `Contrôle ${b.ordre + 1} franchi !` : 'Dernier contrôle franchi : fonce vers l’arrivée !', 2000);
    } else if (r.annule && !r.force) {
      b.attente = r.q || b.attente;
      b.arme = false;
    }
  }

  const monde = {
    id: 'plage', scene, ambiance: 'plage', sol: 'sable', facteurVitesse: 1,
    hauteur: (x, z) => { const r = proj(x, z); return hauteurSL(r.s, r.l); },
    collision,
    depart,
    consigne: `<p>Cours jusqu'à l'arrivée avant la fin du temps : <b>${ctx.formatTemps(regles.tempsLimite)}</b>. ${barrieres.length} barrières ferment la piste ; chacune se lève avec une bonne réponse sur les <b>sommations</b> (notation sigma, formules, sommes de Riemann).</p>
      <p>Chaque mauvaise réponse retire <b>${regles.penalite} secondes</b> au temps restant, puis une nouvelle question s'affiche. Le temps continue de filer pendant les questions !</p>
      <p>Si le temps s'écoule, tu recommences la course depuis le départ.</p>
      <p class="petit">Garde un crayon et une feuille à portée de main pour les calculs.</p>`,
    texteDepart: 'Prêt, pas prêt…',
    demarrer() { lancerCompte(); },
    maj(dt) {
      tAnim += dt;
      ciel.maj(dt, ctx.camera); mer.maj(dt); lum.suivre(joueur.pos);
      ecume.uniforms.temps.value = tAnim;
      symbole.position.y = yFin + 2.6 + Math.sin(tAnim * 2) * 0.15;
      voilier.position.x += Math.sin(tAnim * 0.05) * dt * 0.8; voilier.rotation.z = Math.sin(tAnim * 0.7) * 0.04;
      for (const o of goelands) {
        const u = o.userData, a = tAnim * u.v + u.p, p = pointPiste(piste, Math.min(L, Math.max(0, u.s + Math.sin(a * 0.3) * 30)), -6);
        o.position.set(p.x + Math.cos(a) * u.r, u.h + Math.sin(a * 2) * 0.8, p.z + Math.sin(a) * u.r);
        o.rotation.y = -a; o.scale.y = 0.5 + 0.9 * Math.abs(Math.sin(tAnim * 5 + u.p));
      }
      for (const b of barrieres) if (b.ouverte && b.anim < 1) { b.anim = Math.min(1, b.anim + dt / 0.8); b.bras.rotation.z = 1.45 * b.anim * b.anim * (3 - 2 * b.anim); }
      if (phase === 'compte') {
        if (!ctx.enJeu()) return;
        compte -= dt;
        const n = Math.ceil(compte);
        if (n !== dernierTic) {
          dernierTic = n;
          if (n > 0) { ctx.message(String(n), 800); sons.tic(); }
          else { ctx.message('Partez !', 1100); sons.depart(); phase = 'course'; monde.facteurVitesse = 1; }
        }
        return;
      }
      if (phase !== 'course') return;
      restant -= dt;
      if (restant <= 10 && Math.ceil(restant) !== dernierTic && restant > 0) { dernierTic = Math.ceil(restant); sons.tic(true); }
      ctx.chrono(chronoTexte(), restant <= 30);
      if (restant <= 0) { tempsEcoule(); return; }
      if (!ctx.peutBouger()) return;
      const r = proj(joueur.pos.x, joueur.pos.z);
      for (const b of barrieres) if (!b.arme && r.s < b.s - 3) b.arme = true;
      const prochaine = barrieres.find(b => !b.ouverte);
      if (prochaine) {
        const d = prochaine.s - r.s;
        if (d < 1.4 && prochaine.arme) { poserQuestion(prochaine); return; }
        ctx.invite(d < 3 ? `Répondre pour lever la barrière ${prochaine.ordre + 1}` : null);
      } else if (r.s >= L) {
        phase = 'fini'; ctx.invite(null);
        ctx.reussir({ temps: regles.tempsLimite - restant, essais: essai });
      } else ctx.invite(null);
    },
    agir() {
      const prochaine = barrieres.find(b => !b.ouverte);
      if (!prochaine || phase !== 'course') return;
      const r = proj(joueur.pos.x, joueur.pos.z);
      if (prochaine.s - r.s < 3) poserQuestion(prochaine);
    },
    cheminAuto() {
      const r = projeter(piste, joueur.pos.x, joueur.pos.z, null), pts = [];
      for (let s = Math.max(0, r.s) + 3; s < L + 4; s += 3) { const p = pointPiste(piste, s, 0); pts.push({ x: p.x, z: p.z }); }
      return pts;
    },
    carte(g, l, h) {
      const xs = piste.pts.map(p => p.x), zs = piste.pts.map(p => p.z);
      const x0 = Math.min(...xs) - 30, x1 = Math.max(...xs) + 30, z0 = Math.min(...zs) - 10, z1 = Math.max(...zs) + 10;
      const k = Math.min(l / (x1 - x0), h / (z1 - z0)), X = x => (x - x0) * k + (l - (x1 - x0) * k) / 2, Z = z => (z - z0) * k;
      g.fillStyle = '#0d6a80'; g.fillRect(0, 0, l, h);
      g.strokeStyle = '#f0d9a4'; g.lineWidth = Math.max(3, 2 * DEMI_COULOIR * k + 6); g.beginPath();
      piste.pts.forEach((p, n) => (n ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z)))); g.stroke();
      for (const b of barrieres) { const p = pointPiste(piste, b.s, 0); g.fillStyle = b.ouverte ? '#47c27a' : '#ff5a3c'; g.fillRect(X(p.x) - 6, Z(p.z) - 2, 12, 4); }
      for (const s of [0, L]) { const p = pointPiste(piste, s, 0); g.fillStyle = '#fff'; g.fillRect(X(p.x) - 7, Z(p.z) - 1.5, 14, 3); }
      outils.dessinerJoueurCarte(g, X(joueur.pos.x), Z(joueur.pos.z));
    },
    detruire() { phase = 'fini'; ctx.chrono(null); ctx.invite(null); },
    // pour les tests
    piste, barrieres,
    get restant() { return restant; },
  };
  return monde;
}

export default { id: 'plage', creer };
