// =====================================================================================================================
// epreuve3-marecage.js — Épreuve 3 : le pont des marécages (intégrale définie, théorème fondamental, propriétés).
// Un pont de bois traverse un marais brumeux, vers le nord (−z). Entre deux paliers, une rangée de six planches
// numérotées de 1 à 6 : une seule est solide, celle qui porte le numéro de la bonne réponse. Bonne réponse : la planche
// s'allume en vert et les cinq autres tombent à l'eau. Mauvaise réponse : on marche sur la planche choisie, elle cède,
// plouf ; on remonte sur le palier, la rangée est réparée et une nouvelle question s'affiche aussitôt.
// Pas de compte à rebours : le temps de la traversée est simplement noté.
//
// Ce module n'importe rien : Three.js et les outils du jeu arrivent par `ctx` (voir creerContexte dans commun.js).
// planPont est une fonction pure, testée dans Node.
// =====================================================================================================================

/* --------------------------------------------- Plan du pont (logique pure) --------------------------------------- */

export const PONT = {
  pas: 5,             // un palier et une rangée de planches
  palier: 2.4,        // longueur d'un palier (m)
  planche: 1.2,       // largeur d'une planche
  pasX: 1.35,         // d'un centre de planche au suivant (planche + jour de 15 cm)
  demi: 4.05,         // demi-largeur praticable
  y: 0.6,             // dessus du tablier
  berge: 8.6,         // limite sud (z) du ponton de départ
  fin: 7,             // longueur de la plateforme d'arrivée
};

// Rangée j : de zAvant (côté sud, où l'on arrive) à zArriere ; les planches k = 0…5 sont centrées en xPlanche[k]
export function planPont(n) {
  const rangees = Array.from({ length: n }, (_, j) => ({ j, zAvant: -PONT.pas * j - PONT.palier, zArriere: -PONT.pas * (j + 1) }));
  const zFin = -PONT.pas * n;
  return { rangees, zFin, zPiedestal: zFin - 4, xPlanche: [0, 1, 2, 3, 4, 5].map(k => (k - 2.5) * PONT.pasX) };
}

/* --------------------------------------------- Le monde de l'épreuve --------------------------------------------- */

function creer(ctx) {
  const { THREE, regles, outils, sons, joueur } = ctx;
  const { clamp, lerp, lisse, M4 } = outils;
  const N = regles.rangees, plan = planPont(N), Y = PONT.y;
  const { zFin, zPiedestal, xPlanche } = plan;
  const hz = outils.creerHasard(Math.floor(ctx.hasard.r() * 1e6));
  const bruit = outils.creerBruit(777);
  const vue = ctx.QUALITE.vue;

  const scene = new THREE.Scene();
  const brume = new THREE.Color(0x6e7b69);
  scene.background = brume;
  scene.fog = new THREE.Fog(brume, 3, 50 * vue);
  const lum = outils.lumieres(scene, { ciel: 0xc4d3bd, sol: 0x2f3320, hemi: 0.95, couleur: 0xe6dcc0, intensite: 1.0, portee: 24 });

  // --- Eau sombre : plan brillant, petites rides qui glissent (carte de normales dessinée au hasard) ---
  const texRides = (() => {
    const n = 128, hauteurs = new Float32Array(n * n), hr = outils.creerHasard(9);
    const b = outils.creerBruit(31);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) hauteurs[j * n + i] = b(i / n * 8, j / n * 8) * 0.7 + hr.r() * 0.04;
    return outils.textureCanvas(n, n, (g) => {
      const img = g.createImageData(n, n);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const hx = hauteurs[j * n + (i + 1) % n] - hauteurs[j * n + (i + n - 1) % n], hy = hauteurs[((j + 1) % n) * n + i] - hauteurs[((j + n - 1) % n) * n + i];
        const nx = -hx * 4, ny = -hy * 4, nz = 1, l = Math.hypot(nx, ny, nz), o = (j * n + i) * 4;
        img.data[o] = (nx / l * 0.5 + 0.5) * 255; img.data[o + 1] = (ny / l * 0.5 + 0.5) * 255; img.data[o + 2] = (nz / l * 0.5 + 0.5) * 255; img.data[o + 3] = 255;
      }
      g.putImageData(img, 0, 0);
    }, { repete: [40, 40] });
  })();
  texRides.colorSpace = THREE.NoColorSpace;
  const eau = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), new THREE.MeshPhongMaterial({
    color: 0x27311f, specular: 0x7d8c70, shininess: 70, normalMap: texRides, normalScale: new THREE.Vector2(0.35, 0.35), transparent: true, opacity: 0.93,
  }));
  eau.rotation.x = -Math.PI / 2; eau.position.set(0, 0, (zFin - 10) / 2); eau.renderOrder = 1;
  scene.add(eau);

  // --- Fond du marais, îlots de boue, berges (un seul maillage à couleurs de sommets) ---
  const zSud = 16, zNord = zFin - PONT.fin - 22;
  const sol = (x, z) => {
    const n = bruit(x * 0.07, z * 0.07), ax = Math.abs(x);
    let h = -0.95 + n * 0.85 + lisse(0.6, 0.82, n) * lisse(8, 12, ax) * 1.1;
    h = lerp(-1.1, h, lisse(5, 8.5, ax));                                         // eau profonde sous le pont
    const berge = (d) => 0.25 + n * 0.25 + lisse(2, 16, d) * 1.2 * lisse(4, 14, ax);   // sous le ponton : plus bas que le tablier
    h = lerp(h, berge(z), lisse(-2, 0.5, z));                                     // berge de départ
    h = lerp(h, berge(zFin - PONT.fin - z), lisse(-2, 0.5, zFin - PONT.fin - z)); // berge d'arrivée
    return h;
  };
  {
    const g = new THREE.PlaneGeometry(150, zSud - zNord, 75, Math.round((zSud - zNord) / 2));
    g.rotateX(-Math.PI / 2); g.translate(0, 0, (zSud + zNord) / 2);
    const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
    const cFond = new THREE.Color(0x2b281b), cBoue = new THREE.Color(0x4a3f28), cMousse = new THREE.Color(0x56643a), cHerbe = new THREE.Color(0x6b7a43);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), h = sol(x, z);
      p.setY(i, h);
      if (h < -0.05) c.copy(cFond); else if (h < 0.3) c.copy(cBoue).lerp(cMousse, (h + 0.05) / 0.35); else c.copy(cMousse).lerp(cHerbe, Math.min(1, (h - 0.3) * 1.5) * bruit(x * 0.3, z * 0.3));
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
    m.receiveShadow = true; scene.add(m);
  }

  // --- Le pont : ponton de départ, paliers, plateforme d'arrivée, pilotis, garde-corps, lanternes ---
  const lot = new outils.Lot(), bois = 0x7a5c3c, boisF = 0x5b4329, boisC = 0x8d6b45, corde = 0xcbb68e;
  const lanternes = [];
  const tablier = (z0, z1, gardeCorps = true) => {     // de z0 (sud) à z1 (nord), z1 < z0
    const lg = z0 - z1, zc = (z0 + z1) / 2, larg = 2 * PONT.demi + 0.2;
    for (let i = 0; i < Math.round(lg / 0.3); i++) lot.boite(larg, 0.1, 0.28, i % 3 ? bois : boisC, 0, Y - 0.05, z0 - 0.15 - i * lg / Math.round(lg / 0.3), 0, 0, (hz.r() - 0.5) * 0.01);
    for (const x of [-PONT.demi + 0.1, PONT.demi - 0.1]) lot.boite(0.22, 0.24, lg, boisF, x, Y - 0.2, zc);
    for (const x of [-PONT.demi, 0, PONT.demi]) for (const z of [z0 - 0.15, z1 + 0.15]) lot.cylindre(0.13, 0.15, 2.4, boisF, x, Y - 1.3, z, 6);
    if (!gardeCorps) return;
    for (const s of [-1, 1]) {
      const x = s * (PONT.demi + 0.08), n = Math.max(2, Math.round(lg / 1.2));
      for (let i = 0; i <= n; i++) lot.cylindre(0.05, 0.06, 1.05, boisF, x, Y + 0.5, z0 - 0.1 - i * (lg - 0.2) / n, 6);
      lot.boite(0.05, 0.05, lg - 0.2, corde, x, Y + 0.92, zc);
      lot.boite(0.04, 0.04, lg - 0.2, corde, x, Y + 0.52, zc);
      lanternes.push({ x, y: Y + 1.18, z: z0 - 0.1 }, { x, y: Y + 1.18, z: z1 + 0.1 });
    }
  };
  tablier(PONT.berge + 0.4, 0);
  for (const rg of plan.rangees) tablier(rg.zAvant + PONT.palier, rg.zAvant);
  tablier(zFin, zFin - PONT.fin);
  for (const l of lanternes) { lot.boite(0.16, 0.2, 0.16, 0x3a2c1c, l.x, l.y - 0.02, l.z); lot.boite(0.11, 0.13, 0.11, 0xffd27a, l.x, l.y, l.z); }
  // poutres sous les rangées (les planches reposent dessus)
  for (const rg of plan.rangees) for (const z of [rg.zAvant - 0.1, rg.zArriere + 0.1]) lot.boite(2 * PONT.demi + 0.2, 0.16, 0.2, boisF, 0, Y - 0.13, z);
  // panneau de départ
  {   // à gauche du ponton, hors du tablier, tourné vers le joueur qui arrive
    const x = -PONT.demi - 1.4, z = -0.2, ry = 0.4, dx = Math.cos(ry) * 1.1, dz = -Math.sin(ry) * 1.1;
    lot.cylindre(0.08, 0.09, 3.2, boisF, x - dx, Y + 0.5, z - dz, 6);
    lot.cylindre(0.08, 0.09, 3.2, boisF, x + dx, Y + 0.5, z + dz, 6);
    const tex = outils.texturePanneau([{ texte: 'Le pont des marécages', taille: 46 }, { texte: 'Une seule planche est solide…', taille: 30, gras: false }], { l: 512, h: 200, y0: 72, fond: '#5e4a33' });
    const pan = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 0.9), new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
    pan.position.set(x, Y + 1.7, z); pan.rotation.y = ry; scene.add(pan);
  }
  // piédestal d'arrivée
  lot.cylindre(0.75, 0.9, 0.35, 0x8e8a7c, 0, Y + 0.17, zPiedestal, 10);
  lot.cylindre(0.42, 0.5, 1.0, 0xa29d8e, 0, Y + 0.85, zPiedestal, 10);
  lot.cylindre(0.62, 0.55, 0.16, 0x8e8a7c, 0, Y + 1.42, zPiedestal, 10);
  scene.add(lot.maillage());

  // --- Les planches : un maillage instancié (48 planches) et leurs numéros peints (un maillage par numéro) ---
  const texBois = outils.textureCanvas(64, 256, (g, l, h) => {
    g.fillStyle = '#9a7650'; g.fillRect(0, 0, l, h);
    const hb = outils.creerHasard(4);
    for (let i = 0; i < 26; i++) { g.strokeStyle = `rgba(60,36,16,${0.12 + hb.r() * 0.2})`; g.lineWidth = 1 + hb.r() * 2; const x = hb.r() * l; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + (hb.r() - 0.5) * 14, h * 0.3, x + (hb.r() - 0.5) * 14, h * 0.7, x + (hb.r() - 0.5) * 8, h); g.stroke(); }
    g.fillStyle = 'rgba(40,24,10,.35)'; g.fillRect(0, 0, 3, h); g.fillRect(l - 3, 0, 3, h);
    for (let i = 0; i < 2; i++) { g.fillStyle = '#3a2a1a'; g.beginPath(); g.arc(l / 2 + (i ? 12 : -12), i ? h - 10 : 10, 3, 0, 7); g.fill(); }
  });
  const planches = new THREE.InstancedMesh(new THREE.BoxGeometry(PONT.planche, 0.08, PONT.pas - PONT.palier - 0.06), new THREE.MeshLambertMaterial({ map: texBois }), N * 6);
  planches.castShadow = true; planches.receiveShadow = true;
  const etats = [];
  const blanc = new THREE.Color(1, 1, 1), VERT = new THREE.Color(0.55, 1.45, 0.6);
  plan.rangees.forEach((rg, j) => xPlanche.forEach((x, k) => {
    const teinte = 0.82 + hz.r() * 0.3;
    etats.push({ j, k, x, z: (rg.zAvant + rg.zArriere) / 2, etat: 'ok', t: 0, delai: 0, sens: hz.r() < 0.5 ? -1 : 1, teinte, couleur: new THREE.Color(teinte, teinte * 0.97, teinte * 0.92) });
  }));
  const texNumero = k => outils.textureCanvas(128, 128, (g) => {
    g.fillStyle = 'rgba(238,228,200,.92)'; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.fill();
    g.strokeStyle = 'rgba(70,45,20,.8)'; g.lineWidth = 6; g.stroke();
    g.fillStyle = '#3b2612'; g.font = '800 86px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(k + 1), 64, 70);
  });
  const geoNum = new THREE.PlaneGeometry(0.62, 0.62);
  const numeros = [0, 1, 2, 3, 4, 5].map(k => {
    const m = new THREE.InstancedMesh(geoNum, new THREE.MeshLambertMaterial({ map: texNumero(k), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), N);
    m.renderOrder = 3; scene.add(m); return m;
  });
  const localNum = M4(0, 0.045, (PONT.pas - PONT.palier) / 2 - 0.5, 0, 1, -Math.PI / 2, 0);
  const cache = new THREE.Matrix4().makeScale(0, 0, 0);
  function placerPlanche(e, i) {
    let y = Y - 0.04, rx = 0, rz = 0, dz = 0, visible = true, couleur = e.couleur;
    const t = e.t - e.delai;
    if (e.etat === 'bonne') { couleur = e.vert || (e.vert = new THREE.Color()); e.vert.copy(e.couleur).lerp(VERT, Math.min(1, e.t / 0.5)); }
    if (e.etat === 'craque') { rx = Math.sin(e.t * 60) * 0.03; rz = Math.sin(e.t * 47) * 0.03; y -= 0.02 * Math.min(1, e.t * 3); }
    if ((e.etat === 'tombe' || e.etat === 'chute') && t > 0) {
      // chute libre jusqu'à l'eau, puis la planche s'enfonce ; celle du joueur penche peu et s'écarte de lui
      const chute = e.etat === 'chute';
      y -= 5 * t * t;
      const fond = -0.2 - Math.max(0, t - 0.35) * 0.7;
      if (y < fond) y = fond;
      rx = e.sens * Math.min(chute ? 0.45 : 1.1, t * (chute ? 1.5 : 2.2)); rz = e.sens * Math.min(chute ? 0.2 : 0.5, t * 0.8);
      if (chute) { rx = Math.abs(rx); dz = -Math.min(0.9, t * 1.5); }   // le bout où se tenait le joueur (au sud) plonge
      if (t > 2.4) { visible = false; e.etat = chute ? 'coulee' : 'cache'; }
    }
    if (e.etat === 'cache' || e.etat === 'coulee') visible = false;
    if (e.etat === 'repare') { const u = Math.min(1, e.t / 0.6); y = lerp(-0.7, Y - 0.04, u * u * (3 - 2 * u)); if (u >= 1) e.etat = 'ok'; }
    const m = visible ? M4(e.x, y, e.z + dz, 0, 1, rx, rz) : cache;
    planches.setMatrixAt(i, m);
    planches.setColorAt(i, couleur || blanc);
    numeros[e.k].setMatrixAt(e.j, visible ? m.clone().multiply(localNum) : cache);
  }
  etats.forEach(placerPlanche);
  scene.add(planches);
  let planchesSales = true;

  // --- Décor : roseaux, arbres morts, nénuphars, rochers ---
  const geoRoseaux = (() => {
    const l = new outils.Lot();
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4, r = 0.08 + (i % 3) * 0.06, hgt = 1.5 + (i % 4) * 0.25;
      const tige = new THREE.CylinderGeometry(0.012, 0.022, hgt, 4); tige.translate(0, hgt / 2, 0);
      l.ajouter(tige, i % 2 ? 0x6f7d3e : 0x7f8b49, M4(Math.cos(a) * r, 0, Math.sin(a) * r, a, 1, (i % 3 - 1) * 0.12, (i % 2 - 0.5) * 0.16));
      if (i % 2 === 0) l.cylindre(0.045, 0.045, 0.26, 0x5b3a1f, Math.cos(a) * r + (i % 2 - 0.5) * 0.16 * 0.5, hgt - 0.1, Math.sin(a) * r, 6);
      const feuille = new THREE.ConeGeometry(0.05, hgt * 0.8, 3); feuille.scale(1, 1, 0.3); feuille.translate(0, hgt * 0.4, 0);
      l.ajouter(feuille, 0x5f6e35, M4(Math.cos(a + 1) * r, 0, Math.sin(a + 1) * r, a, 1, 0.25, 0));
    }
    return outils.fusionner(l.items);
  })();
  const geoArbreMort = (() => {
    const l = new outils.Lot(), c = 0x5a5146;
    l.cylindre(0.12, 0.3, 5.5, c, 0, 2.6, 0, 6, 0, 0.06, 0.04);
    l.cylindre(0.05, 0.11, 2.4, c, 0.75, 3.6, 0, 5, 0, 0, -0.9);
    l.cylindre(0.04, 0.09, 1.9, c, -0.6, 4.3, 0.2, 5, 0.6, 0, 0.8);
    l.cylindre(0.03, 0.07, 1.5, c, 0.1, 4.6, -0.6, 5, 0, 0.9, 0);
    l.cylindre(0.025, 0.05, 1.1, c, 1.45, 4.35, 0, 4, 0, 0, -0.3);
    return outils.fusionner(l.items);
  })();
  const roseaux = [], arbres = [], feuilles = [], fleurs = [], rochers = [];
  const libre = (x, z) => Math.abs(x) > PONT.demi + 0.9 || z > PONT.berge + 1 || z < zFin - PONT.fin - 1;
  for (let i = 0; i < 260 && roseaux.length < 190; i++) {
    const cote = hz.r() < 0.5 ? -1 : 1, x = cote * (PONT.demi + 0.8 + Math.pow(hz.r(), 1.6) * 24), z = zNord + 10 + hz.r() * (zSud - zNord - 14);
    if (!libre(x, z)) continue;
    roseaux.push({ x, y: Math.max(-0.4, sol(x, z)) - 0.1, z, ry: hz.r() * 6, s: 0.8 + hz.r() * 0.6 });
  }
  for (let i = 0; i < 60 && arbres.length < 22; i++) {
    const x = (hz.r() < 0.5 ? -1 : 1) * (7 + hz.r() * 30), z = zNord + 8 + hz.r() * (zSud - zNord - 10);
    arbres.push({ x, y: Math.max(-0.6, sol(x, z)) - 0.2, z, ry: hz.r() * 6, s: 0.8 + hz.r() * 0.7 });
  }
  for (let i = 0; i < 300 && feuilles.length < 110; i++) {
    const x = (hz.r() - 0.5) * 34, z = zFin - 4 + hz.r() * (14 - zFin);
    if (Math.abs(x) < PONT.demi + 0.5 || sol(x, z) > -0.08) continue;
    const s = 0.6 + hz.r() * 0.8;
    feuilles.push({ x, y: 0.012, z, ry: hz.r() * 6, s });
    if (hz.r() < 0.25) fleurs.push({ x: x + 0.1, y: 0.06, z, ry: hz.r() * 6, s: 0.8 + hz.r() * 0.5 });
  }
  for (let i = 0; i < 30; i++) { const x = (hz.r() < 0.5 ? -1 : 1) * (6 + hz.r() * 24), z = zNord + 10 + hz.r() * (zSud - zNord - 14); rochers.push({ x, y: Math.max(-0.5, sol(x, z)) - 0.2, z, ry: hz.r() * 6, s: 0.4 + hz.r() * 0.8 }); }
  scene.add(outils.instancier(geoRoseaux, roseaux, outils.MAT.couleurs(), { teinte: true }));
  scene.add(outils.instancier(geoArbreMort, arbres));
  scene.add(outils.instancier(outils.geoRocher(5), rochers));
  {
    const g = new THREE.CylinderGeometry(0.42, 0.42, 0.02, 11, 1, false, 0.4, Math.PI * 2 - 0.5);
    scene.add(outils.instancier(outils.fusionner([{ g, c: 0x4c7536 }]), feuilles, outils.MAT.couleurs(), { ombres: false }));
    const f = new THREE.IcosahedronGeometry(0.09, 0); f.scale(1, 0.6, 1);
    scene.add(outils.instancier(outils.fusionner([{ g: f, c: 0xf2a6c8 }]), fleurs, outils.MAT.couleurs(), { ombres: false }));
  }

  // --- Lueurs : lanternes, lucioles, brume, symbole ∫ ---
  const texLueur = outils.textureCanvas(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 1, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  });
  {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(lanternes.flatMap(l => [l.x, l.y, l.z]), 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ map: texLueur, color: 0xffc860, size: 0.9, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8 })));
  }
  const nbLucioles = 60, lucioles = [];
  const posL = new Float32Array(nbLucioles * 3), colL = new Float32Array(nbLucioles * 3);
  for (let i = 0; i < nbLucioles; i++) lucioles.push({ x: (hz.r() - 0.5) * 26, y: 0.5 + hz.r() * 2.2, z: zFin - 6 + hz.r() * (14 - zFin), p: hz.r() * 10, v: 0.3 + hz.r() * 0.5 });
  const geoL = new THREE.BufferGeometry();
  geoL.setAttribute('position', new THREE.BufferAttribute(posL, 3)); geoL.setAttribute('color', new THREE.BufferAttribute(colL, 3));
  const pointsL = new THREE.Points(geoL, new THREE.PointsMaterial({ map: texLueur, size: 0.22, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  pointsL.frustumCulled = false; scene.add(pointsL);
  const texBrume = outils.textureCanvas(128, 64, (g) => {
    for (let k = 0; k < 9; k++) { const x = 20 + k * 11, gr = g.createRadialGradient(x, 34, 0, x, 34, 30); gr.addColorStop(0, 'rgba(225,232,220,.5)'); gr.addColorStop(1, 'rgba(225,232,220,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 64); }
  });
  const brumes = [];
  for (let k = 0; k < 10; k++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: texBrume, transparent: true, depthWrite: false, opacity: 0.22 + hz.r() * 0.15 }));
    s.position.set((hz.r() < 0.5 ? -1 : 1) * (6 + hz.r() * 14), 0.5 + hz.r() * 0.6, zFin + hz.r() * (12 - zFin)); s.scale.set(14 + hz.r() * 8, 3 + hz.r() * 1.5, 1);
    s.userData.v = (hz.r() - 0.5) * 0.4; scene.add(s); brumes.push(s);
  }
  const texSymbole = outils.textureCanvas(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(220,255,200,.95)'); gr.addColorStop(1, 'rgba(120,220,120,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#20481c'; g.font = 'italic 700 90px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('∫', 64, 68);
  });
  const symbole = new THREE.Sprite(new THREE.SpriteMaterial({ map: texSymbole, transparent: true, depthWrite: false }));
  symbole.position.set(0, Y + 2.3, zPiedestal); symbole.scale.set(1.3, 1.3, 1); scene.add(symbole);

  // --- Éclaboussure : deux anneaux et des gouttes ---
  const anneaux = [0, 1].map(() => {   // rides minces qui s'élargissent
    const m = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.5, 40), new THREE.MeshBasicMaterial({ color: 0xc9d6c2, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2; m.renderOrder = 2; m.visible = false; scene.add(m); return m;
  });
  const gouttes = { pos: new Float32Array(30 * 3), vit: [], t: -1 };
  const geoG = new THREE.BufferGeometry(); geoG.setAttribute('position', new THREE.BufferAttribute(gouttes.pos, 3));
  const pointsG = new THREE.Points(geoG, new THREE.PointsMaterial({ map: texLueur, color: 0xdfe9d8, size: 0.06, transparent: true, opacity: 0, depthWrite: false }));
  pointsG.visible = false;
  pointsG.frustumCulled = false; scene.add(pointsG);
  let eclab = null;
  function eclabousser(x, z) {
    eclab = { x, z, t: 0 };
    for (let i = 0; i < 30; i++) { const a = hz.r() * Math.PI * 2, v = 1 + hz.r() * 2; gouttes.vit[i] = [Math.cos(a) * v * 0.6, 2 + hz.r() * 2.5, Math.sin(a) * v * 0.6]; gouttes.pos.set([x, 0.05, z], i * 3); }
  }

  // --- Collisions : rester sur le pont ; une rangée se traverse seulement sur la bonne planche ---
  const rangees = plan.rangees.map(r => ({ ...r, resolue: false, bonne: null, arme: true, attente: null }));
  function collision(p, avant, r) {
    p.x = clamp(p.x, -PONT.demi + r, PONT.demi - r);
    p.z = clamp(p.z, zFin - PONT.fin + r, PONT.berge - r);
    for (const rg of rangees) {
      if (!rg.resolue) {
        if (p.z < rg.zAvant + 0.3 && p.z > rg.zArriere - 0.3 && avant.z >= rg.zAvant + 0.3 - 1e-6) p.z = rg.zAvant + 0.3;
        continue;
      }
      if (p.z >= rg.zAvant || p.z <= rg.zArriere) continue;
      const xk = xPlanche[rg.bonne];
      const surPlanche = avant.z < rg.zAvant && avant.z > rg.zArriere;
      if (!surPlanche && Math.abs(p.x - xk) > 0.75) { p.z = avant.z >= rg.zAvant ? rg.zAvant : rg.zArriere; continue; }
      p.x = clamp(p.x, xk - 0.42, xk + 0.42);
    }
  }

  // --- Déroulement ---
  let phase = 'attente', ecoule = 0, chutes = 0, tAnim = 0, enCours = false, anim = null;
  const resolues = () => rangees.filter(r => r.resolue).length;
  const chronoTexte = () => `${ctx.formatTemps(ecoule)}<small>${resolues() < N ? `Rangée ${resolues() + 1} / ${N}` : 'Pont traversé : va au piédestal'}${chutes ? ` · ${chutes} plouf${chutes > 1 ? 's' : ''}` : ''}</small>`;
  const depart = { x: 0, z: PONT.berge - 1.6, yaw: 0 };
  const indice = (j, k) => j * 6 + k;

  async function poserQuestion(rg) {
    if (enCours || rg.resolue || phase !== 'jeu') return;
    enCours = true;
    ctx.invite(null);
    const r = await ctx.questionUnique({
      notion: ctx.def.notion, niveau: regles.niveaux[rg.j] ?? 3, q: rg.attente,
      info: `Rangée ${rg.j + 1} sur ${N} · choisis ta planche`,
      texteErreur: 'Ta planche va céder…', texteSuivante: 'Continuer',
    });
    enCours = false;
    if (phase !== 'jeu') return;
    if (r.juste) resoudre(rg, r.choix);
    else if (r.annule) { rg.attente = r.q || rg.attente; rg.arme = false; }
    else { rg.attente = null; tomber(rg, r.choix ?? 0); }
  }
  function resoudre(rg, k) {
    rg.resolue = true; rg.bonne = k; rg.attente = null;
    for (let i = 0; i < 6; i++) {
      const e = etats[indice(rg.j, i)];
      if (i === k) { e.etat = 'bonne'; e.t = 0; } else { e.etat = 'tombe'; e.t = 0; e.delai = 0.15 + hz.r() * 0.5; }
    }
    planchesSales = true;
    setTimeout(() => sons.plouf(), 650);
    ctx.message(resolues() < N ? `Planche ${k + 1} : avance !` : 'Dernière rangée : le piédestal t’attend !', 2000);
    monde.recalculerChemin = true;
  }
  function tomber(rg, k) {
    phase = 'chute'; chutes++;
    monde.facteurVitesse = 0;
    anim = { rg, k, t: 0, x0: joueur.pos.x, z0: joueur.pos.z, yaw0: joueur.yaw, etape: 0 };
  }
  // Scénario de la chute (secondes) : marcher sur la planche, craquement, chute, plouf, remonter sur le palier
  function animerChute(dt) {
    const a = anim, e = etats[indice(a.rg.j, a.k)];
    a.t += dt;
    const xk = xPlanche[a.k], zPl = a.rg.zAvant - 0.8, yeux = ctx.yeux;
    if (a.t < 0.8) {
      const u = lisse(0, 0.8, a.t);
      joueur.pos.set(lerp(a.x0, xk, u), Y + yeux, lerp(a.z0, zPl, u));
      joueur.yaw = lerp(a.yaw0, a.yaw0 - Math.atan2(Math.sin(a.yaw0), Math.cos(a.yaw0)), u);   // face au nord
    } else if (a.t < 1.15) {
      if (a.etape === 0) { a.etape = 1; e.etat = 'craque'; e.t = 0; sons.craque(); }
      joueur.pos.set(xk + Math.sin(a.t * 50) * 0.01, Y + yeux - 0.03, zPl);
    } else if (a.t < 1.75) {
      if (a.etape === 1) { a.etape = 2; e.etat = 'chute'; e.t = 0; e.delai = 0; }
      const u = (a.t - 1.15) / 0.6;
      joueur.pos.set(xk, lerp(Y + yeux, 0.55, u * u), zPl - u * 0.3);
      joueur.pitch = lerp(joueur.pitch, -0.5, dt * 4);
      if (a.etape === 2 && u > 0.75) { a.etape = 3; sons.plouf(); eclabousser(xk, zPl - 1.1); ctx.message(`Plouf ! La planche ${a.k + 1} a cédé.`, 2200); }
    } else if (a.t < 3.0) {
      joueur.pos.set(xk, 0.55 + Math.sin(a.t * 3) * 0.04, zPl - 0.3);
      joueur.pitch = lerp(joueur.pitch, 0, dt * 2);
    } else if (a.t < 4.1) {
      if (a.etape === 3) { a.etape = 4; e.etat = 'repare'; e.t = 0; }
      const u = lisse(3.0, 4.1, a.t);
      joueur.pos.set(lerp(xk, 0, u), lerp(0.55, Y + yeux, Math.min(1, u * 1.4)), lerp(zPl - 0.3, a.rg.zAvant + 1.3, u));
      joueur.pitch = lerp(joueur.pitch, 0, dt * 3);
    } else {
      anim = null; phase = 'jeu'; monde.facteurVitesse = 1;
      joueur.pos.set(0, Y + yeux, a.rg.zAvant + 1.3); joueur.pitch = 0;
      a.rg.arme = true;
      monde.recalculerChemin = true;
      poserQuestion(a.rg);
    }
    planchesSales = true;
  }

  const monde = {
    id: 'marecage', scene, ambiance: 'marais', sol: 'bois', facteurVitesse: 1, recalculerChemin: false,
    hauteur: () => Y,
    collision,
    depart,
    consigne: `<p>Traverse le pont jusqu'au piédestal. Il compte <b>${N} rangées</b> de six planches numérotées de 1 à 6 : dans chaque rangée, une seule planche est solide.</p>
      <p>Au bord d'une rangée, une question sur l'<b>intégrale définie</b> s'affiche (calcul, propriétés, théorème fondamental). Le numéro de ta réponse est celui de la planche sur laquelle tu marches.</p>
      <p>Bonne réponse : ta planche s'allume et les autres tombent à l'eau. Mauvaise réponse : la planche cède… plouf ! Tu remontes sur le palier et une nouvelle question t'attend.</p>
      <p>Pas de compte à rebours : ton temps de traversée est simplement noté.</p>
      <p class="petit">Garde un crayon et une feuille à portée de main pour les calculs.</p>`,
    texteDepart: 'Traverser le pont',
    demarrer() { phase = 'jeu'; ctx.chrono(chronoTexte()); },
    maj(dt) {
      tAnim += dt;
      lum.suivre(joueur.pos);
      texRides.offset.set(tAnim * 0.004, tAnim * 0.0025);
      symbole.position.y = Y + 2.3 + Math.sin(tAnim * 2) * 0.12;
      // lucioles : petites boucles et scintillement
      lucioles.forEach((l, i) => {
        const a = tAnim * l.v + l.p;
        posL.set([l.x + Math.sin(a) * 0.8, l.y + Math.sin(a * 1.7) * 0.25, l.z + Math.cos(a * 0.8) * 0.8], i * 3);
        const b = Math.max(0, Math.sin(tAnim * 2.3 + l.p * 3)) ** 3;
        colL.set([0.75 * b, 1.0 * b, 0.35 * b], i * 3);
      });
      geoL.attributes.position.needsUpdate = true; geoL.attributes.color.needsUpdate = true;
      for (const s of brumes) { s.position.x += s.userData.v * dt; if (Math.abs(s.position.x) > 26) s.userData.v *= -1; }
      // planches qui bougent
      for (let i = 0; i < etats.length; i++) {
        const e = etats[i];
        if (e.etat === 'ok' || e.etat === 'cache' || e.etat === 'coulee' || (e.etat === 'bonne' && e.t > 0.6)) continue;
        e.t += dt; planchesSales = true;
      }
      if (planchesSales) {
        etats.forEach(placerPlanche);
        planches.instanceMatrix.needsUpdate = true; if (planches.instanceColor) planches.instanceColor.needsUpdate = true;
        for (const m of numeros) m.instanceMatrix.needsUpdate = true;
        planchesSales = false;
      }
      // éclaboussure
      if (eclab) {
        eclab.t += dt;
        anneaux.forEach((m, i) => { const u = Math.max(0, eclab.t - i * 0.25); m.visible = true; m.position.set(eclab.x, 0.02, eclab.z); m.scale.setScalar(1 + u * 4); m.material.opacity = Math.max(0, 0.5 - u * 0.35); });
        pointsG.visible = true;
        for (let i = 0; i < 30; i++) {
          const v = gouttes.vit[i]; v[1] -= 9.8 * dt;
          const o = i * 3; gouttes.pos[o] += v[0] * dt; gouttes.pos[o + 1] = Math.max(0, gouttes.pos[o + 1] + v[1] * dt); gouttes.pos[o + 2] += v[2] * dt;
        }
        geoG.attributes.position.needsUpdate = true; pointsG.material.opacity = Math.max(0, 0.9 - eclab.t * 0.8);
        if (eclab.t > 1.6) { eclab = null; pointsG.visible = false; anneaux.forEach(m => (m.visible = false)); }
      }
      if (phase === 'chute') { animerChute(dt); ecoule += dt; ctx.chrono(chronoTexte()); return; }
      if (phase !== 'jeu') return;
      ecoule += dt;
      ctx.chrono(chronoTexte());
      if (!ctx.peutBouger()) return;
      const rg = rangees.find(r => !r.resolue);
      if (rg) {
        const d = joueur.pos.z - rg.zAvant;
        if (!rg.arme && d > 2.2) rg.arme = true;
        if (d < 1.1 && d > -0.5 && rg.arme) { poserQuestion(rg); return; }
      }
      // devant une rangée résolue sans être aligné sur la bonne planche
      const devant = rangees.find(r => r.resolue && joueur.pos.z - r.zAvant < 0.6 && joueur.pos.z - r.zAvant > -0.05);
      if (devant && Math.abs(joueur.pos.x - xPlanche[devant.bonne]) > 0.75) ctx.invite(`Place-toi devant la planche ${devant.bonne + 1}`);
      else if (rg && joueur.pos.z - rg.zAvant < 2.6 && !rg.arme) ctx.invite('Répondre pour choisir une planche');
      else ctx.invite(null);
      if (!rg && Math.hypot(joueur.pos.x, joueur.pos.z - zPiedestal) < 2) {
        phase = 'fini'; ctx.invite(null);
        ctx.reussir({ temps: ecoule, essais: chutes + 1 });
      }
    },
    agir() {
      const rg = rangees.find(r => !r.resolue);
      if (rg && phase === 'jeu' && joueur.pos.z - rg.zAvant < 2.6) { rg.arme = true; poserQuestion(rg); }
    },
    cheminAuto() {
      const pts = [], z = joueur.pos.z;
      for (const r of rangees) {
        if (z < r.zArriere + 0.1) continue;
        if (!r.resolue) { pts.push({ x: 0, z: r.zAvant + 0.6 }); return pts; }
        const xk = xPlanche[r.bonne];
        pts.push({ x: xk, z: r.zAvant + 0.45 }, { x: xk, z: r.zArriere - 0.5 }, { x: 0, z: r.zArriere - 0.9 });
      }
      pts.push({ x: 0, z: zPiedestal + 1.3 });
      return pts;
    },
    carte(g, l, h) {
      const z0 = PONT.berge + 1, z1 = zFin - PONT.fin - 1, k = h / (z0 - z1), X = x => l / 2 + x * k, Z = z => (z0 - z) * k;
      g.fillStyle = '#2c3a2a'; g.fillRect(0, 0, l, h);
      g.fillStyle = '#7a5c3c';
      g.fillRect(X(-PONT.demi), Z(PONT.berge), 2 * PONT.demi * k, (PONT.berge) * k);
      for (const r of rangees) g.fillRect(X(-PONT.demi), Z(r.zAvant + PONT.palier), 2 * PONT.demi * k, PONT.palier * k);
      g.fillRect(X(-PONT.demi), Z(zFin), 2 * PONT.demi * k, PONT.fin * k);
      for (const r of rangees) xPlanche.forEach((x, i) => {
        const e = etats[indice(r.j, i)];
        if (e.etat === 'cache' || e.etat === 'tombe') return;
        g.fillStyle = r.resolue ? '#5fd46a' : '#a58257';
        g.fillRect(X(x - PONT.planche / 2), Z(r.zAvant), PONT.planche * k, (r.zAvant - r.zArriere) * k);
      });
      g.fillStyle = '#e8e2c8'; g.beginPath(); g.arc(X(0), Z(zPiedestal), 5, 0, 7); g.fill();
      outils.dessinerJoueurCarte(g, X(joueur.pos.x), Z(joueur.pos.z));
    },
    detruire() { phase = 'fini'; ctx.chrono(null); ctx.invite(null); },
    // pour les tests
    rangees, etats,
    get ecoule() { return ecoule; },
    get phase() { return phase; },
  };
  return monde;
}

export default { id: 'marecage', creer };
