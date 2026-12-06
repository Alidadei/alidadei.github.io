// 3D 背景场景 — 从 public/3d-background.html 的 inline script 迁移而来
// 由 esbuild 打包(tree-shake Three.js)→ public/three-bg.js,iframe 加载
// 逻辑与原版完全一致,仅 import 来源从 importmap(vendor)改为 npm three
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { getDaylightRenderProfile, getPaleSurfaceRenderProfile } from './daylight-profile';
import {
  BOOK_GROUND_X,
  BOOK_GROUND_Z,
  getEffectiveHour,
  getPlanetSurfaceY,
  getRobotRoutineState,
  getWalkPose,
  parseRobotOverride,
  ROBOT_SEAT_X,
  ROBOT_SEAT_YAW,
  ROBOT_SEAT_Z,
  SLEEP_POS_X,
  SLEEP_POS_Z,
  SLEEP_YAW,
  type RobotState,
} from './robot-routine';

const container = document.getElementById('scene3d');
let W = container.clientWidth, H = container.clientHeight;

// ── Scene & Background ──
const scene = new THREE.Scene();
const bgCanvas = document.createElement('canvas'); bgCanvas.width = 2; bgCanvas.height = 512;
const bgCtx = bgCanvas.getContext('2d');
const grad = bgCtx.createLinearGradient(0, 0, 0, 512);
grad.addColorStop(0, '#f5e6d3'); grad.addColorStop(0.25, '#f0d4c0');
grad.addColorStop(0.55, '#e8c8d8'); grad.addColorStop(0.80, '#d4c0e8');
grad.addColorStop(1, '#b8d0f0');
bgCtx.fillStyle = grad; bgCtx.fillRect(0, 0, 2, 512);
scene.background = new THREE.CanvasTexture(bgCanvas);

// ── Camera ──
const camera = new THREE.PerspectiveCamera(45, W / H, 1, 3000);
camera.position.set(0, 50, 350); camera.lookAt(0, 30, 0);

// ── Renderer ──
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H); renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.4;
container.insertBefore(renderer.domElement, container.firstChild);

// ── Lights ──
const _mobile = window.innerWidth < 768;
scene.add(new THREE.AmbientLight(0xfff5e6, _mobile ? 0.9 : 0.6));
const dirLight = new THREE.DirectionalLight(0xffeedd, 1.2); dirLight.position.set(200, 300, 400); scene.add(dirLight);
const fillLight = new THREE.DirectionalLight(0xd4c0f0, 0.4); fillLight.position.set(-200, -100, 200); scene.add(fillLight);
if (_mobile) { scene.add(new THREE.HemisphereLight(0xfff8f0, 0xe8d8c8, 0.5)); }

let bloomPass: UnrealBloomPass | null = null;
let outlinePass: ShaderPass | null = null;

let robotOverride = parseRobotOverride(window.location.search);

// ── Time-of-day brightness sync ──
function getSunAltitude() {
  const h = getEffectiveHour(new Date(), robotOverride);
  if (h < 5 || h > 19) return 0;
  if (h < 6) return (h - 5);
  if (h > 18) return (19 - h);
  return Math.sin((h - 6) / 12 * Math.PI);
}
function applyTimeBrightness() {
  const alt = getSunAltitude();
  const day = 0.4 + 0.6 * alt;
  // The daylight gradient is shared already. Fade the desktop post-processing
  // into the clearer mobile profile as dawn completes so both viewports show
  // the same daytime sky without introducing a brightness jump at alt=0.15.
  const daylightProfile = getDaylightRenderProfile(alt, _mobile);
  renderer.toneMappingExposure = daylightProfile.exposure;

  if (_mobile) {
    dirLight.intensity = 0.5 + 1.2 * day;
    fillLight.intensity = 0.2 + 0.5 * day;
  } else {
    dirLight.intensity = 0.4 + 1.0 * day;
    fillLight.intensity = 0.15 + 0.35 * day;
  }

  if (bloomPass) {
    bloomPass.strength = daylightProfile.bloomStrength;
    bloomPass.enabled = bloomPass.strength > 0.001;
  }
  if (outlinePass) {
    outlinePass.uniforms.edgeStrength.value = daylightProfile.edgeStrength;
  }

  const bgC = bgCtx.createLinearGradient(0, 0, 0, 512);
  if (alt < 0.15) {
    bgC.addColorStop(0, lerpColor('#2a2540', '#f5e6d3', alt / 0.15));
    bgC.addColorStop(0.5, lerpColor('#1e1a30', '#e8c8d8', alt / 0.15));
    bgC.addColorStop(1, lerpColor('#141225', '#b8d0f0', alt / 0.15));
  } else {
    bgC.addColorStop(0, '#f5e6d3'); bgC.addColorStop(0.25, '#f0d4c0');
    bgC.addColorStop(0.55, '#e8c8d8'); bgC.addColorStop(0.80, '#d4c0e8');
    bgC.addColorStop(1, '#b8d0f0');
  }
  bgCtx.fillStyle = bgC; bgCtx.fillRect(0, 0, 2, 512);
  scene.background.needsUpdate = true;
}
function lerpColor(a, b, t) {
  const pa = [parseInt(a.slice(1,3),16), parseInt(a.slice(3,5),16), parseInt(a.slice(5,7),16)];
  const pb = [parseInt(b.slice(1,3),16), parseInt(b.slice(3,5),16), parseInt(b.slice(5,7),16)];
  const r = Math.round(pa[0] + (pb[0]-pa[0])*t);
  const g = Math.round(pa[1] + (pb[1]-pa[1])*t);
  const bl = Math.round(pa[2] + (pb[2]-pa[2])*t);
  return `#${r.toString(16).padStart(2,'0')}${g.toString(16).padStart(2,'0')}${bl.toString(16).padStart(2,'0')}`;
}

// ── Toon Helper ──
const toonColors = new Uint8Array([80, 160, 210, 255]);
const toonGradient = new THREE.DataTexture(toonColors, 4, 1, THREE.RedFormat);
toonGradient.minFilter = THREE.NearestFilter; toonGradient.magFilter = THREE.NearestFilter; toonGradient.needsUpdate = true;

function toon(geo, color, outlineW = 2, materialOverrides = {}) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo, new THREE.MeshToonMaterial({
    color,
    gradientMap: toonGradient,
    ...materialOverrides,
  })));
  const o = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x3a2f45, side: THREE.BackSide }));
  const s = 1 + outlineW * 0.01; o.scale.set(s, s, s);
  g.add(o); return g;
}

// ── Half-sphere Farmland Hill ──
const hillGeo = new THREE.SphereGeometry(300, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2);
const farmCanvas = document.createElement('canvas');
farmCanvas.width = 512; farmCanvas.height = 512;
const farmCtx = farmCanvas.getContext('2d');
farmCtx.fillStyle = '#6aad3a';
farmCtx.fillRect(0, 0, 512, 512);
let seed = 42;
function sRand() { seed = (seed * 16807 + 0) % 2147483647; return (seed - 1) / 2147483646; }
farmCtx.fillStyle = '#c4a55a';
farmCtx.font = 'bold 82px "Courier New", monospace';
farmCtx.textAlign = 'center';
farmCtx.textBaseline = 'middle';
farmCtx.fillText('TOI-700', 256, 190);
farmCtx.font = 'bold 120px "Courier New", monospace';
farmCtx.fillText('d', 256, 310);
farmCtx.strokeStyle = 'rgba(160,140,100,0.35)'; farmCtx.lineWidth = 2;
for (let i = 0; i < 8; i++) {
  farmCtx.beginPath();
  let px = sRand() * 512, py = sRand() * 512;
  farmCtx.moveTo(px, py);
  for (let j = 0; j < 6; j++) {
    px += (sRand() - 0.5) * 150;
    py += (sRand() - 0.5) * 150;
    farmCtx.quadraticCurveTo(px + (sRand()-0.5)*40, py + (sRand()-0.5)*40, px, py);
  }
  farmCtx.stroke();
}
const farmTex = new THREE.CanvasTexture(farmCanvas);
farmTex.wrapS = THREE.RepeatWrapping; farmTex.wrapT = THREE.RepeatWrapping;
farmTex.repeat.set(3, 2);
const hillMat = new THREE.MeshToonMaterial({ map: farmTex });
const hill = new THREE.Mesh(hillGeo, hillMat);
hill.position.set(0, -293, 0); scene.add(hill);

// Small crop patches / hay bales on hill
const bushPositions = [{ x: -80, z: 60, s: 1.0 }, { x: -55, z: 80, s: 0.7 }, { x: 70, z: 90, s: 0.8 }, { x: 110, z: 50, s: 0.6 }];
for (const bp of bushPositions) {
  const bushG = new THREE.Group();
  const bale = toon(new THREE.CylinderGeometry(5, 5, 6, 8), 0xd4a843, 1.5);
  bale.rotation.x = Math.PI / 2; bale.rotation.z = Math.random() * 0.3;
  bushG.add(bale);
  const patch = toon(new THREE.SphereGeometry(4, 6, 4), 0x7a9e3e, 1.2);
  patch.position.set(6, -1, 2); patch.scale.set(1.2, 0.5, 1); bushG.add(patch);
  const surfaceY = Math.sqrt(Math.max(0, 300 * 300 - bp.x * bp.x - bp.z * bp.z)) - 293;
  bushG.position.set(bp.x, Math.max(surfaceY, 0) - 1, bp.z); bushG.scale.setScalar(bp.s);
  scene.add(bushG);
}

// ── Tree ──
const tree = new THREE.Group(); tree.position.set(20, 5, 0);
const trunk = toon(new THREE.CylinderGeometry(6, 10, 80, 10), 0xa1887f, 2); trunk.position.y = 40; tree.add(trunk);
for (let i = 0; i < 3; i++) {
  const angle = (i / 3) * Math.PI * 2 + 0.3;
  const root = toon(new THREE.CylinderGeometry(2, 4, 20, 6), 0x8d6e63, 1.5);
  root.position.set(Math.cos(angle) * 10, 3, Math.sin(angle) * 8);
  root.rotation.z = Math.cos(angle) * 0.6; root.rotation.x = Math.sin(angle) * 0.3;
  tree.add(root);
}
const canopyPuffs = [];
const canopyData = [
  { x: 0, y: 90, z: 0, r: 35 }, { x: 22, y: 95, z: 8, r: 28 }, { x: -20, y: 92, z: -5, r: 30 },
  { x: 10, y: 105, z: -10, r: 24 }, { x: -10, y: 100, z: 10, r: 26 }, { x: 25, y: 82, z: -8, r: 22 },
  { x: -22, y: 85, z: 5, r: 20 }, { x: 0, y: 108, z: 5, r: 20 }, { x: 15, y: 78, z: 12, r: 18 },
];
for (let i = 0; i < canopyData.length; i++) {
  const c = canopyData[i];
  const puff = toon(new THREE.SphereGeometry(c.r, 12, 8), i % 2 === 0 ? 0x81c784 : 0x66bb6a, 1.5);
  puff.position.set(c.x, c.y, c.z);
  puff.userData = { baseY: c.y, speed: 0.3 + Math.random() * 0.2, amp: 1 + Math.random() * 1.5 };
  tree.add(puff); canopyPuffs.push(puff);
}
scene.add(tree);

// ── Robot (articulated for circadian states under/around the tree) ──
const robot = new THREE.Group();
robot.position.set(ROBOT_SEAT_X, 20, ROBOT_SEAT_Z);
robot.rotation.y = ROBOT_SEAT_YAW;
const body = toon(new THREE.BoxGeometry(18, 22, 14), 0xb3e5fc, 2); body.rotation.x = -0.12; robot.add(body);
const paleSurfaceProfile = getPaleSurfaceRenderProfile(_mobile);

const headGroup = new THREE.Group();
headGroup.position.set(0, 20, 0);
robot.add(headGroup);

const head = toon(new THREE.SphereGeometry(10, 12, 10), 0xfff8f0, 2, paleSurfaceProfile); head.rotation.x = -0.2; headGroup.add(head);
const antenna = toon(new THREE.CylinderGeometry(0.8, 0.8, 8, 6), 0xffe082, 1.5); antenna.position.set(0, 8, 0); headGroup.add(antenna);
const antBall = toon(new THREE.SphereGeometry(2, 8, 6), 0xffe082, 1.5); antBall.position.set(0, 13, 0); headGroup.add(antBall);

const lidPivotsU = [], lidPivotsL = [];
const eyeMeshes: THREE.Mesh[] = [], pupilMeshes: THREE.Mesh[] = [], closedEyeLines: THREE.Mesh[] = [];
const LID_OPEN = Math.PI / 3.2;
for (const side of [-1, 1]) {
  const eye = new THREE.Mesh(new THREE.SphereGeometry(2.0, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  eye.position.set(side * 4, -1, 9); eye.scale.set(1, 1, 0.6); headGroup.add(eye); eyeMeshes.push(eye);
  const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.9, 6, 4), new THREE.MeshBasicMaterial({ color: 0x1a237e }));
  pupil.position.set(side * 4, -1.5, 10.0); pupil.scale.set(1, 1, 0.6); headGroup.add(pupil); pupilMeshes.push(pupil);
  const lidMat = new THREE.MeshToonMaterial({ color: 0xf5c6a8, gradientMap: toonGradient, side: THREE.DoubleSide });
  const upper = new THREE.Mesh(new THREE.SphereGeometry(2.1, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), lidMat);
  const upPivot = new THREE.Group(); upPivot.position.set(side * 4, -1, 9); upPivot.add(upper); upPivot.scale.set(1, 1, 0.78); upPivot.rotation.x = -LID_OPEN; headGroup.add(upPivot); lidPivotsU.push(upPivot);
  const lower = new THREE.Mesh(new THREE.SphereGeometry(2.1, 16, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), lidMat);
  const loPivot = new THREE.Group(); loPivot.position.set(side * 4, -1, 9); loPivot.add(lower); loPivot.scale.set(1, 1, 0.78); loPivot.rotation.x = LID_OPEN; headGroup.add(loPivot); lidPivotsL.push(loPivot);
  const closedLine = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.48, 0.45), new THREE.MeshBasicMaterial({ color: 0x3a2f45 }));
  closedLine.position.set(side * 4, -1.1, 10.65); closedLine.rotation.z = side * -0.08; closedLine.visible = false;
  headGroup.add(closedLine); closedEyeLines.push(closedLine);
  const brow = toon(new THREE.BoxGeometry(4.5, 1.2, 1.2), 0x8d6e63, 1.5);
  brow.position.set(side * 4, 3, 9);
  brow.rotation.z = side * 0.15;
  headGroup.add(brow);
}
// Heart
const heartShape = new THREE.Shape();
heartShape.moveTo(0, -2); heartShape.bezierCurveTo(-3, 1, -3, 4, 0, 5); heartShape.bezierCurveTo(3, 4, 3, 1, 0, -2);
const heartGeo = new THREE.ExtrudeGeometry(heartShape, { depth: 1.5, bevelEnabled: true, bevelThickness: 0.5, bevelSize: 0.3, bevelSegments: 2 });
heartGeo.center(); heartGeo.scale(0.6, 0.6, 0.6);
const heart = toon(heartGeo, 0xef5350, 1.5); heart.position.set(0, 2, 8); robot.add(heart);

// Articulated shoulder & hip pivots
const armPivots: { side: number; group: THREE.Group }[] = [];
const legPivots: { side: number; group: THREE.Group }[] = [];
for (const side of [-1, 1]) {
  const armPivot = new THREE.Group();
  armPivot.position.set(side * 11, 6, 0);
  const arm = toon(new THREE.CapsuleGeometry(2.5, 11, 4, 6), 0xb3e5fc, 1.5);
  arm.position.set(0, -7, 0);
  armPivot.add(arm);
  const hand = toon(new THREE.SphereGeometry(3, 8, 6), 0xd5dde3, 1.5);
  hand.position.set(0, -14, 0);
  armPivot.add(hand);
  armPivot.rotation.set(-1.05, 0, -side * 0.12);
  robot.add(armPivot);
  armPivots.push({ side, group: armPivot });

  const legPivot = new THREE.Group();
  legPivot.position.set(side * 6, -10, 0);
  const leg = toon(new THREE.CapsuleGeometry(3, 13, 4, 6), 0xb3e5fc, 1.5);
  leg.position.set(0, -7, 0);
  legPivot.add(leg);
  const foot = toon(new THREE.SphereGeometry(3.5, 8, 6), 0x8d6e63, 1.5);
  foot.position.set(0, -14.5, 2.5);
  legPivot.add(foot);
  legPivot.rotation.x = -Math.PI / 2;
  robot.add(legPivot);
  legPivots.push({ side, group: legPivot });
}

// Book in robot's lap
const book = new THREE.Group();
const CW = 11, CH = 15, CT = 0.6, OPEN_ANGLE = 0.4;
book.add(toon(new THREE.BoxGeometry(CT * 2, CH, 2.5), 0xc62828, 1.5));

const redMat = new THREE.MeshToonMaterial({ color: 0xd32f2f, gradientMap: toonGradient });
const pageMat = new THREE.MeshToonMaterial({ color: 0xfff8e1, gradientMap: toonGradient });
const bcGeo = new THREE.BoxGeometry(CW, CH, CT); const bcMesh = new THREE.Mesh(bcGeo, redMat); bcMesh.position.set(-CW/2, 0, 0);
const bcPivot = new THREE.Group(); bcPivot.add(bcMesh); bcPivot.rotation.y = OPEN_ANGLE; book.add(bcPivot);
const fcGeo = new THREE.BoxGeometry(CW, CH, CT); const fcMesh = new THREE.Mesh(fcGeo, redMat); fcMesh.position.set(CW/2, 0, 0);
const fcPivot = new THREE.Group(); fcPivot.add(fcMesh); fcPivot.rotation.y = -OPEN_ANGLE; book.add(fcPivot);
const lpGeo = new THREE.BoxGeometry(CW - 1, CH - 1, 1.8); const lpMesh = new THREE.Mesh(lpGeo, pageMat); lpMesh.position.set(-CW/2, 0, 0);
const lpPivot = new THREE.Group(); lpPivot.add(lpMesh); lpPivot.rotation.y = OPEN_ANGLE * 0.95; book.add(lpPivot);
const rpGeo = new THREE.BoxGeometry(CW - 1, CH - 1, 1.2); const rpMesh = new THREE.Mesh(rpGeo, pageMat); rpMesh.position.set(CW/2, 0, 0);
const rpPivot = new THREE.Group(); rpPivot.add(rpMesh); rpPivot.rotation.y = -OPEN_ANGLE * 0.95; book.add(rpPivot);
const spreadMat = new THREE.MeshToonMaterial({ color: 0xfffef5, gradientMap: toonGradient, side: THREE.DoubleSide });
const lsPivot = new THREE.Group(); const lsMesh = new THREE.Mesh(new THREE.PlaneGeometry(CW - 1.5, CH - 2), spreadMat); lsMesh.position.set(-CW/2+0.3, 0, 0); lsPivot.add(lsMesh); lsPivot.rotation.y = OPEN_ANGLE * 0.9; lsPivot.position.y = 0.1; book.add(lsPivot);
const rsPivot = new THREE.Group(); const rsMesh = new THREE.Mesh(new THREE.PlaneGeometry(CW - 1.5, CH - 2), spreadMat); rsMesh.position.set(CW/2-0.3, 0, 0); rsPivot.add(rsMesh); rsPivot.rotation.y = -OPEN_ANGLE * 0.9; rsPivot.position.y = 0.1; book.add(rsPivot);
for (let p = 0; p < 2; p++) {
  const pivot = p === 0 ? lsPivot : rsPivot;
  const baseX = p === 0 ? (-CW / 2 + 0.3) : (CW / 2 - 0.3);
  for (let i = 0; i < 6; i++) {
    const lm = new THREE.Mesh(new THREE.PlaneGeometry(4 + Math.random() * 4, 0.25), new THREE.MeshBasicMaterial({ color: 0xc8b8a8, side: THREE.DoubleSide, transparent: true, opacity: 0.4 }));
    lm.position.set(baseX, 4 - i * 1.6, 0.1); pivot.add(lm);
  }
}
const turnPagePivot = new THREE.Group(); turnPagePivot.position.set(0, 0.2, 0);
const turningPage = new THREE.Mesh(new THREE.PlaneGeometry(CW - 1.5, CH - 2), new THREE.MeshToonMaterial({ color: 0xfff8e1, gradientMap: toonGradient, side: THREE.DoubleSide }));
turningPage.position.set(CW / 2 - 0.3, 0, 0); turnPagePivot.add(turningPage); book.add(turnPagePivot);
const ribbonCurve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, CH/2+0.5, 0), new THREE.Vector3(1.5, CH/2+3, 0.5), new THREE.Vector3(0.5, CH/2+5, -0.5));
book.add(toon(new THREE.TubeGeometry(ribbonCurve, 8, 0.3, 4, false), 0xef5350, 1));

const bookLapAnchor = new THREE.Object3D();
bookLapAnchor.position.set(0, -3.2, 15.0);
bookLapAnchor.rotation.set(-1.15, 0, 0.04);
robot.add(bookLapAnchor);
scene.add(robot);
scene.add(book);

// ── Sleep Zzz Floating Sprites (zero external assets) ──
const zCanvas = document.createElement('canvas');
zCanvas.width = 64; zCanvas.height = 64;
const zCtx = zCanvas.getContext('2d');
zCtx.font = 'bold 46px "Comic Sans MS", "Chalkboard SE", cursive, sans-serif';
zCtx.textAlign = 'center';
zCtx.textBaseline = 'middle';
zCtx.lineWidth = 6;
zCtx.strokeStyle = '#3a2f45';
zCtx.strokeText('Z', 32, 34);
zCtx.fillStyle = '#fff8e6';
zCtx.fillText('Z', 32, 34);
const zTex = new THREE.CanvasTexture(zCanvas);
const zzzGroup = new THREE.Group();
const zzzSprites = [0, 1, 2].map((idx) => {
  const mat = new THREE.SpriteMaterial({ map: zTex, transparent: true, opacity: 0, depthWrite: false });
  const sp = new THREE.Sprite(mat);
  sp.userData = { offset: idx / 3 };
  zzzGroup.add(sp);
  return sp;
});
zzzGroup.visible = false;
scene.add(zzzGroup);

const headWorldPos = new THREE.Vector3();
const lapWorldPos = new THREE.Vector3();
const lapWorldQuat = new THREE.Quaternion();
const bookGroundPos = new THREE.Vector3(BOOK_GROUND_X, getPlanetSurfaceY(BOOK_GROUND_X, BOOK_GROUND_Z) + 2.0, BOOK_GROUND_Z);
const bookGroundQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0.5));
const initRoutine = getRobotRoutineState(new Date(), robotOverride);
let bookPlaceT = (initRoutine.state === 'read' || initRoutine.state === 'nap') ? 0 : 1;

// ── Floating decorations ──
const floaters = [];
function miniBook(color) { const g = new THREE.Group(); g.add(toon(new THREE.BoxGeometry(5, 7, 1.5), color, 1.5)); return g; }
function gear(size) {
  const g = new THREE.Group(); g.add(toon(new THREE.TorusGeometry(size, size*0.25, 8, 16), 0xffe082, 1.5));
  for (let i = 0; i < 8; i++) { const a = (i/8)*Math.PI*2; const t = toon(new THREE.BoxGeometry(size*0.3, size*0.3, size*0.4), 0xffe082, 1); t.position.set(Math.cos(a)*(size+size*0.15), Math.sin(a)*(size+size*0.15), 0); t.rotation.z = a; g.add(t); }
  return g;
}
function bulb() { const g = new THREE.Group(); const b = toon(new THREE.SphereGeometry(4, 10, 8), 0xffe082, 1.5); b.position.y = 3; g.add(b); g.add(toon(new THREE.CylinderGeometry(2, 2.5, 4, 8), 0xffcc80, 1.5)); return g; }

const floaterDefs = [
  { obj: miniBook(0xce93d8), x: -100, y: 100, z: -40, or: 120, os: 0.06, bs: 0.4, ba: 5, ss: 0.01 },
  { obj: miniBook(0x81d4fa), x: 120, y: 110, z: -30, or: 140, os: -0.04, bs: 0.35, ba: 6, ss: 0.008 },
  { obj: gear(5), x: 100, y: 85, z: -20, or: 100, os: 0.05, bs: 0.3, ba: 4, ss: 0.02 },
  { obj: bulb(), x: 80, y: 120, z:  30, or: 90, os: 0.04, bs: 0.5, ba: 6, ss: 0.008 },
];
for (const d of floaterDefs) {
  d.obj.position.set(d.x, d.y, d.z);
  d.obj.userData = { baseY: d.y, ocx: 20, ocz: 0, orbitR: d.or, orbitSpeed: d.os, bobSpeed: d.bs, bobAmp: d.ba, spinSpeed: d.ss, phase: Math.random()*Math.PI*2 };
  scene.add(d.obj); floaters.push(d.obj);
}

// ── Clouds ──
const clouds = [];
for (const c of [{ x: -250, y: 150, z: -200, s: 1.0, sp: 0.07 }, { x: 280, y: 135, z: -250, s: 1.3, sp: 0.05 }]) {
  const cloud = new THREE.Group();
  for (const p of [{ r: 30, x: 0, y: 0, z: 0 }, { r: 24, x: 28, y: 5, z: 5 }, { r: 22, x: -25, y: 3, z: -3 }, { r: 18, x: 15, y: 12, z: -8 }, { r: 20, x: -12, y: 10, z: 6 }]) {
    const puff = toon(new THREE.SphereGeometry(p.r, 12, 8), 0xfff8f0, 1.5, paleSurfaceProfile); puff.position.set(p.x, p.y, p.z); cloud.add(puff);
  }
  cloud.position.set(c.x, c.y, c.z); cloud.scale.setScalar(c.s); cloud.userData = { bx: c.x, by: c.y, sp: c.sp };
  scene.add(cloud); clouds.push(cloud);
}

// ── Post Processing ──
const isMobile = window.innerWidth < 768;
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
if (!isMobile) {
  bloomPass = new UnrealBloomPass(new THREE.Vector2(W, H), 0.4, 0.8, 0.75);
  composer.addPass(bloomPass);
}
const OutlineShader = {
  uniforms: { tDiffuse: { value: null }, resolution: { value: new THREE.Vector2(W, H) }, edgeStrength: { value: isMobile ? 0.15 : 0.35 }, edgeColor: { value: new THREE.Vector3(0.227, 0.184, 0.271) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 resolution; uniform float edgeStrength; uniform vec3 edgeColor; varying vec2 vUv;
    void main(){ vec2 tx=1.0/resolution; vec4 c=texture2D(tDiffuse,vUv);
      float tl=dot(texture2D(tDiffuse,vUv+tx*vec2(-1,1)).rgb,vec3(.299,.587,.114));
      float t=dot(texture2D(tDiffuse,vUv+tx*vec2(0,1)).rgb,vec3(.299,.587,.114));
      float tr=dot(texture2D(tDiffuse,vUv+tx*vec2(1,1)).rgb,vec3(.299,.587,.114));
      float l=dot(texture2D(tDiffuse,vUv+tx*vec2(-1,0)).rgb,vec3(.299,.587,.114));
      float r=dot(texture2D(tDiffuse,vUv+tx*vec2(1,0)).rgb,vec3(.299,.587,.114));
      float bl=dot(texture2D(tDiffuse,vUv+tx*vec2(-1,-1)).rgb,vec3(.299,.587,.114));
      float b=dot(texture2D(tDiffuse,vUv+tx*vec2(0,-1)).rgb,vec3(.299,.587,.114));
      float br=dot(texture2D(tDiffuse,vUv+tx*vec2(1,-1)).rgb,vec3(.299,.587,.114));
      float gx=-tl-2.0*l-bl+tr+2.0*r+br; float gy=-tl-2.0*t-tr+bl+2.0*b+br;
      float edge=length(vec2(gx,gy)); float ef=smoothstep(0.05,0.15,edge)*edgeStrength;
      gl_FragColor=vec4(mix(c.rgb,edgeColor,ef),c.a); }`,
};
outlinePass = new ShaderPass(OutlineShader);
composer.addPass(outlinePass);

applyTimeBrightness();
setInterval(applyTimeBrightness, 60000);

// ── Mouse Drag Orbit & Far-to-Near Entrance ──
let isDragging = false, prevMX = 0, prevMY = 0;
const TARGET_ORBIT_H = 0;
const TARGET_ORBIT_V = 0.35;
const ORBIT_CENTER = new THREE.Vector3(20, 35, 0);
const ORBIT_RADIUS = _mobile ? 480 : 350;

const prefersReducedMotion = typeof window.matchMedia === 'function'
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const INTRO_DURATION_MS = 2600;
const INTRO_START_RADIUS = ORBIT_RADIUS * (_mobile ? 2.4 : 2.7);
const INTRO_START_H = -0.42;
const INTRO_START_V = 0.58;

let introActive = !prefersReducedMotion;
let introStartTime: number | null = null;
let currentRadius = introActive ? INTRO_START_RADIUS : ORBIT_RADIUS;
let orbitH = introActive ? INTRO_START_H : TARGET_ORBIT_H;
let orbitH_target = TARGET_ORBIT_H;
let orbitV = introActive ? INTRO_START_V : TARGET_ORBIT_V;
let orbitV_target = TARGET_ORBIT_V;

function startIntro() {
  if (!introActive || introStartTime !== null) return;
  introStartTime = performance.now();
}
function cancelIntro() {
  if (!introActive) return;
  introActive = false;
  orbitH_target = orbitH;
  orbitV_target = orbitV;
}

if (introActive) {
  if (window.self === window.top) {
    startIntro();
  } else {
    window.addEventListener('message', (e) => {
      if (e.origin === window.location.origin && e.data?.type === 'planet-enter') {
        startIntro();
      }
    });
    // Fallback if embedded without parent postMessage
    if (document.readyState === 'complete') {
      setTimeout(startIntro, 50);
    } else {
      window.addEventListener('load', () => setTimeout(startIntro, 50), { once: true });
    }
  }
}

container.addEventListener('mousedown', (e) => { cancelIntro(); isDragging = true; prevMX = e.clientX; prevMY = e.clientY; });
window.addEventListener('mousemove', (e) => {
  if (isDragging) {
    orbitH_target -= (e.clientX - prevMX) * 0.005;
    orbitV_target -= (e.clientY - prevMY) * 0.003;
    orbitV_target = Math.max(0.05, Math.min(0.7, orbitV_target));
    prevMX = e.clientX; prevMY = e.clientY;
  }
});
window.addEventListener('mouseup', () => { isDragging = false; });
container.addEventListener('touchstart', (e) => { if (e.touches.length === 1) { cancelIntro(); isDragging = true; prevMX = e.touches[0].clientX; prevMY = e.touches[0].clientY; } });
window.addEventListener('touchmove', (e) => {
  if (isDragging && e.touches.length === 1) {
    orbitH_target -= (e.touches[0].clientX - prevMX) * 0.005;
    orbitV_target -= (e.touches[0].clientY - prevMY) * 0.003;
    orbitV_target = Math.max(0.05, Math.min(0.7, orbitV_target));
    prevMX = e.touches[0].clientX; prevMY = e.touches[0].clientY;
  }
});
window.addEventListener('touchend', () => { isDragging = false; });

// ── Keyboard (WASD) ──
const keys = {};
window.addEventListener('keydown', e => {
  if (['w', 'a', 's', 'd'].includes(e.key.toLowerCase())) cancelIntro();
  keys[e.key] = true;
});
window.addEventListener('keyup', e => { keys[e.key] = false; });

// ── Animation ──
const clock = new THREE.Clock();
let prevFrameMs = performance.now();
let nextPageFlip = 4, pageFlipProgress = -1;
let nextBlinkAt = 3, blinkProgress = -1;

function animate() {
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();
  const nowMs = performance.now();
  const dt = Math.min((nowMs - prevFrameMs) / 1000, 0.1);
  prevFrameMs = nowMs;

  if (introActive) {
    if (introStartTime !== null) {
      const p = Math.min(1, (performance.now() - introStartTime) / INTRO_DURATION_MS);
      const ease = 1 - Math.pow(1 - p, 4); // ease-out quartic
      currentRadius = INTRO_START_RADIUS + (ORBIT_RADIUS - INTRO_START_RADIUS) * ease;
      orbitH = INTRO_START_H + (TARGET_ORBIT_H - INTRO_START_H) * ease;
      orbitV = INTRO_START_V + (TARGET_ORBIT_V - INTRO_START_V) * ease;
      if (p >= 1) {
        introActive = false;
        currentRadius = ORBIT_RADIUS;
        orbitH = TARGET_ORBIT_H;
        orbitH_target = TARGET_ORBIT_H;
        orbitV = TARGET_ORBIT_V;
        orbitV_target = TARGET_ORBIT_V;
      }
    }
  } else {
    if (keys['a'] || keys['A']) orbitH_target -= 0.02;
    if (keys['d'] || keys['D']) orbitH_target += 0.02;
    if (keys['w'] || keys['W']) orbitV_target -= 0.012;
    if (keys['s'] || keys['S']) orbitV_target += 0.012;
    orbitV_target = Math.max(0.05, Math.min(0.7, orbitV_target));

    orbitH += (orbitH_target - orbitH) * 0.1;
    orbitV += (orbitV_target - orbitV) * 0.1;
    currentRadius += (ORBIT_RADIUS - currentRadius) * 0.08;
  }

  const yAngle = orbitV * Math.PI * 0.5;
  camera.position.x = ORBIT_CENTER.x + Math.sin(orbitH) * Math.cos(yAngle) * currentRadius;
  camera.position.z = ORBIT_CENTER.z + Math.cos(orbitH) * Math.cos(yAngle) * currentRadius;
  camera.position.y = ORBIT_CENTER.y + Math.sin(yAngle) * currentRadius;
  camera.lookAt(ORBIT_CENTER);

  for (const puff of canopyPuffs) puff.position.y = puff.userData.baseY + Math.sin(t * puff.userData.speed + puff.userData.amp) * puff.userData.amp;

  // ── Circadian Robot Routine ──
  const routine = getRobotRoutineState(new Date(), robotOverride);
  const state: RobotState = routine.state;

  // Choreographed two-phase book placement / pickup (zero instant teleport):
  // 1) Leaving read/nap: stay seated, put book down in an arc onto grass, THEN stand/walk/lie down.
  // 2) Returning to read/nap: sit back toward the tree first, THEN lift book smoothly into lap.
  const wantsBookOnGround = state !== 'read' && state !== 'nap';
  let puttingBookDown = false;
  if (wantsBookOnGround && bookPlaceT < 1) {
    bookPlaceT = Math.min(1, bookPlaceT + dt / 0.85);
    if (bookPlaceT < 0.85) puttingBookDown = true;
  } else if (!wantsBookOnGround && bookPlaceT > 0) {
    const nearSeat =
      Math.hypot(robot.position.x - ROBOT_SEAT_X, robot.position.z - ROBOT_SEAT_Z) < 9 &&
      Math.abs(robot.rotation.x) < 0.45;
    if (nearSeat) bookPlaceT = Math.max(0, bookPlaceT - dt / 0.8);
  }
  const effectiveState: RobotState = puttingBookDown ? 'read' : state;
  const poseDamp = 1 - Math.exp(-5.5 * dt);
  const limbDamp = 1 - Math.exp(-6.5 * dt);

  let targetPosX = ROBOT_SEAT_X;
  let targetPosY = 20 + Math.sin(t * 0.8) * 1.0;
  let targetPosZ = ROBOT_SEAT_Z;
  let targetRotX = 0;
  let targetRotY = ROBOT_SEAT_YAW;
  let targetRotZ = 0;
  let targetHeadRotX = 0;
  let targetHeadRotZ = 0;
  let eyesClosed = false;
  let eyeHalfClosed = 0;

  if (effectiveState === 'read') {
    targetPosY = 20 + Math.sin(t * 0.8) * 1.0;
    if (bookPlaceT > 0) {
      const reachWave = Math.sin(bookPlaceT * Math.PI);
      targetRotY = ROBOT_SEAT_YAW - reachWave * 0.9;
      targetHeadRotX = 0.15 * reachWave;
    }
  } else if (effectiveState === 'walk') {
    const wp = getWalkPose(routine.walkProgress);
    targetPosX = wp.x;
    targetPosY = wp.y;
    targetPosZ = wp.z;
    targetRotY = wp.yaw;
    targetRotZ = Math.sin(wp.stridePhase) * 0.06;
    targetHeadRotX = Math.sin(wp.stridePhase * 2) * 0.04;
    for (const a of armPivots) {
      const swing = Math.sin(wp.stridePhase) * 0.55 * -a.side;
      a.group.rotation.x += (swing - a.group.rotation.x) * 0.16;
      a.group.rotation.z += (a.side * 0.12 - a.group.rotation.z) * 0.16;
    }
    for (const l of legPivots) {
      const swing = Math.sin(wp.stridePhase) * 0.55 * l.side;
      l.group.rotation.x += (swing - l.group.rotation.x) * 0.16;
    }
  } else if (effectiveState === 'stretch') {
    const stretchWave = 0.5 + 0.5 * Math.sin(t * 1.4);
    targetPosY = getPlanetSurfaceY(ROBOT_SEAT_X, ROBOT_SEAT_Z) + 21 + stretchWave * 1.5;
    targetRotY = 1.0;
    targetRotX = -0.18 * stretchWave;
    targetHeadRotX = -0.28 * stretchWave;
    eyeHalfClosed = stretchWave * 0.55;
    for (const a of armPivots) {
      a.group.rotation.x += (-2.25 - 0.55 * stretchWave - a.group.rotation.x) * 0.1;
      a.group.rotation.z += (a.side * (0.25 + 0.2 * stretchWave) - a.group.rotation.z) * 0.1;
    }
    for (const l of legPivots) {
      l.group.rotation.x += (0 - l.group.rotation.x) * 0.1;
    }
  } else if (effectiveState === 'nap') {
    targetPosY = 19.5 + Math.sin(t * 0.9) * 0.6;
    targetHeadRotX = 0.32 + Math.sin(t * 0.7) * 0.08;
    targetHeadRotZ = 0.18;
    eyesClosed = true;
  } else if (effectiveState === 'rest') {
    targetPosY = 20 + Math.sin(t * 0.7) * 0.8;
    targetHeadRotX = -0.18 + Math.sin(t * 0.5) * 0.08;
    targetHeadRotZ = Math.sin(t * 0.35) * 0.12;
  } else if (effectiveState === 'sleep') {
    targetPosX = SLEEP_POS_X;
    targetPosY = getPlanetSurfaceY(SLEEP_POS_X, SLEEP_POS_Z) + 11.5 + Math.sin(t * 0.7) * 0.4;
    targetPosZ = SLEEP_POS_Z;
    targetRotX = -1.42;
    targetRotY = SLEEP_YAW;
    targetRotZ = 0.08;
    targetHeadRotZ = 0.12;
    eyesClosed = true;
  }

  if (effectiveState === 'read' || effectiveState === 'nap' || effectiveState === 'rest') {
    const reachWave = bookPlaceT > 0 ? Math.sin(bookPlaceT * Math.PI) : 0;
    const armX = (effectiveState === 'rest' ? -0.25 : effectiveState === 'nap' ? -0.85 : -1.05) - reachWave * 0.25;
    const armZSpread = (effectiveState === 'rest' ? -0.15 : effectiveState === 'nap' ? 0.05 : 0.12) + reachWave * 0.18;
    for (const a of armPivots) {
      a.group.rotation.x += (armX - a.group.rotation.x) * limbDamp;
      a.group.rotation.z += (-a.side * armZSpread - a.group.rotation.z) * limbDamp;
    }
    for (const l of legPivots) {
      l.group.rotation.x += (-Math.PI / 2 - l.group.rotation.x) * limbDamp;
    }
  } else if (effectiveState === 'sleep') {
    for (const a of armPivots) {
      a.group.rotation.x += (-0.1 - a.group.rotation.x) * poseDamp;
      a.group.rotation.z += (a.side * 0.28 - a.group.rotation.z) * poseDamp;
    }
    for (const l of legPivots) {
      l.group.rotation.x += (-0.15 - l.group.rotation.x) * poseDamp;
    }
  }

  robot.position.x += (targetPosX - robot.position.x) * poseDamp;
  robot.position.y += (targetPosY - robot.position.y) * poseDamp;
  robot.position.z += (targetPosZ - robot.position.z) * poseDamp;
  robot.rotation.x += (targetRotX - robot.rotation.x) * poseDamp;
  robot.rotation.y += (targetRotY - robot.rotation.y) * poseDamp;
  robot.rotation.z += (targetRotZ - robot.rotation.z) * poseDamp;
  headGroup.rotation.x += (targetHeadRotX - headGroup.rotation.x) * poseDamp;
  headGroup.rotation.z += (targetHeadRotZ - headGroup.rotation.z) * poseDamp;

  // Interpolate world-space book position/rotation smoothly along an arc
  robot.updateMatrixWorld(true);
  bookLapAnchor.getWorldPosition(lapWorldPos);
  bookLapAnchor.getWorldQuaternion(lapWorldQuat);
  const bEase = bookPlaceT * bookPlaceT * (3 - 2 * bookPlaceT);
  const arc = Math.sin(bEase * Math.PI);
  book.position.lerpVectors(lapWorldPos, bookGroundPos, bEase);
  book.position.y += arc * 10;
  book.position.z += arc * 22;
  book.quaternion.slerpQuaternions(lapWorldQuat, bookGroundQuat, bEase);

  // Eyelids & page-flipping
  if (blinkProgress < 0 && t > nextBlinkAt) blinkProgress = 0;
  let blinkAmt = 0;
  if (blinkProgress >= 0) {
    const half = blinkProgress < 0.5 ? blinkProgress * 2 : 1 - (blinkProgress - 0.5) * 2;
    blinkAmt = half * half * (3 - 2 * half); blinkProgress += 0.07;
    if (blinkProgress >= 1) { blinkProgress = -1; nextBlinkAt = t + (Math.random() < 0.2 ? 0.18 : 2.5 + Math.random() * 3.5); }
  }
  const finalLidClose = eyesClosed ? 1 : Math.max(blinkAmt, eyeHalfClosed);
  for (const p of lidPivotsU) p.rotation.x = -LID_OPEN * (1 - finalLidClose);
  for (const p of lidPivotsL) p.rotation.x =  LID_OPEN * (1 - finalLidClose);
  for (const e of eyeMeshes) e.visible = !eyesClosed;
  for (const p of pupilMeshes) p.visible = !eyesClosed;
  for (const l of closedEyeLines) l.visible = eyesClosed;

  if (effectiveState === 'read' && bookPlaceT === 0 && t > nextPageFlip && pageFlipProgress < 0) pageFlipProgress = 0;
  if (pageFlipProgress >= 0) {
    pageFlipProgress += 0.02;
    const ease = 1 - Math.pow(1 - Math.min(pageFlipProgress, 1), 3);
    turnPagePivot.rotation.y = -OPEN_ANGLE + ease * (-Math.PI + OPEN_ANGLE * 2);
    if (pageFlipProgress >= 1.3) { pageFlipProgress = -1; turnPagePivot.rotation.y = -OPEN_ANGLE; nextPageFlip = t + 4 + Math.random() * 2; }
  }

  // Zzz sprites for sleep & nap — only after book placement completes
  if (routine.zzzIntensity > 0 && (effectiveState === 'sleep' || effectiveState === 'nap')) {
    zzzGroup.visible = true;
    const isNap = effectiveState === 'nap';
    const speed = isNap ? 0.26 : 0.38;
    const scaleBase = isNap ? 0.7 : 1.0;
    headGroup.getWorldPosition(headWorldPos);
    zzzGroup.position.set(headWorldPos.x, headWorldPos.y + (isNap ? 14 : 15), headWorldPos.z);
    for (const sp of zzzSprites) {
      const phase = (t * speed + sp.userData.offset) % 1;
      sp.position.set(Math.sin(phase * Math.PI * 2 + t * 0.5) * 4 + phase * 6, phase * 30, 2);
      const s = (5.5 + phase * 7.5) * scaleBase;
      sp.scale.set(s, s, 1);
      sp.material.opacity = Math.sin(phase * Math.PI) * routine.zzzIntensity;
    }
  } else {
    zzzGroup.visible = false;
  }

  (window as any).__ROBOT_STATE__ = {
    state,
    hour: routine.hour,
    zzzVisible: zzzGroup.visible,
    position: { x: robot.position.x, y: robot.position.y, z: robot.position.z },
  };
  for (const f of floaters) {
    const d = f.userData; const ang = t * d.orbitSpeed + d.phase;
    f.position.x = d.ocx + Math.cos(ang) * d.orbitR;
    f.position.z = d.ocz + Math.sin(ang) * d.orbitR * 0.4;
    f.position.y = d.baseY + Math.sin(t * d.bobSpeed + d.phase) * d.bobAmp;
    f.rotation.y += d.spinSpeed;
  }
  for (const c of clouds) { c.position.x = c.userData.bx + Math.sin(t * c.userData.sp) * 30; }

  composer.render();
}
animate();

window.addEventListener('resize', () => {
  W = container.clientWidth; H = container.clientHeight;
  camera.aspect = W / H; camera.updateProjectionMatrix();
  renderer.setSize(W, H); composer.setSize(W, H);
});

// === Daily Quote with Typewriter Effect ===
async function initQuote() {
  const fallback = ["简单是终极的复杂。"];
  let quotes = fallback;
  try {
    const res = await fetch('/quotes.json?t=' + new Date().toISOString().slice(0,10));
    if (res.ok) {
      const data = await res.json();
      quotes = data.zh && data.zh.length > 0 ? data.zh : fallback;
    }
  } catch (e) { /* use fallback */ }
  const today = new Date();
  const idx = (today.getFullYear() * 366 + today.getMonth() * 31 + today.getDate()) % quotes.length;
  const target = quotes[idx];
  const el = document.getElementById('quote-text');
  let ci = 0;
  function typeNext() {
    if (!el) return;
    if (ci <= target.length) {
      el.textContent = target.slice(0, ci);
      ci++;
      setTimeout(typeNext, 60 + Math.random() * 40);
    } else {
      el.classList.add('done');
    }
  }
  setTimeout(typeNext, 2000);
}
initQuote();

// === Opt-in Preview HUD (?robot-preview=1) ===
if (new URLSearchParams(window.location.search).get('robot-preview') === '1' && container) {
  const hud = document.createElement('div');
  hud.style.cssText = 'position:fixed;bottom:14px;left:50%;transform:translateX(-50%);z-index:50;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px;max-width:94vw;padding:8px 12px;border-radius:14px;background:#241c1ad6;color:#fff;font:12px sans-serif';
  hud.onmousedown = hud.ontouchstart = (e: Event) => e.stopPropagation();

  const items: [string, RobotState?][] = [
    ['🌅 清晨伸懒腰', 'stretch'], ['📖 白天读书', 'read'], ['🚶 白天散步', 'walk'],
    ['😴 中午小睡', 'nap'], ['🌙 夜晚睡觉', 'sleep'], ['⏰ 实时'],
  ];
  const slider = document.createElement('input');
  slider.type = 'range'; slider.max = '1439';
  slider.style.cssText = 'width:110px;accent-color:#f5c6a8';
  const timeLbl = document.createElement('span');
  timeLbl.style.cssText = 'font:12px monospace;color:#ffe0b2';
  const paint = (b: HTMLButtonElement, on: boolean) => {
    b.style.background = on ? '#d49a6a' : 'rgba(255,255,255,.14)';
    b.style.color = on ? '#1e1612' : '#fff';
  };
  let playId = 0, playMins = 0, playBtn: HTMLButtonElement;
  const stopPlay = () => {
    if (playId) { clearInterval(playId); playId = 0; }
    if (playBtn) { playBtn.textContent = '▶ 播一天'; paint(playBtn, false); }
  };
  const mkBtn = (txt: string, fn: () => void) => {
    const b = document.createElement('button');
    b.textContent = txt;
    b.style.cssText = 'border:0;border-radius:8px;padding:5px 9px;cursor:pointer;font:inherit';
    b.onclick = fn;
    return hud.appendChild(b);
  };
  const btns = items.map(([label, st], idx) => mkBtn(label, () => {
    stopPlay(); robotOverride = st ? { state: st } : {}; sync(idx);
  }));
  const sync = (activeIdx: number) => {
    applyTimeBrightness();
    const m = Math.round(getEffectiveHour(new Date(), robotOverride) * 60) % 1440;
    slider.value = String(m);
    timeLbl.textContent = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    btns.forEach((b, i) => paint(b, i === activeIdx));
  };
  playBtn = mkBtn('▶ 播一天', () => {
    if (playId) return stopPlay();
    playMins = +slider.value;
    playBtn.textContent = '⏸ 暂停'; paint(playBtn, true);
    playId = window.setInterval(() => {
      playMins = (playMins + 2) % 1440;
      const h = playMins / 60;
      robotOverride = (h >= 9.25 && h < 10.75) || (h >= 16 && h < 17.5) || (h >= 19.25 && h < 20.4)
        ? { state: 'walk', hour: h }
        : h >= 19 && h < 22 ? { state: 'rest', hour: h } : { hour: h };
      sync(-1);
    }, 50);
  });
  stopPlay();
  slider.oninput = () => { stopPlay(); robotOverride = { hour: +slider.value / 60 }; sync(-1); };
  hud.append(slider, timeLbl);
  container.appendChild(hud);
  sync(items.findIndex((i) => i[1] === robotOverride.state));
}
