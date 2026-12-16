// =====================================================================================================================
// epreuve5-phare.js — Épreuve 5 : le phare (intégration par parties).
// Le joueur entre au pied d'un grand phare éteint, au crépuscule. Un escalier en spirale tourne autour d'une colonne
// centrale : six volées et, entre deux volées, un palier fermé par une grille. Une bonne réponse ouvre la grille ;
// après une erreur, une nouvelle question s'affiche. Au sommet, dans la salle de la lanterne, il faut 5 bonnes réponses
// de suite pour rallumer la lampe : chaque bonne réponse allume un cristal, une erreur les éteint tous (la série
// retombe à zéro). On ne redescend jamais : au sommet, une barrière se lève derrière le joueur.
//
// Hauteur et collisions : l'escalier repasse au-dessus de lui-même, donc la hauteur ne dépend pas seulement de (x, z).
// Le monde suit l'angle « déroulé » θ du joueur autour de la colonne (θ augmente en montant ; un tour = 2π) ; la
// hauteur est une fonction de θ (hauteurHelice) et les grilles fermées bornent θ.
// Repère : un point d'angle θ au rayon r est en (r cos θ, r sin θ) ; on monte face à la direction (−sin θ, cos θ).
//
// Ce module n'importe rien : Three.js et les outils du jeu arrivent par `ctx` (voir creerContexte dans commun.js).
// planPhare et hauteurHelice sont des fonctions pures, testées dans Node.
// =====================================================================================================================

/* --------------------------------------------- Plan de l'escalier (logique pure) --------------------------------- */

export const PHARE = {
  rc: 1.3,            // rayon de la colonne centrale (m)
  ri: 4.3,            // rayon intérieur du mur
  marge: 0.4,         // le joueur reste à 0,4 m de la colonne et du mur
  montee: 4.2,        // hauteur gagnée en un tour
  palier: 0.9,        // longueur d'un palier, en radians (2,5 m au milieu de l'escalier)
  marches: 36,        // marches par volée
  epaisseur: 0.35,    // épaisseur des marches, des paliers et de la dalle du sommet
  degagement: 2.2,    // hauteur libre minimale sous une dalle
  rChemin: 2.8,       // rayon suivi par le pilote automatique
};
const TOUR = 2 * Math.PI;

// paliers : nombre de paliers à grille ; il y a une volée de plus (la dernière mène au sommet)
export function planPhare(paliers) {
  const n = paliers + 1, pente = TOUR - PHARE.palier;
  const sommet = n * TOUR - PHARE.palier, H = n * PHARE.montee;
  // la dalle du sommet s'arrête là où la dernière volée passe à moins de `degagement` sous elle (trémie de l'escalier)
  const uLibre = (PHARE.montee - PHARE.epaisseur - PHARE.degagement) / PHARE.montee * pente;
  const finSommet = sommet + PHARE.palier + uLibre;
  return {
    n, pente, sommet, finSommet, H, debut: -PHARE.palier,
    grilles: Array.from({ length: paliers }, (_, k) => (k + 1) * TOUR),   // la grille k ferme le palier k + 1
    pupitre: sommet + 0.55 * (finSommet - sommet),
  };
}
// Hauteur du sol sous le joueur, selon l'angle déroulé : rez-de-chaussée (θ ≤ 0), volées en pente, paliers à plat
export function hauteurHelice(theta, plan) {
  if (theta <= 0) return 0;
  const k = Math.floor(theta / TOUR);
  if (k >= plan.n) return plan.H;
  return PHARE.montee * (k + Math.min(1, (theta - k * TOUR) / plan.pente));
}
export const pointHelice = (theta, r) => ({ x: r * Math.cos(theta), z: r * Math.sin(theta) });
export const capHelice = theta => Math.PI - theta;   // lacet du joueur qui monte

/* --------------------------------------------- Le monde de l'épreuve --------------------------------------------- */

function creer(ctx) {
  const { THREE, regles, outils, sons, joueur } = ctx;
  const { M4, clamp, lerp, lisse } = outils;
  const NP = regles.paliers, S = regles.serieSommet;
  const niveauxSommet = regles.niveauxSommet || [3];
  const plan = planPhare(NP), { n, sommet, finSommet, H } = plan;
  const RC = PHARE.rc, RI = PHARE.ri, HT = PHARE.montee, E = PHARE.epaisseur, DL = PHARE.palier;
  const rMin = RC + PHARE.marge, rMax = RI - PHARE.marge;
  const hz = outils.creerHasard(Math.floor(ctx.hasard.r() * 1e6));
  const bruit = outils.creerBruit(5150);
  const vue = ctx.QUALITE.vue;
  const pt = pointHelice;
  const versAxe = a => Math.atan2(-Math.cos(a), -Math.sin(a));   // lacet d'un objet (face +z) tourné vers l'axe
  const cache = new THREE.Matrix4().makeScale(0, 0, 0);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xd9a07a, 160 * vue, 1100 * vue);
  const ciel = outils.creerCiel(scene, { zenith: 0x22345e, horizon: 0xf2a76a, sol: 0x6a5060, soleil: 0xffa860, nuages: 10, graineNuages: 23 });
  const mer = outils.creerMer(scene, { niveau: -38, profonde: 0x0d3854, claire: 0x2c6c84, ciel: 0xeaa676, opacite: 0.92 });
  const hemi = new THREE.HemisphereLight(0xffd9b5, 0x2b2228, 0.4);
  scene.add(hemi);
  const lanterne = new THREE.PointLight(0xffc98a, 7, 14, 1.4);       // la lanterne du gardien suit le joueur
  scene.add(lanterne);

  // --- Pierre : mur, colonne et sol du rez-de-chaussée ---
  const texPierre = (rx, ry, clair = 0) => outils.textureCanvas(256, 256, (g, l, h) => {
    g.fillStyle = '#4c453d'; g.fillRect(0, 0, l, h);
    const hb = outils.creerHasard(12 + clair), rangs = 8, hr = h / rangs;
    for (let j = 0; j < rangs; j++) {
      let x = -hb.r() * 40;
      while (x < l) {
        const lb = 36 + hb.r() * 34, c = 104 + clair + hb.r() * 38;
        g.fillStyle = `rgb(${c | 0},${(c - 4) | 0},${(c - 10) | 0})`;
        g.fillRect(x + 2, j * hr + 2, lb - 3, hr - 3);
        x += lb;
      }
    }
  }, { repete: [rx, ry] });
  {
    const mur = new THREE.Mesh(new THREE.CylinderGeometry(RI, RI, H + 0.6, 48, 1, true), new THREE.MeshLambertMaterial({ map: texPierre(20, 16), side: THREE.BackSide }));
    mur.position.y = H / 2 - 0.3; scene.add(mur);
    const colonne = new THREE.Mesh(new THREE.CylinderGeometry(RC, RC, H + 0.02, 24, 1, true), new THREE.MeshLambertMaterial({ map: texPierre(4, 12, 16) }));
    colonne.position.y = H / 2; scene.add(colonne);
    const sol = new THREE.Mesh(new THREE.CircleGeometry(RI, 40), new THREE.MeshLambertMaterial({ color: 0x5e554b }));
    sol.rotation.x = -Math.PI / 2; sol.position.y = 0.004; scene.add(sol);
  }

  // --- Escalier : secteurs de couronne pleins (marches, paliers, dalle du sommet), un seul maillage ---
  // Chaque face est orientée vers l'extérieur du bloc (la normale voulue est donnée) : éclairage correct.
  function prisme(r0, r1, a0, a1, y0, y1, seg) {
    const pos = [];
    const P = (r, a, y) => [r * Math.cos(a), y, r * Math.sin(a)];
    const tri = (A, B, C, nv) => {
      const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * nv[0] + ny * nv[1] + nz * nv[2] < 0) pos.push(...A, ...C, ...B); else pos.push(...A, ...B, ...C);
    };
    const quad = (A, B, C, D, nv) => { tri(A, B, C, nv); tri(A, C, D, nv); };
    for (let i = 0; i < seg; i++) {
      const b0 = a0 + (a1 - a0) * i / seg, b1 = a0 + (a1 - a0) * (i + 1) / seg, bm = (b0 + b1) / 2;
      quad(P(r0, b0, y1), P(r1, b0, y1), P(r1, b1, y1), P(r0, b1, y1), [0, 1, 0]);
      quad(P(r0, b0, y0), P(r1, b0, y0), P(r1, b1, y0), P(r0, b1, y0), [0, -1, 0]);
      quad(P(r1, b0, y0), P(r1, b1, y0), P(r1, b1, y1), P(r1, b0, y1), [Math.cos(bm), 0, Math.sin(bm)]);
      quad(P(r0, b0, y0), P(r0, b1, y0), P(r0, b1, y1), P(r0, b0, y1), [-Math.cos(bm), 0, -Math.sin(bm)]);
    }
    quad(P(r0, a0, y0), P(r1, a0, y0), P(r1, a0, y1), P(r0, a0, y1), [Math.sin(a0), 0, -Math.cos(a0)]);     // contremarche
    quad(P(r0, a1, y0), P(r1, a1, y0), P(r1, a1, y1), P(r0, a1, y1), [-Math.sin(a1), 0, Math.cos(a1)]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return g;
  }
  const lot = new outils.Lot();
  const NM = PHARE.marches, da = plan.pente / NM, r0 = RC - 0.04, r1 = RI + 0.06;
  for (let k = 0; k < n; k++) {
    for (let i = 0; i < NM; i++) {
      const a0 = k * TOUR + i * da, y1 = HT * (k + (i + 0.5) / NM);     // le dessus des marches encadre la rampe suivie
      lot.ajouter(prisme(r0, r1, a0, a0 + da, k === 0 ? 0 : y1 - E, y1, 1), (i + k) % 2 ? 0x9b9182 : 0x8b8173);   // 1re volée pleine
      if (i % 3 === 0) lot.ajouter(prisme(r1 - 0.12, r1, a0, a0 + da * 3, y1 + 0.01, y1 + 0.03, 1), 0x6f675c);    // usure le long du mur
    }
    if (k < n - 1) { const yP = HT * (k + 1); lot.ajouter(prisme(r0, r1, (k + 1) * TOUR - DL, (k + 1) * TOUR, yP - E, yP, 4), 0x7d7468); }
  }
  lot.ajouter(prisme(r0, r1, sommet, finSommet, H - E, H, 12), 0x6f675d);
  // rampe le long du mur et ses consoles
  for (let a = 0.3; a < sommet; a += 0.62) {
    const p = pt(a, RI - 0.07);
    lot.boite(0.05, 0.05, 0.16, 0x3d3a36, p.x, hauteurHelice(a, plan) + 0.93, p.z, versAxe(a));
  }
  // rez-de-chaussée : porte, caisses, tonneaux, cordage, bidons d'huile
  {
    const a = -DL / 2, p = pt(a, RI - 0.06), ry = versAxe(a);
    lot.boite(1.3, 2.3, 0.1, 0x5a3d24, p.x, 1.15, p.z, ry);
    for (const s of [-1, 1]) lot.boite(0.12, 2.45, 0.16, 0x3a2a1a, p.x + Math.cos(ry) * s * 0.7, 1.22, p.z - Math.sin(ry) * s * 0.7, ry);
    lot.boite(1.52, 0.14, 0.16, 0x3a2a1a, p.x, 2.42, p.z, ry);
    const poignee = pt(a + 0.12, RI - 0.13); lot.boite(0.06, 0.06, 0.06, 0xc9a24a, poignee.x, 1.1, poignee.z);
    for (const [aa, rr, c] of [[-0.82, 3.6, 0x8a6a45], [-0.7, 3.75, 0x7a5c3a]]) { const q = pt(aa, rr); lot.boite(0.7, 0.7, 0.7, c, q.x, 0.35, q.z, hz.r()); }
    const t = pt(-0.78, 2.0); lot.cylindre(0.32, 0.32, 0.9, 0x6e4a2c, t.x, 0.45, t.z, 10); lot.cylindre(0.34, 0.34, 0.07, 0x3d3d3d, t.x, 0.2, t.z, 10); lot.cylindre(0.34, 0.34, 0.07, 0x3d3d3d, t.x, 0.7, t.z, 10);
    const c = pt(-0.12, 3.6); lot.cylindre(0.38, 0.38, 0.22, 0xc8b48a, c.x, 0.11, c.z, 12);
    for (let i = 0; i < 3; i++) { const b = pt(-0.05 - i * 0.09, 3.95); lot.cylindre(0.12, 0.12, 0.38, 0x8f2e26, b.x, 0.19, b.z, 8); }
  }
  // lanternes murales (rez-de-chaussée et paliers) et plaques « Palier k »
  const lueursMur = [];
  for (let k = 0; k <= NP; k++) {
    const a = -DL + 0.14, p = pt(a, RI - 0.16), y = k * HT + 2.3;
    lot.boite(0.24, 0.06, 0.24, 0x2b2117, p.x, y + 0.14, p.z, versAxe(a)); lot.boite(0.24, 0.06, 0.24, 0x2b2117, p.x, y - 0.14, p.z, versAxe(a));
    lot.boite(0.18, 0.22, 0.18, 0xffd98a, p.x, y, p.z, versAxe(a));
    lot.boite(0.05, 0.05, 0.2, 0x2b2117, pt(a, RI - 0.06).x, y + 0.2, pt(a, RI - 0.06).z, versAxe(a));
    lueursMur.push({ x: p.x, y, z: p.z, c: 0xffb35a });
  }
  scene.add(lot.maillage(outils.MAT.couleurs(), false));
  {
    const rampe = new (class extends THREE.Curve {
      getPoint(t, cible = new THREE.Vector3()) { const th = t * sommet, r = RI - 0.14; return cible.set(r * Math.cos(th), hauteurHelice(th, plan) + 0.95, r * Math.sin(th)); }
    })();
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(rampe, 900, 0.035, 5, false), new THREE.MeshLambertMaterial({ color: 0x6b4a2c })));
  }
  for (let k = 1; k <= NP; k++) {
    const a = -0.2, p = pt(a, RI - 0.03);
    const tex = outils.texturePanneau([{ texte: `Palier ${k}`, taille: 64 }], { l: 256, h: 128, y0: 66, fond: '#3b3026' });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.35), new THREE.MeshLambertMaterial({ map: tex }));
    m.position.set(p.x, k * HT + 2.05, p.z); m.rotation.y = versAxe(a); scene.add(m);
  }
  {   // panneau d'accueil sur la colonne, face à la porte
    const a = -DL / 2, p = pt(a, RC + 0.04);
    const tex = outils.texturePanneau([{ texte: 'Le phare', taille: 54 }, { texte: 'Monte rallumer la lumière', taille: 30, gras: false }], { l: 512, h: 200, y0: 70, fond: '#5e4a33' });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.48), new THREE.MeshLambertMaterial({ map: tex }));
    m.position.set(p.x, 1.75, p.z); m.rotation.y = versAxe(a) + Math.PI; scene.add(m);
  }

  // --- Fenêtres : un ciel de crépuscule sur la mer (vues peintes), aux paliers et au milieu des volées ---
  const texFenetre = outils.textureCanvas(128, 192, (g, l, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#3b4f86'); gr.addColorStop(0.42, '#f3b072'); gr.addColorStop(0.6, '#ffd59a'); gr.addColorStop(0.61, '#2f6f8a'); gr.addColorStop(1, '#173c58');
    g.fillStyle = gr; g.fillRect(0, 0, l, h);
    g.strokeStyle = '#2b2622'; g.lineWidth = 12; g.strokeRect(0, 0, l, h);
    g.lineWidth = 6; g.beginPath(); g.moveTo(l / 2, 0); g.lineTo(l / 2, h); g.moveTo(0, h * 0.5); g.lineTo(l, h * 0.5); g.stroke();
  });
  {
    const fen = [];
    for (let k = 1; k <= NP; k++) fen.push({ a: -DL / 2, y: k * HT + 1.75, s: new THREE.Vector3(1, 1, 1) });
    for (let k = 0; k < n; k++) { const a = Math.PI; fen.push({ a, y: hauteurHelice(k * TOUR + a, plan) + 1.7, s: new THREE.Vector3(0.45, 0.85, 1) }); }
    const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.9, 1.35), new THREE.MeshBasicMaterial({ map: texFenetre, fog: false }), fen.length);
    fen.forEach((f, i) => { const p = pt(f.a, RI - 0.03); im.setMatrixAt(i, M4(p.x, f.y, p.z, versAxe(f.a), f.s)); lueursMur.push({ ...pt(f.a, RI - 0.5), y: f.y, c: 0xff9e5e }); });
    scene.add(im);
  }

  // --- Grilles des paliers (toutes au même angle, une par étage) ---
  const geoGrille = (hauteur, fer = 0x2e2f33) => {
    const l = new outils.Lot();
    for (let r = RC + 0.15; r < RI - 0.05; r += 0.24) l.cylindre(0.025, 0.025, hauteur, fer, r, hauteur / 2, 0, 5);
    for (const y of [0.15, hauteur / 2, hauteur - 0.05]) l.boite(RI - RC, 0.06, 0.05, fer, (RC + RI) / 2, y, 0);
    for (let r = RC + 0.15; r < RI - 0.05; r += 0.24) l.ajouter(new THREE.ConeGeometry(0.05, 0.16, 4), 0x8a6d2f, M4(r, hauteur + 0.08, 0));
    return outils.fusionner(l.items);
  };
  const grilles = new THREE.InstancedMesh(geoGrille(2.5), outils.MAT.couleurs(), NP);
  for (let k = 0; k < NP; k++) grilles.setMatrixAt(k, M4(0, (k + 1) * HT, 0));
  scene.add(grilles);
  const geoBarriere = geoGrille(1.05, 0x3a3434);
  const portillon = new THREE.Mesh(geoBarriere, outils.MAT.couleurs());       // se lève derrière le joueur au sommet
  portillon.rotation.y = -sommet; portillon.position.y = H - 1.2; portillon.visible = false; scene.add(portillon);
  { const b = new THREE.Mesh(geoBarriere.clone(), outils.MAT.couleurs()); b.rotation.y = -finSommet; b.position.y = H; scene.add(b); }   // garde-corps de la trémie

  // --- Salle de la lanterne : parapet, vitres, coupole, balcon, socle, lentille, cristaux, pupitre ---
  const pupitre = pt(plan.pupitre, 2.05);
  const lotS = new outils.Lot();
  for (let k = 0; k < 16; k++) { const a = k / 16 * TOUR, p = pt(a, RI - 0.02); lotS.boite(0.09, 2.25, 0.09, 0x2a2a2e, p.x, H + 2.0, p.z, versAxe(a)); }
  lotS.cylindre(1.15, 1.2, 0.9, 0x3b3d42, 0, H + 0.45, 0, 20);                              // socle de la lampe
  lotS.cylindre(1.22, 1.22, 0.08, 0xb08d3e, 0, H + 0.92, 0, 20);
  lotS.ajouter(new THREE.ConeGeometry(0.68, 0.42, 16), 0xb08d3e, M4(0, H + 2.42, 0));          // chapeau de la lentille
  lotS.cylindre(0.05, 0.05, 0.5, 0xb08d3e, 0, H + 2.8, 0, 6);
  // pupitre (laiton) tourné vers l'escalier
  {
    const ry = versAxe(plan.pupitre) + Math.PI;
    lotS.cylindre(0.08, 0.12, 1.0, 0x6b5a2e, pupitre.x, H + 0.5, pupitre.z, 8);
    lotS.boite(0.62, 0.05, 0.42, 0xb08d3e, pupitre.x, H + 1.08, pupitre.z, ry, -0.45);
  }
  // balcon extérieur et sa rambarde
  for (let k = 0; k < 24; k++) { const a = k / 24 * TOUR, p = pt(a, RI + 1.45); lotS.cylindre(0.03, 0.03, 1.0, 0x2a2a2e, p.x, H + 0.5, p.z, 5); }
  scene.add(lotS.maillage(outils.MAT.couleurs(), false));
  {
    const parapet = new THREE.Mesh(new THREE.CylinderGeometry(RI, RI, 0.9, 40, 1, true), new THREE.MeshLambertMaterial({ color: 0x7a2c27, side: THREE.DoubleSide }));
    parapet.position.y = H + 0.45; scene.add(parapet);
    const vitres = new THREE.Mesh(new THREE.CylinderGeometry(RI - 0.03, RI - 0.03, 2.2, 40, 1, true), new THREE.MeshBasicMaterial({ color: 0xcfe6ff, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide }));
    vitres.position.y = H + 2.0; vitres.renderOrder = 2; scene.add(vitres);
    const coupole = new THREE.Mesh(new THREE.SphereGeometry(RI + 0.25, 28, 8, 0, TOUR, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x8f2c27, side: THREE.DoubleSide }));
    coupole.scale.y = 0.5; coupole.position.y = H + 3.1; scene.add(coupole);
    const anneau = new THREE.Mesh(new THREE.CylinderGeometry(RI + 0.3, RI + 0.3, 0.2, 40, 1, true), new THREE.MeshLambertMaterial({ color: 0x2a2a2e, side: THREE.DoubleSide }));
    anneau.position.y = H + 3.1; scene.add(anneau);
    const balcon = new THREE.Mesh(new THREE.RingGeometry(RI, RI + 1.6, 48, 1), new THREE.MeshLambertMaterial({ color: 0x3a3a3e, side: THREE.DoubleSide }));
    balcon.rotation.x = -Math.PI / 2; balcon.position.y = H - 0.06; scene.add(balcon);
    for (const y of [H + 0.55, H + 1.0]) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(RI + 1.45, 0.03, 4, 72), new THREE.MeshLambertMaterial({ color: 0x2a2a2e }));
      t.rotation.x = Math.PI / 2; t.position.y = y; scene.add(t);
    }
  }
  // lentille de Fresnel : bandes de verre ; elle s'allume à la fin
  const texLentille = outils.textureCanvas(64, 256, (g, l, h) => {
    for (let y = 0; y < h; y += 16) { const gr = g.createLinearGradient(0, y, 0, y + 16); gr.addColorStop(0, '#fff6d8'); gr.addColorStop(0.5, '#c9d8e0'); gr.addColorStop(1, '#8fa4b0'); g.fillStyle = gr; g.fillRect(0, y, l, 16); }
    g.fillStyle = 'rgba(176,141,62,.9)'; g.fillRect(0, h / 2 - 4, l, 8);
  });
  const matLentille = new THREE.MeshLambertMaterial({ map: texLentille, emissiveMap: texLentille, emissive: 0xffe2a0, emissiveIntensity: 0, transparent: true, opacity: 0.88 });
  const lentille = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 1.3, 20, 1), matLentille);
  lentille.position.y = H + 1.6; scene.add(lentille);
  const lampe = new THREE.PointLight(0xffe0a0, 0, 32, 1.2);
  lampe.position.set(0, H + 1.6, 0); scene.add(lampe);
  // cinq cristaux sur le socle, du côté du pupitre
  const cristaux = [];
  for (let j = 0; j < S; j++) {
    const a = plan.pupitre + (j - (S - 1) / 2) * 0.42, p = pt(a, 0.98);
    const g = new THREE.OctahedronGeometry(0.15, 0); g.scale(1, 1.8, 1);
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x9fd3ff, emissive: 0xffc24a, emissiveIntensity: 0 }));
    m.position.set(p.x, H + 1.22, p.z); scene.add(m); cristaux.push(m);
  }

  // --- Lueurs (lanternes, fenêtres, cristaux, halo de la lampe) ---
  const texLueur = outils.textureCanvas(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 1, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  });
  const lueurs = (liste, taille, opacite) => {
    const g = new THREE.BufferGeometry(), c = new THREE.Color();
    g.setAttribute('position', new THREE.Float32BufferAttribute(liste.flatMap(l => [l.x, l.y, l.z]), 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(liste.flatMap(l => c.set(l.c).toArray()), 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ map: texLueur, size: taille, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: opacite }));
    scene.add(p); return p;
  };
  lueurs(lueursMur, 1.6, 0.95);
  const lueursCristaux = lueurs(cristaux.map(m => ({ x: m.position.x, y: m.position.y, z: m.position.z, c: 0xffc24a })), 0.7, 1);
  const couleursCristaux = lueursCristaux.geometry.attributes.color;
  const allumerLueurCristal = (j, v) => { couleursCristaux.setXYZ(j, v, v * 0.76, v * 0.29); couleursCristaux.needsUpdate = true; };
  for (let j = 0; j < S; j++) allumerLueurCristal(j, 0);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: texLueur, color: 0xffe6a8, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: false }));
  halo.position.set(0, H + 1.6, 0); halo.scale.set(3, 3, 1); scene.add(halo);
  // faisceaux tournants (deux cônes, transparents vers le large)
  const texFaisceau = outils.textureCanvas(16, 256, (g, l, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(255,244,200,.6)'); gr.addColorStop(0.35, 'rgba(255,240,190,.16)'); gr.addColorStop(1, 'rgba(255,240,190,0)');
    g.fillStyle = gr; g.fillRect(0, 0, l, h);
  });
  const matFaisceau = new THREE.MeshBasicMaterial({ map: texFaisceau, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  const faisceau = new THREE.Group();
  for (const s of [0, Math.PI]) {
    const g = new THREE.CylinderGeometry(0.5, 16, 180, 18, 1, true);
    g.translate(0, -90 - (RI + 0.3), 0); g.rotateZ(Math.PI / 2);   // le bout étroit juste hors des vitres, le cône vers +x
    const m = new THREE.Mesh(g, matFaisceau); m.rotation.y = s; m.rotation.z = -0.05; faisceau.add(m);
  }
  faisceau.position.set(0, H + 1.6, 0); faisceau.visible = false; scene.add(faisceau);

  // --- Dehors : le cap, sa falaise et, au loin, l'île ---
  {
    const relief = (x, z) => {
      const r = Math.hypot(x, z), b = bruit(x * 0.03 + 5, z * 0.03 + 9);
      return lerp(-0.3 + b * 0.9, -46, lisse(22 + b * 10, 40 + b * 14, r));
    };
    const g = new THREE.PlaneGeometry(200, 200, 60, 60);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
    const herbe = new THREE.Color(0x5d7040), herbe2 = new THREE.Color(0x76804a), roche = new THREE.Color(0x6a5f58);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), y = relief(x, z);
      p.setY(i, Math.hypot(x, z) < RI + 1 ? -0.6 : y);
      c.copy(herbe).lerp(herbe2, bruit(x * 0.2, z * 0.2)).lerp(roche, lisse(-1, -6, y));
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true })));
    const lIle = new outils.Lot();
    for (const [x, z, sx, sy, sz, c2] of [[-30, 330, 170, 42, 90, 0x3f5a3e], [90, 370, 120, 30, 70, 0x45603f], [-150, 390, 110, 26, 60, 0x3c553b], [20, 300, 200, 8, 110, 0xc9b48a]]) {
      const ig = new THREE.IcosahedronGeometry(1, 1); ig.scale(sx, sy, sz);
      lIle.ajouter(ig, c2, M4(x, -38, z));
    }
    scene.add(lIle.maillage(outils.MAT.couleurs(), false));
  }

  // --- Collisions : rester entre la colonne et le mur ; l'angle déroulé θ est borné par les grilles fermées ---
  let theta = -DL / 2;                 // départ : au milieu du rez-de-chaussée
  let prochaine = 0;                   // indice de la prochaine grille fermée (NP : toutes ouvertes)
  let sommetAtteint = false;
  const marge = r => 0.36 / r;
  function collision(p) {
    if (theta > sommet - 0.6) {        // le pupitre n'existe qu'au sommet
      const dx = p.x - pupitre.x, dz = p.z - pupitre.z, d = Math.hypot(dx, dz), m = 0.66;
      if (d < m && d > 1e-6) { p.x = pupitre.x + dx / d * m; p.z = pupitre.z + dz / d * m; }
    }
    const r = clamp(Math.hypot(p.x, p.z), rMin, rMax);
    let d = Math.atan2(p.z, p.x) - theta; d = Math.atan2(Math.sin(d), Math.cos(d));
    const lo = sommetAtteint ? sommet + marge(r) : plan.debut + marge(r);
    const hi = prochaine < NP ? plan.grilles[prochaine] - marge(r) : finSommet - marge(r);
    theta = clamp(theta + d, lo, hi);
    p.x = r * Math.cos(theta); p.z = r * Math.sin(theta);
  }

  // --- Déroulement ---
  let phase = 'attente', ecoule = 0, tAnim = 0, erreurs = 0;
  let arme = true, enCours = false, attente = null, serie = 0, tAllumage = 0, tPortillon = -1;
  const ouvertures = [];
  const depart = { ...pt(theta, PHARE.rChemin), yaw: capHelice(theta) };
  const pluriel = (k, mot) => `${k} ${mot}${k > 1 ? 's' : ''}`;
  const chronoTexte = () => `${ctx.formatTemps(ecoule)}<small>${prochaine < NP ? `Palier ${prochaine + 1} / ${NP}` : phase === 'jeu' ? (sommetAtteint ? `Sommet · série ${serie} / ${S}` : 'Monte jusqu’à la lanterne') : 'Le phare brille !'}${erreurs ? ` · ${pluriel(erreurs, 'erreur')}` : ''}</small>`;

  async function questionPalier() {
    if (enCours || prochaine >= NP || phase !== 'jeu') return;
    enCours = true; ctx.invite(null);
    const k = prochaine;
    const r = await ctx.question({
      notion: ctx.def.notion, niveau: regles.niveaux[k] ?? 3, q: attente,
      info: `Palier ${k + 1} sur ${NP} · la grille s’ouvre avec la bonne réponse`,
      texteErreur: 'La grille reste fermée.', onMauvaise: () => { erreurs++; },
    });
    enCours = false;
    if (phase !== 'jeu') return;
    if (r.annule) { attente = r.q || attente; arme = false; return; }
    attente = null; ouvrirGrille();
  }
  function ouvrirGrille() {
    const k = prochaine;
    prochaine++; arme = true;
    ouvertures.push({ k, t: 0 });
    sons.grille();
    ctx.message(prochaine < NP ? `La grille du palier ${k + 1} s’ouvre : continue de monter !` : 'Dernière grille ouverte : la lanterne est tout en haut !', 2200);
    monde.recalculerChemin = true;
  }
  async function serieSommet() {
    if (enCours || phase !== 'jeu') return;
    enCours = true; ctx.invite(null);
    while (serie < S && phase === 'jeu') {
      const r = await ctx.questionUnique({
        notion: ctx.def.notion, niveau: niveauxSommet[serie] ?? niveauxSommet[niveauxSommet.length - 1], q: attente,
        info: `Sommet · série : ${pluriel(serie, 'bonne réponse')} de suite sur ${S}`,
        texteErreur: serie ? 'Les cristaux s’éteignent : la série retombe à zéro.' : '', texteSuivante: 'Nouvelle question',
        onMauvaise: () => { erreurs++; serie = 0; cristaux.forEach((m, j) => { m.material.emissiveIntensity = 0; allumerLueurCristal(j, 0); }); },
      });
      if (phase !== 'jeu') break;
      if (r.annule) { attente = r.q || attente; arme = false; break; }
      attente = null;
      if (r.juste) { cristaux[serie].material.emissiveIntensity = 1.2; allumerLueurCristal(serie, 1); serie++; sons.tic(true); }
    }
    enCours = false;
    if (serie >= S && phase === 'jeu') allumerPhare();
  }
  function allumerPhare() {
    phase = 'allumage'; tAllumage = 0;
    ctx.invite(null);
    sons.allumage();
    ctx.message('La lampe se rallume : le phare brille de nouveau !', 3000);
    faisceau.visible = true;
  }
  function animerLampe(dt) {
    tAllumage += dt;
    const u = lisse(0, 2.2, tAllumage);
    matLentille.emissiveIntensity = 1.1 * u;
    lampe.intensity = 5 * u;
    halo.material.opacity = 0.55 * u;
    matFaisceau.opacity = u;
    faisceau.rotation.y += dt * 0.9;
    if (phase === 'allumage' && tAllumage > 3.4) { phase = 'fini'; ctx.chrono(null); ctx.reussir({ temps: ecoule, essais: erreurs + 1 }); }
  }

  const monde = {
    id: 'phare', scene, ambiance: 'phare', sol: 'pierre', facteurVitesse: 1, recalculerChemin: false,
    hauteur: () => hauteurHelice(theta, plan),
    collision,
    depart,
    consigne: `<p>Le phare de l'île s'est éteint. Monte l'escalier en spirale jusqu'à la lanterne et rallume-la.</p>
      <p>L'escalier compte <b>${NP} paliers</b>. À chacun, une grille te bloque : elle s'ouvre avec une bonne réponse sur l'<b>intégration par parties</b>. Après une erreur, une nouvelle question s'affiche.</p>
      <p>Au sommet, rallume la lampe : il faut <b>${S} bonnes réponses de suite</b>. Chaque bonne réponse allume un cristal ; une erreur les éteint tous et la série recommence à zéro.</p>
      <p>Pas de compte à rebours : ton temps est simplement noté.</p>
      <p class="petit">Garde un crayon et une feuille à portée de main pour les calculs.</p>`,
    texteDepart: 'Monter l’escalier',
    demarrer() { phase = 'jeu'; ctx.chrono(chronoTexte()); },
    maj(dt) {
      tAnim += dt;
      ciel.maj(dt, ctx.camera); mer.maj(dt);
      lanterne.position.set(joueur.pos.x, joueur.pos.y + 0.35, joueur.pos.z);
      lanterne.intensity = 7 + Math.sin(tAnim * 11) * 0.3 + Math.sin(tAnim * 6.3) * 0.25;
      hemi.intensity = lerp(0.4, 1.0, lisse(H - 3, H, hauteurHelice(theta, plan)));
      for (const o of ouvertures) {
        if (o.fini) continue;
        o.t += dt;
        const u = Math.min(1, o.t / 1.3);
        grilles.setMatrixAt(o.k, u < 1 ? M4(Math.sin(o.t * 40) * 0.015, (o.k + 1) * HT - 2.75 * u * u, 0) : cache);
        grilles.instanceMatrix.needsUpdate = true;
        if (u >= 1) o.fini = true;
      }
      if (tPortillon >= 0 && tPortillon < 1) { tPortillon = Math.min(1, tPortillon + dt / 0.8); portillon.position.y = H - 1.2 + 1.2 * lisse(0, 1, tPortillon); }
      for (let j = 0; j < serie; j++) cristaux[j].material.emissiveIntensity = 1.1 + 0.3 * Math.sin(tAnim * 4 + j);
      if (phase === 'allumage' || phase === 'fini') {
        if (phase === 'allumage') { ecoule += dt; ctx.chrono(chronoTexte()); }
        animerLampe(dt);
        return;
      }
      if (phase !== 'jeu') return;
      ecoule += dt;
      ctx.chrono(chronoTexte());
      if (!ctx.peutBouger()) return;
      if (prochaine < NP) {
        const A = plan.grilles[prochaine];
        if (!arme && theta < A - 1.25) arme = true;
        if (arme && theta > A - 0.7) { questionPalier(); return; }
        ctx.invite(!arme && theta > A - 1.25 ? 'Répondre pour ouvrir la grille' : null);
        return;
      }
      if (!sommetAtteint && theta > sommet + 0.5) {
        sommetAtteint = true; arme = true;
        portillon.visible = true; tPortillon = 0; sons.grille();
        ctx.message('Le sommet ! Approche-toi du pupitre, devant la lampe.', 2600);
        monde.recalculerChemin = true;
      }
      if (!sommetAtteint) { ctx.invite(null); return; }
      const d = Math.hypot(joueur.pos.x - pupitre.x, joueur.pos.z - pupitre.z);
      if (!arme && d > 2.6) arme = true;
      if (arme && d < 1.6) { serieSommet(); return; }
      ctx.invite(!arme && d < 2.6 ? 'Répondre pour rallumer la lampe' : null);
    },
    agir() {
      if (phase !== 'jeu') return;
      if (prochaine < NP) { if (theta > plan.grilles[prochaine] - 1.25) { arme = true; questionPalier(); } return; }
      if (sommetAtteint && Math.hypot(joueur.pos.x - pupitre.x, joueur.pos.z - pupitre.z) < 2.6) { arme = true; serieSommet(); }
    },
    // pilote automatique (outils d'essai) : le long de l'hélice jusqu'à la prochaine grille, puis jusqu'au pupitre
    cheminAuto() {
      const R = PHARE.rChemin, pts = [];
      const cible = prochaine < NP ? plan.grilles[prochaine] - 0.3 : sommet + 0.9;
      for (let t = theta + 0.25; t < cible; t += 0.25) pts.push(pt(t, R));
      pts.push(pt(Math.max(cible, theta), R));
      if (prochaine >= NP) pts.push(pt(plan.pupitre, 2.9));
      return pts;
    },
    // carte du mode vérification : l'escalier déroulé (angle en abscisse, hauteur en ordonnée)
    carte(g, l, h) {
      const m = 12, X = t => m + (t - plan.debut) / (finSommet - plan.debut) * (l - 2 * m), Y = y => h - m - y / (H + 1) * (h - 2 * m);
      g.fillStyle = '#1c1a22'; g.fillRect(0, 0, l, h);
      g.strokeStyle = '#9b9182'; g.lineWidth = 2; g.beginPath();
      for (let t = plan.debut; t <= finSommet; t += 0.05) { const y = hauteurHelice(t, plan); if (t === plan.debut) g.moveTo(X(t), Y(y)); else g.lineTo(X(t), Y(y)); }
      g.stroke();
      plan.grilles.forEach((a, k) => { g.fillStyle = k < prochaine ? '#5fd17a' : '#e0524a'; g.fillRect(X(a) - 2, Y((k + 1) * HT + 2.5), 4, Y((k + 1) * HT) - Y((k + 1) * HT + 2.5)); });
      g.fillStyle = '#ffd166'; g.beginPath(); g.arc(X(plan.pupitre), Y(H + 1), 4, 0, 7); g.fill();
      g.fillStyle = '#ff5a3c'; g.beginPath(); g.arc(X(theta), Y(hauteurHelice(theta, plan) + 0.9), 5, 0, 7); g.fill();
    },
    detruire() { phase = 'fini'; ctx.chrono(null); ctx.invite(null); },
    // pour les tests : se placer à l'angle t, les grilles d'avant ouvertes
    essaiAller(t) {
      while (prochaine < NP && plan.grilles[prochaine] < t) { grilles.setMatrixAt(prochaine, cache); prochaine++; }
      grilles.instanceMatrix.needsUpdate = true;
      theta = t;
      const p = pt(t, PHARE.rChemin);
      joueur.pos.set(p.x, hauteurHelice(t, plan) + ctx.yeux, p.z); joueur.yaw = capHelice(t); joueur.pitch = 0;
    },
    get theta() { return theta; },
    get prochaine() { return prochaine; },
    get serie() { return serie; },
    get phase() { return phase; },
    get erreurs() { return erreurs; },
  };
  return monde;
}

export default { id: 'phare', creer };
