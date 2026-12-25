import * as THREE from './lib/three.module.js';
import * as T from './toon.js';
import * as P from './paint.js';
import { SHOTS, TOTAL, shotAt, camAt, dofAt, LIGHTS, lightFor, actorsAt, worldAt, fxAt } from './story.js';

const SS = 1.5; const W = Math.round((window.innerWidth || 1080) * SS), H = Math.round((window.innerHeight || 1920) * SS);
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(W, H, false);
renderer.shadowMap.enabled = false; // interior: blob shadow cukup, hemat ~30% render renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, W / H, 0.08, 1500);
const rx = (a) => a * Math.PI / 180;

// ---------- materials ----------
const grad = (() => { const d = new Uint8Array([90, 90, 90, 255, 255, 255, 255, 255]); const t = new THREE.DataTexture(d, 2, 1); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
const toon = (opts) => new THREE.MeshToonMaterial({ gradientMap: grad, ...opts });
const texM = (c, rx_ = 1, ry_ = 1, color = '#ffffff') => toon({ map: P.tex(c, rx_, ry_), color });

// ---------- ink / normal-depth contract ----------
const NOINK = 'noink'; // userData flag: never outlined (cards, fx, water handled specially)
const ndMat = new THREE.ShaderMaterial({
  vertexShader: `varying vec3 vN; varying float vD; void main(){ vN = normalize(normalMatrix*normal); vec4 mv = modelViewMatrix*vec4(position,1.); vD = -mv.z; gl_Position = projectionMatrix*mv; }`,
  fragmentShader: `varying vec3 vN; varying float vD; void main(){ vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n; gl_FragColor = vec4(n*.5+.5, vD); }`,
  side: THREE.DoubleSide,
});
const cardNd = (map) => new THREE.ShaderMaterial({
  uniforms: { map: { value: map } },
  vertexShader: `varying vec2 vUv; varying float vD; void main(){ vUv=uv; vec4 mv = modelViewMatrix*vec4(position,1.); vD=-mv.z; gl_Position=projectionMatrix*mv; }`,
  fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying float vD; void main(){ if(texture2D(map,vUv).a<.5) discard; gl_FragColor=vec4(0.,0.,0.,vD); }`,
  side: THREE.DoubleSide,
});
const waterNd = new THREE.ShaderMaterial({
  vertexShader: `varying float vD; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vD=-mv.z; gl_Position=projectionMatrix*mv; }`,
  fragmentShader: `varying float vD; void main(){ gl_FragColor=vec4(.5,1.,.5,vD); }`,
});

// ---------- helpers ----------
const add = (geo, mat, x = 0, y = 0, z = 0, parent = scene, opts = {}) => {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = opts.cast ?? true; m.receiveShadow = true; parent.add(m); return m;
};
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const uvScale = (geo, su, sv) => { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); return geo; };
/** box with world-scaled UVs per face (texel density 1 tile per `t` metres) */
const tbox = (w, h, d, t = 2) => {
  const g = box(w, h, d), uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0] / t, uv.getY(i) * dims[f][1] / t); }
  return g;
};

// ---------- sky ----------
const skyU = { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3() }, sunCol: { value: new THREE.Color() }, sunSize: { value: 0 } };
const sky = new THREE.Mesh(new THREE.SphereGeometry(1200, 32, 16), new THREE.ShaderMaterial({
  uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform vec3 top, hor, sunDir, sunCol; uniform float sunSize; varying vec3 vP;
    void main(){ float h = clamp(vP.y,0.,1.); vec3 c = mix(hor, top, pow(h, .55)); if(vP.y<0.) c = hor;
      float s = dot(normalize(vP), normalize(sunDir)); c += sunCol * (smoothstep(1.-sunSize, 1.-sunSize*.6, s) + .35*pow(max(s,0.), 24.)*step(.001,sunSize));
      gl_FragColor = vec4(c,1.); }`,
}));
sky.userData.sky = true; sky.visible = false; scene.add(sky);

// ---------- lights ----------
const hemi = new THREE.HemisphereLight('#ffffff', '#ffffff', 1); scene.add(hemi);
const sun = new THREE.DirectionalLight('#ffffff', 2); sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.shadow.radius = 2;
scene.add(sun); scene.add(sun.target);
scene.fog = new THREE.Fog('#ffffff', 40, 600);

// ---------- world: INTERIOR rumah kontrakan Dimas, malam hari ----------
// Bukan gang / pos ronda. Kamar tidur + ruang tengah + pintu depan dari dalam.
const DECK = 0;
const world = new THREE.Group(); scene.add(world);
const IM = {
  wall: toon({ color: '#8d9484' }), wallSide: toon({ color: '#7c8474' }), ceil: toon({ color: '#5d6258' }),
  trim: toon({ color: '#e6ddc8' }), wood: toon({ color: '#7a5434' }), woodDark: toon({ color: '#54381f' }),
  door: toon({ color: '#6e4526' }), doorPanel: toon({ color: '#7d5230' }),
  floor: texM(P.planks(11), 3, 3, '#9a7a5c'),
  blanket: toon({ color: '#2e6f73' }), blanket2: toon({ color: '#3d8a8e' }), pillow: toon({ color: '#efe8da' }),
  sofa: toon({ color: '#7a4a52' }), sofa2: toon({ color: '#8c5a62' }),
  curtain: toon({ color: '#4a5a78' }), curtain2: toon({ color: '#3c4c68' }),
  iron: toon({ color: '#3c4048' }), brass: toon({ color: '#c9a35f' }),
  dark: toon({ color: '#070a14' }), leaf: toon({ color: '#3f6b36' }),
};
const noCast = { cast: false };
// lantai kayu + karpet ruang tengah
const floor = add(new THREE.PlaneGeometry(7.5, 8), IM.floor, 0, 0, 0.6, world, noCast);
floor.rotation.x = -Math.PI / 2;
const rugTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#6e3a42'; g.fillRect(0, 0, 256, 256); g.strokeStyle = '#c9a35f'; g.lineWidth = 6; g.strokeRect(14, 14, 228, 228);
  g.strokeStyle = '#a86a72'; g.lineWidth = 3; g.strokeRect(34, 34, 188, 188);
  g.fillStyle = '#c9a35f'; for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) { g.save(); g.translate(48 + i * 40, 48 + j * 40); g.rotate(Math.PI / 4); g.fillRect(-7, -7, 14, 14); g.restore(); }
  return P.tex(c); })();
rugTex.wrapS = rugTex.wrapT = THREE.ClampToEdgeWrapping;
const rug = add(new THREE.PlaneGeometry(2.5, 3.1), toon({ map: rugTex }), 0.1, 0.012, 0.15, world, noCast);
rug.rotation.x = -Math.PI / 2; rug.userData.ndSkip = true;
// dinding belakang + samping + plafon + balok
add(box(7.5, 3.4, 0.18), IM.wall, 0, 1.7, -2.35, world, noCast);
for (const s of [-1, 1]) { const w = add(box(0.18, 3.4, 8), IM.wallSide, s * 2.85, 1.7, 0.6, world, noCast); }
add(box(7.5, 0.16, 8), IM.ceil, 0, 3.32, 0.6, world, noCast);
for (const bz of [-1.7, 0.1, 1.9]) add(box(5.9, 0.17, 0.2), IM.woodDark, 0, 3.18, bz, world, noCast);
add(box(7.5, 0.16, 0.06), IM.trim, 0, 0.08, -2.24, world, noCast);          // skirting
add(box(7.5, 0.07, 0.05), IM.woodDark, 0, 1.02, -2.24, world, noCast);    // lis dinding
add(box(7.5, 0.95, 0.03), toon({ color: '#7d8672' }), 0, 0.52, -2.25, world, noCast); // wainscot bawah

// ----- pintu depan dari dalam (kiri) + kegelapan di luar -----
for (const kx of [-1.56, -0.48]) add(box(0.12, 2.52, 0.1), IM.trim, kx, 1.26, -2.26, world, noCast);
add(box(1.2, 0.14, 0.1), IM.trim, -1.02, 2.45, -2.26, world, noCast);       // kusen atas
add(box(1.02, 2.38, 0.06), IM.dark, -1.02, 1.19, -2.24, world, noCast);    // gelap luar
const porchGlow = add(new THREE.PlaneGeometry(1.02, 2.38),
  new THREE.MeshBasicMaterial({ color: '#16233f', transparent: true, opacity: 0.55 }), -1.02, 1.19, -2.23, world, noCast);
porchGlow.userData.ndSkip = true;
const doorGroup = new THREE.Group(); doorGroup.position.set(-1.5, 0, -2.2); world.add(doorGroup);
add(box(0.96, 2.34, 0.07), IM.door, 0.48, 1.17, 0, doorGroup);
for (const py of [0.55, 1.32]) add(box(0.68, 0.62, 0.035), IM.doorPanel, 0.48, py, 0.045, doorGroup, noCast);
for (const py of [0.55, 1.32]) add(box(0.54, 0.48, 0.02), IM.door, 0.48, py, 0.06, doorGroup, noCast);
// kaca buram atas pintu + siluet perempuan di baliknya saat ketukan
const frostMat = new THREE.MeshBasicMaterial({ color: '#8fa3bd' });
add(box(0.6, 0.42, 0.03), frostMat, 0.48, 1.98, 0.045, doorGroup, noCast).userData.ndSkip = true;
const silTex = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 128; const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 128); g.fillStyle = 'rgba(8,8,14,0.92)';
  g.beginPath(); g.ellipse(64, 52, 21, 30, 0, 0, 7); g.fill();                 // kepala + rambut
  g.beginPath(); g.moveTo(38, 128); g.quadraticCurveTo(40, 74, 64, 70); g.quadraticCurveTo(88, 74, 90, 128); g.closePath(); g.fill();
  g.fillRect(40, 30, 10, 78); g.fillRect(78, 30, 10, 78);                        // rambut panjang sisi
  const t = P.tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; })();
const doorSilMat = new THREE.MeshBasicMaterial({ map: silTex, transparent: true, opacity: 0 });
const doorSil = add(new THREE.PlaneGeometry(0.52, 0.4), doorSilMat, 0.48, 1.98, 0.065, doorGroup, noCast);
doorSil.userData.ndSkip = true;
add(box(0.05, 0.22, 0.03), IM.brass, 0.86, 1.08, 0.05, doorGroup, noCast);
const handleGroup = new THREE.Group(); handleGroup.position.set(0.86, 1.12, 0.09); doorGroup.add(handleGroup);
add(new THREE.SphereGeometry(0.04, 12, 10), IM.brass, 0, 0, 0, handleGroup);
const lever = add(box(0.2, 0.035, 0.035), IM.brass, -0.1, 0, 0.01, handleGroup); lever.rotation.z = 0.06;
// bayangan kaki di celah bawah pintu
const underMat = new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0 });
const underDoor = add(new THREE.PlaneGeometry(0.9, 0.07), underMat, -1.02, 0.035, -2.16, world, noCast);
underDoor.rotation.x = -Math.PI / 2; underDoor.userData.ndSkip = true;
// garis cahaya tipis dari celah bawah pintu (dari luar yang lebih terang oleh bulan)
const slitMat = new THREE.MeshBasicMaterial({ color: '#d7e6ff', transparent: true, opacity: 0, depthWrite: false });
const slit = add(new THREE.PlaneGeometry(0.94, 0.055), slitMat, -1.02, 0.045, -2.1, world, noCast);
slit.userData.ndSkip = true; slit.renderOrder = 4;
const spillMat = new THREE.MeshBasicMaterial({ color: '#a9c2e8', transparent: true, opacity: 0, depthWrite: false });
const spill = add(new THREE.PlaneGeometry(0.94, 0.55), spillMat, -1.02, 0.018, -1.88, world, noCast);
spill.rotation.x = -Math.PI / 2; spill.userData.ndSkip = true; spill.renderOrder = 2;
// dua bayangan kaki berhenti di balik pintu, memotong garis cahaya
const footShadows = [];
for (const fx of [-1.17, -0.88]) {
  const fm = new THREE.MeshBasicMaterial({ color: '#05070d', transparent: true, opacity: 0, depthWrite: false });
  const fp = add(new THREE.CircleGeometry(0.09, 18), fm, fx, 0.03, -1.98, world, noCast);
  fp.rotation.x = -Math.PI / 2; fp.scale.set(0.75, 1.9, 1); fp.userData.ndSkip = true; fp.renderOrder = 5;
  footShadows.push(fp);
}
// sandal dekat pintu
for (const s of [-1, 1]) { const sd = add(box(0.11, 0.035, 0.3), toon({ color: '#3d6e8a' }), -0.32 + s * 0.09, 0.02, -1.92, world, noCast); sd.rotation.y = s * 0.16; }

// ----- jendela kanan: malam, bulan, gorden -----
const winTex = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 320; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 320); gr.addColorStop(0, '#0a1430'); gr.addColorStop(1, '#24365e');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 320);
  let sd = 13; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  g.fillStyle = '#dfe8ff'; for (let i = 0; i < 70; i++) g.fillRect(rnd() * 256, rnd() * 300, 2, 2);
  g.fillStyle = '#eef2ff'; g.beginPath(); g.arc(188, 66, 30, 0, 7); g.fill();
  g.fillStyle = '#cdd8ee'; g.beginPath(); g.arc(176, 56, 7, 0, 7); g.arc(198, 80, 5, 0, 7); g.fill();
  g.fillStyle = '#0d1830'; g.beginPath(); g.moveTo(0, 320); g.lineTo(0, 272); g.lineTo(70, 246); g.lineTo(150, 276); g.lineTo(256, 252); g.lineTo(256, 320); g.closePath(); g.fill();
  const t = P.tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; })();
add(box(1.16, 1.5, 0.1), IM.trim, 1.08, 1.92, -2.26, world, noCast);
const winPane = add(new THREE.PlaneGeometry(1.0, 1.34), new THREE.MeshBasicMaterial({ map: winTex }), 1.08, 1.92, -2.2, world, noCast);
winPane.userData.ndSkip = true;
add(box(0.05, 1.34, 0.04), IM.trim, 1.08, 1.92, -2.18, world, noCast);
add(box(1.0, 0.05, 0.04), IM.trim, 1.08, 1.92, -2.18, world, noCast);
add(box(1.3, 0.07, 0.16), IM.trim, 1.08, 1.14, -2.18, world, noCast);
const rod = add(new THREE.CylinderGeometry(0.025, 0.025, 1.7, 8), IM.brass, 1.08, 2.78, -2.1, world, noCast);
rod.rotation.z = Math.PI / 2;
const curtains = [];
for (const s of [-1, 1]) {
  const cg = new THREE.Group(); cg.position.set(1.08 + s * 0.62, 2.74, -2.1); world.add(cg);
  for (let i = 0; i < 4; i++) {
    const fold = add(new THREE.CylinderGeometry(0.055, 0.075, 1.72, 8), i % 2 ? IM.curtain : IM.curtain2, (i - 1.5) * 0.09, -0.86, 0, cg);
    fold.scale.z = 0.55;
  }
  curtains.push(cg);
}
// cahaya bulan jatuh ke lantai
const moonPatch = add(new THREE.PlaneGeometry(1.15, 2.2),
  new THREE.MeshBasicMaterial({ color: '#9db8e8', transparent: true, opacity: 0.13, depthWrite: false }), 1.05, 0.02, -1.05, world, noCast);
moonPatch.rotation.x = -Math.PI / 2; moonPatch.rotation.z = 0.22; moonPatch.userData.ndSkip = true; moonPatch.renderOrder = 1;

// ----- jam dinding menunjukkan jam dua -----
const clockTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#f2ecd8'; g.beginPath(); g.arc(128, 128, 124, 0, 7); g.fill();
  g.strokeStyle = '#3a2c20'; g.lineWidth = 5; g.beginPath(); g.arc(128, 128, 118, 0, 7); g.stroke();
  g.fillStyle = '#2c2620'; g.font = '900 34px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let n = 1; n <= 12; n++) { const a = n / 12 * Math.PI * 2 - Math.PI / 2; g.fillText(String(n), 128 + Math.cos(a) * 92, 128 + Math.sin(a) * 92); }
  const hand = (ang, len, w) => { g.strokeStyle = '#1c1a20'; g.lineWidth = w; g.lineCap = 'round'; g.beginPath();
    g.moveTo(128, 128); g.lineTo(128 + Math.cos(ang) * len, 128 + Math.sin(ang) * len); g.stroke(); };
  hand(2 / 12 * Math.PI * 2 - Math.PI / 2, 58, 11);   // jarum jam ke angka 2
  hand(-Math.PI / 2, 88, 7);                            // jarum menit ke 12
  g.fillStyle = '#b83a30'; g.beginPath(); g.arc(128, 128, 9, 0, 7); g.fill();
  const t = P.tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; })();
const clockRim = add(new THREE.CylinderGeometry(0.34, 0.34, 0.07, 28), IM.woodDark, 0.12, 2.74, -2.2, world);
clockRim.rotation.x = Math.PI / 2;
const clockFace = add(new THREE.CircleGeometry(0.315, 28), new THREE.MeshBasicMaterial({ map: clockTex }), 0.12, 2.74, -2.16, world, noCast);
clockFace.userData.ndSkip = true;
const secondHand = new THREE.Group(); secondHand.position.set(0.12, 2.74, -2.15); world.add(secondHand);
add(box(0.012, 0.26, 0.008), toon({ color: '#b83a30' }), 0, 0.09, 0, secondHand, noCast).userData.ndSkip = true;

// ----- foto Ibu di dinding -----
const photoTex = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 320; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 320); gr.addColorStop(0, '#e8d9b8'); gr.addColorStop(1, '#cbb488');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 320);
  g.fillStyle = '#d96a8a'; g.beginPath(); g.moveTo(48, 320); g.quadraticCurveTo(56, 216, 128, 208); g.quadraticCurveTo(200, 216, 208, 320); g.closePath(); g.fill(); // baju
  g.fillStyle = '#2e7d7b'; g.beginPath(); g.ellipse(128, 128, 74, 88, 0, 0, 7); g.fill();   // hijab
  g.fillStyle = '#ffe2c2'; g.beginPath(); g.ellipse(128, 132, 46, 54, 0, 0, 7); g.fill();   // wajah
  g.fillStyle = '#2e7d7b'; g.beginPath(); g.ellipse(128, 92, 52, 34, 0, Math.PI, 0); g.fill();
  g.fillStyle = '#241726';
  g.beginPath(); g.ellipse(110, 130, 5, 7, 0, 0, 7); g.ellipse(146, 130, 5, 7, 0, 0, 7); g.fill();
  g.strokeStyle = '#241726'; g.lineWidth = 4; g.lineCap = 'round';
  g.beginPath(); g.arc(128, 148, 18, 0.25, Math.PI - 0.25); g.stroke();                    // senyum
  g.fillStyle = 'rgba(240,140,150,.55)'; g.beginPath(); g.ellipse(96, 150, 11, 7, 0, 0, 7); g.ellipse(160, 150, 11, 7, 0, 0, 7); g.fill();
  g.fillStyle = '#5a4632'; g.font = '900 30px Arial'; g.textAlign = 'center'; g.font='900 25px Arial'; g.fillText('BU WAGINEM', 128, 302);
  const t = P.tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; })();
add(box(0.58, 0.74, 0.05), IM.woodDark, 0.02, 1.86, -2.22, world);
const photo = add(new THREE.PlaneGeometry(0.5, 0.66), new THREE.MeshBasicMaterial({ map: photoTex }), 0.02, 1.86, -2.19, world, noCast);
photo.userData.ndSkip = true;
// kalender kecil + rak buku
add(box(0.34, 0.46, 0.03), IM.trim, -0.28, 2.05, -2.23, world, noCast);
add(box(0.34, 0.1, 0.035), toon({ color: '#b83a30' }), -0.28, 2.23, -2.22, world, noCast);
add(box(0.8, 0.05, 0.22), IM.wood, -0.28, 1.28, -2.14, world);
for (let i = 0; i < 5; i++) add(box(0.07, 0.3 + (i % 3) * 0.04, 0.16), toon({ color: ['#7a4a52', '#2e6f73', '#c9a35f', '#4a5a78', '#8c5a3a'][i] }), -0.54 + i * 0.1, 1.46, -2.14, world, noCast);

// ----- kamar tidur: ranjang kiri depan -----
const bed = new THREE.Group(); bed.position.set(-1.42, 0, 0.35); world.add(bed);
add(box(1.15, 0.85, 0.1), IM.woodDark, 0, 0.62, -1.05, bed);                    // sandaran
add(box(1.15, 0.22, 2.15), IM.wood, 0, 0.28, 0, bed);
add(box(1.05, 0.2, 2.05), IM.pillow, 0, 0.48, 0, bed);
const blanket = add(box(1.08, 0.13, 1.35), IM.blanket, 0, 0.56, 0.34, bed);
add(box(1.08, 0.06, 0.34), IM.blanket2, 0, 0.63, -0.28, bed, noCast);
const pillow = add(new THREE.SphereGeometry(0.34, 14, 10), IM.pillow, 0, 0.62, -0.78, bed);
pillow.scale.set(1.25, 0.42, 0.8);
for (const [lx, lz] of [[-0.5, -0.95], [0.5, -0.95], [-0.5, 0.95], [0.5, 0.95]]) add(box(0.09, 0.3, 0.09), IM.woodDark, lx, 0.15, lz, bed, noCast);

// ----- ruang tengah: sofa kanan depan + meja + lampu meja -----
const sofa = new THREE.Group(); sofa.position.set(1.52, 0, 0.85); sofa.rotation.y = -0.18; world.add(sofa);
add(box(1.25, 0.42, 0.72), IM.sofa, 0, 0.42, 0, sofa);
add(box(1.25, 0.72, 0.2), IM.sofa, 0, 0.82, -0.3, sofa);
for (const s of [-1, 1]) add(box(0.22, 0.34, 0.72), IM.sofa2, s * 0.56, 0.72, 0, sofa);
for (const s of [-1, 1]) add(box(0.52, 0.14, 0.6), IM.sofa2, s * 0.28, 0.68, 0.03, sofa, noCast);
const cushion = add(new THREE.SphereGeometry(0.24, 12, 10), toon({ color: '#c9a35f' }), -0.32, 0.88, -0.14, sofa);
cushion.scale.set(1, 1, 0.45); cushion.rotation.z = 0.3;
// meja kecil tengah + mug + HP menyala + buku
const table = new THREE.Group(); table.position.set(0.92, 0, -0.5); world.add(table);
add(box(0.95, 0.07, 0.55), IM.wood, 0, 0.52, 0, table);
for (const [lx, lz] of [[-0.4, -0.2], [0.4, -0.2], [-0.4, 0.2], [0.4, 0.2]]) add(box(0.06, 0.52, 0.06), IM.woodDark, lx, 0.26, lz, table, noCast);
add(new THREE.CylinderGeometry(0.07, 0.06, 0.11, 14), toon({ color: '#e8e2d2' }), -0.28, 0.61, 0.05, table);
add(box(0.3, 0.045, 0.22), toon({ color: '#2e6f73' }), 0.22, 0.58, -0.08, table, noCast);
const phoneMat = new THREE.MeshBasicMaterial({ color: '#bfe0ff' });
const phone = add(box(0.11, 0.02, 0.2), phoneMat, 0.05, 0.565, 0.14, table, noCast);
phone.rotation.y = 0.4; phone.userData.ndSkip = true;
// lampu meja (sumber cahaya utama, kedip saat hantu bicara, padam di cliffhanger)
const lampTable = new THREE.Group(); lampTable.position.set(1.08, 0, -1.5); world.add(lampTable);
add(box(0.52, 0.62, 0.42), IM.wood, 0, 0.31, 0, lampTable);
add(box(0.42, 0.3, 0.03), IM.woodDark, 0, 0.38, 0.22, lampTable, noCast);
add(new THREE.SphereGeometry(0.03, 10, 8), IM.brass, 0.13, 0.38, 0.25, lampTable, noCast);
add(new THREE.CylinderGeometry(0.16, 0.2, 0.05, 16), IM.iron, 0, 0.65, 0, lampTable, noCast);
add(new THREE.CylinderGeometry(0.028, 0.028, 0.42, 8), IM.iron, 0, 0.88, 0, lampTable, noCast);
const shadeMat = new THREE.MeshBasicMaterial({ color: '#ffd9a0' });
const shade = add(new THREE.CylinderGeometry(0.17, 0.26, 0.34, 18, 1, true),
  new THREE.MeshToonMaterial({ gradientMap: grad, color: '#e8b878', side: THREE.DoubleSide }), 0, 1.16, 0, lampTable, noCast);
const bulb = add(new THREE.SphereGeometry(0.09, 14, 10), shadeMat, 0, 1.1, 0, lampTable, noCast);
bulb.userData.ndSkip = true;
const lampHaloMat = new THREE.MeshBasicMaterial({ color: '#ffbe78', transparent: true, opacity: 0.3, depthWrite: false });
const lampHalo = new THREE.Mesh(new THREE.CircleGeometry(0.62, 24), lampHaloMat);
lampHalo.position.set(1.08, 1.14, -1.42); lampHalo.userData.ndSkip = true; world.add(lampHalo);
const lampLight = new THREE.PointLight('#ffb36b', 14, 11, 1.7);
lampLight.position.set(1.1, 1.25, -1.25); scene.add(lampLight);
const moonLight = new THREE.PointLight('#8fa8d8', 5, 9, 1.8);
moonLight.position.set(1.08, 2.0, -1.7); scene.add(moonLight);
// tanaman pojok + galon dapur kecil (kontrakan)
add(new THREE.CylinderGeometry(0.2, 0.15, 0.34, 12), toon({ color: '#b06a48' }), -2.25, 0.17, -1.85, world);
for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2;
  const leaf = add(new THREE.SphereGeometry(0.17, 10, 8), IM.leaf, -2.25 + Math.cos(a) * 0.16, 0.62 + (i % 3) * 0.13, -1.85 + Math.sin(a) * 0.16, world);
  leaf.scale.y = 0.62; }
add(new THREE.CylinderGeometry(0.17, 0.19, 0.42, 14), toon({ color: '#8fc3e2' }), 2.3, 0.21, -1.95, world);

// ----- jejak kaki basah: dari pintu menuju kamar (muncul bertahap) -----
const footprints = [];
{
  const wetMat = new THREE.MeshBasicMaterial({ color: '#16233a', transparent: true, opacity: 0.78, depthWrite: false });
  const shineMat = new THREE.MeshBasicMaterial({ color: '#a8c4e8', transparent: true, opacity: 0.16, depthWrite: false });
  const from = [-0.95, -2.0], to = [0.15, 1.55], N = 10;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1), side = i % 2 ? 1 : -1;
    const x = from[0] + (to[0] - from[0]) * t + side * 0.13, z = from[1] + (to[1] - from[1]) * t;
    const g = new THREE.Group(); g.position.set(x, 0.025, z); g.rotation.y = Math.atan2(to[0] - from[0], to[1] - from[1]) + side * 0.1;
    const sole = new THREE.Mesh(new THREE.CircleGeometry(0.085, 16), wetMat);
    sole.rotation.x = -Math.PI / 2; sole.scale.set(0.58, 1.55, 1); sole.userData.ndSkip = true; sole.renderOrder = 2; g.add(sole);
    const heel = new THREE.Mesh(new THREE.CircleGeometry(0.055, 14), wetMat);
    heel.rotation.x = -Math.PI / 2; heel.position.set(0, 0.001, -0.17); heel.scale.set(0.8, 1, 1); heel.userData.ndSkip = true; heel.renderOrder = 2; g.add(heel);
    for (let toe = 0; toe < 4; toe++) {
      const tm = new THREE.Mesh(new THREE.CircleGeometry(0.02 - toe * 0.002, 10), wetMat);
      tm.rotation.x = -Math.PI / 2; tm.position.set((toe - 1.5) * 0.038, 0.001, 0.155 - Math.abs(toe - 1.5) * 0.012);
      tm.userData.ndSkip = true; tm.renderOrder = 2; g.add(tm);
    }
    const shine = new THREE.Mesh(new THREE.CircleGeometry(0.04, 12), shineMat);
    shine.rotation.x = -Math.PI / 2; shine.position.set(-0.02, 0.002, 0.03); shine.scale.set(0.6, 1.6, 1);
    shine.userData.ndSkip = true; shine.renderOrder = 3; g.add(shine);
    g.scale.setScalar(1.4); g.visible = false; world.add(g); footprints.push(g);
  }
}



// ----- horor subtil: hantu tidak pernah tampil terang-terangan -----
const softTex = (draw, w=256, h=256) => { const c=document.createElement('canvas'); c.width=w; c.height=h; draw(c.getContext('2d'),w,h);
  const t=P.tex(c); t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping; return t; };
// sosok gelap di sudut paling gelap (kiri, dekat tanaman) — baru terlihat kalau diperhatikan
const cornerTex = softTex((g)=>{ g.clearRect(0,0,256,256);
  const figure=(dx,col)=>{ g.fillStyle=col;
    g.beginPath(); g.ellipse(128+dx,62,32,46,0,0,7); g.fill();
    g.beginPath(); g.moveTo(70+dx,256); g.quadraticCurveTo(82+dx,118,128+dx,102); g.quadraticCurveTo(174+dx,118,186+dx,256); g.closePath(); g.fill();
    g.fillRect(90+dx,32,16,155); g.fillRect(150+dx,32,16,155); };
  figure(5,'rgba(165,185,220,0.4)'); figure(-5,'rgba(165,185,220,0.28)'); figure(0,'rgba(3,4,9,0.96)'); });

const figureGroup = (mat) => {
  const g = new THREE.Group();
  const head = new THREE.Mesh(new THREE.CircleGeometry(0.16, 24), mat); head.scale.y = 1.45; head.position.y = 0.78; g.add(head);
  const sh = new THREE.Shape(); sh.moveTo(-0.3,-1); sh.quadraticCurveTo(-0.24,0.35,0,0.48); sh.quadraticCurveTo(0.24,0.35,0.3,-1); sh.closePath();
  g.add(new THREE.Mesh(new THREE.ShapeGeometry(sh), mat));
  for (const hx of [-0.17,0.17]) { const hr = new THREE.Mesh(new THREE.PlaneGeometry(0.09,0.85), mat); hr.position.set(hx,0.35,0.001); g.add(hr); }
  g.traverse(o=>{ if(o.isMesh){ o.userData.ndSkip=true; o.renderOrder=3; } });
  return g;
};
const cornerMat = new THREE.MeshBasicMaterial({ color:'#04050a', transparent:true, opacity:0, depthWrite:false, side:THREE.DoubleSide });
const cornerFigure = figureGroup(cornerMat); cornerFigure.position.set(-1.8,1.15,-2.12); cornerFigure.scale.setScalar(1.15); world.add(cornerFigure);
// bayangan panjang dari pintu menjalar di lantai
const longShadowTex = softTex((g,w,h)=>{ const gr=g.createLinearGradient(0,0,0,h);
  gr.addColorStop(0,'rgba(3,4,9,0.92)'); gr.addColorStop(1,'rgba(3,4,9,0)');
  g.fillStyle=gr;
  g.beginPath(); g.moveTo(w*0.38,0); g.lineTo(w*0.62,0); g.lineTo(w*0.95,h); g.lineTo(w*0.05,h); g.closePath(); g.fill(); });
const longShadowMat = new THREE.MeshBasicMaterial({ map: longShadowTex, transparent:true, opacity:0, depthWrite:false });
const longShadow = add(new THREE.PlaneGeometry(1.35,3.4), longShadowMat, -0.55, 0.022, -0.55, world, noCast);
longShadow.rotation.x=-Math.PI/2; longShadow.rotation.z=0.16; longShadow.userData.ndSkip=true; longShadow.renderOrder=2;
// bayangan besar di dinding belakang yang menutupi Dimas saat cliffhanger
const wallShadowMat = new THREE.MeshBasicMaterial({ color:'#030409', transparent:true, opacity:0, depthWrite:false, side:THREE.DoubleSide });
const wallShadow = figureGroup(wallShadowMat); wallShadow.position.set(-0.25,1.3,-2.18); world.add(wallShadow);
// ujung gaun putih lewat tepi kiri frame (foreground, sebentar)
const hemTex = softTex((g,w,h)=>{ g.clearRect(0,0,w,h);
  const gr=g.createLinearGradient(0,0,0,h); gr.addColorStop(0,'rgba(226,232,242,0)'); gr.addColorStop(0.55,'rgba(226,232,242,0.85)'); gr.addColorStop(1,'rgba(200,208,224,0.95)');
  g.fillStyle=gr; g.beginPath(); g.moveTo(28,h); g.lineTo(58,h*0.3); g.quadraticCurveTo(w/2,h*0.16,w-58,h*0.3); g.lineTo(w-28,h); g.quadraticCurveTo(w*0.75,h-18,w/2,h); g.quadraticCurveTo(w*0.25,h-18,28,h); g.closePath(); g.fill(); });
const hemMat = new THREE.MeshBasicMaterial({ color:'#dfe6f2', transparent:true, opacity:0, depthWrite:false, side:THREE.DoubleSide });
const hemShape = new THREE.Shape(); hemShape.moveTo(-0.42,-0.55); hemShape.lineTo(-0.2,0.42); hemShape.quadraticCurveTo(0,0.55,0.2,0.42); hemShape.lineTo(0.42,-0.55); hemShape.quadraticCurveTo(0.2,-0.42,0,-0.55); hemShape.quadraticCurveTo(-0.2,-0.42,-0.42,-0.55);
const hem = new THREE.Mesh(new THREE.ShapeGeometry(hemShape), hemMat); hem.position.set(-1.3,0.3,2.05); hem.scale.setScalar(0.62); hem.userData.ndSkip=true; hem.renderOrder=6; world.add(hem);
// rambut menjuntai dari atas frame sebentar
const hairTex = softTex((g,w,h)=>{ g.clearRect(0,0,w,h); g.strokeStyle='rgba(6,6,11,0.92)'; g.lineCap='round';
  let sd=7; const rnd=()=>{sd=(sd*16807)%2147483647;return sd/2147483647;};
  for(let i=0;i<110;i++){ const x=20+rnd()*(w-40), len=h*(0.35+rnd()*0.6); g.lineWidth=3+rnd()*5;
    g.beginPath(); g.moveTo(x,0); g.quadraticCurveTo(x+(rnd()*24-12),len*0.55,x+(rnd()*36-18),len); g.stroke(); } });
const hairMat = new THREE.MeshBasicMaterial({ map: hairTex, transparent:true, opacity:0, depthWrite:false });
const hair = add(new THREE.PlaneGeometry(1.8,1.35), hairMat, 0.35, 2.9, 1.7, world, noCast);
hair.userData.ndSkip=true; hair.renderOrder=6;
// kabut tipis di lantai
const fogTex = softTex((g,w,h)=>{ g.clearRect(0,0,w,h); g.fillStyle='rgba(180,196,222,0.55)';
  for(const [x,y,r] of [[70,150,58],[140,132,72],[200,156,52],[110,168,64]]){ g.beginPath(); g.ellipse(x,y,r,r*0.34,0,0,7); g.fill(); } });
const floorFogs=[];
for(let i=0;i<3;i++){ const fm=new THREE.MeshBasicMaterial({map:fogTex,transparent:true,opacity:0.1,depthWrite:false});
  const fp=add(new THREE.PlaneGeometry(3.6,1.15),fm,-0.4+i*0.5,0.16+i*0.07,-1.15+i*0.85,world,noCast);
  fp.userData.ndSkip=true; fp.renderOrder=4; floorFogs.push(fp); }
// debu melayang di cahaya lampu
const dustGeo=new THREE.BufferGeometry(); const dustN=130; const dustPos=new Float32Array(dustN*3); const dustSeed=[];
{ let sd=31; const rnd=()=>{sd=(sd*16807)%2147483647;return sd/2147483647;};
  for(let i=0;i<dustN;i++){ dustPos[i*3]=-1.6+rnd()*3.6; dustPos[i*3+1]=0.25+rnd()*2.4; dustPos[i*3+2]=-2+rnd()*3.2; dustSeed.push(rnd()*20); } } const dustBaseY = Array.from({length:dustN},(_,i)=>dustPos[i*3+1]);
dustGeo.setAttribute('position',new THREE.BufferAttribute(dustPos,3));
const dustMat=new THREE.PointsMaterial({color:'#d8e2f2',size:0.014,transparent:true,opacity:0.32,depthWrite:false});
const dust=new THREE.Points(dustGeo,dustMat); dust.userData.ndSkip=true; world.add(dust);
const clamp01=(x)=>Math.max(0,Math.min(1,x));
const sstep=(a,b,f)=>{const t=clamp01((f-a)/(b-a));return t*t*(3-2*t);};

// ---------- cards ----------
const CW = 900, CH = 1500, CM = 2.25; // canvas px, card height in metres (design 600x1000 -> 2.25 m)
const cardGeo = new THREE.PlaneGeometry(CM * 0.6, CM); cardGeo.translate(0, CM / 2 - CM * 0.025, 0);
const blobTex = P.tex(P.radial('20,14,30', 0.6));
class Card {
  constructor(scale = 1) {
    [this.c, this.g] = (() => { const c = document.createElement('canvas'); c.width = CW; c.height = CH; return [c, c.getContext('2d')]; })();
    this.t = new THREE.CanvasTexture(this.c); this.t.colorSpace = THREE.SRGBColorSpace; this.t.anisotropy = 8; this.t.minFilter = THREE.LinearMipmapLinearFilter; this.t.generateMipmaps = true;
    this.mat = new THREE.MeshBasicMaterial({ map: this.t, transparent: true, alphaTest: 0.02, side: THREE.DoubleSide, fog: true });
    this.mesh = new THREE.Mesh(cardGeo, this.mat); this.mesh.userData.nd = cardNd(this.t); this.mesh.castShadow = true;
    this.mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: this.t, alphaTest: 0.5 });
    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, fog: true }));
    this.blob.rotation.x = -Math.PI / 2; this.blob.userData.ndSkip = true; this.blob.renderOrder = 1;
    scene.add(this.mesh); scene.add(this.blob); this.key = ''; this.mesh.visible = this.blob.visible = false;
  }
  draw(key, fn) {
    if (key === this.key) return; this.key = key;
    const g = this.g; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, CW, CH); g.setTransform(CW / 600, 0, 0, CH / 1000, 0, 0);
    const p = new T.Pen(g); fn(p); this.t.needsUpdate = true;
  }
}
const cards = []; const getCard = (i) => cards[i] || (cards[i] = new Card());

// ---------- render targets & post ----------
const rtColor = new THREE.WebGLRenderTarget(W, H, { samples: 4 });
const rtNd = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
const rtInk = new THREE.WebGLRenderTarget(W, H, {});
const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), fsGeo = new THREE.PlaneGeometry(2, 2);
const fs = (mat) => { const s = new THREE.Scene(); s.add(new THREE.Mesh(fsGeo, mat)); return s; };
const inkU = { col: { value: rtColor.texture }, nd: { value: rtNd.texture }, res: { value: new THREE.Vector2(W, H) }, px: { value: 1.6 }, fogCol: { value: new THREE.Color() },
  sat: { value: 1.08 }, lift: { value: new THREE.Color(0, 0, 0) }, gain: { value: new THREE.Color(1, 1, 1) }, vig: { value: 0.22 }, flash: { value: 0 } };
const inkScene = fs(new THREE.ShaderMaterial({ uniforms: inkU, vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
  fragmentShader: `uniform sampler2D col, nd; uniform vec2 res; uniform float px, sat, vig, flash; uniform vec3 fogCol, lift, gain; varying vec2 vUv;
  float edgeAt(vec2 uv, float r){
    vec4 c = texture2D(nd, uv); if (dot(c.rgb,c.rgb) < .01) return 0.; float d = c.a; vec3 n = c.rgb*2.-1.;
    float e = 0.; float rr = r * clamp(7./d, .62, 1.25);
    for (int i=0;i<16;i++){ float a = float(i)*.785398 + (i>7 ? .39 : 0.); float k = i>7 ? .5 : 1.;
      vec2 o = vec2(cos(a), sin(a))*rr*k/res; vec4 s = texture2D(nd, uv+o);
      float ds = s.a; bool card = dot(s.rgb,s.rgb) < .01;
      if (card && ds > 0.) continue;            // character cards: never outlined by the world ink
      if (card) ds = 1e4;                        // sky
      vec3 ns = s.rgb*2.-1.;
      e = max(e, smoothstep(.006, .02, (ds - d)/d));                           // depth jump, near side only
      if (!card && abs(ds-d)/d < .06) e = max(e, smoothstep(.88, .72, dot(n, ns)) * .9); // crease
    }
    return e * (1. - smoothstep(140., 520., d)*.8);
  }
  void main(){
    vec3 c = texture2D(col, vUv).rgb;
    float e = edgeAt(vUv, px);
    c = mix(c, vec3(.012,.01,.014), smoothstep(.15, .85, e) * .92);
    if (flash < -0.5) c = vec3(e);
    float l = dot(c, vec3(.299,.587,.114)); c = mix(vec3(l), c, sat);
    c = c*gain + lift;
    vec2 q = vUv-.5; c *= 1. - vig*dot(q*vec2(1.,.75), q*vec2(1.,.75))*2.2;
    c = mix(c, vec3(1.), flash);
    gl_FragColor = vec4(c,1.); }` }));
const dofU = { src: { value: rtInk.texture }, nd: { value: rtNd.texture }, res: { value: new THREE.Vector2(W, H) }, focus: { value: 5 }, cinf: { value: 0 }, near: { value: 1 } };
const dofScene = fs(new THREE.ShaderMaterial({ uniforms: dofU, vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
  fragmentShader: `uniform sampler2D src, nd; uniform vec2 res; uniform float focus, cinf, near; varying vec2 vUv;
  float coc(vec2 uv){ float d = texture2D(nd, uv).a; if (d <= 0.) d = 2000.; float k = 1. - focus/d; return k > 0. ? cinf*k : min(-k*cinf*near, cinf*1.4); }
  void main(){
    float c0 = coc(vUv);
    if (cinf < .5 || c0 < .6) { gl_FragColor = linearToOutputTexel(vec4(texture2D(src, vUv).rgb, 1.)); return; }
    vec3 acc = vec3(0.); float wsum = 0.;
    for (int i=0;i<48;i++){ float fi = float(i); float r = sqrt((fi+.5)/48.); float a = fi*2.39996;
      vec2 o = vec2(cos(a), sin(a))*r*c0/res; float cs = coc(vUv+o);
      float w = smoothstep(r*c0-1.5, r*c0+.5, cs + .5);
      acc += texture2D(src, vUv+o).rgb*w; wsum += w; }
    gl_FragColor = linearToOutputTexel(vec4(acc/max(wsum,1e-3), 1.)); }` }));
// final copy with sRGB handled by the renderer output (we render to screen with linear->sRGB in the shader chunk)
dofScene.children[0].material.toneMapped = false;

// ---------- per-frame state ----------
const tmpV = new THREE.Vector3();
function applyLight(L, f) {
  hemi.color.set(L.sky); hemi.groundColor.set(L.ground); hemi.intensity = L.hemi;
  sun.color.set(L.sun); sun.intensity = L.sunI;
  scene.fog.color.set(L.fog); scene.fog.near = L.fogNear; scene.fog.far = L.fogFar;
  skyU.top.value.set(L.skyTop); skyU.hor.value.set(L.skyHor); skyU.sunCol.value.set(L.sunDisc || '#000'); skyU.sunSize.value = L.sunSize || 0;
  inkU.sat.value = L.sat; inkU.gain.value.set(L.gain || '#ffffff'); inkU.lift.value.set(L.lift || '#000000');
}
function placeSun(L, focus) {
  // sun direction from azimuth/elevation in world space
  const az = rx(L.az), el = rx(L.el); tmpV.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
  skyU.sunDir.value.copy(tmpV);
  sun.position.copy(focus).addScaledVector(tmpV, 80); sun.target.position.copy(focus);
  const ext = L.shadowExt || 30, sc = sun.shadow.camera; sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = 200; sc.updateProjectionMatrix();
}

function worldState(S, f) {
  const lamp = S.lamp ?? 1;
  lampLight.intensity = 8.5 * lamp; lampLight.distance = 8;
  hemi.intensity = 0.17 + 0.24 * lamp; sun.intensity = 0.05 + 0.09 * lamp;
  shadeMat.color.set(lamp > 0.42 ? '#f2c184' : lamp > 0.12 ? '#a9763f' : '#38312a');
  lampHaloMat.opacity = 0.16 * lamp; lampHalo.scale.setScalar(0.72);
  lampHalo.quaternion.copy(camera.quaternion);
  moonLight.intensity = 2.6 + 2.8 * (1 - lamp);
  doorGroup.rotation.y = -(S.door ?? 0) * 1.02;
  doorGroup.position.z = -2.2; // kamera/pintu stabil, tidak ada geter
  doorSilMat.opacity = S.sil ?? 0;
  const silScale = 0.82 + 0.3 * clamp01((f - 1380) / 620); // siluet mendekat pelan di kaca
  doorSil.scale.set(silScale, silScale, 1);
  frostMat.color.set((S.sil ?? 0) > 0.05 ? '#66788f' : '#7e90a8');
  underMat.opacity = (S.sil ?? 0) * 0.5;
  // celah cahaya bawah pintu: terang sebelum ketukan, terpotong bayangan kaki saat ada yang berdiri
  const slitOn = sstep(1188, 1305, f) * (1 - sstep(2040, 2140, f));
  const feet = sstep(1330, 1449, f) * (1 - sstep(1980, 2060, f));
  slitMat.opacity = 0.85 * slitOn;
  spillMat.opacity = 0.3 * slitOn * (1 - 0.45 * feet);
  footShadows.forEach((fp, i) => {
    fp.material.opacity = 0.82 * feet;
    fp.position.z = -1.82 - 0.16 * feet;              // kaki mendekat lalu berhenti
    fp.position.x = (i ? -0.88 : -1.17) + Math.sin(f * 0.02 + i * 3) * 0.004 * feet;
  });
  // gagang pintu bergerak pelan sendiri sebelum Dimas menyentuhnya
  const handleMove = sstep(1760, 1900, f) * (1 - sstep(1980, 2080, f));
  handleGroup.rotation.z = -0.38 * handleMove * (0.75 + 0.25 * Math.sin(f * 0.05));
  const prints = S.prints ?? 0;
  footprints.forEach((g, i) => { g.visible = prints * footprints.length > i; });
  secondHand.rotation.z = -(Math.floor(f / 30) % 60) / 60 * Math.PI * 2; // jarum detik berdetak per detik
  curtains.forEach((cg, i) => { cg.rotation.z = Math.sin(f * 0.016 + i * 2) * 0.012 * (0.4 + (S.door ?? 0)); });
  phoneMat.color.set(S.phone ? '#cfe4f8' : '#46586c');
  // --- hantu subtil ---
  cornerMat.opacity = 0.58 * sstep(1066, 1240, f) * (1 - sstep(1305, 1420, f))   // sosok sudut saat sepi
    + 0.44 * sstep(2122, 2300, f) * (1 - sstep(2478, 2620, f));                    // muncul lagi sesudah pintu dibuka
  longShadowMat.opacity = 0.8 * sstep(2060, 2320, f);
  longShadow.scale.y = 0.35 + 0.65 * sstep(2060, 2450, f);
  wallShadowMat.opacity = 0.8 * sstep(2386, 2591, f);                            // bayangan menutupi Dimas
  const ws = 0.85 + 0.65 * sstep(2386, 2660, f); wallShadow.scale.set(ws, ws, 1);
  wallShadow.position.x = -0.35 + 0.55 * sstep(2386, 2660, f);
  const hemT = sstep(2238, 2386, f);
  hemMat.opacity = 0.55 * Math.sin(Math.PI * clamp01(hemT)) * (f > 2238 && f < 2450 ? 1 : 0);
  hem.position.x = -1.3 + 0.85 * hemT;
  hairMat.opacity = 0.85 * sstep(2430, 2520, f) * (1 - sstep(2591, 2700, f));     // rambut dari atas frame
  hair.position.y = 3.05 - 0.5 * sstep(2430, 2560, f);
  floorFogs.forEach((fp, i) => {
    fp.material.opacity = (0.055 + 0.05 * sstep(848, 1449, f)) * (1 - 0.35 * lamp);
    fp.position.x = -0.4 + i * 0.5 + Math.sin(f * 0.008 + i * 2.1) * 0.22;
    fp.quaternion.copy(camera.quaternion);
  });
  dustMat.opacity = 0.1 + 0.24 * lamp;
  const dp = dustGeo.attributes.position;
  for (let i = 0; i < dustN; i++) dp.setY(i, dustBaseY[i] + Math.sin(f * 0.02 + dustSeed[i]) * 0.012);
  dp.needsUpdate = true;
}

function drawActors(list, cam) {
  cards.forEach((c) => { c.mesh.visible = c.blob.visible = false; });
  list.forEach((a, i) => {
    const c = getCard(i);
    c.draw(a.key, a.draw);
    c.mesh.visible = true; c.mesh.position.set(a.x, a.y, a.z);
    const s = a.s || 1; c.mesh.scale.set(s * (a.flip ? -1 : 1), s, s);
    c.mesh.rotation.set(0, Math.atan2(cam.position.x - a.x, cam.position.z - a.z) + (a.yaw || 0), a.roll || 0);
    c.mat.color.set(a.tint || '#ffffff'); c.mat.opacity = a.alpha ?? 1;
    c.mesh.castShadow = a.shadow !== false;
    c.mesh.renderOrder = a.order || 2;
    if (a.blob !== false && a.y < DECK + 0.5) { c.blob.visible = true; c.blob.position.set(a.x, (a.ground ?? DECK) + 0.02, a.z); c.blob.scale.set(0.95 * s, 0.6 * s, 1); }
  });
}

const swapForNd = (on) => {
  scene.traverse((o) => {
    if (!o.isMesh) return;
    if (on) {
      o.userData.mat0 = o.material;
      if (o.userData.ndSkip) { o.userData.vis0 = o.visible; o.visible = false; return; }
      if (o === sky || o.userData.sky) { o.userData.vis0 = o.visible; o.visible = false; return; }
      o.material = o.userData.nd || ndMat;
    } else {
      o.material = o.userData.mat0; if (o.userData.vis0 !== undefined) { o.visible = o.userData.vis0; delete o.userData.vis0; }
    }
  });
};

window.renderFrame = (f) => {
  const S = shotAt(f), L = lightFor(S, f), C = camAt(f);
  applyLight(L, f);
  camera.position.set(...C.pos); camera.up.set(0, 1, 0); camera.lookAt(...C.look); camera.rotateZ(rx(C.roll || 0));
  camera.fov = C.fov; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  const W_ = worldAt(f); worldState(W_, f);
  placeSun(L, new THREE.Vector3(...(C.shadowAt || C.look)));
  drawActors([...actorsAt(f, T), ...fxAt(f, T)], camera);
  // pass A: colour
  renderer.setRenderTarget(rtColor); renderer.setClearColor(0x0a0f1e, 1); renderer.clear(); renderer.render(scene, camera);
  // pass B: normal + depth
  const fog = scene.fog; scene.fog = null; const sm = renderer.shadowMap.enabled; renderer.shadowMap.enabled = false; renderer.shadowMap.autoUpdate = false;
  swapForNd(true); renderer.setRenderTarget(rtNd); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, camera); swapForNd(false);
  scene.fog = fog; renderer.shadowMap.enabled = sm; renderer.shadowMap.autoUpdate = true;
  if (window.DEBUG_ND) { const dm = new THREE.MeshBasicMaterial({ map: rtNd.texture }); const ds = fs(dm); renderer.setRenderTarget(null); renderer.render(ds, fsCam); return true; }
  // ink + grade
  const D = dofAt(f);
  inkU.px.value = 2.5 * SS; inkU.flash.value = window.DEBUG_E ? -1 : (C.flash || 0); inkU.vig.value = L.vig ?? 0.22;
  renderer.setRenderTarget(rtInk); renderer.render(inkScene, fsCam);
  // lens
  dofU.focus.value = D.focus; dofU.cinf.value = D.cinf; dofU.near.value = D.near ?? 1;
  renderer.setRenderTarget(null); renderer.render(dofScene, fsCam);
  return true;
};
window.TOTAL = TOTAL;
window.ready = true;
