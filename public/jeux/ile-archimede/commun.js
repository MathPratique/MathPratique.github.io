// =====================================================================================================================
// commun.js — moteur de « L'île d'Archimède » : rendu, joueur et commandes, sons, interface (questions, carnet,
// cadenas), sauvegarde, mode vérification, et l'île elle-même (place centrale, coffre, sentiers).
// Chaque épreuve est un module à part (epreuve1-foret.js…) qui reçoit tout ce qu'il lui faut dans `ctx` (voir
// creerContexte) : il n'importe rien lui-même, ce qui permet aussi de tester sa logique dans Node.
//
// Sections : 1 réglages · 2 outils · 3 rendu · 4 outils de décor · 5 joueur et commandes · 6 sons · 7 interface ·
// 8 questions · 9 partie et sauvegarde · 10 carnet et cadenas · 11 l'île · 12 épreuves · 13 vérification et outils
// d'essai · 14 boucle et démarrage
// =====================================================================================================================

import * as THREE from './three.module.min.js';
import { JEU, EPREUVES, NOMS_NOTIONS, JOUEUR } from './config.js';
import { genererQuestion, creerHasard, NOTIONS } from './questions.js';
import { EnLigne, sceau, nouvelIdPartie } from './en-ligne.js';

/* ============================================ 1. RÉGLAGES ============================================ */

const $ = id => document.getElementById(id);
const PARAMETRES = new URLSearchParams(location.search);
// Outils d'essai (window.ILE, pilote automatique) : seulement sur le serveur local de développement, jamais en ligne
const OUTILS_LOCAUX = ['localhost', '127.0.0.1'].includes(location.hostname);
const TACTILE = PARAMETRES.has('tactile') ? PARAMETRES.get('tactile') !== '0'
  : navigator.maxTouchPoints > 0 && !matchMedia('(any-pointer: fine)').matches;
const QUALITE = TACTILE
  ? { ratioMax: Math.min(devicePixelRatio, 1), ratioMin: 0.5, antialias: false, ombres: 1024, herbe: 500, vue: 0.75 }
  : { ratioMax: Math.min(devicePixelRatio, 1.5), ratioMin: 0.6, antialias: true, ombres: 2048, herbe: 1400, vue: 1 };
if (TACTILE) document.documentElement.classList.add('tactile');

const DIR_SOLEIL = new THREE.Vector3(-0.55, 0.42, 0.72).normalize();   // fin d'après-midi, soleil bas à l'ouest-sud-ouest

/* ============================================ 2. OUTILS ============================================ */

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const lisse = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function formatTemps(s) {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}
const ordinal = k => (k === 1 ? '1er' : `${k}e`);
const echapper = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const attendre = ms => new Promise(r => setTimeout(r, ms));
function dateLocale() { const d = new Date(); const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; }

const Stockage = {
  lire(cle) { try { return JSON.parse(localStorage.getItem(cle) || 'null'); } catch (e) { return null; } },
  ecrire(cle, v) { try { localStorage.setItem(cle, JSON.stringify(v)); return true; } catch (e) { return false; } },
  effacer(cle) { try { localStorage.removeItem(cle); } catch (e) { /* stockage indisponible */ } },
};

// Bruit de valeur lissé (relief, couleurs) : reproductible d'après une graine
function creerBruit(graine) {
  const h = creerHasard(graine), N = 256, perm = new Uint8Array(N * 2), val = new Float32Array(N);
  for (let i = 0; i < N; i++) { perm[i] = i; val[i] = h.r(); }
  for (let i = N - 1; i > 0; i--) { const j = Math.floor(h.r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < N; i++) perm[N + i] = perm[i];
  const v = (x, z) => val[perm[(perm[x & 255] + z) & 255]];
  const b = (x, z) => {
    const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi;
    const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
    return lerp(lerp(v(xi, zi), v(xi + 1, zi), sx), lerp(v(xi, zi + 1), v(xi + 1, zi + 1), sx), sz);
  };
  b.fbm = (x, z, oct = 4) => { let s = 0, a = 0.5, f = 1, t = 0; for (let o = 0; o < oct; o++) { s += a * b(x * f, z * f); t += a; a *= 0.5; f *= 2.03; } return s / t; };
  return b;
}

/* ============================================ 3. RENDU ============================================ */

const renderer = new THREE.WebGLRenderer({ antialias: QUALITE.antialias, powerPreference: 'high-performance' });
renderer.setPixelRatio(QUALITE.ratioMax);
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('scene').append(renderer.domElement);
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 1600);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// Résolution adaptative : moins de pixels si les images tardent (carte graphique modeste), on remonte s'il y a de la marge
const adaptatif = { ratio: QUALITE.ratioMax, cumul: 0, images: 0 };
function ajusterResolution(dt) {
  adaptatif.cumul += dt; adaptatif.images++;
  if (adaptatif.cumul < 1.2) return;
  const moyenne = adaptatif.cumul / adaptatif.images;
  adaptatif.cumul = 0; adaptatif.images = 0;
  let r = adaptatif.ratio;
  if (moyenne > 1 / 45) r = Math.max(QUALITE.ratioMin, r - 0.1);
  else if (moyenne < 1 / 57) r = Math.min(QUALITE.ratioMax, r + 0.05);
  if (Math.abs(r - adaptatif.ratio) > 0.001) { adaptatif.ratio = r; renderer.setPixelRatio(r); }
}

// Libère tout ce qu'une scène a créé (sauf ce qui est marqué partagé)
function liberer(objet) {
  objet.traverse(o => {
    if (o.geometry && !o.geometry.userData.partage) o.geometry.dispose();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      if (m.userData.partage) continue;
      for (const k of ['map', 'alphaMap', 'emissiveMap', 'normalMap']) if (m[k] && !m[k].userData.partage) m[k].dispose();
      m.dispose();
    }
  });
}

/* ============================================ 4. OUTILS DE DÉCOR ============================================ */

function textureCanvas(l, h, dessin, options = {}) {
  const c = document.createElement('canvas'); c.width = l; c.height = h;
  const g = c.getContext('2d');
  dessin(g, l, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (options.repete) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(options.repete[0], options.repete[1]); }
  return t;
}
// (Safari avant iOS 16 n'a pas roundRect)
if (!CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, l, h, r = 0) {
    r = Math.min(r, l / 2, h / 2);
    this.moveTo(x + r, y); this.arcTo(x + l, y, x + l, y + h, r); this.arcTo(x + l, y + h, x, y + h, r);
    this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + l, y, r); this.closePath();
  };
}

// Fusion de géométries colorées (sommet par sommet) : un seul appel de dessin pour beaucoup d'objets à facettes
function fusionner(items) {
  const parts = [];
  let n = 0;
  for (const it of items) {
    let g = it.g.index ? it.g.toNonIndexed() : it.g.clone();
    if (it.m) g.applyMatrix4(it.m);
    g.computeVertexNormals();
    parts.push([g, new THREE.Color(it.c ?? 0xffffff)]);
    n += g.attributes.position.count;
  }
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const [g, c] of parts) {
    const k = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    for (let i = 0; i < k; i++) { col[(o + i) * 3] = c.r; col[(o + i) * 3 + 1] = c.g; col[(o + i) * 3 + 2] = c.b; }
    o += k;
    g.dispose();
  }
  const r = new THREE.BufferGeometry();
  r.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  r.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  r.setAttribute('color', new THREE.BufferAttribute(col, 3));
  r.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  r.computeBoundingSphere();
  return r;
}
const M4 = (x = 0, y = 0, z = 0, ry = 0, s = 1, rx = 0, rz = 0) => {
  const m = new THREE.Matrix4();
  m.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), typeof s === 'number' ? new THREE.Vector3(s, s, s) : s);
  return m;
};
// « Lot » : on y jette des formes colorées, on obtient un seul maillage à la fin
class Lot {
  constructor() { this.items = []; }
  ajouter(g, c, m) { this.items.push({ g, c, m }); return this; }
  boite(lx, ly, lz, c, x, y, z, ry = 0, rx = 0, rz = 0) { return this.ajouter(new THREE.BoxGeometry(lx, ly, lz), c, M4(x, y, z, ry, 1, rx, rz)); }
  cylindre(r1, r2, h, c, x, y, z, seg = 8, ry = 0, rx = 0, rz = 0) { return this.ajouter(new THREE.CylinderGeometry(r1, r2, h, seg), c, M4(x, y, z, ry, 1, rx, rz)); }
  maillage(materiau = MAT.couleurs(), ombres = true) {
    const m = new THREE.Mesh(fusionner(this.items), materiau);
    m.castShadow = ombres; m.receiveShadow = true;
    for (const it of this.items) it.g.dispose();
    return m;
  }
}
const MAT = {
  _c: null,
  couleurs() { if (!this._c) { this._c = new THREE.MeshLambertMaterial({ vertexColors: true }); this._c.userData.partage = true; } return this._c; },
};

// Arbres et plantes (géométries colorées, à instancier)
function geoSapin(h = 1) {
  const l = new Lot();
  l.cylindre(0.18, 0.28, 1.6, 0x5b3a22, 0, 0.8, 0, 6);
  l.ajouter(new THREE.ConeGeometry(1.7, 2.6, 7), 0x2f6b34, M4(0, 2.4, 0));
  l.ajouter(new THREE.ConeGeometry(1.35, 2.3, 7), 0x377a3a, M4(0, 3.6, 0, 0.4));
  l.ajouter(new THREE.ConeGeometry(0.95, 2.0, 7), 0x428a42, M4(0, 4.7, 0, 0.9));
  return fusionner(l.items.map(it => ({ ...it, m: it.m.clone().premultiply(new THREE.Matrix4().makeScale(h, h, h)) })));
}
function geoFeuillu() {
  const l = new Lot();
  l.cylindre(0.22, 0.34, 2.4, 0x6a4529, 0, 1.2, 0, 6);
  l.ajouter(new THREE.IcosahedronGeometry(1.7, 0), 0x4f9440, M4(0, 3.2, 0));
  l.ajouter(new THREE.IcosahedronGeometry(1.25, 0), 0x5fa548, M4(0.9, 3.9, 0.4, 0.5));
  l.ajouter(new THREE.IcosahedronGeometry(1.15, 0), 0x468a3b, M4(-0.8, 3.7, -0.5, 1.1));
  return fusionner(l.items);
}
function geoPalmier() {
  const l = new Lot();
  for (let i = 0; i < 6; i++) l.cylindre(0.2 - i * 0.012, 0.24 - i * 0.012, 1.05, i % 2 ? 0x8a6a3e : 0x9c7a48, 0.06 * i * i * 0.3, 0.5 + i, 0, 6, 0, 0, -0.05 * i);
  const sx = 0.06 * 25 * 0.3;
  for (let k = 0; k < 7; k++) {      // palmes : la base au sommet du tronc, la pointe qui retombe vers l'extérieur
    const a = k / 7 * Math.PI * 2;
    const f = new THREE.ConeGeometry(0.5, 3.4, 3); f.scale(1, 1, 0.22); f.translate(0, 1.7, 0);
    l.ajouter(f, k % 2 ? 0x3f8f3a : 0x4fa245, M4(sx, 6.0, 0, a, 1, 1.85 + (k % 3) * 0.12, 0));
  }
  l.ajouter(new THREE.IcosahedronGeometry(0.35, 0), 0x6b4a2a, M4(sx, 6.2, 0));
  return fusionner(l.items);
}
function geoRocher(graine = 1) {
  const g = new THREE.DodecahedronGeometry(1, 0);
  const h = creerHasard(graine), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (0.8 + h.r() * 0.4), p.getY(i) * (0.55 + h.r() * 0.3), p.getZ(i) * (0.8 + h.r() * 0.4));
  return fusionner([{ g, c: 0x9a948a }]);
}
function geoTouffe() {
  const l = new Lot();
  for (let k = 0; k < 3; k++) {
    const t = new THREE.ConeGeometry(0.07, 0.55, 3); t.translate(0, 0.27, 0);
    l.ajouter(t, k === 1 ? 0x7fb24f : 0x669f3f, M4(Math.cos(k * 2.1) * 0.08, 0, Math.sin(k * 2.1) * 0.08, 0, 1, (k - 1) * 0.35, 0.2 * (k - 1)));
  }
  return fusionner(l.items);
}
function instancier(geo, positions, materiau = MAT.couleurs(), options = {}) {
  const im = new THREE.InstancedMesh(geo, materiau, Math.max(1, positions.length));
  const c = new THREE.Color();
  positions.forEach((p, i) => {
    im.setMatrixAt(i, M4(p.x, p.y ?? 0, p.z, p.ry ?? 0, p.s ?? 1));
    // légère variation de teinte d'un arbre à l'autre (multiplie les couleurs des sommets)
    if (options.teinte) { const t = p.t ?? 0.5; im.setColorAt(i, c.setRGB(0.82 + 0.3 * t, 0.9 + 0.18 * (1 - t), 0.8 + 0.12 * t)); }
  });
  im.count = positions.length;
  im.castShadow = options.ombres ?? true; im.receiveShadow = true;
  im.instanceMatrix.needsUpdate = true;
  return im;
}

// Ciel (dôme dégradé + soleil) et nuages
function creerCiel(scene, o = {}) {
  const u = {
    zenith: { value: new THREE.Color(o.zenith ?? 0x3d8fd6) }, horizon: { value: new THREE.Color(o.horizon ?? 0xcfe6f2) },
    sol: { value: new THREE.Color(o.sol ?? 0x9fc9d8) }, soleilDir: { value: DIR_SOLEIL.clone() },
    soleilCouleur: { value: new THREE.Color(o.soleil ?? 0xffd9a0) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: u, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `uniform vec3 zenith, horizon, sol, soleilDir, soleilCouleur; varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir); float h = d.y;
        vec3 c = h > 0.0 ? mix(horizon, zenith, pow(h, 0.5)) : mix(horizon, sol, clamp(-h * 4.0, 0.0, 1.0));
        float s = max(dot(d, soleilDir), 0.0);
        c += soleilCouleur * (pow(s, 900.0) * 6.0 + pow(s, 14.0) * 0.32 + pow(s, 3.0) * 0.08);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), mat);
  dome.renderOrder = -10; dome.frustumCulled = false;
  scene.add(dome);
  // Nuages : quelques taches douces, loin et haut
  const tex = textureCanvas(256, 128, (g, l, h) => {
    const hz = creerHasard(5);
    for (let k = 0; k < 26; k++) {
      const x = 40 + hz.r() * 176, y = 50 + hz.r() * 40, r = 18 + hz.r() * 30;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,0.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, l, h);
    }
  });
  const nuages = [];
  const hz = creerHasard(o.graineNuages ?? 11);
  for (let k = 0; k < (o.nuages ?? 12); k++) {
    const m = new THREE.SpriteMaterial({ map: tex, color: 0xfff6ea, transparent: true, depthWrite: false, fog: false, opacity: 0.75 + hz.r() * 0.25 });
    const s = new THREE.Sprite(m);
    const a = hz.r() * Math.PI * 2, d = 320 + hz.r() * 380;
    s.position.set(Math.cos(a) * d, 110 + hz.r() * 120, Math.sin(a) * d);
    s.scale.set(180 + hz.r() * 160, 70 + hz.r() * 50, 1);
    s.renderOrder = -9;
    scene.add(s); nuages.push(s);
  }
  return {
    dome,
    maj(dt, cam) {
      dome.position.copy(cam.position);
      for (const s of nuages) { s.position.x += dt * 1.6; if (s.position.x > 800) s.position.x = -800; }
    },
  };
}

// Mer qui scintille (shader) : vagues par sommes de sinus, reflet du ciel, éclats du soleil
function creerMer(scene, o = {}) {
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    temps: { value: 0 }, soleilDir: { value: DIR_SOLEIL.clone() },
    profonde: { value: new THREE.Color(o.profonde ?? 0x0b6a86) }, claire: { value: new THREE.Color(o.claire ?? 0x2fb7c4) },
    ciel: { value: new THREE.Color(o.ciel ?? 0xbfe2f0) }, soleilCouleur: { value: new THREE.Color(0xfff0d0) },
    opacite: { value: o.opacite ?? 0.84 },
  }]);
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, fog: true, depthWrite: false,
    vertexShader: `varying vec3 vMonde;
      #include <fog_pars_vertex>
      void main(){ vec4 m = modelMatrix * vec4(position, 1.0); vMonde = m.xyz; vec4 mvPosition = viewMatrix * m; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform float temps, opacite; uniform vec3 soleilDir, profonde, claire, ciel, soleilCouleur; varying vec3 vMonde;
      #include <fog_pars_fragment>
      vec2 vague(vec2 p, vec2 d, float f, float v, float a){ float ph = dot(p, d) * f + temps * v; return d * (a * f * cos(ph)); }
      void main(){
        vec2 p = vMonde.xz; vec2 g = vec2(0.0);
        g += vague(p, normalize(vec2(1.0, 0.3)), 0.08, 0.9, 0.55);
        g += vague(p, normalize(vec2(-0.4, 1.0)), 0.13, 1.3, 0.32);
        g += vague(p, normalize(vec2(0.7, -0.8)), 0.31, 1.9, 0.11);
        g += vague(p, normalize(vec2(-0.9, -0.2)), 0.57, 2.6, 0.055);
        g += vague(p, normalize(vec2(0.2, 0.95)), 1.31, 3.4, 0.024);
        g += vague(p, normalize(vec2(-0.6, 0.7)), 2.9, 4.6, 0.010);
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 v = normalize(cameraPosition - vMonde);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
        vec3 c = mix(profonde, claire, clamp(0.25 + n.y * 0.2 + g.x * 0.3, 0.0, 1.0));
        c = mix(c, ciel, 0.12 + 0.6 * fres);
        vec3 r = reflect(-v, n); float s = max(dot(r, soleilDir), 0.0);
        c += soleilCouleur * (pow(s, 260.0) * 4.0 + pow(s, 24.0) * 0.18);
        gl_FragColor = vec4(c, opacite + fres * 0.12);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mer = new THREE.Mesh(new THREE.PlaneGeometry(o.taille ?? 2400, o.taille ?? 2400, 1, 1), mat);
  mer.rotation.x = -Math.PI / 2;
  mer.position.y = o.niveau ?? 0;
  mer.renderOrder = 1;
  scene.add(mer);
  return { mer, maj(dt) { uniforms.temps.value += dt; } };
}

// Lumière de fin d'après-midi ; l'ombre du soleil suit le joueur
function lumieres(scene, o = {}) {
  const hemi = new THREE.HemisphereLight(o.ciel ?? 0xcfe8ff, o.sol ?? 0x7a6a45, o.hemi ?? 1.15);
  const soleil = new THREE.DirectionalLight(o.couleur ?? 0xffd6a6, o.intensite ?? 2.4);
  const portee = o.portee ?? 45;
  soleil.castShadow = true;
  soleil.shadow.mapSize.set(QUALITE.ombres, QUALITE.ombres);
  Object.assign(soleil.shadow.camera, { left: -portee, right: portee, top: portee, bottom: -portee, near: 1, far: 260 });
  soleil.shadow.camera.updateProjectionMatrix();
  soleil.shadow.bias = -0.0005; soleil.shadow.normalBias = 0.5;
  scene.add(hemi, soleil, soleil.target);
  const pas = (2 * portee) / QUALITE.ombres;
  return {
    soleil, hemi,
    suivre(p) {   // aligné sur les texels de l'ombre : pas de scintillement en marchant
      const x = Math.round(p.x / pas) * pas, z = Math.round(p.z / pas) * pas;
      soleil.target.position.set(x, 0, z);
      soleil.position.set(x + DIR_SOLEIL.x * 120, DIR_SOLEIL.y * 120, z + DIR_SOLEIL.z * 120);
    },
  };
}

// Panneau de bois avec texte (texture)
function texturePanneau(lignes, o = {}) {
  return textureCanvas(o.l ?? 512, o.h ?? 288, (g, l, h) => {
    g.fillStyle = o.fond ?? '#8a5a2b'; g.fillRect(0, 0, l, h);
    const hz = creerHasard(3);
    for (let y = 0; y < h; y += 4) { g.fillStyle = `rgba(60,30,10,${0.05 + hz.r() * 0.08})`; g.fillRect(0, y, l, 2); }
    g.strokeStyle = 'rgba(50,25,8,.7)'; g.lineWidth = 10; g.strokeRect(5, 5, l - 10, h - 10);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    let y = o.y0 ?? h * 0.28;
    for (const li of lignes) {
      g.font = `${li.gras === false ? 600 : 800} ${li.taille ?? 40}px ${li.police ?? 'Cinzel, Georgia, serif'}`;
      g.fillStyle = li.couleur ?? '#fff4dc';
      g.fillText(li.texte, l / 2, y, l - 40);
      y += (li.taille ?? 40) * (li.interligne ?? 1.35);
    }
    if (o.bientot) {
      g.save(); g.translate(l / 2, h / 2); g.rotate(-0.18);
      g.fillStyle = '#d8b25a'; g.fillRect(-l * 0.55, -34, l * 1.1, 68);
      g.fillStyle = '#3a2508'; g.font = '800 46px Cinzel, Georgia, serif'; g.fillText('Bientôt', 0, 4);
      g.restore();
    }
  });
}

/* ============================================ 5. JOUEUR ET COMMANDES ============================================ */

const joueur = { pos: new THREE.Vector3(0, 5, 10), yaw: 0, pitch: 0, pas: 0, auto: null, vitesse: 0 };
const entree = { touches: new Set(), analogique: null, courirTactile: false };
let monde = null;           // le monde affiché (l'île ou une épreuve)
const etat = { mode: 'chargement', panneau: null, transition: false };

function tourner(dx, dy) {
  joueur.yaw -= dx * JOUEUR.sensibilite;
  joueur.pitch = clamp(joueur.pitch - dy * JOUEUR.sensibilite, -1.35, 1.35);
}
function peutBouger() { return etat.mode === 'jeu' && !etat.panneau && !etat.transition; }

function deplacerJoueur(dt) {
  let ax = 0, az = 0;
  const t = entree.touches;
  if (peutBouger()) {
    if (t.has('KeyW') || t.has('ArrowUp')) az += 1;
    if (t.has('KeyS') || t.has('ArrowDown')) az -= 1;
    if (t.has('KeyA') || t.has('ArrowLeft')) ax -= 1;
    if (t.has('KeyD') || t.has('ArrowRight')) ax += 1;
    if (entree.analogique) { ax += entree.analogique.x; az += entree.analogique.y; }
  }
  let courir = t.has('ShiftLeft') || t.has('ShiftRight') || entree.courirTactile;
  // Pilote automatique (outils d'essai) : vise le prochain point de passage. Il s'arrête pour tourner quand l'écart de
  // cap dépasse 0,5 rad : en courant sans s'arrêter, il coupait les virages et finissait parfois contre un obstacle,
  // entre deux colonnes, sans jamais en ressortir (un vrai joueur, lui, contourne ; voir outils/pieges-ruines.mjs).
  if (joueur.auto && peutBouger()) {
    const c = joueur.auto.cible();
    if (c) {
      const vx = c.x - joueur.pos.x, vz = c.z - joueur.pos.z;
      const cap = Math.atan2(-vx, -vz);
      let d = cap - joueur.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      joueur.yaw += clamp(d, -dt * 6, dt * 6);
      az = Math.hypot(vx, vz) > 0.15 && Math.abs(d) < 0.5 ? 1 : 0; ax = 0; courir = true;
    }
  }
  const m = Math.hypot(ax, az);
  if (m > 1) { ax /= m; az /= m; }
  const v = (courir ? JOUEUR.vitesseRapide : JOUEUR.vitesse) * (monde?.facteurVitesse ?? 1);
  const fx = -Math.sin(joueur.yaw), fz = -Math.cos(joueur.yaw), rx = Math.cos(joueur.yaw), rz = -Math.sin(joueur.yaw);
  const ancien = joueur.pos.clone();
  // en petits pas : pas de traversée de mur même quand une image tarde
  const etapes = Math.max(1, Math.ceil(v * dt / 0.25));
  for (let e = 0; e < etapes; e++) {
    const avant = joueur.pos.clone();
    joueur.pos.x += (fx * az + rx * ax) * v * dt / etapes;
    joueur.pos.z += (fz * az + rz * ax) * v * dt / etapes;
    monde?.collision?.(joueur.pos, avant, JOUEUR.rayon);
  }
  const parcouru = Math.hypot(joueur.pos.x - ancien.x, joueur.pos.z - ancien.z);
  joueur.vitesse = parcouru / Math.max(dt, 1e-4);
  joueur.pas += parcouru;
  if (parcouru > 0.001 && joueur.pas > (courir ? 2.1 : 1.6)) { joueur.pas = 0; Sons.pas(monde?.sol ?? 'herbe'); }
  const balance = Math.sin(performance.now() / 1000 * (courir ? 11 : 8)) * 0.035 * clamp(joueur.vitesse / 4, 0, 1);
  joueur.pos.y = (monde?.hauteur?.(joueur.pos.x, joueur.pos.z) ?? 0) + JOUEUR.hauteurYeux + balance;
}
function placerCamera() {
  camera.position.copy(joueur.pos);
  camera.rotation.set(joueur.pitch, joueur.yaw, 0, 'YXZ');
}
function placerJoueur(p) {
  joueur.pos.set(p.x, 0, p.z); joueur.yaw = p.yaw ?? 0; joueur.pitch = p.pitch ?? 0;
  joueur.pos.y = (monde?.hauteur?.(p.x, p.z) ?? 0) + JOUEUR.hauteurYeux;
  placerCamera();
}

// --- Souris (verrou du pointeur, sinon on regarde en glissant) ---
const canvas = renderer.domElement;
let liberationVoulue = false, glisse = null;
function capturerSouris() {
  if (TACTILE || !peutBouger() || document.pointerLockElement === canvas || !canvas.requestPointerLock) return;
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* refusé : on regarde en glissant */ }
}
function libererSouris() {
  if (document.pointerLockElement) { liberationVoulue = true; try { document.exitPointerLock(); } catch (e) { /* rien */ } }
}
canvas.addEventListener('click', () => { Sons.init(); capturerSouris(); });
canvas.addEventListener('mousedown', e => { if (!TACTILE && document.pointerLockElement !== canvas) glisse = { x: e.clientX, y: e.clientY }; });
addEventListener('mouseup', () => { glisse = null; });
addEventListener('mousemove', e => {
  if (etat.mode !== 'jeu' || etat.panneau) return;
  if (document.pointerLockElement === canvas) tourner(e.movementX, e.movementY);
  else if (glisse) { tourner((e.clientX - glisse.x) * 1.2, (e.clientY - glisse.y) * 1.2); glisse = { x: e.clientX, y: e.clientY }; }
});
document.addEventListener('pointerlockchange', () => {
  const verrou = document.pointerLockElement === canvas;
  $('viseur').hidden = !verrou;
  if (!verrou && !liberationVoulue && etat.mode === 'jeu' && !etat.panneau) mettreEnPause();
  liberationVoulue = false;
});

// --- Clavier ---
addEventListener('keydown', e => {
  if (e.target.matches && e.target.matches('input')) { if (e.key === 'Escape') e.target.blur(); return; }
  if (e.ctrlKey && e.shiftKey && e.code === 'KeyV') { e.preventDefault(); basculerVerification(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  Sons.init();
  if (e.code === 'KeyM') { basculerMuet(); return; }
  if (etat.panneau === 'question') { Questions.touche(e); return; }
  if (etat.panneau === 'cadenas') { Cadenas.touche(e); return; }
  if (etat.panneau === 'info') { Info.touche(e); return; }
  if (etat.panneau === 'carnet') { if (e.code === 'KeyC' || e.key === 'Escape') fermerCarnet(); return; }
  if (etat.mode === 'pause') { if (e.key === 'Escape') reprendre(); return; }
  if (etat.mode !== 'jeu') return;
  entree.touches.add(e.code);
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'KeyC') ouvrirCarnet();
  else if (e.code === 'KeyE' || e.code === 'Enter') agir();
  else if (e.key === 'Escape') mettreEnPause();
});
addEventListener('keyup', e => entree.touches.delete(e.code));
addEventListener('blur', () => entree.touches.clear());

// --- Commandes tactiles : joystick à gauche, regard à droite (deux pouces à la fois) ---
const Tactile = { joystick: null, regard: null };
{
  const zoneJ = $('zone-joystick'), base = $('joystick'), manette = $('manette'), zoneR = $('zone-regard');
  const fin = (zone, f) => { for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) zone.addEventListener(t, f); };
  const capturer = (zone, id) => { try { zone.setPointerCapture(id); } catch (e) { /* doigt déjà levé */ } };
  const suivre = e => {
    const J = Tactile.joystick;
    let dx = e.clientX - J.cx, dy = e.clientY - J.cy;
    const l = Math.hypot(dx, dy);
    if (l > J.course) { dx *= J.course / l; dy *= J.course / l; }
    manette.style.transform = `translate(${dx}px, ${dy}px)`;
    let x = dx / J.course, y = -dy / J.course;
    const m = Math.hypot(x, y), mort = 0.12;
    if (m < mort) x = y = 0; else { const k = (m - mort) / (1 - mort) / m; x *= k; y *= k; }
    entree.analogique = { x, y };
  };
  zoneJ.addEventListener('pointerdown', e => {
    e.preventDefault(); Sons.init();
    if (Tactile.joystick || !peutBouger()) return;
    capturer(zoneJ, e.pointerId);
    const r = base.offsetWidth / 2, marge = 10;
    const cx = clamp(e.clientX, r + marge, innerWidth - r - marge), cy = clamp(e.clientY, r + marge, innerHeight - r - marge);
    base.style.left = (cx - r) + 'px'; base.style.bottom = (innerHeight - cy - r) + 'px';
    base.classList.add('actif');
    Tactile.joystick = { id: e.pointerId, cx, cy, course: r * 0.62 };
    suivre(e);
  });
  zoneJ.addEventListener('pointermove', e => { if (Tactile.joystick && e.pointerId === Tactile.joystick.id) suivre(e); });
  fin(zoneJ, e => {
    if (!Tactile.joystick || e.pointerId !== Tactile.joystick.id) return;
    Tactile.joystick = null; entree.analogique = null;
    base.classList.remove('actif'); base.style.left = base.style.bottom = ''; manette.style.transform = '';
  });
  zoneR.addEventListener('pointerdown', e => {
    e.preventDefault(); Sons.init();
    if (Tactile.regard || !peutBouger()) return;
    capturer(zoneR, e.pointerId);
    Tactile.regard = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  zoneR.addEventListener('pointermove', e => {
    const R = Tactile.regard;
    if (!R || e.pointerId !== R.id) return;
    const f = 3.4 / (Math.max(innerWidth, innerHeight) * JOUEUR.sensibilite);
    tourner((e.clientX - R.x) * f, (e.clientY - R.y) * f);
    R.x = e.clientX; R.y = e.clientY;
  });
  fin(zoneR, e => { if (Tactile.regard && e.pointerId === Tactile.regard.id) Tactile.regard = null; });
  const btnCourir = $('btn-courir');
  btnCourir.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation();
    entree.courirTactile = !entree.courirTactile;
    btnCourir.setAttribute('aria-pressed', String(entree.courirTactile));
  });
  $('btn-agir').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); agir(); });
  $('btn-pause-tactile').addEventListener('click', () => mettreEnPause());
  $('btn-carnet').addEventListener('click', () => { Sons.init(); ouvrirCarnet(); });
  if (TACTILE) {
    addEventListener('touchend', () => Sons.init(), { passive: true });
    for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, e => e.preventDefault());
    document.addEventListener('touchmove', e => { if (e.touches.length > 1 || !e.target.closest('.ecran')) e.preventDefault(); }, { passive: false });
    document.addEventListener('dblclick', e => e.preventDefault());
  }
  const portrait = matchMedia('(orientation: portrait)');
  let portraitAccepte = false;
  const majOrientation = () => { $('tourner').hidden = !(TACTILE && portrait.matches && !portraitAccepte && innerWidth < 700); };
  (portrait.addEventListener ? portrait.addEventListener('change', majOrientation) : portrait.addListener(majOrientation));
  $('btn-portrait').addEventListener('click', () => { portraitAccepte = true; majOrientation(); });
  majOrientation();
}
function majCommandesTactiles() {
  const voir = TACTILE && etat.mode === 'jeu' && !etat.panneau;
  for (const id of ['zone-joystick', 'zone-regard', 'joystick', 'btn-courir', 'btn-pause-tactile']) $(id).hidden = !voir;
  if (!voir) { Tactile.joystick = Tactile.regard = null; entree.analogique = null; }
}

/* ============================================ 6. SONS (WEB AUDIO, TOUT EST SYNTHÉTISÉ) ============================================ */

const Sons = {
  ctx: null, muet: false, volumes: { general: 70, ambiance: 70, effets: 85 },
  nomProfil: 'ile', prochainOiseau: 0, prochaineMouette: 0, prochaineNote: 0, mesure: 0,
  init() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* non pris en charge */ }
    const ctx = this.ctx = new AC();
    try { const v = ctx.createBufferSource(); v.buffer = ctx.createBuffer(1, 1, 22050); v.connect(ctx.destination); v.start(0); } catch (e) { /* rien */ }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    this.maitre = ctx.createGain(); this.maitre.connect(ctx.destination);
    this.ambiance = ctx.createGain(); this.ambiance.connect(this.maitre);
    this.effets = ctx.createGain(); this.effets.connect(this.maitre);
    // écho doux (musique, oiseaux, carillons)
    this.echo = ctx.createDelay(1); this.echo.delayTime.value = 0.33;
    const retour = ctx.createGain(); retour.gain.value = 0.32; const filtre = ctx.createBiquadFilter(); filtre.type = 'lowpass'; filtre.frequency.value = 2400;
    this.echo.connect(filtre); filtre.connect(retour); retour.connect(this.echo);
    this.echoSortie = ctx.createGain(); this.echoSortie.gain.value = 0.5; filtre.connect(this.echoSortie); this.echoSortie.connect(this.ambiance);
    const n = ctx.sampleRate * 2, buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    let brun = 0;
    for (let i = 0; i < n; i++) { const b = Math.random() * 2 - 1; brun = (brun + 0.02 * b) / 1.02; d[i] = brun * 3.5; }
    this.bruit = buf;
    const blanc = ctx.createBuffer(1, n, ctx.sampleRate), db = blanc.getChannelData(0);
    for (let i = 0; i < n; i++) db[i] = Math.random() * 2 - 1;
    this.blanc = blanc;
    // vagues : bruit brun filtré, volume qui respire ; vent : bruit blanc en bande passante qui ondule
    this.vagues = this.boucleBruit(this.bruit, 'lowpass', 520, 0);
    this.vent = this.boucleBruit(this.blanc, 'bandpass', 600, 0);
    this.vent.filtre.Q.value = 0.7;
    this.appliquerVolumes(true);
    this.profil(this.nomProfil);
  },
  boucleBruit(buf, type, freq, gain) {
    const ctx = this.ctx, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = buf; s.loop = true; f.type = type; f.frequency.value = freq; g.gain.value = gain;
    s.connect(f); f.connect(g); g.connect(this.ambiance); s.start();
    return { source: s, filtre: f, gain: g, cible: 0 };
  },
  appliquerVolumes(immediat = false) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, r = (p, v) => (immediat ? p.setValueAtTime(v, t) : p.setTargetAtTime(v, t, 0.04));
    r(this.maitre.gain, this.muet ? 0 : this.volumes.general / 100);
    r(this.ambiance.gain, this.volumes.ambiance / 100);
    r(this.effets.gain, this.volumes.effets / 100);
  },
  // Ambiance de chaque lieu : vagues, vent, oiseaux, mouettes, tempo de la musique
  PROFILS: {
    ile: { vagues: 0.22, vent: 0.05, oiseaux: 5, mouettes: 14, tempo: 0.62, musique: 1 },
    foret: { vagues: 0.0, vent: 0.07, oiseaux: 2.5, mouettes: 0, tempo: 0.68, musique: 0.9 },
    plage: { vagues: 0.42, vent: 0.08, oiseaux: 0, mouettes: 6, tempo: 0.42, musique: 0.8 },
    marais: { vagues: 0.0, vent: 0.1, oiseaux: 0, mouettes: 0, tempo: 0.85, musique: 0.65, grenouilles: 2.2 },
    mine: { vagues: 0.0, vent: 0.13, oiseaux: 0, mouettes: 0, tempo: 0.95, musique: 0.55, gouttes: 1.6 },
    phare: { vagues: 0.1, vent: 0.17, oiseaux: 0, mouettes: 9, tempo: 0.8, musique: 0.7 },
    ruines: { vagues: 0.0, vent: 0.11, oiseaux: 4, mouettes: 0, tempo: 0.72, musique: 0.9 },
    titre: { vagues: 0.18, vent: 0.04, oiseaux: 7, mouettes: 16, tempo: 0.7, musique: 1 },
  },
  profil(nom) {
    this.nomProfil = nom;
    if (!this.ctx) return;
    const p = this.PROFILS[nom] || this.PROFILS.ile, t = this.ctx.currentTime;
    this.vagues.cible = p.vagues; this.vent.gain.gain.setTargetAtTime(p.vent, t, 1.5);
    this.p = p;
  },
  maj() {
    if (!this.ctx || this.ctx.state !== 'running' || !this.p) return;
    const t = this.ctx.currentTime, p = this.p;
    // houle : le volume des vagues monte et descend
    const houle = 0.55 + 0.45 * Math.sin(t * 0.85) * Math.sin(t * 0.31 + 1);
    this.vagues.gain.gain.setTargetAtTime(this.vagues.cible * houle, t, 0.3);
    this.vent.filtre.frequency.setTargetAtTime(480 + 260 * Math.sin(t * 0.2), t, 0.5);
    if (p.oiseaux && t > this.prochainOiseau) { this.oiseau(); this.prochainOiseau = t + p.oiseaux * (0.5 + Math.random()); }
    if (p.mouettes && t > this.prochaineMouette) { this.mouette(); this.prochaineMouette = t + p.mouettes * (0.6 + Math.random()); }
    if (p.grenouilles && t > this.prochainOiseau) { this.grenouille(); this.prochainOiseau = t + p.grenouilles * (0.4 + Math.random()); }
    if (p.gouttes && t > this.prochainOiseau) { this.goutte(); this.prochainOiseau = t + p.gouttes * (0.3 + Math.random()); }
    if (p.musique && t > this.prochaineNote - 0.05) this.musique(p);
  },
  grenouille() {   // croassement : deux ou trois coups graves et rauques
    const t = this.ctx.currentTime + 0.05, base = 95 + Math.random() * 70, n = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < n; i++) this.note(base * 1.6, t + i * 0.13, 0.1, { type: 'sawtooth', glisse: base, volume: 0.022, canal: this.ambiance, attaque: 0.015 });
  },
  goutte() {       // goutte qui tombe dans une flaque, avec écho de caverne
    const t = this.ctx.currentTime + 0.05, f = 900 + Math.random() * 900;
    this.note(f, t, 0.12, { glisse: f * 0.45, volume: 0.04, canal: this.ambiance, echo: true, attaque: 0.003 });
  },
  note(freq, debut, duree, o = {}) {
    const ctx = this.ctx, osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = o.type || 'sine'; osc.frequency.setValueAtTime(freq, debut);
    if (o.glisse) osc.frequency.exponentialRampToValueAtTime(o.glisse, debut + duree);
    const v = o.volume ?? 0.2;
    g.gain.setValueAtTime(0.0001, debut);
    g.gain.linearRampToValueAtTime(v, debut + (o.attaque ?? 0.01));
    g.gain.exponentialRampToValueAtTime(0.0001, debut + duree);
    osc.connect(g); g.connect(o.canal || this.effets);
    if (o.echo) g.connect(this.echo);
    osc.start(debut); osc.stop(debut + duree + 0.05);
  },
  oiseau() {
    const t = this.ctx.currentTime + 0.05, base = 2200 + Math.random() * 1800, n = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) this.note(base * (1 + Math.random() * 0.2), t + i * 0.11, 0.09, { glisse: base * (1.3 + Math.random() * 0.3), volume: 0.035, canal: this.ambiance, echo: true });
  },
  mouette() {
    const t = this.ctx.currentTime + 0.05;
    for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++) this.note(1350 - i * 60, t + i * 0.32, 0.26, { type: 'triangle', glisse: 760, volume: 0.03, canal: this.ambiance, attaque: 0.03 });
  },
  // Musique douce, générée : accords tenus et petites notes de la gamme pentatonique
  ACCORDS: [[261.6, 329.6, 392.0], [220.0, 261.6, 329.6], [174.6, 220.0, 261.6], [196.0, 246.9, 293.7]],
  GAMME: [523.3, 587.3, 659.3, 784.0, 880.0, 1046.5, 1174.7, 1318.5],
  musique(p) {
    const t = Math.max(this.ctx.currentTime, this.prochaineNote);
    const temps = p.tempo;
    if (this.mesure % 8 === 0) {
      const acc = this.ACCORDS[(this.mesure / 8) % 4];
      for (const f of acc) this.note(f / 2, t, temps * 8.5, { type: 'sine', volume: 0.028 * p.musique, canal: this.ambiance, attaque: 1.4 });
    }
    if (Math.random() < 0.55) {
      const acc = this.ACCORDS[Math.floor(this.mesure / 8) % 4];
      const f = Math.random() < 0.5 ? acc[Math.floor(Math.random() * 3)] * 2 : this.GAMME[Math.floor(Math.random() * this.GAMME.length)];
      this.note(f, t, 1.4, { type: 'triangle', volume: 0.04 * p.musique, canal: this.ambiance, echo: true });
    }
    this.mesure++;
    this.prochaineNote = t + temps;
  },
  // Effets
  bonne() { if (!this.ctx) return; const t = this.ctx.currentTime; this.note(659.3, t, 0.25, { type: 'triangle', volume: 0.22 }); this.note(987.8, t + 0.1, 0.45, { type: 'triangle', volume: 0.22, echo: true }); },
  mauvaise() { if (!this.ctx) return; const t = this.ctx.currentTime; this.note(233, t, 0.35, { type: 'triangle', glisse: 175, volume: 0.22 }); this.note(185, t + 0.16, 0.45, { type: 'sine', glisse: 140, volume: 0.18 }); },
  chiffre() {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    [523.3, 659.3, 784, 1046.5, 1318.5, 1568].forEach((f, i) => this.note(f, t + i * 0.09, 0.6, { type: 'triangle', volume: 0.16, echo: true }));
    this.note(2093, t + 0.6, 1.2, { type: 'sine', volume: 0.08, echo: true });
  },
  grille() {
    if (!this.ctx) return; const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.blanc; f.type = 'bandpass'; f.frequency.setValueAtTime(900, t); f.frequency.linearRampToValueAtTime(300, t + 1); f.Q.value = 8;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.25, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    s.connect(f); f.connect(g); g.connect(this.effets); s.start(t); s.stop(t + 1.2);
    this.note(130, t, 0.6, { type: 'square', volume: 0.04, glisse: 90 });
  },
  coffre() {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    const suite = [[392, 523.3, 659.3], [440, 554.4, 659.3], [493.9, 587.3, 740], [523.3, 659.3, 784, 1046.5]];
    suite.forEach((acc, i) => acc.forEach(f => this.note(f, t + i * 0.42, i === 3 ? 2.6 : 0.5, { type: 'triangle', volume: 0.12, echo: true })));
    for (let i = 0; i < 18; i++) this.note(1800 + Math.random() * 2400, t + 1.3 + i * 0.07, 0.25, { volume: 0.04, echo: true });
  },
  tic(fort = false) { if (!this.ctx) return; this.note(fort ? 1320 : 880, this.ctx.currentTime, 0.08, { type: 'square', volume: 0.05 }); },
  depart() { if (!this.ctx) return; const t = this.ctx.currentTime; this.note(1046.5, t, 0.5, { type: 'square', volume: 0.07 }); this.note(1568, t + 0.05, 0.6, { type: 'triangle', volume: 0.1 }); },
  clic() { if (!this.ctx) return; this.note(1200, this.ctx.currentTime, 0.04, { type: 'triangle', volume: 0.05 }); },
  // Bruit filtré bref (craquements, éclaboussures)
  souffle(type, f0, f1, duree, volume, q = 1) {
    const ctx = this.ctx, t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.blanc; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + duree);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(volume, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + duree);
    s.connect(f); f.connect(g); g.connect(this.effets); s.start(t, Math.random()); s.stop(t + duree + 0.05);
  },
  craque() {        // planche qui cède : craquements secs puis un coup sourd
    if (!this.ctx) return; const t = this.ctx.currentTime;
    for (let i = 0; i < 4; i++) setTimeout(() => this.ctx && this.souffle('bandpass', 2400 + Math.random() * 1500, 900, 0.07, 0.22, 3), i * 70 + Math.random() * 40);
    this.note(110, t + 0.3, 0.3, { type: 'triangle', glisse: 60, volume: 0.2 });
  },
  plouf() {         // chute dans l'eau
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.souffle('lowpass', 2600, 180, 0.9, 0.35);
    this.note(150, t, 0.4, { glisse: 55, volume: 0.22 });
    for (let i = 0; i < 6; i++) this.note(700 + Math.random() * 900, t + 0.15 + Math.random() * 0.5, 0.08, { glisse: 400, volume: 0.03 });
  },
  aiguillage() {    // levier et rail qui bascule : choc métallique
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.note(310, t, 0.25, { type: 'square', glisse: 240, volume: 0.06 });
    this.note(1870, t + 0.02, 0.5, { type: 'triangle', volume: 0.06, echo: true });
    this.souffle('highpass', 3000, 1500, 0.15, 0.15);
  },
  allumage() {      // la lampe du phare se rallume : souffle qui monte, puis un accord lumineux
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.souffle('lowpass', 180, 1800, 1.3, 0.3);
    [261.6, 329.6, 392, 523.3, 659.3].forEach((f, i) => this.note(f, t + 0.45 + i * 0.12, 2.4, { type: 'triangle', volume: 0.09, echo: true, attaque: 0.08 }));
  },
  parchemin() {     // parchemin gagné : petit arpège qui monte
    if (!this.ctx) return; const t = this.ctx.currentTime;
    [784, 988, 1175, 1568].forEach((f, i) => this.note(f, t + 0.25 + i * 0.07, 0.45, { type: 'triangle', volume: 0.08, echo: true }));
  },
  // Roulement continu du chariot : volume et grave selon la vitesse (0 = arrêt)
  roulement(v) {
    if (!this.ctx) return; const ctx = this.ctx, t = ctx.currentTime;
    if (!this.roul) {
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = this.bruit; s.loop = true; f.type = 'lowpass'; f.frequency.value = 200; g.gain.value = 0;
      s.connect(f); f.connect(g); g.connect(this.effets); s.start();
      this.roul = { f, g };
    }
    // à rappeler à chaque image : sans nouvel appel (pause, épreuve quittée), le bruit s'éteint de lui-même
    this.roul.g.gain.cancelScheduledValues(t);
    this.roul.g.gain.setTargetAtTime(Math.min(0.5, v * 0.07), t, 0.15);
    this.roul.g.gain.setTargetAtTime(0, t + 0.3, 0.1);
    this.roul.f.frequency.setTargetAtTime(180 + v * 70, t, 0.2);
  },
  pas(sol) {
    if (!this.ctx) return; const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.blanc; s.playbackRate.value = 0.7 + Math.random() * 0.3;
    f.type = sol === 'sable' ? 'lowpass' : sol === 'pierre' ? 'highpass' : 'bandpass';
    f.frequency.value = sol === 'sable' ? 700 : sol === 'pierre' ? 2500 : 1300;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(sol === 'pierre' ? 0.05 : 0.07, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    s.connect(f); f.connect(g); g.connect(this.effets); s.start(t, Math.random()); s.stop(t + 0.15);
  },
};

// Réglages du son : écran « Son » et menu de pause (gardés dans le navigateur)
const REGLAGES_SON = [
  { cle: 'general', nom: 'Volume général' },
  { cle: 'ambiance', nom: 'Ambiance', aide: 'Vagues, vent, oiseaux et musique' },
  { cle: 'effets', nom: 'Effets', aide: 'Réponses, grilles, chiffres, coffre, pas' },
];
const curseursSon = [];
function construireReglagesSon(conteneur) {
  for (const r of REGLAGES_SON) {
    const ligne = document.createElement('div'); ligne.className = 'reglage-son';
    const label = document.createElement('label'), sortie = document.createElement('output'), c = document.createElement('input');
    c.type = 'range'; c.min = '0'; c.max = '100'; c.step = '1'; c.id = `${conteneur.id}-${r.cle}`;
    label.htmlFor = c.id; label.textContent = r.nom;
    c.addEventListener('input', () => {
      Sons.volumes[r.cle] = +c.value; Sons.init(); Sons.appliquerVolumes(); majCurseursSon();
      const reg = Stockage.lire(JEU.cleReglages) || {}; reg.volumes = Sons.volumes; Stockage.ecrire(JEU.cleReglages, reg);
      if (r.cle !== 'ambiance') Sons.clic();
    });
    ligne.append(label, sortie, c);
    if (r.aide) { const p = document.createElement('p'); p.className = 'aide'; p.textContent = r.aide; ligne.append(p); }
    conteneur.append(ligne);
    curseursSon.push({ cle: r.cle, c, sortie });
  }
}
function majCurseursSon() {
  for (const { cle, c, sortie } of curseursSon) { if (+c.value !== Sons.volumes[cle]) c.value = String(Sons.volumes[cle]); sortie.textContent = Sons.volumes[cle] + ' %'; }
}
function basculerMuet() {
  Sons.init(); Sons.muet = !Sons.muet; Sons.appliquerVolumes();
  $('indicateur-muet').hidden = !Sons.muet;
  message(Sons.muet ? 'Son coupé (M pour le remettre)' : 'Son remis', 1400);
}

/* ============================================ 7. INTERFACE ============================================ */

// Formules : KaTeX en MathML (aucune feuille de style nécessaire) ; sinon, texte lisible
function texEnTexte(tex) {
  let s = tex;
  for (let k = 0; k < 6; k++) s = s.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)').replace(/\\sqrt\{([^{}]*)\}/g, '√($1)');
  return s.replace(/\\displaystyle|\\left|\\right|\\,|\\!/g, '').replace(/\\int/g, '∫').replace(/\\sum_\{([^}]*)\}\^\{([^}]*)\}/g, 'Σ[$1→$2]')
    .replace(/\\lim_\{n\\to\\infty\}/g, 'lim(n→∞) ').replace(/\\to/g, '→').replace(/\\infty/g, '∞').replace(/\\cdots/g, '⋯').replace(/\\ldots/g, '…')
    .replace(/\\cdot/g, '·').replace(/\\Delta/g, 'Δ').replace(/\\(sin|cos|tan|ln|arctan|arcsin|arccos|lim)/g, '$1')
    .replace(/\^\{([^}]*)\}/g, '^($1)').replace(/_\{([^}]*)\}/g, '_$1').replace(/[{}]/g, '').replace(/\\/g, '');
}
// En MathML, le navigateur ne met pas l'espace fine que TeX place devant sin, cos, ln… : « x\sin(3x) » s'afficherait
// « xsin(3x) ». On l'ajoute après une lettre, un chiffre ou une parenthèse fermante. Et KaTeX rend \, et \; par une
// simple espace que le MathML ignore : on les remplace par \kern, qui donne un vrai <mspace>.
const ESPACE_FONCTION = /([0-9A-Za-z)}\]])\s*(\\(?:sin|cos|tan|sec|csc|cot|ln|log|exp|arcsin|arccos|arctan))(?![A-Za-z])/g;
const texMathml = tex => tex.replace(ESPACE_FONCTION, '$1\\,$2').replace(/\\,/g, '\\kern{0.17em}').replace(/\\;/g, '\\kern{0.28em}');
function rendreTex(el, tex, affiche = false) {
  el.textContent = '';
  if (window.katex) {
    try { window.katex.render(texMathml(tex), el, { output: 'mathml', displayMode: affiche, throwOnError: true }); return; } catch (e) { /* repli */ }
  }
  el.textContent = texEnTexte(tex);
}
function rendreMixte(el, texte) {
  el.textContent = '';
  texte.split('$').forEach((morceau, k) => {
    if (!morceau) return;
    if (k % 2) { const s = document.createElement('span'); rendreTex(s, morceau); el.append(s); } else el.append(document.createTextNode(morceau));
  });
}

let minuterieMessage = null;
function message(texte, duree = 2600) {
  const m = $('message');
  m.textContent = texte; m.classList.add('visible');
  clearTimeout(minuterieMessage);
  minuterieMessage = setTimeout(() => m.classList.remove('visible'), duree);
}
function flashPenalite(texte) {
  const f = $('flash-penalite'); f.textContent = texte; f.classList.add('visible');
  setTimeout(() => f.classList.remove('visible'), 1400);
}
let derniereInvite = null;
function invite(texte) {
  const el = $('invite'), agirCache = !(texte && TACTILE && peutBouger());
  if ($('btn-agir').hidden !== agirCache) $('btn-agir').hidden = agirCache;
  if (texte === derniereInvite) return;      // appelé à chaque image : on ne touche au DOM que si ça change
  derniereInvite = texte;
  if (!texte) { el.hidden = true; return; }
  el.innerHTML = `<kbd>E</kbd>${echapper(texte)}`; el.hidden = false;
}
function ouvrirPanneau(nom) {
  etat.panneau = nom; libererSouris(); entree.touches.clear(); majCommandesTactiles(); invite(null);
  $('message').classList.remove('visible');
}
function fermerPanneau() {
  etat.panneau = null; majCommandesTactiles();
}
async function fondu(action) {
  etat.transition = true;
  $('fondu').classList.add('noir');
  await attendre(480);
  try { await action(); } finally {
    await attendre(60);
    $('fondu').classList.remove('noir');
    etat.transition = false;
  }
}

// Fenêtre d'information générique : titre, texte (HTML construit par le jeu), boutons
const Info = {
  resoudre: null, boutons: [],
  ouvrir({ titre, html, boutons }) {
    return new Promise(resolve => {
      if (this.resoudre) this.resoudre(null);
      ouvrirPanneau('info');
      $('info-titre').textContent = titre;
      $('info-texte').innerHTML = html;
      const zone = $('info-boutons'); zone.textContent = '';
      this.boutons = boutons.map(b => {
        const el = document.createElement('button'); el.type = 'button';
        el.className = 'btn' + (b.principal ? ' principal' : ''); el.textContent = b.texte;
        el.addEventListener('click', () => this.fermer(b.valeur ?? b.texte));
        zone.append(el);
        return { ...b, el };
      });
      $('ecran-info').hidden = false;
      this.resoudre = resolve;
      setTimeout(() => (this.boutons.find(b => b.principal) || this.boutons[0])?.el.focus(), 50);
    });
  },
  fermer(valeur) {
    $('ecran-info').hidden = true;
    fermerPanneau();
    const r = this.resoudre; this.resoudre = null;
    if (r) r(valeur);
  },
  touche(e) {
    if (e.key === 'Enter') {
      if (document.activeElement?.parentElement === $('info-boutons')) return;   // le bouton qui a le focus reçoit le clic
      e.preventDefault();
      const b = this.boutons.find(x => x.principal) || this.boutons[0];
      if (b) this.fermer(b.valeur ?? b.texte);
    }
    else if (e.key === 'Escape') { const b = this.boutons.find(x => x.annuler); if (b) this.fermer(b.valeur ?? b.texte); }
  },
};

/* ============================================ 8. QUESTIONS ============================================ */

const Questions = {
  hasard: creerHasard(),
  q: null, resoudre: null, repondue: false, options: null,
  // Pose une question ; rend une promesse { juste } (après la réponse) ou { annule, q } (fermée sans répondre).
  // options : { notion, niveau, titre, info, q (question déjà tirée), fermable, texteErreur, onMauvaise }
  poser(options) {
    return new Promise(resolve => {
      const q = options.q || genererQuestion(options.notion, options.niveau, this.hasard);
      this.q = q; this.options = options; this.resoudre = resolve; this.repondue = false; this.choixFait = null;
      $('btn-q-suivante').textContent = options.texteSuivante || 'Nouvelle question';
      $('q-titre').textContent = options.titre || NOMS_NOTIONS[q.notion];
      $('q-info').textContent = options.info || '';
      rendreMixte($('q-texte'), q.texte);
      $('q-formule').hidden = !q.formule;
      if (q.formule) rendreTex($('q-formule'), q.formule, true);
      const zone = $('q-choix'); zone.textContent = '';
      q.choix.forEach((c, k) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'choix';
        const num = document.createElement('span'); num.className = 'num'; num.textContent = String(k + 1);
        const corps = document.createElement('span'); rendreTex(corps, T_DISPLAY + c.tex);
        b.append(num, corps);
        b.addEventListener('click', () => this.choisir(k));
        zone.append(b);
      });
      this.majVerification();
      $('q-retour').hidden = true;
      $('btn-q-suivante').hidden = true;
      $('btn-q-fermer').hidden = options.fermable === false;
      ouvrirPanneau('question');
      $('panneau-question').hidden = false;
      $('panneau-question').scrollTop = 0;
    });
  },
  majVerification() {
    if (!this.q) return;
    [...$('q-choix').children].forEach((b, k) => b.classList.toggle('verif-bonne', Verification.actif && this.q.choix[k].bon));
  },
  choisir(k) {
    if (this.repondue || !this.q) return;
    this.repondue = true; this.choixFait = k;
    const q = this.q, c = q.choix[k], boutons = [...$('q-choix').children];
    boutons.forEach(b => (b.disabled = true));
    Partie.compterReponse(q.notion, c.bon);
    if (c.bon) {
      boutons[k].classList.add('bonne');
      $('q-verdict').textContent = 'Bonne réponse !'; $('q-verdict').className = 'bon';
      $('q-bonne').textContent = ''; $('q-erreur').textContent = ''; $('q-methode').textContent = '';
      $('q-retour').hidden = false;
      $('btn-q-fermer').hidden = true;
      Sons.bonne();
      setTimeout(() => this.terminer({ juste: true }), 850);
    } else {
      boutons[k].classList.add('mauvaise');
      boutons[q.choix.findIndex(x => x.bon)].classList.add('bonne');
      $('q-verdict').textContent = 'Pas tout à fait…' + (this.options.texteErreur ? ' ' + this.options.texteErreur : '');
      $('q-verdict').className = 'mauvais';
      const bonne = q.choix.find(x => x.bon);
      rendreMixte($('q-bonne'), `Bonne réponse : $${T_DISPLAY}${bonne.tex}$`);
      rendreMixte($('q-erreur'), `Ton choix est celui de quelqu'un qui ${c.erreur}.`);
      rendreMixte($('q-methode'), q.methode);
      $('q-retour').hidden = false;
      $('btn-q-fermer').hidden = true;
      $('btn-q-suivante').hidden = false;
      $('btn-q-suivante').focus();
      Sons.mauvaise();
      this.options.onMauvaise?.();
    }
  },
  terminer(resultat) {
    $('panneau-question').hidden = true;
    fermerPanneau();
    const r = this.resoudre; this.resoudre = null; this.q = null;
    // choix : numéro (0 à 5) du choix cliqué, s'il y en a un (planche du pont, voie de la mine)
    if (r) r({ choix: this.choixFait, ...resultat });
  },
  // Ferme de force (temps écoulé) : la promesse rend { annule: true, force: true }
  annuler() { if (this.resoudre) this.terminer({ annule: true, force: true, q: this.repondue ? null : this.q }); },
  touche(e) {
    const n = Number(e.key);
    if (n >= 1 && n <= 6 && !this.repondue) { e.preventDefault(); this.choisir(n - 1); }
    else if (e.key === 'Enter' && !$('btn-q-suivante').hidden) { e.preventDefault(); this.terminer({ juste: false }); }
    else if (e.key === 'Escape' && !this.repondue && this.options?.fermable !== false) this.terminer({ annule: true, q: this.q });
  },
};
const T_DISPLAY = String.raw`\displaystyle `;
$('btn-q-suivante').addEventListener('click', () => Questions.terminer({ juste: false }));
$('btn-q-fermer').addEventListener('click', () => { if (!Questions.repondue) Questions.terminer({ annule: true, q: Questions.q }); });

// Pour les épreuves : pose des questions jusqu'à une bonne réponse (une nouvelle question après chaque erreur).
// Rend { juste: true } ou { annule: true, q } si l'élève recule (la même question reviendra la prochaine fois).
async function questionJusquaReussite(o) {
  let q = o.q || null;
  for (;;) {
    const r = await Questions.poser({ ...o, q });
    if (r.annule) return r;
    if (r.juste) return r;
    q = null;   // nouvelle question
  }
}

/* ============================================ 9. PARTIE ET SAUVEGARDE ============================================ */

const Partie = {
  donnees: null,
  nouvelle(prenom, nom) {
    const stats = {}; for (const n of Object.keys(NOMS_NOTIONS)) stats[n] = { bonnes: 0, total: 0 };
    // id : adresse du résultat transmis ; compte : le compte MathPratique connecté au départ (une partie commencée
    // avec un autre compte, sur un ordinateur partagé, n'est ni transmise ni classée sous le mauvais nom)
    this.donnees = {
      v: JEU.versionSauvegarde, graine: (Math.random() * 2 ** 32) >>> 0, prenom, nom, creee: dateLocale(),
      id: nouvelIdPartie(), compte: EnLigne.compte,
      temps: 0, epreuves: {}, stats, verification: false, terminee: false,
    };
    this.sauver();
  },
  // La sauvegarde porte un sceau (empreinte de son contenu) : retouchée à la main, elle reste jouable, mais la partie
  // est marquée « retouchée » : son résultat arrive « Non vérifié » chez l'enseignant et son temps ne va pas au classement.
  charger() {
    const d = Stockage.lire(JEU.cleSauvegarde);
    if (!d || d.v !== JEU.versionSauvegarde || typeof d.graine !== 'number' || typeof d.temps !== 'number' || !d.stats || !d.epreuves) return null;
    const { s, ...reste } = d;
    if (s !== sceau('partie', reste)) d.retouchee = true;
    return d;
  },
  sauver(d = this.donnees) {
    if (!d) return;
    const { s, ...reste } = d;
    d.s = sceau('partie', reste);
    Stockage.ecrire(JEU.cleSauvegarde, d);
  },
  // Code de la partie : 6 chiffres et la position donnée par chaque épreuve, tirés d'après la graine
  code() {
    const h = creerHasard((this.donnees.graine ^ 0x9E3779B9) >>> 0);
    const chiffres = Array.from({ length: 6 }, () => h.ent(0, 9));
    const ordre = h.melanger([0, 1, 2, 3, 4, 5]);
    const position = {}; EPREUVES.forEach((e, i) => (position[e.id] = ordre[i]));
    return { chiffres, position };
  },
  reussies() { return EPREUVES.filter(e => this.donnees?.epreuves[e.id]?.reussie); },
  compterReponse(notion, juste) {
    if (!this.donnees) return;
    const s = this.donnees.stats[notion] || (this.donnees.stats[notion] = { bonnes: 0, total: 0 });
    s.total++; if (juste) s.bonnes++;
    this.sauver();
  },
};
let dernierEnregistrementTemps = 0;

/* ============================================ 10. CARNET ET CADENAS ============================================ */

function remplirCarnet() {
  const d = Partie.donnees, code = Partie.code();
  const zone = $('carnet-code'); zone.textContent = '';
  for (let pos = 0; pos < 6; pos++) {
    const ep = EPREUVES.find(e => code.position[e.id] === pos);
    const trouve = d.epreuves[ep.id]?.reussie;
    const c = document.createElement('div'); c.className = 'case-code' + (trouve ? '' : ' vide');
    c.innerHTML = `<b>${trouve ? code.chiffres[pos] : '?'}</b><span>${ordinal(pos + 1)} chiffre</span>`;
    zone.append(c);
  }
  const liste = $('carnet-epreuves'); liste.textContent = '';
  for (const e of EPREUVES) {
    const r = d.epreuves[e.id];
    const li = document.createElement('li');
    const etatTxt = r?.reussie ? `réussie en ${formatTemps(r.temps)} · ${ordinal(code.position[e.id] + 1)} chiffre : ${code.chiffres[code.position[e.id]]}` : e.disponible ? 'à faire' : 'bientôt';
    li.innerHTML = `<span>${r?.reussie ? '🔥' : e.numero}</span><span><b>${echapper(e.nom)}</b><br><span class="petit">${echapper(NOMS_NOTIONS[e.notion])}</span></span><span class="etat">${echapper(etatTxt)}</span>`;
    liste.append(li);
  }
  const st = $('carnet-stats'); st.textContent = '';
  let vides = 0;
  for (const [n, nom] of Object.entries(NOMS_NOTIONS)) {
    const s = d.stats[n] || { bonnes: 0, total: 0 };
    if (!s.total) { vides++; continue; }
    const l = document.createElement('div');
    l.innerHTML = `<div class="ligne"><span>${echapper(nom)}</span><b>${s.bonnes}/${s.total}</b></div><div class="barre"><i style="width:${Math.round(100 * s.bonnes / s.total)}%"></i></div>`;
    st.append(l);
  }
  if (vides === Object.keys(NOMS_NOTIONS).length) st.innerHTML = '<p class="petit">Aucune question répondue pour l’instant.</p>';
  $('carnet-temps').textContent = `Temps de jeu : ${formatTemps(d.temps)}${d.verification ? ' · partie en mode vérification' : ''}`;
}
function ouvrirCarnet() {
  if (!Partie.donnees || etat.panneau) return;
  remplirCarnet();
  ouvrirPanneau('carnet');
  $('ecran-carnet').hidden = false;
  $('btn-fermer-carnet').focus();
}
function fermerCarnet() {
  $('ecran-carnet').hidden = true;
  if (etat.mode === 'pause') { $('ecran-pause').hidden = false; etat.panneau = null; return; }
  fermerPanneau();
}
$('btn-fermer-carnet').addEventListener('click', fermerCarnet);

const Cadenas = {
  valeurs: [0, 0, 0, 0, 0, 0], courante: 0,
  construire() {
    const zone = $('roues'); zone.textContent = '';
    this.sorties = [];
    for (let k = 0; k < 6; k++) {
      const r = document.createElement('div'); r.className = 'roue';
      const haut = document.createElement('button'); haut.type = 'button'; haut.textContent = '▲'; haut.setAttribute('aria-label', `Roue ${k + 1} : chiffre suivant`);
      const s = document.createElement('output'); s.tabIndex = 0; s.textContent = '0';
      const bas = document.createElement('button'); bas.type = 'button'; bas.textContent = '▼'; bas.setAttribute('aria-label', `Roue ${k + 1} : chiffre précédent`);
      const lbl = document.createElement('small'); lbl.textContent = ordinal(k + 1);
      haut.addEventListener('click', () => this.changer(k, 1));
      bas.addEventListener('click', () => this.changer(k, -1));
      s.addEventListener('focus', () => { this.courante = k; this.maj(); });
      r.append(haut, s, bas, lbl); zone.append(r); this.sorties.push(s);
    }
  },
  ouvrir() {
    if (!this.sorties) this.construire();
    $('cadenas-message').textContent = ''; $('cadenas-message').className = '';
    this.courante = 0; this.maj();
    ouvrirPanneau('cadenas');
    $('ecran-cadenas').hidden = false;
    this.sorties[0].focus();
  },
  fermer() { $('ecran-cadenas').hidden = true; fermerPanneau(); },
  changer(k, d) { this.valeurs[k] = (this.valeurs[k] + d + 10) % 10; this.courante = k; Sons.clic(); this.maj(); },
  maj() { this.sorties.forEach((s, k) => { s.textContent = this.valeurs[k]; s.classList.toggle('choisie', k === this.courante); }); },
  touche(e) {
    if (e.key === 'Escape') { this.fermer(); return; }
    if (e.key === 'Enter') { if (document.activeElement?.tagName === 'BUTTON') return; e.preventDefault(); this.valider(); return; }
    if (/^[0-9]$/.test(e.key)) { this.valeurs[this.courante] = +e.key; Sons.clic(); this.courante = Math.min(5, this.courante + 1); this.maj(); this.sorties[this.courante].focus(); e.preventDefault(); return; }
    if (e.key === 'ArrowUp') { this.changer(this.courante, 1); e.preventDefault(); }
    else if (e.key === 'ArrowDown') { this.changer(this.courante, -1); e.preventDefault(); }
    else if (e.key === 'ArrowLeft') { this.courante = Math.max(0, this.courante - 1); this.maj(); this.sorties[this.courante].focus(); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { this.courante = Math.min(5, this.courante + 1); this.maj(); this.sorties[this.courante].focus(); e.preventDefault(); }
  },
  valider() {
    const manque = 6 - Partie.reussies().length;
    const msg = $('cadenas-message');
    const secouer = () => { const c = $('roues'); c.classList.remove('secoue'); void c.offsetWidth; c.classList.add('secoue'); Sons.mauvaise(); };
    if (manque > 0) {
      msg.textContent = `Le cadenas ne bouge pas : il te manque encore ${manque} chiffre${manque > 1 ? 's' : ''}. Réussis toutes les épreuves.`;
      msg.className = 'mauvais'; secouer(); return;
    }
    const code = Partie.code();
    if (this.valeurs.some((v, k) => v !== code.chiffres[k])) {
      msg.textContent = 'Ce n’est pas le bon code. Vérifie l’ordre des chiffres dans ton carnet.'; msg.className = 'mauvais'; secouer(); return;
    }
    this.fermer();
    ouvrirCoffre();
  },
};
$('btn-valider-code').addEventListener('click', () => Cadenas.valider());
$('btn-fermer-cadenas').addEventListener('click', () => Cadenas.fermer());

/* ============================================ 11. L'ÎLE ============================================ */

const ILE = { place: 17, sentierFin: 64, hauteurPlace: 3.0, archeRayon: 64 };
const dirVec = deg => { const a = deg * Math.PI / 180; return { x: Math.sin(a), z: -Math.cos(a) }; };
const angleDe = (x, z) => Math.atan2(x, -z);              // 0 = nord, sens horaire
const ecartAngle = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const RAD = Math.PI / 180;

function creerRelief() {
  const bruit = creerBruit(1913);
  const gauss = (dx, dz, s) => Math.exp(-(dx * dx + dz * dz) / (2 * s * s));
  const pt = (deg, r) => { const d = dirVec(deg); return { x: d.x * r, z: d.z * r }; };
  const MONT = pt(300, 98), FALAISE = pt(0, 112), COLLINE = pt(240, 88), MARAIS = pt(180, 86);
  const rivage = th => 128 + 9 * Math.sin(3 * th + 0.7) + 6 * Math.sin(5 * th + 2.1) + 4 * Math.sin(9 * th + 0.3)
    - 24 * Math.exp(-(ecartAngle(th, 125 * RAD) ** 2) / 0.12) + 8 * Math.exp(-(ecartAngle(th, 0) ** 2) / 0.05);
  function brute(x, z) {
    const r = Math.hypot(x, z), th = angleDe(x, z), R = rivage(th);
    const interieur = R - r;
    let h = 2.6 + 3.4 * (bruit.fbm(x * 0.017 + 50, z * 0.017 + 50) - 0.5) * 2;
    h = h * lisse(-4, 24, interieur) + lerp(-5, 0.4, lisse(-30, 2, interieur)) * (1 - lisse(-4, 24, interieur));
    h += 25 * gauss(x - MONT.x, z - MONT.z, 24) * lisse(-6, 10, interieur);
    h += 11 * lisse(-6, 12, interieur) * gauss(x - FALAISE.x, z - FALAISE.z, 26);
    h += 12 * gauss(x - COLLINE.x, z - COLLINE.z, 19);
    const m = gauss(x - MARAIS.x, z - MARAIS.z, 22);
    h = lerp(h, 0.35 + 0.5 * bruit(x * 0.12, z * 0.12), clamp(m * 1.6, 0, 1) * lisse(-2, 6, interieur));
    return h;
  }
  const finsSentiers = EPREUVES.map(e => { const d = dirVec(e.direction); return { e, d, hFin: brute(d.x * ILE.sentierFin, d.z * ILE.sentierFin) }; });
  function sentier(x, z) {     // distance au sentier le plus proche, et hauteur du sentier à cet endroit
    let meilleur = { d: 1e9, h: 0, e: null, t: 0 };
    for (const s of finsSentiers) {
      const t = clamp((x * s.d.x + z * s.d.z), 0, ILE.sentierFin + 4);
      const px = s.d.x * t, pz = s.d.z * t, d = Math.hypot(x - px, z - pz);
      if (d < meilleur.d) {
        const u = clamp((t - ILE.place) / (ILE.sentierFin - ILE.place), 0, 1);
        meilleur = { d, h: lerp(ILE.hauteurPlace, Math.max(1.2, s.hFin), lisse(0, 1, u)) + 0.3 * Math.sin(t * 0.21), e: s.e, t };
      }
    }
    return meilleur;
  }
  function hauteur(x, z) {
    let h = brute(x, z);
    const r = Math.hypot(x, z);
    const s = sentier(x, z);
    if (s.t > ILE.place - 2) h = lerp(h, s.h, 1 - lisse(1.8, 4.8, s.d));
    h = lerp(h, ILE.hauteurPlace, 1 - lisse(ILE.place, ILE.place + 7, r));
    return h;
  }
  return { hauteur, brute, sentier, bruit, rivage, MONT, FALAISE, COLLINE, MARAIS };
}

function construireIle() {
  const scene = new THREE.Scene();
  const relief = creerRelief();
  const H = relief.hauteur;
  scene.fog = new THREE.Fog(0xcfe4ee, 90 * QUALITE.vue, 560 * QUALITE.vue);
  const ciel = creerCiel(scene);
  const mer = creerMer(scene);
  const lum = lumieres(scene, { portee: 55 });
  const colliders = [];      // cercles { x, z, r }
  const grille = new Map();  // cellules de 8 m → colliders proches
  const ajouterCollider = (x, z, r) => {
    const c = { x, z, r }; colliders.push(c);
    for (let i = Math.floor((x - r) / 8); i <= Math.floor((x + r) / 8); i++)
      for (let j = Math.floor((z - r) / 8); j <= Math.floor((z + r) / 8); j++) {
        const k = i * 1000 + j; if (!grille.has(k)) grille.set(k, []); grille.get(k).push(c);
      }
  };

  // --- Terrain ---
  const taille = 330, seg = TACTILE ? 140 : 180;
  const geo = new THREE.PlaneGeometry(taille, taille, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position, couleurs = new Float32Array(p.count * 3);
  const c = new THREE.Color(), cSable = new THREE.Color(0xead29a), cSableMouille = new THREE.Color(0xc9b17c), cFond = new THREE.Color(0x7fb5a8),
    cHerbe = new THREE.Color(0x6aa84a), cHerbe2 = new THREE.Color(0x8dbb55), cForet = new THREE.Color(0x4c8a3c), cRoche = new THREE.Color(0x9a9183),
    cTerre = new THREE.Color(0xc8a670), cMarais = new THREE.Color(0x6e7d46);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), h = H(x, z);
    p.setY(i, h);
    const pente = Math.hypot(H(x + 1, z) - h, H(x, z + 1) - h);
    const th = angleDe(x, z), r = Math.hypot(x, z);
    if (h < -0.4) c.copy(cSableMouille).lerp(cFond, clamp((-h - 0.4) / 3, 0, 1));
    else if (h < 1.25) c.copy(cSable).lerp(cSableMouille, clamp(1 - h, 0, 1) * 0.6);
    else {
      c.copy(cHerbe).lerp(cHerbe2, relief.bruit(x * 0.06, z * 0.06));
      if (ecartAngle(th, 60 * RAD) < 0.55 && r > 55) c.lerp(cForet, 0.7);
      const m = Math.exp(-((x - relief.MARAIS.x) ** 2 + (z - relief.MARAIS.z) ** 2) / (2 * 26 * 26));
      if (m > 0.25) c.lerp(cMarais, clamp((m - 0.25) * 2, 0, 1));
      if (pente > 0.55 || h > 15) c.lerp(cRoche, clamp(Math.max((pente - 0.55) * 2.5, (h - 15) / 6), 0, 1));
      const s = relief.sentier(x, z);
      if (s.t > ILE.place - 1 && s.d < 2.6) c.lerp(cTerre, 1 - lisse(1.4, 2.6, s.d));
    }
    couleurs[i * 3] = c.r; couleurs[i * 3 + 1] = c.g; couleurs[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(couleurs, 3));
  geo.computeVertexNormals();
  const terrain = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  terrain.receiveShadow = true;
  scene.add(terrain);

  // --- Place centrale (dallage) ---
  const texPlace = textureCanvas(1024, 1024, (g, l) => {
    g.fillStyle = '#cdbb98'; g.fillRect(0, 0, l, l);
    const hz = creerHasard(8), cx = l / 2;
    for (let anneau = 0; anneau < 14; anneau++) {
      const r0 = 60 + anneau * 32, n = 10 + anneau * 6;
      for (let k = 0; k < n; k++) {
        const a0 = (k + (anneau % 2) * 0.5) / n * Math.PI * 2, a1 = a0 + Math.PI * 2 / n;
        g.beginPath(); g.arc(cx, cx, r0 + 30, a0 + 0.01, a1 - 0.01); g.arc(cx, cx, r0 + 2, a1 - 0.01, a0 + 0.01, true); g.closePath();
        const t = 180 + hz.r() * 40; g.fillStyle = `rgb(${t + 20},${t + 6},${t - 22})`; g.fill();
      }
    }
    // rose des vents et symbole de l'intégrale au centre
    g.fillStyle = '#b39462'; g.beginPath(); g.arc(cx, cx, 58, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#7a5c30'; g.lineWidth = 6; g.beginPath(); g.arc(cx, cx, 505, 0, Math.PI * 2); g.stroke();
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * Math.PI * 2, L = k % 2 ? 300 : 470;
      g.fillStyle = k % 2 ? 'rgba(122,92,48,.45)' : 'rgba(122,92,48,.7)';
      g.beginPath(); g.moveTo(cx + Math.cos(a) * L, cx + Math.sin(a) * L);
      g.lineTo(cx + Math.cos(a + 0.12) * 70, cx + Math.sin(a + 0.12) * 70); g.lineTo(cx + Math.cos(a - 0.12) * 70, cx + Math.sin(a - 0.12) * 70); g.fill();
    }
  });
  const place = new THREE.Mesh(new THREE.CylinderGeometry(ILE.place, ILE.place + 0.6, 0.6, 64), [
    new THREE.MeshLambertMaterial({ color: 0xa8957a }), new THREE.MeshLambertMaterial({ map: texPlace }), new THREE.MeshLambertMaterial({ color: 0xa8957a }),
  ]);
  place.position.y = ILE.hauteurPlace - 0.28; place.receiveShadow = true;
  scene.add(place);

  // --- Décor fixe (un seul maillage coloré) ---
  const lot = new Lot();
  const pierre = 0xb9ae98, pierreF = 0x8f8573, bois = 0x8a5a2b, boisF = 0x5e3d1f, metal = 0x3d3d44, or = 0xd9a33c;
  // estrade et coffre (le couvercle est à part : il s'ouvre)
  const yP = ILE.hauteurPlace;
  lot.cylindre(2.6, 2.9, 0.5, pierreF, 0, yP + 0.25, 0, 16);
  lot.cylindre(2.1, 2.3, 0.3, pierre, 0, yP + 0.62, 0, 16);
  const yC = yP + 0.77;
  lot.boite(1.7, 0.9, 1.05, 0x7a4a22, 0, yC + 0.45, 0);
  for (const dx of [-0.62, 0.62]) lot.boite(0.1, 0.94, 1.09, metal, dx, yC + 0.45, 0);
  lot.boite(1.74, 0.08, 1.09, metal, 0, yC + 0.06, 0);
  lot.boite(0.36, 0.44, 0.1, or, 0, yC + 0.62, 0.56);     // cadenas
  for (let k = 0; k < 6; k++) lot.boite(0.04, 0.12, 0.03, 0x2b1d05, -0.125 + k * 0.05, yC + 0.6, 0.62);
  ajouterCollider(0, 0, 2.7);
  // panneaux, braseros et arches de chaque sentier
  const flammes = [], portails = [];
  const matChant = new THREE.MeshLambertMaterial({ color: 0x6a4424 });
  for (const e of EPREUVES) {
    const d = dirVec(e.direction), perp = { x: -d.z, z: d.x };
    const px = d.x * 14.2 + perp.x * 2.9, pz = d.z * 14.2 + perp.z * 2.9;
    lot.cylindre(0.12, 0.14, 2.6, boisF, px - perp.x * 1.05, yP + 1.3, pz - perp.z * 1.05, 6);
    lot.cylindre(0.12, 0.14, 2.6, boisF, px + perp.x * 1.05, yP + 1.3, pz + perp.z * 1.05, 6);
    ajouterCollider(px, pz, 1.2);
    // le panneau lui-même (texture) regarde vers le centre de la place
    const tex = texturePanneau([
      { texte: `${e.numero}. ${e.nom.replace(/^(Le |La |Les )/, m => m)}`, taille: 34 },
      { texte: NOMS_NOTIONS[e.notion], taille: 30, police: '"Nunito Sans", sans-serif', couleur: '#ffe2a8' },
    ], { bientot: !e.disponible, y0: 100 });
    const panneau = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.4, 0.12), [
      matChant, matChant, matChant, matChant, new THREE.MeshLambertMaterial({ map: tex }), matChant,
    ]);
    panneau.position.set(px, yP + 2.0, pz);
    panneau.rotation.y = Math.atan2(-d.x, -d.z);     // la face écrite regarde le centre de la place
    panneau.castShadow = true;
    scene.add(panneau);
    // brasero de l'autre côté du sentier
    const bx = d.x * 14.2 - perp.x * 2.9, bz = d.z * 14.2 - perp.z * 2.9;
    lot.cylindre(0.35, 0.45, 1.0, pierreF, bx, yP + 0.5, bz, 8);
    lot.cylindre(0.62, 0.32, 0.35, metal, bx, yP + 1.15, bz, 10);
    lot.cylindre(0.5, 0.5, 0.06, 0x2a2420, bx, yP + 1.3, bz, 10);
    ajouterCollider(bx, bz, 0.7);
    const flamme = creerFlamme(); flamme.position.set(bx, yP + 1.6, bz); flamme.visible = false; scene.add(flamme);
    flammes.push({ e, flamme });
    // arche au bout du sentier
    const ax = d.x * ILE.archeRayon, az = d.z * ILE.archeRayon, ay = H(ax, az);
    const rot = Math.atan2(d.x, d.z);
    for (const s of [-1, 1]) {
      lot.boite(0.9, 4.4, 0.9, pierre, ax + perp.x * 2.1 * s, ay + 2.0, az + perp.z * 2.1 * s, rot);
      ajouterCollider(ax + perp.x * 2.1 * s, az + perp.z * 2.1 * s, 0.75);
    }
    lot.boite(5.3, 0.85, 1.1, pierre, ax, ay + 4.45, az, rot);
    lot.boite(1.0, 0.7, 0.2, e.disponible ? or : pierreF, ax - d.x * 0.6, ay + 4.45, az - d.z * 0.6, rot);
    if (e.disponible) {
      const portail = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 3.9), materiauPortail(e.couleur));
      portail.position.set(ax, ay + 1.95, az); portail.rotation.y = rot;
      scene.add(portail); portails.push(portail);
    } else {
      for (const yy of [0.9, 2.0, 3.1]) lot.boite(3.6, 0.32, 0.1, bois, ax, ay + yy, az, rot, 0, (yy - 2) * 0.08);
      for (let s = -1.2; s <= 1.2; s += 0.6) ajouterCollider(ax + perp.x * s, az + perp.z * s, 0.4);
      // barrière « Bientôt » sur le sentier, près de la place
      const r0 = 22, bx2 = d.x * r0, bz2 = d.z * r0, by = H(bx2, bz2);
      for (const s of [-1, 1]) lot.cylindre(0.1, 0.12, 1.4, boisF, bx2 + perp.x * 1.6 * s, by + 0.7, bz2 + perp.z * 1.6 * s, 6);
      lot.boite(3.6, 0.22, 0.08, 0xd8b25a, bx2, by + 1.05, bz2, rot, 0, 0.06);
      lot.boite(3.6, 0.22, 0.08, 0xd8b25a, bx2, by + 0.6, bz2, rot, 0, -0.06);
      for (let s = -1.6; s <= 1.6; s += 0.8) ajouterCollider(bx2 + perp.x * s, bz2 + perp.z * s, 0.45);
      const affiche = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.6), new THREE.MeshLambertMaterial({
        map: texturePanneau([{ texte: 'Bientôt', taille: 62 }], { l: 256, h: 110, y0: 56 }), side: THREE.DoubleSide,
      }));
      affiche.position.set(bx2 - d.x * 0.08, by + 1.55, bz2 - d.z * 0.08); affiche.rotation.y = rot;
      scene.add(affiche);
    }
  }
  // --- Repères au loin : phare sur la falaise, ruines sur la montagne, mine dans la colline, marais ---
  {
    const f = relief.FALAISE, fy = H(f.x, f.z) - 0.3;
    for (let k = 0; k < 8; k++) lot.cylindre(2.5 - k * 0.07, 2.57 - k * 0.07, 2.0, k % 2 ? 0xc8352e : 0xf4efe6, f.x, fy + 1 + k * 2, f.z, 16);
    lot.cylindre(3.0, 3.0, 0.4, 0x3a3a3a, f.x, fy + 16.2, f.z, 16);
    lot.cylindre(1.5, 1.5, 2.2, 0xfff1b8, f.x, fy + 17.5, f.z, 12);
    lot.ajouter(new THREE.ConeGeometry(2.0, 2.2, 12), 0xc8352e, M4(f.x, fy + 19.7, f.z));
    lot.cylindre(4.2, 4.6, 1.2, pierreF, f.x, fy + 0.2, f.z, 12);
    ajouterCollider(f.x, f.z, 4.8);
    const m = relief.MONT, my = H(m.x, m.z);
    const hz = creerHasard(77);
    lot.cylindre(9, 9.5, 0.8, pierre, m.x, my + 0.1, m.z, 14);
    for (let k = 0; k < 10; k++) {
      const a = k / 10 * Math.PI * 2, haut = k % 3 === 1 ? 1.4 + hz.r() * 1.4 : 4.6;
      lot.cylindre(0.45, 0.5, haut, 0xe5dccb, m.x + Math.cos(a) * 7, my + 0.5 + haut / 2, m.z + Math.sin(a) * 7, 10);
    }
    lot.boite(8, 0.8, 1.2, 0xe5dccb, m.x + 1.5, my + 5.2, m.z - 6.6, 0.2);
    const co = relief.COLLINE, d = dirVec(240), cx = co.x - d.x * 10, cz = co.z - d.z * 10, cy = H(cx, cz);
    const rotM = Math.atan2(d.x, d.z);
    lot.boite(0.5, 3.6, 0.5, boisF, cx + Math.cos(rotM) * 1.8, cy + 1.6, cz - Math.sin(rotM) * 1.8, rotM);
    lot.boite(0.5, 3.6, 0.5, boisF, cx - Math.cos(rotM) * 1.8, cy + 1.6, cz + Math.sin(rotM) * 1.8, rotM);
    lot.boite(4.6, 0.5, 0.6, boisF, cx, cy + 3.4, cz, rotM);
    lot.boite(3.2, 3.0, 0.3, 0x15100c, cx + d.x * 0.4, cy + 1.5, cz + d.z * 0.4, rotM);
    lot.boite(1.6, 0.9, 1.0, 0x6b5a48, cx - d.x * 2.5, cy + 0.6, cz - d.z * 2.5, rotM);
  }
  const decor = lot.maillage();
  scene.add(decor);

  // Couvercle du coffre (charnière à l'arrière)
  const charniere = new THREE.Group();
  charniere.position.set(0, yC + 0.9, -0.52);
  const lotC = new Lot();
  lotC.ajouter(new THREE.CylinderGeometry(0.52, 0.52, 1.7, 14, 1, false, 0, Math.PI), 0x84522a, M4(0, 0, 0.52, 0, 1, 0, Math.PI / 2));
  for (const dx of [-0.62, 0.62]) lotC.ajouter(new THREE.CylinderGeometry(0.54, 0.54, 0.1, 14, 1, false, 0, Math.PI), metal, M4(dx, 0, 0.52, 0, 1, 0, Math.PI / 2));
  const couvercle = lotC.maillage();
  charniere.add(couvercle);
  scene.add(charniere);
  const lueurCoffre = new THREE.PointLight(0xffc860, 0, 14);
  lueurCoffre.position.set(0, yC + 1.6, 0);
  scene.add(lueurCoffre);
  // le trésor : un tas de pièces et de pierres, caché sous le couvercle, et un halo doré à l'ouverture
  const tresor = new THREE.Group();
  {
    const lt = new Lot(), hzT = creerHasard(31);
    for (let k = 0; k < 22; k++) {
      const a = hzT.r() * Math.PI * 2, d = Math.sqrt(hzT.r()) * 0.55;
      lt.cylindre(0.09, 0.09, 0.025, k % 5 ? 0xf2c14e : 0xe0a93a, Math.cos(a) * d * 1.3, 0.93 + (0.55 - d) * 0.25 + hzT.r() * 0.03, Math.sin(a) * d * 0.75, 10, 0, hzT.r() * 0.5, hzT.r() * 0.5);
    }
    for (const [x, z, c] of [[-0.3, 0.1, 0xd6336c], [0.25, -0.15, 0x1fa2ff], [0.05, 0.2, 0x37b24d]]) lt.ajouter(new THREE.OctahedronGeometry(0.07, 0), c, M4(x, 1.06, z));
    const m = lt.maillage(); m.position.y = yC; tresor.add(m);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: textureCanvas(64, 64, g => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,236,170,1)'); gr.addColorStop(1, 'rgba(255,200,80,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); }), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    halo.position.set(0, yC + 1.25, 0); halo.scale.set(3.2, 2.4, 1);
    tresor.add(halo); tresor.userData.halo = halo;
  }
  tresor.visible = false;
  scene.add(tresor);

  // --- Végétation ---
  const hz = creerHasard(2026);
  const sapins = [], feuillus = [], palmiers = [], rochers = [], touffes = [], roseaux = [];
  const libre = (x, z, marge = 4) => {
    const r = Math.hypot(x, z);
    if (r < ILE.place + marge) return false;
    const s = relief.sentier(x, z);
    if (s.t > ILE.place - 4 && s.d < marge) return false;
    for (const e of EPREUVES) { const d = dirVec(e.direction); if (Math.hypot(x - d.x * ILE.archeRayon, z - d.z * ILE.archeRayon) < 7) return false; }
    if (Math.hypot(x - relief.FALAISE.x, z - relief.FALAISE.z) < 8 || Math.hypot(x - relief.MONT.x, z - relief.MONT.z) < 12) return false;
    return true;
  };
  for (let essai = 0; essai < 9000; essai++) {
    const x = (hz.r() - 0.5) * 300, z = (hz.r() - 0.5) * 300, h = H(x, z);
    if (h < 1.5 || !libre(x, z)) continue;
    const pente = Math.hypot(H(x + 1, z) - h, H(x, z + 1) - h);
    const th = angleDe(x, z), r = Math.hypot(x, z);
    const enForet = ecartAngle(th, 60 * RAD) < 0.5 && r > 52;
    const marais = Math.hypot(x - relief.MARAIS.x, z - relief.MARAIS.z) < 30;
    if (marais) { if (roseaux.length < 420 && h < 1.2 + 0.6) roseaux.push({ x, y: h - 0.1, z, ry: hz.r() * 6, s: 0.7 + hz.r() * 0.6 }); continue; }
    if (pente > 0.7) { if (rochers.length < 70 && hz.r() < 0.15) rochers.push({ x, y: h - 0.3, z, ry: hz.r() * 6, s: 0.8 + hz.r() * 1.6 }); continue; }
    if (enForet && sapins.length < 230 && hz.r() < 0.6) { const s = 0.8 + hz.r() * 0.6; sapins.push({ x, y: h - 0.2, z, ry: hz.r() * 6, s, t: hz.r() }); ajouterCollider(x, z, 0.45 * s); continue; }
    if (ecartAngle(th, 125 * RAD) < 0.5 && h < 3.2 && palmiers.length < 40 && hz.r() < 0.5) { const s = 0.8 + hz.r() * 0.4; palmiers.push({ x, y: h - 0.2, z, ry: hz.r() * 6, s }); ajouterCollider(x, z, 0.35); continue; }
    if (!enForet && feuillus.length < 110 && hz.r() < 0.12 && r > 26) { const s = 0.8 + hz.r() * 0.5; feuillus.push({ x, y: h - 0.2, z, ry: hz.r() * 6, s, t: hz.r() }); ajouterCollider(x, z, 0.5 * s); continue; }
    if (rochers.length < 70 && hz.r() < 0.02) { rochers.push({ x, y: h - 0.35, z, ry: hz.r() * 6, s: 0.5 + hz.r() * 1.0 }); continue; }
    if (touffes.length < QUALITE.herbe && r < 95 && h > 1.6) touffes.push({ x, y: h, z, ry: hz.r() * 6, s: 0.8 + hz.r() * 0.7 });
  }
  for (const r of rochers) if (r.s > 1) ajouterCollider(r.x, r.z, r.s * 0.8);
  const vege = [
    instancier(geoSapin(), sapins, MAT.couleurs(), { teinte: [0.3, 0.05] }),
    instancier(geoFeuillu(), feuillus, MAT.couleurs(), { teinte: [0.25, 0.08] }),
    instancier(geoPalmier(), palmiers),
    instancier(geoRocher(4), rochers),
    instancier(geoTouffe(), touffes, MAT.couleurs(), { ombres: false }),
    instancier(fusionner([{ g: new THREE.ConeGeometry(0.06, 1.6, 3).translate(0, 0.8, 0), c: 0x7d8a3c }, { g: new THREE.ConeGeometry(0.05, 1.3, 3).translate(0.12, 0.65, 0.05), c: 0x8f9a46 }]), roseaux, MAT.couleurs(), { ombres: false }),
  ];
  for (const v of vege) scene.add(v);
  // mares du marais
  const mares = new THREE.Mesh(new THREE.CircleGeometry(1, 20), new THREE.MeshLambertMaterial({ color: 0x4d7a72, transparent: true, opacity: 0.85 }));
  const mareGroupe = new THREE.Group();
  for (let k = 0; k < 6; k++) {
    const a = hz.r() * Math.PI * 2, d = hz.r() * 18;
    const m = mares.clone(); m.rotation.x = -Math.PI / 2; m.scale.setScalar(3 + hz.r() * 4);
    m.position.set(relief.MARAIS.x + Math.cos(a) * d, 0.62, relief.MARAIS.z + Math.sin(a) * d);
    mareGroupe.add(m);
  }
  scene.add(mareGroupe);

  function collision(pos, avant, rayon) {
    // eau et pentes trop raides : on revient en arrière sur l'axe fautif
    const ok = (x, z) => {
      const h = H(x, z);
      if (h < 0.45 || Math.hypot(x, z) > 160) return false;
      const ha = H(avant.x, avant.z), d = Math.hypot(x - avant.x, z - avant.z);
      return h - ha <= 0.9 * d + 0.04;
    };
    if (!ok(pos.x, pos.z)) {
      if (ok(pos.x, avant.z)) pos.z = avant.z; else if (ok(avant.x, pos.z)) pos.x = avant.x; else { pos.x = avant.x; pos.z = avant.z; }
    }
    // obstacles ronds
    const k = Math.floor(pos.x / 8) * 1000 + Math.floor(pos.z / 8);
    for (const cc of grille.get(k) || []) {
      const dx = pos.x - cc.x, dz = pos.z - cc.z, d = Math.hypot(dx, dz), min = cc.r + rayon;
      if (d < min && d > 1e-6) { pos.x = cc.x + dx / d * min; pos.z = cc.z + dz / d * min; }
    }
  }

  let tAnim = 0, armement = new Set();
  const ile = {
    id: 'ile', scene, ambiance: 'ile', sol: 'herbe', relief,
    hauteur: H, collision,
    depart: { x: 0, z: 9, yaw: 0 },
    maj(dt) {
      tAnim += dt;
      ciel.maj(dt, camera); mer.maj(dt); lum.suivre(joueur.pos);
      for (const { flamme } of flammes) if (flamme.visible) animerFlamme(flamme, tAnim);
      for (const pt of portails) pt.material.uniforms.temps.value = tAnim;
      ile.sol = Math.hypot(joueur.pos.x, joueur.pos.z) < ILE.place ? 'pierre' : H(joueur.pos.x, joueur.pos.z) < 1.4 ? 'sable' : 'herbe';
      if (etat.mode !== 'jeu' || etat.panneau || etat.transition) return;
      // près du coffre : invitation ; arche : proposition d'entrer (une fois, jusqu'à ce qu'on s'éloigne)
      const dCoffre = Math.hypot(joueur.pos.x, joueur.pos.z);
      let texte = null;
      if (dCoffre < 3.6) texte = Partie.donnees?.terminee ? 'Le coffre est ouvert' : 'Ouvrir le cadenas du coffre';
      for (const e of EPREUVES) {
        const d = dirVec(e.direction), dist = Math.hypot(joueur.pos.x - d.x * ILE.archeRayon, joueur.pos.z - d.z * ILE.archeRayon);
        if (dist < 2.4 && !armement.has(e.id)) { armement.add(e.id); proposerEpreuve(e); return; }
        if (dist > 6) armement.delete(e.id);
      }
      ile.action = dCoffre < 3.6 && !Partie.donnees?.terminee ? () => Cadenas.ouvrir() : null;
      invite(texte);
    },
    majFlammes() { for (const { e, flamme } of flammes) flamme.visible = !!Partie.donnees?.epreuves[e.id]?.reussie; },
    departDepuis(id) {   // devant l'arche de l'épreuve, tourné vers la place
      const e = EPREUVES.find(x => x.id === id), d = dirVec(e.direction), r = ILE.archeRayon - 4.5;
      armement.add(id);
      return { x: d.x * r, z: d.z * r, yaw: Math.atan2(d.x, d.z) };
    },
    ouvrirCouvercle(t) {
      charniere.rotation.x = -1.95 * lisse(0, 1, t); lueurCoffre.intensity = 30 * lisse(0, 0.6, t);
      tresor.visible = t > 0; tresor.userData.halo.material.opacity = 0.9 * lisse(0.15, 0.8, t);
    },
    carte(g, l, h) {    // vue de haut de l'île (mode vérification)
      const k = l / 300;
      g.fillStyle = '#0d4e5c'; g.fillRect(0, 0, l, h);
      g.fillStyle = '#7fae5a'; g.beginPath();
      for (let a = 0; a <= 64; a++) { const th = a / 64 * Math.PI * 2, R = relief.rivage(th) * k; const x = l / 2 + Math.sin(th) * R, y = h / 2 - Math.cos(th) * R; a ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.fill();
      g.strokeStyle = '#c8a670'; g.lineWidth = 3;
      for (const e of EPREUVES) { const d = dirVec(e.direction); g.beginPath(); g.moveTo(l / 2 + d.x * ILE.place * k, h / 2 + d.z * ILE.place * k); g.lineTo(l / 2 + d.x * ILE.archeRayon * k, h / 2 + d.z * ILE.archeRayon * k); g.stroke();
        g.fillStyle = e.disponible ? '#ffd166' : '#999'; g.font = '700 12px sans-serif'; g.fillText(String(e.numero), l / 2 + d.x * (ILE.archeRayon + 8) * k - 4, h / 2 + d.z * (ILE.archeRayon + 8) * k + 4); }
      g.fillStyle = '#e8d7b0'; g.beginPath(); g.arc(l / 2, h / 2, ILE.place * k, 0, Math.PI * 2); g.fill();
      dessinerJoueurCarte(g, l / 2 + joueur.pos.x * k, h / 2 + joueur.pos.z * k);
    },
  };
  return ile;
}

function dessinerJoueurCarte(g, x, y) {
  g.save(); g.translate(x, y); g.rotate(-joueur.yaw);
  g.fillStyle = '#ff5a3c'; g.beginPath(); g.moveTo(0, -8); g.lineTo(5, 6); g.lineTo(-5, 6); g.closePath(); g.fill();
  g.restore();
}

// Flamme des braseros (deux sprites qui dansent)
let texFlamme = null;
function creerFlamme() {
  if (!texFlamme) {
    texFlamme = textureCanvas(64, 128, (g) => {
      const gr = g.createRadialGradient(32, 92, 2, 32, 80, 50);
      gr.addColorStop(0, 'rgba(255,250,210,1)'); gr.addColorStop(0.3, 'rgba(255,190,70,.9)'); gr.addColorStop(0.7, 'rgba(255,90,20,.4)'); gr.addColorStop(1, 'rgba(255,60,0,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(32, 4); g.quadraticCurveTo(62, 70, 52, 104); g.quadraticCurveTo(32, 128, 12, 104); g.quadraticCurveTo(2, 70, 32, 4); g.fill();
    });
    texFlamme.userData.partage = true;
  }
  const grp = new THREE.Group();
  for (let k = 0; k < 2; k++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: texFlamme, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    s.scale.set(0.9, 1.5, 1); grp.add(s);
  }
  return grp;
}
function animerFlamme(f, t) {
  f.children.forEach((s, k) => { const v = Math.sin(t * (9 + k * 4) + k) * 0.12 + Math.sin(t * 23 + k) * 0.05; s.scale.set(0.85 + v, 1.45 + v * 2, 1); s.position.y = k * 0.1 + v * 0.1; s.material.rotation = Math.sin(t * 3 + k) * 0.08; });
}
function materiauPortail(couleur) {
  return new THREE.ShaderMaterial({
    uniforms: { temps: { value: 0 }, couleur: { value: new THREE.Color(couleur) } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float temps; uniform vec3 couleur; varying vec2 vUv;
      void main(){ vec2 p = vUv - 0.5; float bord = smoothstep(0.5, 0.25, max(abs(p.x) * 1.0, abs(p.y) * 0.9));
        float ondes = 0.5 + 0.5 * sin(length(p) * 30.0 - temps * 3.0);
        float a = (0.12 + 0.18 * ondes) * bord * (0.6 + 0.4 * vUv.y);
        gl_FragColor = vec4(couleur * 1.4 + 0.2, a); }`,
  });
}

async function proposerEpreuve(e) {
  if (!e.disponible || !MODULES[e.id]) {
    message(`${e.nom} : cette épreuve ouvrira bientôt.`, 2600);
    return;
  }
  const deja = Partie.donnees?.epreuves[e.id]?.reussie;
  const choix = await Info.ouvrir({
    titre: e.nom,
    html: `<p><b>${echapper(NOMS_NOTIONS[e.notion])}</b></p><p>${echapper(e.resume)}</p>${deja ? '<p class="note">Tu as déjà ce chiffre. Tu peux refaire l’épreuve pour t’exercer.</p>' : ''}`,
    boutons: [{ texte: deja ? 'Refaire l’épreuve' : 'Entrer', principal: true, valeur: 'oui' }, { texte: 'Pas maintenant', valeur: 'non', annuler: true }],
  });
  if (choix === 'oui') entrerEpreuve(e.id);
}

/* ============================================ 12. ÉPREUVES ============================================ */

let MODULES = {};
let ile = null;
let epreuveCourante = null;      // { def, monde }

function creerContexte(def) {
  return {
    THREE, def, regles: def.regles, joueur, camera, renderer, QUALITE, TACTILE,
    hasard: creerHasard(),
    outils: { textureCanvas, fusionner, Lot, M4, MAT, instancier, creerCiel, creerMer, lumieres, texturePanneau, geoSapin, geoFeuillu, geoPalmier, geoRocher, geoTouffe, creerBruit, creerHasard, lisse, clamp, lerp, dessinerJoueurCarte, creerFlamme, animerFlamme },
    sons: Sons,
    message, flashPenalite, invite, formatTemps, echapper,
    chrono(texte, urgent = false) {
      const el = $('chrono-epreuve');
      if (texte == null) { el.hidden = true; return; }
      el.hidden = false; el.innerHTML = texte; el.classList.toggle('urgent', urgent);
    },
    question: o => questionJusquaReussite({ titre: def.nom, ...o }),
    // Une seule question : l'épreuve décide de la suite (texteSuivante : texte du bouton après une erreur)
    questionUnique: o => Questions.poser({ titre: def.nom, ...o }),
    yeux: JOUEUR.hauteurYeux,
    annulerQuestion: () => Questions.annuler(),
    info: o => Info.ouvrir(o),
    panneauOuvert: () => !!etat.panneau,
    enJeu: () => etat.mode === 'jeu' && !etat.transition,
    peutBouger,
    verification: () => Verification.actif,
    reussir: infos => reussirEpreuve(def, infos),
    quitter: () => retourIle(def.id),
  };
}

async function entrerEpreuve(id) {
  const def = EPREUVES.find(e => e.id === id), mod = MODULES[id];
  if (!def || !mod) return;
  let m = null;
  await fondu(async () => {
    m = mod.creer(creerContexte(def));
    epreuveCourante = { def, monde: m };
    monde = m;
    placerJoueur(m.depart);
    Sons.profil(m.ambiance || 'ile');
    $('btn-abandonner').hidden = false;
    renderer.compile?.(m.scene, camera);
  });
  await Info.ouvrir({ titre: def.nom, html: m.consigne, boutons: [{ texte: m.texteDepart || 'Commencer', principal: true }] });
  if (epreuveCourante?.monde !== m) return;
  m.demarrer?.();
  capturerSouris();
}

function reussirEpreuve(def, infos) {
  const d = Partie.donnees, code = Partie.code();
  const pos = code.position[def.id], chiffre = code.chiffres[pos];
  const avant = d.epreuves[def.id];
  d.epreuves[def.id] = { reussie: true, temps: avant?.reussie ? Math.min(avant.temps, infos.temps) : infos.temps, fois: (avant?.fois || 0) + 1, derniere: dateLocale() };
  Partie.sauver();
  Sons.chiffre();
  $('chrono-epreuve').hidden = true;
  const reste = 6 - Partie.reussies().length;
  Info.ouvrir({
    titre: 'Bravo !',
    html: `<p>Tu as réussi <b>${echapper(def.nom)}</b> en ${formatTemps(infos.temps)}.</p>
      <div class="chiffres-fin"><div>${ordinal(pos + 1)} chiffre du code<b>${chiffre}</b></div></div>
      <p>Il est noté dans ton carnet.${reste ? ` Il te reste ${reste} chiffre${reste > 1 ? 's' : ''} à trouver.` : ' Tu as les six chiffres : retourne au coffre !'}</p>`,
    boutons: [{ texte: 'Retour à la place', principal: true }],
  }).then(() => retourIle(def.id));
}

async function retourIle(id) {
  Questions.annuler();
  await fondu(async () => {
    if (epreuveCourante) { epreuveCourante.monde.detruire?.(); liberer(epreuveCourante.monde.scene); }
    epreuveCourante = null;
    monde = ile;
    ile.majFlammes();
    placerJoueur(ile.departDepuis(id));
    Sons.profil('ile');
    $('chrono-epreuve').hidden = true;
    $('btn-abandonner').hidden = true;
  });
  if (etat.mode === 'pause') reprendre(); else capturerSouris();
}

function agir() {
  if (!peutBouger()) return;
  if (monde === ile && ile.action) ile.action();
  else monde?.agir?.();
}

/* --- Coffre, fête et fin --- */
const Fete = { t: -1, confettis: null };
function ouvrirCoffre() {
  const d = Partie.donnees;
  d.terminee = true; d.tempsFinal = d.temps; Partie.sauver();
  EnLigne.finDePartie(d);           // résultat transmis à l'enseignant, puis classement (en-ligne.js)
  etat.mode = 'fete'; majCommandesTactiles(); invite(null); libererSouris();
  Sons.coffre();
  // le joueur recule un peu et regarde le coffre
  const r = 7;
  const a = Math.atan2(joueur.pos.x, joueur.pos.z);
  joueur.pos.x = Math.sin(a) * r; joueur.pos.z = Math.cos(a) * r;
  joueur.yaw = Math.atan2(joueur.pos.x, joueur.pos.z); joueur.pitch = 0.04;
  // confettis
  const n = 320, geo = new THREE.PlaneGeometry(0.12, 0.2), mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const im = new THREE.InstancedMesh(geo, mat, n), hz = creerHasard(9), c = new THREE.Color();
  const parts = [];
  for (let i = 0; i < n; i++) {
    parts.push({ x: (hz.r() - 0.5) * 3, y: ILE.hauteurPlace + 1.5, z: (hz.r() - 0.5) * 3, vx: (hz.r() - 0.5) * 7, vy: 6 + hz.r() * 7, vz: (hz.r() - 0.5) * 7, r: hz.r() * 6, vr: (hz.r() - 0.5) * 12 });
    im.setColorAt(i, c.setHSL(hz.r(), 0.85, 0.6));
  }
  ile.scene.add(im);
  Fete.confettis = { im, parts }; Fete.t = 0;
}
function majFete(dt) {
  Fete.t += dt;
  ile.ouvrirCouvercle(Fete.t / 2.2);
  const { im, parts } = Fete.confettis, m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  parts.forEach((o, i) => {
    o.vy -= 7 * dt; o.vx *= 0.99; o.vz *= 0.99; if (o.vy < -2.2) o.vy = -2.2;
    o.x += o.vx * dt; o.y = Math.max(ILE.hauteurPlace + 0.02, o.y + o.vy * dt); o.z += o.vz * dt; o.r += o.vr * dt;
    m.compose(p.set(o.x, o.y, o.z), q.setFromEuler(e.set(o.r, o.r * 0.7, 0)), s);
    im.setMatrixAt(i, m);
  });
  im.instanceMatrix.needsUpdate = true;
  if (Fete.t > 6 && etat.mode === 'fete') afficherFin();
}
function afficherFin() {
  etat.mode = 'fin';
  const d = Partie.donnees;
  $('fin-nom').textContent = `${d.prenom} ${d.nom}`.trim();
  $('fin-temps').textContent = formatTemps(d.tempsFinal ?? d.temps);
  let bonnes = 0, total = 0;
  const zone = $('fin-notions'); zone.textContent = '';
  for (const [n, nom] of Object.entries(NOMS_NOTIONS)) {
    const s = d.stats[n] || { bonnes: 0, total: 0 };
    bonnes += s.bonnes; total += s.total;
    const l = document.createElement('div');
    l.innerHTML = s.total
      ? `<div class="ligne"><span>${echapper(nom)}</span><b>${s.bonnes}/${s.total}</b></div><div class="barre"><i style="width:${Math.round(100 * s.bonnes / s.total)}%"></i></div>`
      : `<div class="ligne"><span>${echapper(nom)}</span><b>—</b></div>`;
    zone.append(l);
  }
  $('fin-premier').textContent = total ? `${bonnes}/${total} (${Math.round(100 * bonnes / total)} %)` : '—';
  $('fin-verif').hidden = !d.verification;
  EnLigne.afficherFin(d);
  $('ecran-fin').hidden = false;
  $('chrono-global').hidden = true; $('btn-carnet').hidden = true;
}
$('btn-fin-titre').addEventListener('click', () => { $('ecran-fin').hidden = true; allerTitre(); });

/* ============================================ 13. VÉRIFICATION ET OUTILS D'ESSAI ============================================ */

// Le mode vérification est réservé au compte administrateur du site, reconnu par la page (même uid que
// firestore.rules). Sur le serveur local, la page du jeu ouverte seule (?seul) le permet aussi, pour les essais.
let proprietaire = false;
const Verification = {
  actif: false,
  dessin: 0,
};
function basculerVerification() {
  if (!proprietaire || !Partie.donnees || etat.mode === 'titre') return;
  Verification.actif = !Verification.actif;
  if (Verification.actif && !Partie.donnees.verification) { Partie.donnees.verification = true; Partie.sauver(); }
  $('tag-verif').hidden = !Partie.donnees.verification;
  $('carte-verif').hidden = !Verification.actif;
  $('btn-verif-chiffres').hidden = !Verification.actif;
  Questions.majVerification();
  message(Verification.actif ? 'Mode vérification : carte et bonnes réponses affichées' : 'Mode vérification masqué (la partie reste marquée)', 2400);
}
function dessinerCarteVerif() {
  const cv = $('carte-verif');
  if (cv.hidden) return;
  const g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  (monde?.carte || ile.carte)(g, cv.width, cv.height);
}
// Appelé au démarrage et chaque fois que la page signale un changement de connexion
function majProprietaire() {
  proprietaire = EnLigne.admin || (OUTILS_LOCAUX && !EnLigne.dansLeSite);
  if (!proprietaire && Verification.actif) {
    Verification.actif = false; $('carte-verif').hidden = true; $('btn-verif-chiffres').hidden = true; Questions.majVerification();
  }
  $('btn-verif-pause').hidden = !proprietaire;
  $('btn-resultats').hidden = !EnLigne.admin;
  $('titre-proprietaire').hidden = !proprietaire;
  $('titre-proprietaire').textContent = proprietaire ? 'Administrateur : Ctrl + Maj + V (ou le menu de pause) affiche la carte et les bonnes réponses.' : '';
}

// Outils d'essai, en local seulement : avancer le jeu sans animation, pilote automatique, statistiques
function installerOutils() {
  const ILE_OUTILS = {
    get etat() { return { ...etat, monde: monde?.id, pos: joueur.pos.toArray().map(v => +v.toFixed(2)) }; },
    get partie() { return Partie.donnees; },
    code: () => Partie.code(),
    Questions, Partie, joueur, renderer, camera,
    get monde() { return monde; },
    pas(n = 1, dt = 1 / 30) { for (let i = 0; i < n; i++) etape(dt); placerCamera(); return this.etat; },
    image() { placerCamera(); renderer.render(monde.scene, camera); return renderer.domElement.toDataURL('image/jpeg', 0.7).length; },
    teleporter(x, z, yaw) { placerJoueur({ x, z, yaw: yaw ?? joueur.yaw }); },
    entrer: id => entrerEpreuve(id),
    donnerChiffres(ids = EPREUVES.map(e => e.id)) { for (const id of ids) Partie.donnees.epreuves[id] = { reussie: true, temps: 60, fois: 1 }; Partie.sauver(); ile.majFlammes(); },
    ouvrirCoffre: () => ouvrirCoffre(),
    finFete() { Fete.t = 99; },
    repondre(juste = true) {
      if (etat.panneau === 'question' && Questions.q) {
        if (Questions.repondue) { Questions.terminer({ juste: false }); return 'suivante'; }
        const k = Questions.q.choix.findIndex(c => c.bon === juste);
        Questions.choisir(k); return juste ? 'bonne' : 'mauvaise';
      }
      if (etat.panneau === 'info') { Info.fermer((Info.boutons.find(b => b.principal) || Info.boutons[0]).valeur ?? (Info.boutons.find(b => b.principal) || Info.boutons[0]).texte); return 'info'; }
      return null;
    },
    // Pilote automatique : suit monde.cheminAuto() et répond aux questions (erreurs = probabilité de se tromper)
    async simuler({ erreurs = 0, dureeMax = 1500, dt = 1 / 20 } = {}) {
      const debut = Partie.donnees.temps;
      let chemin = monde.cheminAuto(), i = 0, compteur = { questions: 0, erreurs: 0, recalculs: 0 };
      let repere = { x: joueur.pos.x, z: joueur.pos.z, t: 0 };
      joueur.auto = { cible: () => chemin[i] };
      for (let t = 0; t < dureeMax; t += dt) {
        // filet de sécurité : s'il n'a pas avancé de 30 cm en une seconde de jeu, le pilote recalcule son chemin
        if (t - repere.t >= 1) {
          if (!etat.panneau && !etat.transition && chemin[i] && Math.hypot(joueur.pos.x - repere.x, joueur.pos.z - repere.z) < 0.3) { chemin = monde.cheminAuto(); i = 0; compteur.recalculs++; }
          repere = { x: joueur.pos.x, z: joueur.pos.z, t };
        }
        if (etat.panneau === 'question' && Questions.q) {
          if (Questions.repondue) { if (!$('btn-q-suivante').hidden) Questions.terminer({ juste: false }); else await attendre(900); }
          else { const faux = Math.random() < erreurs; compteur.questions++; if (faux) compteur.erreurs++; Questions.choisir(Questions.q.choix.findIndex(c => c.bon !== faux)); }
          await attendre(0);
          continue;
        }
        if (etat.panneau === 'info') {
          const titre = $('info-titre').textContent;
          compteur.fenetres = [...(compteur.fenetres || []), `${titre} — ${$('info-texte').textContent.replace(/\s+/g, ' ').trim().slice(0, 140)}`];
          Info.fermer((Info.boutons.find(b => b.principal) || Info.boutons[0]).valeur ?? (Info.boutons.find(b => b.principal) || Info.boutons[0]).texte);
          if (titre === 'Bravo !') { joueur.auto = null; await attendre(700); return { reussi: true, temps: Partie.donnees.temps - debut, ...compteur }; }
          await attendre(0); chemin = monde.cheminAuto?.() || chemin; i = 0; continue;
        }
        if (etat.transition) { await attendre(100); continue; }
        const c = chemin[i];
        if (c && Math.hypot(c.x - joueur.pos.x, c.z - joueur.pos.z) < 0.6) { i++; if (i >= chemin.length) { chemin = monde.cheminAuto(); i = 0; } }
        if (monde.recalculerChemin) { chemin = monde.cheminAuto(); i = 0; monde.recalculerChemin = false; }
        etape(dt);
        if ((t / dt) % 400 < 1) await attendre(0);
      }
      joueur.auto = null;
      return { reussi: false, temps: Partie.donnees.temps - debut, ...compteur, etat: this.etat };
    },
    // Toutes les formules passent-elles dans KaTeX ?
    katex(n = 200) {
      const erreurs = [];
      let total = 0;
      for (const notion of Object.keys(NOTIONS).filter(x => NOTIONS[x].modeles.length)) for (let niveau = 1; niveau <= 3; niveau++) for (let k = 0; k < n; k++) {
        const q = genererQuestion(notion, niveau, Questions.hasard);
        const morceaux = [q.formule, ...q.choix.map(c => T_DISPLAY + c.tex)];
        for (const s of [q.texte, q.methode, ...q.choix.map(c => c.erreur || '')]) s.split('$').forEach((m, j) => { if (j % 2) morceaux.push(m); });
        for (const t of morceaux) { if (!t) continue; total++; try { window.katex.renderToString(texMathml(t), { output: 'mathml', throwOnError: true }); } catch (e) { erreurs.push(t + ' → ' + e.message); } }
      }
      return { formules: total, erreurs: erreurs.length, exemples: erreurs.slice(0, 5) };
    },
    stats() { const i = renderer.info; return { appels: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, ratio: adaptatif.ratio }; },
  };
  window.ILE = ILE_OUTILS;
}

/* ============================================ 14. BOUCLE ET DÉMARRAGE ============================================ */

function mettreEnPause() {
  if (etat.mode !== 'jeu' || etat.panneau || etat.transition) return;
  etat.mode = 'pause';
  libererSouris(); entree.touches.clear(); majCommandesTactiles(); invite(null);
  majCurseursSon();
  $('ecran-pause').hidden = false;
  Partie.sauver();
  $('btn-reprendre').focus();
}
function reprendre() {
  $('ecran-pause').hidden = true;
  etat.mode = 'jeu';
  majCommandesTactiles();
  capturerSouris();
}
$('btn-reprendre').addEventListener('click', reprendre);
$('btn-carnet-pause').addEventListener('click', () => { $('ecran-pause').hidden = true; remplirCarnet(); etat.panneau = 'carnet'; $('ecran-carnet').hidden = false; });
$('btn-abandonner').addEventListener('click', () => { if (epreuveCourante) retourIle(epreuveCourante.def.id); });
$('btn-verif-pause').addEventListener('click', () => { basculerVerification(); });
{
  const b = document.createElement('button');
  b.id = 'btn-verif-chiffres'; b.type = 'button'; b.className = 'btn'; b.hidden = true;
  b.textContent = 'Essai : tous les chiffres';
  b.addEventListener('click', () => {
    if (!proprietaire || !Verification.actif) return;
    for (const e of EPREUVES) if (!Partie.donnees.epreuves[e.id]?.reussie) Partie.donnees.epreuves[e.id] = { reussie: true, temps: 0, fois: 0, essai: true };
    Partie.sauver(); ile.majFlammes(); message('Six chiffres donnés pour l’essai (partie marquée « vérification »)');
  });
  $('btn-verif-pause').after(b);
}
$('btn-quitter').addEventListener('click', async () => {
  $('ecran-pause').hidden = true;
  if (epreuveCourante) { epreuveCourante.monde.detruire?.(); liberer(epreuveCourante.monde.scene); epreuveCourante = null; }
  Partie.sauver();
  allerTitre();
});
document.addEventListener('visibilitychange', () => { if (document.hidden) { Partie.sauver(); if (etat.mode === 'jeu' && !etat.panneau) mettreEnPause(); } });
addEventListener('pagehide', () => Partie.sauver());

function allerTitre() {
  etat.mode = 'titre'; etat.panneau = null;
  Questions.annuler();
  monde = ile;
  if (Fete.confettis) { ile.scene.remove(Fete.confettis.im); Fete.confettis.im.geometry.dispose(); Fete.confettis.im.material.dispose(); Fete.confettis = null; }
  ile.ouvrirCouvercle(0);
  ile.majFlammes?.();
  Verification.actif = false; $('carte-verif').hidden = true; $('tag-verif').hidden = true;
  for (const id of ['chrono-global', 'chrono-epreuve', 'btn-carnet', 'invite', 'btn-agir']) $(id).hidden = true;
  majCommandesTactiles();
  Sons.profil('titre');
  const sauvee = Partie.charger();
  $('btn-continuer').hidden = !(sauvee && !sauvee.terminee);
  $('ecran-titre').hidden = false;
}
function commencerJeu() {
  $('ecran-titre').hidden = true; $('ecran-nom').hidden = true;
  etat.mode = 'jeu'; etat.panneau = null;
  monde = ile; ile.majFlammes();
  placerJoueur(ile.depart);
  $('chrono-global').hidden = false; $('btn-carnet').hidden = false;
  $('tag-verif').hidden = !Partie.donnees.verification;
  Sons.profil('ile');
  majCommandesTactiles();
  message(`Bienvenue sur l'île, ${Partie.donnees.prenom} ! Les six sentiers partent de la place.`, 3800);
}

$('btn-nouvelle').addEventListener('click', async () => {
  Sons.init();
  const sauvee = Partie.charger();
  if (sauvee && !sauvee.terminee) {
    $('ecran-titre').hidden = true;
    const r = await Info.ouvrir({ titre: 'Nouvelle partie', html: '<p>Une partie est en cours. La remplacer par une nouvelle ? Les chiffres déjà trouvés seront perdus.</p>', boutons: [{ texte: 'Oui, recommencer', principal: true, valeur: 'oui' }, { texte: 'Non', valeur: 'non', annuler: true }] });
    if (r !== 'oui') { $('ecran-titre').hidden = false; return; }
  }
  $('ecran-titre').hidden = true;
  // Sur MathPratique.ca : un joueur non connecté est invité à se connecter, mais peut jouer sans enregistrer
  if (await EnLigne.attendreIdentite() && !EnLigne.connecte) { $('ecran-connexion').hidden = false; $('btn-se-connecter').focus(); return; }
  demanderNom(sauvee);
});
// Connecté avec un nom de compte : on le prend. Sinon, prénom et nom, avec la bonne mention.
function demanderNom(sauvee) {
  $('ecran-connexion').hidden = true;
  if (EnLigne.connecte && EnLigne.nomCompte) {
    const [prenom, ...reste] = EnLigne.nomCompte.split(' ');
    Partie.nouvelle(prenom, reste.join(' '));
    commencerJeu();
    capturerSouris();
    return;
  }
  $('note-nom').textContent = EnLigne.connecte ? 'Ton nom et tes résultats seront transmis à ton enseignant.'
    : EnLigne.dansLeSite ? 'Tu joues sans être connecté : ton résultat ne sera pas enregistré.'
      : 'Ton résultat n’est enregistré que si tu joues sur MathPratique.ca.';
  $('ecran-nom').hidden = false;
  const s = sauvee || {};
  $('prenom').value = s.prenom || ''; $('nom').value = s.nom || '';
  setTimeout(() => $('prenom').focus(), 50);
}
$('btn-se-connecter').addEventListener('click', () => EnLigne.connexion());
$('btn-sans-compte').addEventListener('click', () => demanderNom(Partie.charger()));
$('btn-annuler-connexion').addEventListener('click', () => { $('ecran-connexion').hidden = true; $('ecran-titre').hidden = false; });
$('btn-annuler-nom').addEventListener('click', () => { $('ecran-nom').hidden = true; $('ecran-titre').hidden = false; });
$('btn-credits').addEventListener('click', () => { $('ecran-titre').hidden = true; $('ecran-credits').hidden = false; $('btn-retour-credits').focus(); });
$('btn-retour-credits').addEventListener('click', () => { $('ecran-credits').hidden = true; $('ecran-titre').hidden = false; });
$('form-nom').addEventListener('submit', e => {
  e.preventDefault();
  const prenom = $('prenom').value.trim().slice(0, 40), nom = $('nom').value.trim().slice(0, 40);
  if (!prenom || !nom) return;
  Partie.nouvelle(prenom, nom);
  commencerJeu();
  capturerSouris();
});
$('btn-continuer').addEventListener('click', () => {
  Sons.init();
  const d = Partie.charger();
  if (!d) { $('btn-continuer').hidden = true; return; }
  Partie.donnees = d;
  commencerJeu();
  capturerSouris();
});
$('btn-son').addEventListener('click', () => { Sons.init(); majCurseursSon(); $('ecran-titre').hidden = true; $('ecran-son').hidden = false; });
$('btn-retour-son').addEventListener('click', () => { $('ecran-son').hidden = true; $('ecran-titre').hidden = false; });

let tAnim = 0;
function etape(dt) {
  tAnim += dt;
  Sons.maj();
  if (etat.mode === 'titre' || etat.mode === 'chargement') {
    // l'île tourne doucement derrière l'écran titre
    const a = tAnim * 0.05;
    camera.position.set(Math.sin(a) * 58, 26, Math.cos(a) * 58);
    camera.lookAt(0, 6, 0);
    ile.maj(dt);
    return;
  }
  if (etat.mode === 'fete') { ile.maj(dt); majFete(dt); placerCamera(); return; }
  if (etat.mode !== 'jeu') return;
  if (!etat.transition) {
    Partie.donnees.temps += dt;
    if (Partie.donnees.temps - dernierEnregistrementTemps > 10) { dernierEnregistrementTemps = Partie.donnees.temps; Partie.sauver(); }
  }
  deplacerJoueur(dt);
  monde.maj(dt);
  placerCamera();
  $('chrono-global').textContent = formatTemps(Partie.donnees.temps);
  if (Verification.actif && (Verification.dessin += dt) > 0.15) { Verification.dessin = 0; dessinerCarteVerif(); }
}
let dernier = performance.now();
function boucle(t) {
  requestAnimationFrame(boucle);
  const dt = Math.min((t - dernier) / 1000, 0.1);
  dernier = t;
  etape(dt);
  renderer.render(monde.scene, camera);
  ajusterResolution(dt);
}

// Démarrage : appelé par index.html avec les modules des épreuves disponibles
export function demarrer(modules) {
  MODULES = modules;
  if (TACTILE) { $('btn-q-fermer').textContent = 'Reculer'; $('btn-fermer-carnet').textContent = 'Fermer'; }
  const reg = Stockage.lire(JEU.cleReglages);
  if (reg?.volumes) for (const k in Sons.volumes) if (Number.isFinite(reg.volumes[k])) Sons.volumes[k] = clamp(Math.round(reg.volumes[k]), 0, 100);
  construireReglagesSon($('reglages-son-titre'));
  construireReglagesSon($('reglages-son-pause'));
  majCurseursSon();
  ile = construireIle();
  monde = ile;
  if (OUTILS_LOCAUX) installerOutils();
  // Classement, résultats et identité du joueur : par la page de MathPratique.ca qui affiche le jeu (en-ligne.js)
  EnLigne.demarrer({ enTitre: () => etat.mode === 'titre', sauver: d => Partie.sauver(d), surIdentite: majProprietaire });
  majProprietaire();
  const sauvee = Partie.charger();
  if (sauvee?.terminee && !sauvee.transmis) EnLigne.rattraper(sauvee);
  $('chargement').hidden = true;
  allerTitre();
  requestAnimationFrame(t => { dernier = t; boucle(t); });
}
