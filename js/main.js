import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { ROOM_DIMS, ROOM_BOUNDS, COLLISION_CONFIG, ORTHO_FRUSTUM, GLB_PLACEMENTS, CAMERA_PRESETS } from './config.js';
import { createVinylFloorTexture, createHoneyOakTexture, createNoticePosterTexture, createTVSlideTexture } from './textures.js';
import { setupRoomChairs } from './chairLoader.js';
import { setupRoomTable } from './tableLoader.js';
import { createCollisionSystem } from './collision.js';
import { createGrabManager } from './grabManager.js';
import { createRoomInteractables } from './roomInteractables.js';
import { setupWebXR } from './xrManager.js';

// =========================================================================
// 2. SCENE, RENDERER, CAMERA & CONTROLS SETUP
// =========================================================================

const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#22201d');

// Declared early so async GLB loaders & grab/selection callbacks never hit TDZ
let currentEnvIntensity = 0.45;
let selectedEntry = null;
let selectionUiReady = false;

const initAspect = window.innerWidth / window.innerHeight;
const perspectiveCamera = new THREE.PerspectiveCamera(50, initAspect, 0.1, 60);
// Default "Photo Angle": front-left-center looking toward back-right glass corner
perspectiveCamera.position.set(-0.28, 1.48, 2.38);

// Shared GLTF/GLB loader for room assets (chair.glb, table.glb) and user-imported models
// Configured with both DRACOLoader and MeshoptDecoder to support compressed GLB assets
const gltfLoader = new GLTFLoader();
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/draco/gltf/');
gltfLoader.setDRACOLoader(dracoLoader);
gltfLoader.setMeshoptDecoder(MeshoptDecoder);

// True Orthographic Isometric Camera for Perspective <-> Isometric switching
const orthoCamera = new THREE.OrthographicCamera(
    (-ORTHO_FRUSTUM * initAspect) / 2,
    (ORTHO_FRUSTUM * initAspect) / 2,
    ORTHO_FRUSTUM / 2,
    -ORTHO_FRUSTUM / 2,
    -25,
    60
);
orthoCamera.position.set(-5.2, 4.8, 5.4);
orthoCamera.zoom = 1.0;
orthoCamera.updateProjectionMatrix();

function updateOrthoFrustum(aspect) {
    orthoCamera.left = (-ORTHO_FRUSTUM * aspect) / 2;
    orthoCamera.right = (ORTHO_FRUSTUM * aspect) / 2;
    orthoCamera.top = ORTHO_FRUSTUM / 2;
    orthoCamera.bottom = -ORTHO_FRUSTUM / 2;
    orthoCamera.updateProjectionMatrix();
}

let activeCamera = perspectiveCamera;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

// Physically based Image-Based Lighting (RoomEnvironment via PMREM)
const pmremGenerator = new THREE.PMREMGenerator(renderer);
const roomEnvironment = new RoomEnvironment(renderer);
const envRenderTarget = pmremGenerator.fromScene(roomEnvironment, 0.04);
scene.environment = envRenderTarget.texture;
roomEnvironment.dispose();
pmremGenerator.dispose();

const controls = new OrbitControls(activeCamera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.target.set(0.32, 1.18, -1.15);
controls.minDistance = 0.6;
controls.maxDistance = 12.5;
controls.minZoom = 0.45;
controls.maxZoom = 4.5;
controls.maxPolarAngle = Math.PI * 0.495; // Prevent going below floor
controls.update();

// =========================================================================
// 3. SHARED MATERIALS
// =========================================================================

const matWallCream = new THREE.MeshStandardMaterial({
    color: 0xf0e8d5,
    roughness: 0.85,
    metalness: 0.02
});

const matCeiling = new THREE.MeshStandardMaterial({
    color: 0xf4eee0,
    roughness: 0.9,
    metalness: 0.0
});

const matBaseboard = new THREE.MeshStandardMaterial({
    color: 0x3b2820,
    roughness: 0.55,
    metalness: 0.05
});

const matAluminumDark = new THREE.MeshStandardMaterial({
    color: 0x2c201b, // Dark bronze/espresso aluminum frame
    roughness: 0.38,
    metalness: 0.65
});

const matLowerPanel = new THREE.MeshStandardMaterial({
    color: 0xe6e4dc,
    roughness: 0.72,
    metalness: 0.05
});

const matGlass = new THREE.MeshPhysicalMaterial({
    color: 0xdff0ec,
    transparent: true,
    opacity: 0.24,
    roughness: 0.06,
    metalness: 0.08,
    reflectivity: 0.9,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    side: THREE.DoubleSide
});

const matFrostedGlass = new THREE.MeshPhysicalMaterial({
    color: 0xd9d6cc,
    transparent: true,
    opacity: 0.78,
    roughness: 0.65,
    metalness: 0.02
});

const matFloor = new THREE.MeshStandardMaterial({
    map: createVinylFloorTexture(),
    roughness: 0.34,
    metalness: 0.04
});

const matSilverMetal = new THREE.MeshStandardMaterial({
    color: 0xbec3c9,
    roughness: 0.32,
    metalness: 0.78
});

const matChrome = new THREE.MeshStandardMaterial({
    color: 0xe2e6ea,
    roughness: 0.16,
    metalness: 0.92
});

const matBlackMatte = new THREE.MeshStandardMaterial({
    color: 0x1b1d20,
    roughness: 0.55,
    metalness: 0.25
});

// Groups for cutaway toggle
const cutawayGroup = new THREE.Group();
scene.add(cutawayGroup);

// =========================================================================
// 4. ROOM ARCHITECTURE (4.4m X, 5.2m Z, 3.0m Y)
// =========================================================================

const { width: W, depth: D, height: H } = ROOM_DIMS;
const halfW = W / 2; // 2.2
const halfD = D / 2; // 2.6

// --- Floor ---
const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(W, D), matFloor);
floorMesh.rotation.x = -Math.PI / 2;
floorMesh.receiveShadow = true;
scene.add(floorMesh);

// --- Ceiling & Structural Drop Beam (in cutawayGroup) ---
const ceilingMesh = new THREE.Mesh(new THREE.PlaneGeometry(W, D), matCeiling);
ceilingMesh.rotation.x = Math.PI / 2;
ceilingMesh.position.y = H;
cutawayGroup.add(ceilingMesh);

// Concrete structural drop beam extending forward from back-left column
const dropBeam = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.28, 3.2), matWallCream);
dropBeam.position.set(-0.78, H - 0.14, -1.0);
dropBeam.castShadow = true;
dropBeam.receiveShadow = true;
cutawayGroup.add(dropBeam);

// Flush rectangular fluorescent ceiling light panels
const lightPanelMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff5e0,
    emissiveIntensity: 1.6,
    roughness: 0.2
});
const ceilingPanelPositions = [
    [-0.1, H - 0.015, -1.1],
    [1.1, H - 0.015, -1.1],
    [-0.1, H - 0.015, 0.9],
    [1.1, H - 0.015, 0.9]
];
ceilingPanelPositions.forEach(([x, y, z]) => {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.02, 1.15), lightPanelMat);
    panel.position.set(x, y, z);
    cutawayGroup.add(panel);
});

// --- Front Wall (z = +2.6, in cutawayGroup so orbiting outside is clean) ---
const frontWall = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.12), matWallCream);
frontWall.position.set(0, H / 2, halfD + 0.06);
frontWall.receiveShadow = true;
cutawayGroup.add(frontWall);

// --- Left Wall (x = -2.2, in cutawayGroup) ---
const leftWallGroup = new THREE.Group();
cutawayGroup.add(leftWallGroup);

// Lower solid left plaster wall
const leftLowerWall = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.25, D), matWallCream);
leftLowerWall.position.set(-halfW - 0.07, 1.125, 0);
leftLowerWall.receiveShadow = true;
leftWallGroup.add(leftLowerWall);

// Left wall baseboard
const leftBaseboard = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.11, D), matBaseboard);
leftBaseboard.position.set(-halfW + 0.015, 0.055, 0);
leftWallGroup.add(leftBaseboard);

// High dark-brown aluminum-framed transom windows on left wall (y = 2.25 to 2.9)
const leftTransomFrameTop = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, D), matAluminumDark);
leftTransomFrameTop.position.set(-halfW + 0.02, 2.88, 0);
leftWallGroup.add(leftTransomFrameTop);

const leftTransomFrameBot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, D), matAluminumDark);
leftTransomFrameBot.position.set(-halfW + 0.02, 2.25, 0);
leftWallGroup.add(leftTransomFrameBot);

for (let z = -2.2; z <= 2.2; z += 1.1) {
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.63, 0.06), matAluminumDark);
    mullion.position.set(-halfW + 0.02, 2.565, z);
    leftWallGroup.add(mullion);
}
const leftTransomGlass = new THREE.Mesh(new THREE.PlaneGeometry(D, 0.6), matFrostedGlass);
leftTransomGlass.rotation.y = Math.PI / 2;
leftTransomGlass.position.set(-halfW + 0.01, 2.565, 0);
leftWallGroup.add(leftTransomGlass);

// --- Back-Left Corner Niche & Wall-Mounted Network/Electrical Cabinet ---
const backLeftWall = new THREE.Mesh(new THREE.BoxGeometry(1.05, 2.15, 0.14), matWallCream);
backLeftWall.position.set(-1.675, 1.075, -halfD - 0.07);
backLeftWall.receiveShadow = true;
scene.add(backLeftWall);

const backLeftBaseboard = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.11, 0.03), matBaseboard);
backLeftBaseboard.position.set(-1.675, 0.055, -halfD + 0.015);
scene.add(backLeftBaseboard);

// Frosted upper panel in back-left niche
const nicheFrosted = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.78, 0.04), matFrostedGlass);
nicheFrosted.position.set(-1.675, 2.54, -halfD);
scene.add(nicheFrosted);

const nicheFrameTop = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.06, 0.08), matAluminumDark);
nicheFrameTop.position.set(-1.675, 2.94, -halfD);
scene.add(nicheFrameTop);
const nicheFrameMid = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.06, 0.08), matAluminumDark);
nicheFrameMid.position.set(-1.675, 2.15, -halfD);
scene.add(nicheFrameMid);

// Small light-grey metal network/electrical cabinet mounted low on back-left wall
const cabinetGroup = new THREE.Group();
cabinetGroup.position.set(-1.62, 0.42, -halfD + 0.15);
scene.add(cabinetGroup);

const cabMat = new THREE.MeshStandardMaterial({ color: 0xd5d8dc, roughness: 0.45, metalness: 0.35 });
const cabBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.28), cabMat);
cabBox.castShadow = true;
cabinetGroup.add(cabBox);

// Dark recessed interior with colorful equipment/wires
const cabInner = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.28, 0.04), new THREE.MeshStandardMaterial({ color: 0x2a2f36 }));
cabInner.position.set(0, 0, 0.125);
cabinetGroup.add(cabInner);

// Green router/switch box & colorful wire indicators inside
const greenBox = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 0.05), new THREE.MeshStandardMaterial({ color: 0x4ade80, roughness: 0.4 }));
greenBox.position.set(-0.08, 0.03, 0.14);
cabinetGroup.add(greenBox);

const wireColors = [0x3b82f6, 0xef4444, 0xfacc15, 0x22c55e];
wireColors.forEach((col, i) => {
    const wire = new THREE.Mesh(
        new THREE.CylinderGeometry(0.008, 0.008, 0.2, 6),
        new THREE.MeshStandardMaterial({ color: col })
    );
    wire.position.set(0.04 + i * 0.035, -0.02, 0.145);
    wire.rotation.z = (i - 1.5) * 0.18;
    cabinetGroup.add(wire);
});

// --- Prominent Back-Left Structural Concrete Column (x = -1.15 to -0.45) ---
const columnW = 0.70, columnD = 0.36;
const columnMesh = new THREE.Mesh(new THREE.BoxGeometry(columnW, H, columnD), matWallCream);
columnMesh.position.set(-0.80, H / 2, -halfD + columnD / 2);
columnMesh.castShadow = true;
columnMesh.receiveShadow = true;
scene.add(columnMesh);

// Column baseboard
const colBase = new THREE.Mesh(new THREE.BoxGeometry(columnW + 0.02, 0.11, columnD + 0.02), matBaseboard);
colBase.position.set(-0.80, 0.055, -halfD + columnD / 2);
scene.add(colBase);

// Small white dual power outlet on the structural pillar near the bottom
const outletPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.08, 0.015),
    new THREE.MeshStandardMaterial({ color: 0xf1f1ee, roughness: 0.4 })
);
outletPlate.position.set(-0.78, 0.34, -halfD + columnD + 0.008);
scene.add(outletPlate);
[-0.028, 0.028].forEach(dx => {
    const socket = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.035, 0.018), new THREE.MeshStandardMaterial({ color: 0x52525b }));
    socket.position.set(-0.78 + dx, 0.34, -halfD + columnD + 0.01);
    scene.add(socket);
});

// --- Back Glass Partition Wall (x = -0.45 to +2.2, z = -2.6) ---
const backPartXStart = -0.45;
const backPartW = halfW - backPartXStart; // 2.65m
const backPartCenterX = backPartXStart + backPartW / 2; // 0.875

// Ceiling soffit above back glass
const backSoffit = new THREE.Mesh(new THREE.BoxGeometry(backPartW, 0.22, 0.16), matWallCream);
backSoffit.position.set(backPartCenterX, H - 0.11, -halfD);
scene.add(backSoffit);

// Lower solid off-white panel (0 to 0.9m)
const backLowerPanel = new THREE.Mesh(new THREE.BoxGeometry(backPartW, 0.90, 0.05), matLowerPanel);
backLowerPanel.position.set(backPartCenterX, 0.45, -halfD);
backLowerPanel.receiveShadow = true;
scene.add(backLowerPanel);

// Dark-brown horizontal aluminum rails (bottom, 0.9m, 2.3m, 2.78m)
[0.03, 0.90, 2.30, 2.76].forEach(y => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(backPartW, 0.065, 0.08), matAluminumDark);
    rail.position.set(backPartCenterX, y, -halfD);
    scene.add(rail);
});

// Vertical mullions on back glass partition
[-0.45, 0.42, 1.32, 2.17].forEach(x => {
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.065, 2.78, 0.08), matAluminumDark);
    mullion.position.set(x, 1.39, -halfD);
    scene.add(mullion);
});

// Clear reflective glass panes (middle 0.9..2.3 and upper transom 2.3..2.76)
const backGlassMid = new THREE.Mesh(new THREE.PlaneGeometry(backPartW - 0.08, 1.36), matGlass);
backGlassMid.position.set(backPartCenterX, 1.60, -halfD);
scene.add(backGlassMid);

const backGlassTop = new THREE.Mesh(new THREE.PlaneGeometry(backPartW - 0.08, 0.42), matGlass);
backGlassTop.position.set(backPartCenterX, 2.53, -halfD);
scene.add(backGlassTop);

// Small light-yellowish printed notice poster on back-right lower panel
const posterMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.26, 0.20),
    new THREE.MeshStandardMaterial({ map: createNoticePosterTexture(), roughness: 0.75 })
);
posterMesh.position.set(1.75, 0.68, -halfD + 0.03);
scene.add(posterMesh);

// White wall light switch box near right edge of back lower panel
const switchBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.075, 0.03),
    new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.35 })
);
switchBox.position.set(2.02, 0.78, -halfD + 0.035);
scene.add(switchBox);

// --- Right Wall (x = +2.2): Glass Partition + Sliding Door + Exhaust Fans ---
const rightWallGroup = new THREE.Group();
scene.add(rightWallGroup);

// Horizontal rails along full right wall
const rightTopRail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, D), matAluminumDark);
rightTopRail.position.set(halfW, 2.94, 0);
rightWallGroup.add(rightTopRail);

const rightMidTopRail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, D), matAluminumDark);
rightMidTopRail.position.set(halfW, 2.30, 0);
rightWallGroup.add(rightMidTopRail);

// Sliding door opening is from z = -2.55 to z = -1.45 (width = 1.1m, height = 2.3m)
// Forward fixed partition is from z = -1.45 to z = +2.6 (length = 4.05m)
const fwdLen = 4.05;
const fwdCenterZ = -1.45 + fwdLen / 2; // 0.575

// Lower solid panel on forward right wall
const rightLowerPanel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.90, fwdLen), matLowerPanel);
rightLowerPanel.position.set(halfW, 0.45, fwdCenterZ);
rightLowerPanel.receiveShadow = true;
rightWallGroup.add(rightLowerPanel);

// Horizontal rails for forward right wall (bottom & 0.9m)
[0.03, 0.90].forEach(y => {
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.065, fwdLen), matAluminumDark);
    r.position.set(halfW, y, fwdCenterZ);
    rightWallGroup.add(r);
});

// Vertical mullions on right wall
[-1.45, -0.20, 1.05, 2.55].forEach(z => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.95, 0.065), matAluminumDark);
    m.position.set(halfW, 1.475, z);
    rightWallGroup.add(m);
});

// Clear glass on forward right wall (middle) & full upper transom
const rightGlassMid = new THREE.Mesh(new THREE.PlaneGeometry(fwdLen - 0.06, 1.36), matGlass);
rightGlassMid.rotation.y = -Math.PI / 2;
rightGlassMid.position.set(halfW, 1.60, fwdCenterZ);
rightWallGroup.add(rightGlassMid);

const rightGlassTop = new THREE.Mesh(new THREE.PlaneGeometry(D - 0.08, 0.60), matGlass);
rightGlassTop.rotation.y = -Math.PI / 2;
rightGlassTop.position.set(halfW, 2.62, 0);
rightWallGroup.add(rightGlassTop);

// Subtle colorful translucent geometric triangle decals on outer right glass
const decalColors = [0xef4444, 0x22c55e, 0x3b82f6, 0xf59e0b, 0xa855f7];
for (let i = 0; i < 6; i++) {
    const triGeo = new THREE.CircleGeometry(0.18, 3);
    const triMat = new THREE.MeshBasicMaterial({
        color: decalColors[i % decalColors.length],
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide
    });
    const tri = new THREE.Mesh(triGeo, triMat);
    tri.rotation.y = -Math.PI / 2;
    tri.rotation.z = (i * Math.PI) / 3;
    tri.position.set(halfW + 0.03, 1.25 + (i % 2) * 0.28, -0.95 + i * 0.42);
    rightWallGroup.add(tri);
}

// --- Interactive Sliding Glass Door (near back-right corner, z = -2.0) ---
const slidingDoorGroup = new THREE.Group();
const doorClosedZ = -2.0;
const doorOpenZ = -1.02; // Slides forward along the right partition
slidingDoorGroup.position.set(halfW - 0.045, 0, doorClosedZ);
scene.add(slidingDoorGroup);

const doorW = 1.08, doorH = 2.26;
// Door perimeter dark-brown aluminum frame
const dfTop = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, doorW), matAluminumDark);
dfTop.position.set(0, doorH - 0.035, 0);
const dfBot = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.09, doorW), matAluminumDark);
dfBot.position.set(0, 0.045, 0);
const dfLeft = new THREE.Mesh(new THREE.BoxGeometry(0.05, doorH, 0.07), matAluminumDark);
dfLeft.position.set(0, doorH / 2, -doorW / 2 + 0.035);
const dfRight = new THREE.Mesh(new THREE.BoxGeometry(0.05, doorH, 0.07), matAluminumDark);
dfRight.position.set(0, doorH / 2, doorW / 2 - 0.035);
slidingDoorGroup.add(dfTop, dfBot, dfLeft, dfRight);

// Door glass pane (tagged for raycasting click interaction)
const doorGlass = new THREE.Mesh(new THREE.PlaneGeometry(doorW - 0.12, doorH - 0.14), matGlass);
doorGlass.rotation.y = -Math.PI / 2;
doorGlass.position.set(0, doorH / 2, 0);
doorGlass.userData.isSlidingDoor = true;
slidingDoorGroup.add(doorGlass);

// Stainless-steel vertical C-shaped pull handles on both sides
function createDoorHandle(xOffset) {
    const hGroup = new THREE.Group();
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.34, 12), matChrome);
    bar.position.set(xOffset, 1.05, -doorW / 2 + 0.11);
    const topArm = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, Math.abs(xOffset), 10), matChrome);
    topArm.rotation.z = Math.PI / 2;
    topArm.position.set(xOffset / 2, 1.21, -doorW / 2 + 0.11);
    const botArm = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, Math.abs(xOffset), 10), matChrome);
    botArm.rotation.z = Math.PI / 2;
    botArm.position.set(xOffset / 2, 0.89, -doorW / 2 + 0.11);
    hGroup.add(bar, topArm, botArm);
    return hGroup;
}
slidingDoorGroup.add(createDoorHandle(-0.065), createDoorHandle(0.065));

// --- Two Circular White Wall-Mounted Exhaust Fans in Upper-Right Transom ---
const fanBladesList = [];
const fanGroups = [];
function createExhaustFan(zPos, idx) {
    const fanGroup = new THREE.Group();
    fanGroup.name = `Exhaust_Fan_${idx}`;
    fanGroup.position.set(halfW - 0.02, 2.63, zPos);

    const fanWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.4 });
    // Outer circular housing ring
    const housing = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.028, 12, 28), fanWhiteMat);
    housing.rotation.y = Math.PI / 2;
    fanGroup.add(housing);

    // Inner dark vent backing
    const ventBack = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.02, 24), new THREE.MeshStandardMaterial({ color: 0x3f3f46 }));
    ventBack.rotation.z = Math.PI / 2;
    ventBack.position.x = 0.02;
    fanGroup.add(ventBack);

    // Rotating blades hub
    const bladeHub = new THREE.Group();
    bladeHub.position.x = -0.005;
    const centerCap = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.025, 16), fanWhiteMat);
    centerCap.rotation.z = Math.PI / 2;
    bladeHub.add(centerCap);

    for (let i = 0; i < 5; i++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.105, 0.038), fanWhiteMat);
        const angle = (i / 5) * Math.PI * 2;
        blade.position.set(0, Math.cos(angle) * 0.068, Math.sin(angle) * 0.068);
        blade.rotation.x = angle;
        blade.rotation.y = 0.25;
        bladeHub.add(blade);
    }
    fanGroup.add(bladeHub);
    fanBladesList.push(bladeHub);

    // Thin white pull-cord hanging down
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.55, 6), fanWhiteMat);
    cord.position.set(-0.02, -0.40, 0.03);
    fanGroup.add(cord);

    const cordKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.028, 8), fanWhiteMat);
    cordKnob.position.set(-0.02, -0.68, 0.03);
    fanGroup.add(cordKnob);

    rightWallGroup.add(fanGroup);
    fanGroups.push(fanGroup);
}
createExhaustFan(-2.05, 1);
createExhaustFan(-0.95, 2);

// =========================================================================
// 5. FURNITURE & PROPS
// =========================================================================

// --- A. LARGE MOBILE WHITEBOARD (Left side, facing inward toward table) ---
const wbGroup = new THREE.Group();
wbGroup.position.set(-1.58, 0, -0.05);
wbGroup.rotation.y = Math.PI / 2 + 0.04; // Aligned along left side, slightly angled like photo
scene.add(wbGroup);

const wbW = 2.42, wbH = 1.22;
// Dedicated THREE.Group pivot at horizontal hinge axis (y = 1.26) so board flips/tilts on X axis
const wbBoardPivot = new THREE.Group();
wbBoardPivot.name = 'Whiteboard_Hinge_Pivot';
wbBoardPivot.position.set(0, 1.26, 0);
wbGroup.add(wbBoardPivot);

// Glossy white magnetic board surface
const wbSurfaceMat = new THREE.MeshPhysicalMaterial({
    color: 0xfafafa,
    roughness: 0.14,
    metalness: 0.02,
    clearcoat: 0.85,
    clearcoatRoughness: 0.1
});
const wbBoard = new THREE.Mesh(new THREE.BoxGeometry(wbW, wbH, 0.03), wbSurfaceMat);
wbBoard.position.set(0, 0, 0);
wbBoard.castShadow = true;
wbBoard.receiveShadow = true;
wbBoardPivot.add(wbBoard);

// Brushed silver-aluminum perimeter frame
const wbTopF = new THREE.Mesh(new THREE.BoxGeometry(wbW + 0.04, 0.032, 0.042), matSilverMetal);
wbTopF.position.set(0, wbH / 2, 0);
const wbBotF = new THREE.Mesh(new THREE.BoxGeometry(wbW + 0.04, 0.035, 0.045), matSilverMetal);
wbBotF.position.set(0, -wbH / 2, 0);
const wbLeftF = new THREE.Mesh(new THREE.BoxGeometry(0.032, wbH, 0.042), matSilverMetal);
wbLeftF.position.set(-wbW / 2 - 0.005, 0, 0);
const wbRightF = new THREE.Mesh(new THREE.BoxGeometry(0.032, wbH, 0.042), matSilverMetal);
wbRightF.position.set(wbW / 2 + 0.005, 0, 0);
wbBoardPivot.add(wbTopF, wbBotF, wbLeftF, wbRightF);

// Separate rolling stand group so Whiteboard Panel & Rolling Stand are distinct selectable parts
const wbStandGroup = new THREE.Group();
wbStandGroup.name = 'Whiteboard_Rolling_Stand';
wbGroup.add(wbStandGroup);

// Full-width silver aluminum marker tray along bottom edge
const markerTray = new THREE.Mesh(new THREE.BoxGeometry(wbW, 0.018, 0.075), matSilverMetal);
markerTray.position.set(0, 0.64, 0.045);
wbStandGroup.add(markerTray);

// Props on marker tray: green-topped eraser, black marker, red marker
const eraserBase = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.022, 0.045), new THREE.MeshStandardMaterial({ color: 0x3f3f46 }));
eraserBase.position.set(-0.35, 0.66, 0.055);
const eraserTop = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.018, 0.045), new THREE.MeshStandardMaterial({ color: 0x22c55e }));
eraserTop.position.set(-0.35, 0.68, 0.055);
wbStandGroup.add(eraserBase, eraserTop);

const blackMarker = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.13, 10), new THREE.MeshStandardMaterial({ color: 0x18181b }));
blackMarker.rotation.z = Math.PI / 2;
blackMarker.position.set(-0.12, 0.658, 0.055);
const redMarker = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.13, 10), new THREE.MeshStandardMaterial({ color: 0xdc2626 }));
redMarker.rotation.z = Math.PI / 2;
redMarker.position.set(0.08, 0.658, 0.055);
wbStandGroup.add(blackMarker, redMarker);

// Tubular rolling stand (vertical side legs, horizontal bottom bar, T-feet, black caster wheels)
[-wbW / 2 - 0.03, wbW / 2 + 0.03].forEach(x => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.042, 1.28, 0.042), matSilverMetal);
    leg.position.set(x, 0.68, 0);
    leg.castShadow = true;
    wbStandGroup.add(leg);

    const tFoot = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.042, 0.56), matSilverMetal);
    tFoot.position.set(x, 0.075, 0);
    wbStandGroup.add(tFoot);

    [-0.24, 0.24].forEach(z => {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.022, 14), matBlackMatte);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(x, 0.028, z);
        wbStandGroup.add(wheel);
    });
});
const bottomCrossbar = new THREE.Mesh(new THREE.BoxGeometry(wbW + 0.06, 0.035, 0.035), matSilverMetal);
bottomCrossbar.position.set(0, 0.12, 0);
wbStandGroup.add(bottomCrossbar);

// --- B. LARGE INTERACTIVE SMART TV ON MOBILE CART (Back center-right) ---
const tvGroup = new THREE.Group();
tvGroup.position.set(0.42, 0, -1.96);
scene.add(tvGroup);

const tvW = 1.66, tvH = 0.98;
// Dedicated THREE.Group pivot at VESA mount center so display swivels (Y) & tilts (X) cleanly
const tvHeadPivot = new THREE.Group();
tvHeadPivot.name = 'TV_VESA_Mount_Pivot';
tvHeadPivot.position.set(0, 1.62, -0.02);
tvGroup.add(tvHeadPivot);

// Matte black TV body/bezel
const tvBody = new THREE.Mesh(new THREE.BoxGeometry(tvW, tvH, 0.075), matBlackMatte);
tvBody.position.set(0, 0, 0.02);
tvBody.castShadow = true;
tvHeadPivot.add(tvBody);

// Glossy screen (toggleable between OFF dark reflective & ON illuminated slide)
const tvScreenOffMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b0d10,
    roughness: 0.08,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04
});
const tvSlideTex = createTVSlideTexture();
const tvScreenOnMat = new THREE.MeshStandardMaterial({
    map: tvSlideTex,
    emissiveMap: tvSlideTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.85,
    roughness: 0.15
});
const tvScreen = new THREE.Mesh(new THREE.PlaneGeometry(tvW - 0.09, tvH - 0.10), tvScreenOffMat);
tvScreen.position.set(0, 0.01, 0.06);
tvHeadPivot.add(tvScreen);

// Subtle screen bounce light cast forward when Smart TV is ON (especially visible in dark room)
const tvGlowLight = new THREE.PointLight(0xdbeafe, 0, 5.2, 1.7);
tvGlowLight.position.set(0, 0.02, 0.30);
tvHeadPivot.add(tvGlowLight);

// Tiny white indicator LEDs/button markings along bottom bezel
for (let i = -3; i <= 3; i++) {
    const dot = new THREE.Mesh(
        new THREE.BoxGeometry(0.014, 0.007, 0.005),
        new THREE.MeshBasicMaterial({ color: i === 3 ? 0x22c55e : 0xd4d4d8 })
    );
    dot.position.set(i * 0.035 - 0.15, -0.465, 0.06);
    tvHeadPivot.add(dot);
}

// Separate rolling TV stand group so TV Display, TV Stand, Remote, and Eraser have tight independent hitboxes
const tvStandGroup = new THREE.Group();
tvStandGroup.name = 'TV_Rolling_Stand';
tvGroup.add(tvStandGroup);

// Dual-pillar rolling TV stand
[-0.36, 0.36].forEach(x => {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.48, 16), matBlackMatte);
    pillar.position.set(x, 0.78, -0.05);
    pillar.castShadow = true;
    tvStandGroup.add(pillar);

    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.045, 0.68), matBlackMatte);
    foot.position.set(x, 0.08, 0.02);
    tvStandGroup.add(foot);

    [-0.28, 0.28].forEach(z => {
        const caster = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.025, 12), matBlackMatte);
        caster.rotation.z = Math.PI / 2;
        caster.position.set(x, 0.03, 0.02 + z);
        tvStandGroup.add(caster);
    });
});

// Horizontal black media shelf (~0.56m high)
const mediaShelf = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.028, 0.34), matBlackMatte);
mediaShelf.position.set(0, 0.56, 0.10);
mediaShelf.castShadow = true;
mediaShelf.receiveShadow = true;
tvStandGroup.add(mediaShelf);

// Small blue/white eraser block & marker/remote on media shelf (individually selectable)
const tvEraser = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.035, 0.05), new THREE.MeshStandardMaterial({ color: 0x3b82f6 }));
tvEraser.name = 'Blue_Eraser';
tvEraser.position.set(-0.22, 0.59, 0.12);
const tvRemote = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.015, 0.038), new THREE.MeshStandardMaterial({ color: 0x27272a }));
tvRemote.name = 'TV_Remote';
tvRemote.position.set(-0.04, 0.582, 0.14);
tvRemote.rotation.y = 0.25;
tvGroup.add(tvEraser, tvRemote);

// Two subtle curved black power/signal cables draped from back of TV (kept outside stand/screen hitboxes)
const cableMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.7 });
const cableCurve1 = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.72, 1.55, -0.04),
    new THREE.Vector3(-0.88, 1.15, -0.08),
    new THREE.Vector3(-0.84, 0.55, -0.15),
    new THREE.Vector3(-0.92, 0.05, -0.25)
]);
const cable1 = new THREE.Mesh(new THREE.TubeGeometry(cableCurve1, 20, 0.006, 6, false), cableMat);
tvGroup.add(cable1);

const cableCurve2 = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.32, 1.25, -0.06),
    new THREE.Vector3(0.24, 0.85, -0.10),
    new THREE.Vector3(0.18, 0.56, 0.02)
]);
const cable2 = new THREE.Mesh(new THREE.TubeGeometry(cableCurve2, 16, 0.005, 6, false), cableMat);
tvGroup.add(cable2);

// --- C. CALIBRATED GLB CONFERENCE TABLE (Single large table from ./assets/models/table.glb) ---
const oakTex = createHoneyOakTexture();
const matOak = new THREE.MeshPhysicalMaterial({
    map: oakTex,
    roughness: 0.32,
    metalness: 0.02,
    clearcoat: 0.38,
    clearcoatRoughness: 0.22
});

// Shared 2D XZ collision system (Circle vs AABB + Room Bounds) for Desktop & WebXR VR
const collisionSystem = createCollisionSystem({ scene });

let grabManager = null;

const tableGroup = setupRoomTable({
    scene,
    gltfLoader,
    matOak,
    getEnvMapIntensity: () => currentEnvIntensity,
    onLoaded: () => {
        // Re-register table collider once table.glb finishes loading and calibration
        collisionSystem.registerObstacle('conference_table', tableGroup, {
            padding: -0.02,
            label: 'Conference Table (GLB)'
        });
        // Snap grabbable props resting on the table to the exact loaded table.glb top Y
        if (grabManager) grabManager.syncTableSurface();
        // Sync IBL intensity and selection OBB/inspector once table.glb finishes loading
        applyEnvMapIntensity(currentEnvIntensity);
        if (typeof refreshSelectionCard === 'function') refreshSelectionCard();
    }
});

// Register static room & furniture obstacles (excluding floor, ceiling, lights, wall fans, cables)
collisionSystem.registerObstacle('column', columnMesh, { label: 'Structural Column' });
collisionSystem.registerObstacle('cabinet', cabinetGroup, { label: 'Network Cabinet' });
collisionSystem.registerObstacle('whiteboard', wbGroup, {
    paddingX: -0.08,
    paddingZ: -0.03,
    label: 'Mobile Whiteboard'
});
collisionSystem.registerObstacle('tv_cart', [tvStandGroup, tvHeadPivot], {
    padding: -0.04,
    label: 'Smart TV Cart'
});
// Register placeholder table bounds until table.glb replaces it in onLoaded
collisionSystem.registerObstacle('conference_table', tableGroup, {
    padding: -0.02,
    label: 'Conference Table (Placeholder)'
});

// --- D. CALIBRATED GLB STUDY CHAIRS (4 instanced chairs from ./assets/models/chair.glb) ---
let registerChairColliders = () => {};
const {
    chairPivots,
    chairInstancedGroup,
    syncInstances: syncChairInstances
} = setupRoomChairs({
    scene,
    gltfLoader,
    matChrome,
    getEnvMapIntensity: () => currentEnvIntensity,
    onLoaded: () => {
        // Register final calibrated per-instance chair colliders from InstancedMesh transforms
        registerChairColliders();
        // Sync IBL intensity and selection OBB/inspector once chair.glb finishes loading
        applyEnvMapIntensity(currentEnvIntensity);
        if (typeof refreshSelectionCard === 'function') refreshSelectionCard();
    }
});

registerChairColliders = () => {
    // Once chair.glb is instanced, compute each instance's exact world AABB directly from
    // InstancedMesh geometry.boundingBox * (mesh.matrixWorld * instanceMatrix)
    if (chairInstancedGroup.children.length > 0) {
        collisionSystem.registerInstancedObstacles('chair', chairInstancedGroup, {
            padding: -0.08,
            labelPrefix: 'Study Chair'
        });
        return;
    }
    // Before GLB finishes loading, register individual procedural placeholder bounds
    chairPivots.forEach((pivot, i) => {
        collisionSystem.registerObstacle(`chair_${i + 1}`, pivot, {
            padding: -0.08,
            label: `Study Chair #${i + 1} (Placeholder)`
        });
    });
};
// Register placeholder chair bounds until chair.glb replaces them in onLoaded
registerChairColliders();

// --- E. GRABBABLE VR / DESKTOP PROPS (Not registered in collision.js so they never block movement) ---
grabManager = createGrabManager({
    scene,
    gltfLoader,
    tableGroup,
    getEnvMapIntensity: () => currentEnvIntensity,
    onPropLoaded: () => {
        applyEnvMapIntensity(currentEnvIntensity);
        if (typeof refreshSelectionCard === 'function') refreshSelectionCard();
    },
    onStateChange: () => {
        if (typeof refreshSelectionCard === 'function') refreshSelectionCard();
    }
});
tvHeadPivot.userData.baseRotation = tvHeadPivot.rotation.clone();
wbBoardPivot.userData.baseRotation = wbBoardPivot.rotation.clone();

// =========================================================================
// 7. LIGHTING & SHADOW SYSTEM (RoomEnvironment IBL + Soft Shadows)
// =========================================================================

const hemiLight = new THREE.HemisphereLight(0xfff4e0, 0xc7b99e, 0.38);
scene.add(hemiLight);

// Key architectural directional light for crisp, soft floor & furniture shadows
const keyDirLight = new THREE.DirectionalLight(0xfff1dc, 1.15);
keyDirLight.position.set(2.4, 4.4, 1.8);
keyDirLight.target.position.set(0.0, 0.5, -0.3);
keyDirLight.castShadow = true;
keyDirLight.shadow.mapSize.set(2048, 2048);
keyDirLight.shadow.camera.near = 0.5;
keyDirLight.shadow.camera.far = 12.0;
keyDirLight.shadow.camera.left = -3.4;
keyDirLight.shadow.camera.right = 3.4;
keyDirLight.shadow.camera.top = 3.6;
keyDirLight.shadow.camera.bottom = -3.6;
keyDirLight.shadow.bias = -0.0004;
keyDirLight.shadow.normalBias = 0.02;
keyDirLight.shadow.radius = 2.5;
scene.add(keyDirLight);
scene.add(keyDirLight.target);

const mainLight1 = new THREE.PointLight(0xffeacc, 10.5, 12, 1.5);
mainLight1.position.set(0.3, 2.78, -0.6);
mainLight1.castShadow = true;
mainLight1.shadow.mapSize.set(1024, 1024);
mainLight1.shadow.bias = -0.0005;
mainLight1.shadow.normalBias = 0.025;
mainLight1.shadow.radius = 2.5;
scene.add(mainLight1);

const mainLight2 = new THREE.PointLight(0xffeed6, 9.5, 12, 1.5);
mainLight2.position.set(0.4, 2.78, 1.1);
mainLight2.castShadow = true;
mainLight2.shadow.mapSize.set(1024, 1024);
mainLight2.shadow.bias = -0.0005;
mainLight2.shadow.normalBias = 0.025;
mainLight2.shadow.radius = 2.5;
scene.add(mainLight2);

// Soft fill light from outside the glass partitions
const corridorLight = new THREE.PointLight(0xf6f8ff, 6.5, 14, 1.4);
corridorLight.position.set(1.6, 2.7, -4.0);
scene.add(corridorLight);

let roomInteractables = null;

// Unified interactive room state (Single Source of Truth for VR, Desktop clicks, and HUD)
const state = {
    lightsOn: true,
    lightingMode: 'warm', // 'warm' | 'daylight' | 'evening'
    tvOn: false,
    doorOpen: false,
    fansRunning: true,
    fanRpm: 900,
    currentFanRadPerSec: 0,
    cutaway: false,
    projection: 'perspective', // 'perspective' | 'isometric'
    showSpatialTags: true
};

// Sync TV screen brightness & soft bounce glow (stands out clearly when Room Lights are OFF)
function syncTvGlow() {
    if (state.tvOn) {
        tvScreenOnMat.emissiveIntensity = state.lightsOn ? 0.85 : 1.25;
        tvGlowLight.intensity = state.lightsOn ? 0.45 : 2.8;
    } else {
        tvGlowLight.intensity = 0;
    }
}

// Sync RoomEnvironment reflection & diffuse IBL intensity across all PBR materials
function applyEnvMapIntensity(intensity) {
    currentEnvIntensity = intensity;
    scene.traverse(obj => {
        if (!obj.isMesh || !obj.material) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach(mat => {
            if ('envMapIntensity' in mat) {
                mat.envMapIntensity = intensity;
            }
        });
    });
    tvScreenOffMat.envMapIntensity = intensity;
    tvScreenOnMat.envMapIntensity = intensity * 0.4;
}

function applyRoomLighting() {
    const mode = state.lightingMode;

    if (!state.lightsOn) {
        // Realistic dark-room state: ceiling fixtures & main lights OFF, ~10-12% dim ambient so room stays navigable
        hemiLight.color.setHex(0x64748b);
        hemiLight.groundColor.setHex(0x1b1e26);
        hemiLight.intensity = 0.09;
        keyDirLight.color.setHex(0x94a3b8);
        keyDirLight.intensity = 0.06;
        mainLight1.intensity = 0;
        mainLight2.intensity = 0;
        corridorLight.intensity = 0.85;
        lightPanelMat.color.setHex(0xb8b5ae);
        lightPanelMat.emissive.setHex(0x000000);
        lightPanelMat.emissiveIntensity = 0;
        renderer.toneMappingExposure = 0.88;
        applyEnvMapIntensity(0.06);
        syncTvGlow();
        if (roomInteractables) roomInteractables.syncLightSwitchVisual(false);
        return;
    }

    lightPanelMat.color.setHex(0xffffff);
    if (mode === 'warm') {
        hemiLight.color.setHex(0xfff4e0);
        hemiLight.groundColor.setHex(0xc7b99e);
        hemiLight.intensity = 0.38;
        keyDirLight.color.setHex(0xfff1dc);
        keyDirLight.intensity = 1.15;
        mainLight1.color.setHex(0xffeacc);
        mainLight1.intensity = 10.5;
        mainLight2.color.setHex(0xffeed6);
        mainLight2.intensity = 9.5;
        corridorLight.intensity = 6.5;
        lightPanelMat.emissive.setHex(0xfff5e0);
        lightPanelMat.emissiveIntensity = 1.6;
        renderer.toneMappingExposure = 1.02;
        applyEnvMapIntensity(0.45);
    } else if (mode === 'daylight') {
        hemiLight.color.setHex(0xf4f9ff);
        hemiLight.groundColor.setHex(0xd6d3cd);
        hemiLight.intensity = 0.58;
        keyDirLight.color.setHex(0xffffff);
        keyDirLight.intensity = 1.5;
        mainLight1.color.setHex(0xffffff);
        mainLight1.intensity = 12.5;
        mainLight2.color.setHex(0xf8fbff);
        mainLight2.intensity = 11.0;
        corridorLight.intensity = 9.5;
        lightPanelMat.emissive.setHex(0xf0f7ff);
        lightPanelMat.emissiveIntensity = 2.0;
        renderer.toneMappingExposure = 1.08;
        applyEnvMapIntensity(0.68);
    } else if (mode === 'evening') {
        hemiLight.color.setHex(0x7c8db0);
        hemiLight.groundColor.setHex(0x3b352c);
        hemiLight.intensity = 0.18;
        keyDirLight.color.setHex(0xffd2a0);
        keyDirLight.intensity = 0.42;
        mainLight1.color.setHex(0xffc98b);
        mainLight1.intensity = 6.8;
        mainLight2.color.setHex(0xffd29e);
        mainLight2.intensity = 5.2;
        corridorLight.intensity = 3.0;
        lightPanelMat.emissive.setHex(0xffd6a5);
        lightPanelMat.emissiveIntensity = 0.85;
        renderer.toneMappingExposure = 0.92;
        applyEnvMapIntensity(0.20);
    }

    syncTvGlow();
    if (roomInteractables) roomInteractables.syncLightSwitchVisual(true);
}

function applyLightingMode(mode) {
    state.lightingMode = mode;
    applyRoomLighting();
}

// --- Unified Room Control Actions (Single Source of Truth: VR + Desktop 3D + HUD Panel) ---
function setRoomLights(enabled) {
    state.lightsOn = Boolean(enabled);
    const el = document.getElementById('toggle-lights');
    if (el) el.checked = state.lightsOn;
    applyRoomLighting();
    if (typeof updateSpatialTagStatuses === 'function') updateSpatialTagStatuses();
}

function toggleRoomLights() {
    setRoomLights(!state.lightsOn);
}

function setTVPower(enabled) {
    state.tvOn = Boolean(enabled);
    const el = document.getElementById('toggle-tv');
    if (el) el.checked = state.tvOn;
    tvScreen.material = state.tvOn ? tvScreenOnMat : tvScreenOffMat;
    syncTvGlow();
    if (typeof updateSpatialTagStatuses === 'function') updateSpatialTagStatuses();
}

function toggleTVPower() {
    setTVPower(!state.tvOn);
}

function setDoorOpen(open) {
    state.doorOpen = Boolean(open);
    const el = document.getElementById('toggle-door');
    if (el) el.checked = state.doorOpen;
    // Note: collisionSystem.roomBounds intentionally remains unchanged so players cannot walk into the void
    if (typeof updateSpatialTagStatuses === 'function') updateSpatialTagStatuses();
}

function toggleDoorOpen() {
    setDoorOpen(!state.doorOpen);
}

// Create 3D Wall Light Switch on the back-left concrete pillar (above existing power outlet, y = 1.22m)
roomInteractables = createRoomInteractables({
    scene,
    switchPosition: new THREE.Vector3(-0.78, 1.22, -halfD + columnD + 0.002),
    switchRotationY: 0,
    grabManager
});
roomInteractables.registerInteractable({
    id: 'light_switch',
    label: 'Wall Light Switch',
    object: roomInteractables.switchGroup,
    onActivate: toggleRoomLights
});
roomInteractables.registerInteractable({
    id: 'tv_display',
    label: 'Smart TV',
    object: tvHeadPivot,
    onActivate: toggleTVPower
});
roomInteractables.registerInteractable({
    id: 'tv_remote',
    label: 'TV Remote',
    object: tvRemote,
    onActivate: toggleTVPower
});
roomInteractables.registerInteractable({
    id: 'door',
    label: 'Glass Door',
    object: slidingDoorGroup,
    onActivate: toggleDoorOpen
});

applyRoomLighting();

// =========================================================================
// 8. INTERACTIVE STATE, CAMERA PROJECTION, FOCUS LERP & RAYCASTING
// =========================================================================

// Map 0..2400 RPM to smooth, aliasing-free visual rad/s (stays below 5-blade 60fps Nyquist limit)
function rpmToVisualRadPerSec(rpm) {
    return (Math.max(0, Math.min(2400, rpm)) / 2400) * 24.0;
}

const cameraPresets = CAMERA_PRESETS;

let isTransitioning = false;
let enforceOrbitCollision = false;
const targetCamPos = new THREE.Vector3();
const targetLookAt = new THREE.Vector3();
let targetOrthoZoom = 1.0;

const cameraModePill = document.getElementById('camera-mode-pill');

function setCutaway(enabled) {
    state.cutaway = enabled;
    cutawayGroup.visible = !state.cutaway;
    document.getElementById('toggle-cutaway').checked = state.cutaway;
}

function setProjectionMode(mode, { animateToDefault = false } = {}) {
    if (mode !== 'perspective' && mode !== 'isometric') return;
    const prevCamera = activeCamera;
    const prevPos = prevCamera.position.clone();
    const prevTarget = controls.target.clone();

    state.projection = mode;
    activeCamera = mode === 'isometric' ? orthoCamera : perspectiveCamera;

    // Keep spatial continuity from current viewpoint before any lerp starts
    activeCamera.position.copy(prevPos);
    activeCamera.lookAt(prevTarget);
    if (activeCamera === orthoCamera) {
        updateOrthoFrustum(window.innerWidth / window.innerHeight);
    } else {
        perspectiveCamera.aspect = window.innerWidth / window.innerHeight;
        perspectiveCamera.updateProjectionMatrix();
    }

    controls.object = activeCamera;
    controls.target.copy(prevTarget);
    controls.update();

    // Sync UI switcher buttons & pill
    document.querySelectorAll('#proj-switcher .btn-proj').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.proj === mode);
    });
    cameraModePill.textContent = mode === 'isometric' ? 'Isometric' : 'Perspective';

    if (animateToDefault) {
        if (mode === 'isometric') {
            setCutaway(true);
            focusCameraLerp(cameraPresets.isometric.pos, cameraPresets.isometric.target, { orthoZoom: 1.0 });
        } else {
            setCutaway(false);
            focusCameraLerp(cameraPresets.photo.pos, cameraPresets.photo.target, { orthoZoom: 1.0 });
        }
    }
}

/** Smoothly lerp active camera position, OrbitControls target, and ortho zoom */
function focusCameraLerp(pos, target, options = {}) {
    if (options.projection && options.projection !== state.projection) {
        setProjectionMode(options.projection);
    }
    if (typeof options.cutaway === 'boolean') {
        setCutaway(options.cutaway);
    }
    if (state.projection === 'isometric' && options.isoPos) {
        targetCamPos.copy(options.isoPos);
    } else {
        targetCamPos.copy(pos);
    }
    targetLookAt.copy(target);
    targetOrthoZoom = options.orthoZoom ?? 1.0;
    isTransitioning = true;
    enforceOrbitCollision = false;
}

function goToPreset(name) {
    const p = cameraPresets[name];
    if (!p) return;

    focusCameraLerp(p.pos, p.target, {
        projection: p.projection,
        cutaway: p.cutaway,
        orthoZoom: p.orthoZoom
    });

    // Update active button state
    document.querySelectorAll('.btn-preset').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.preset === name);
    });
}

// Stop camera preset lerp & enable OrbitControls collision when user manually drags/zooms
controls.addEventListener('start', () => {
    isTransitioning = false;
    enforceOrbitCollision = true;
});

// =========================================================================
// 9. UI EVENT LISTENERS
// =========================================================================

// Collapsible panel
const panelBody = document.getElementById('panel-body');
const collapseBtn = document.getElementById('collapse-btn');
let panelOpen = true;
document.getElementById('panel-header').addEventListener('click', () => {
    panelOpen = !panelOpen;
    panelBody.style.display = panelOpen ? 'block' : 'none';
    collapseBtn.style.transform = panelOpen ? 'rotate(0deg)' : 'rotate(-90deg)';
});

// Perspective / Isometric switcher buttons
document.querySelectorAll('#proj-switcher .btn-proj').forEach(btn => {
    btn.addEventListener('click', () => {
        const mode = btn.dataset.proj;
        setProjectionMode(mode, { animateToDefault: true });
        document.querySelectorAll('.btn-preset').forEach(pBtn => {
            pBtn.classList.toggle('active', pBtn.dataset.preset === (mode === 'isometric' ? 'isometric' : 'photo'));
        });
    });
});

// Camera preset buttons
document.querySelectorAll('.btn-preset').forEach(btn => {
    btn.addEventListener('click', () => goToPreset(btn.dataset.preset));
});

// Room Lights toggle (Single Source of Truth)
document.getElementById('toggle-lights').addEventListener('change', e => {
    setRoomLights(e.target.checked);
});

// TV Power toggle (Single Source of Truth)
document.getElementById('toggle-tv').addEventListener('change', e => {
    setTVPower(e.target.checked);
});

// Slide Door toggle (Single Source of Truth)
document.getElementById('toggle-door').addEventListener('change', e => {
    setDoorOpen(e.target.checked);
});

// Exhaust Fans toggle & RPM slider (two-way sync)
const toggleFansEl = document.getElementById('toggle-fans');
const fanRpmSlider = document.getElementById('fan-rpm-slider');
const fanRpmValEl = document.getElementById('fan-rpm-val');

function syncFanUI() {
    const effectiveRpm = state.fansRunning ? state.fanRpm : 0;
    fanRpmValEl.textContent = state.fansRunning ? `${state.fanRpm} RPM` : `OFF (${state.fanRpm} RPM)`;
    fanRpmSlider.value = String(state.fanRpm);
    toggleFansEl.checked = state.fansRunning;
    fanRpmSlider.classList.toggle('opacity-50', !state.fansRunning);
    updateSpatialTagStatuses();
}

toggleFansEl.addEventListener('change', e => {
    state.fansRunning = e.target.checked;
    if (state.fansRunning && state.fanRpm === 0) {
        state.fanRpm = 600;
    }
    syncFanUI();
});

fanRpmSlider.addEventListener('input', e => {
    const rpm = Number(e.target.value);
    state.fanRpm = rpm;
    state.fansRunning = rpm > 0;
    syncFanUI();
});

// Wall Cutaway toggle
document.getElementById('toggle-cutaway').addEventListener('change', e => {
    setCutaway(e.target.checked);
});

// Spatial 3D Tags toggle
const spatialLayerEl = document.getElementById('spatial-labels-layer');
document.getElementById('toggle-spatial-tags').addEventListener('change', e => {
    state.showSpatialTags = e.target.checked;
    spatialLayerEl.style.display = state.showSpatialTags ? 'block' : 'none';
});

// Lighting selector
document.getElementById('lighting-select').addEventListener('change', e => {
    applyLightingMode(e.target.value);
});

// Responsive window resize (updates both Perspective and Orthographic cameras; skipped during XR)
window.addEventListener('resize', () => {
    if (renderer.xr.isPresenting) return;
    const aspect = window.innerWidth / window.innerHeight;
    perspectiveCamera.aspect = aspect;
    perspectiveCamera.updateProjectionMatrix();
    updateOrthoFrustum(aspect);
    renderer.setSize(window.innerWidth, window.innerHeight);
});

// =========================================================================
// 9B. GLB LOADER, BOX3 CALIBRATION & THREE.GROUP PIVOT SYSTEM
// =========================================================================

const pivotAxesHelper = new THREE.AxesHelper(0.45);
pivotAxesHelper.visible = false;

const builtInPivots = {
    'builtin:tv': { label: 'TV Mount Pivot (VESA)', group: tvHeadPivot, defaultAxis: 'y' },
    'builtin:whiteboard': { label: 'Whiteboard Hinge Pivot', group: wbBoardPivot, defaultAxis: 'x' },
    'builtin:chair0': { label: 'Chair #1 Swivel Pivot', group: chairPivots[0], defaultAxis: 'y' },
    'builtin:chair1': { label: 'Chair #2 Swivel Pivot', group: chairPivots[1], defaultAxis: 'y' },
    'builtin:chair2': { label: 'Chair #3 Swivel Pivot', group: chairPivots[2], defaultAxis: 'y' },
    'builtin:chair3': { label: 'Chair #4 Swivel Pivot', group: chairPivots[3], defaultAxis: 'y' }
};

const glbState = {
    rootPivot: null,
    modelRoot: null,
    objectUrl: null,
    fileName: '',
    subParts: new Map(), // key -> { label, object, pivotGroup }
    activePivotKey: 'builtin:tv',
    activeAxis: 'y'
};

const glbFileInput = document.getElementById('glb-file-input');
const glbPlacementSelect = document.getElementById('glb-placement');
const glbStatusEl = document.getElementById('glb-status');
const clearGlbBtn = document.getElementById('btn-clear-glb');
const pivotTargetSelect = document.getElementById('pivot-target-select');
const pivotAxisBtns = document.querySelectorAll('#pivot-axis-btns .btn-axis');
const pivotAngleSlider = document.getElementById('pivot-angle-slider');
const pivotAngleVal = document.getElementById('pivot-angle-val');
const resetPivotBtn = document.getElementById('btn-reset-pivot');
const togglePivotAxes = document.getElementById('toggle-pivot-axes');
const dropOverlay = document.getElementById('drop-overlay');

/**
 * Calibrates any 3D object using THREE.Box3:
 * - Uniformly scales max dimension to targetSize
 * - Centers X and Z around 0 and rests bottom (min.y) cleanly on y = 0
 * - Wraps inside a dedicated THREE.Group root pivot positioned at targetPos
 */
function calibrateModelWithBox3(modelRoot, placementKey = 'table', customOptions = {}) {
    const preset = GLB_PLACEMENTS[placementKey] || GLB_PLACEMENTS.table;
    const targetSize = customOptions.targetSize ?? preset.targetSize;
    const targetPos = customOptions.position ?? preset.position;

    // Temporarily detach axes helper so it never affects Box3 bounds
    if (pivotAxesHelper.parent) pivotAxesHelper.parent.remove(pivotAxesHelper);

    modelRoot.position.set(0, 0, 0);
    modelRoot.rotation.set(0, 0, 0);
    modelRoot.scale.set(1, 1, 1);
    modelRoot.updateMatrixWorld(true);

    // 1. Measure raw bounding box
    const rawBox = new THREE.Box3().setFromObject(modelRoot);
    const rawSize = rawBox.getSize(new THREE.Vector3());
    const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z);
    const scaleFactor = maxDim > 0 ? targetSize / maxDim : 1;

    // 2. Apply uniform scale
    modelRoot.scale.setScalar(scaleFactor);
    modelRoot.updateMatrixWorld(true);

    // 3. Recompute Box3 to center X/Z and align bottom (min.y) to y = 0
    const scaledBox = new THREE.Box3().setFromObject(modelRoot);
    const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
    const scaledSize = scaledBox.getSize(new THREE.Vector3());

    modelRoot.position.x -= scaledCenter.x;
    modelRoot.position.z -= scaledCenter.z;
    modelRoot.position.y -= scaledBox.min.y;

    // 4. Create root THREE.Group pivot anchored on the target surface
    const rootPivot = new THREE.Group();
    rootPivot.name = 'GLB_Calibrated_Root_Pivot';
    rootPivot.position.copy(targetPos);
    rootPivot.userData.baseRotation = new THREE.Euler(0, 0, 0);
    rootPivot.add(modelRoot);

    // 5. Configure shadows, SRGBColorSpace maps, and RoomEnvironment IBL intensity
    modelRoot.traverse(child => {
        if (!child.isMesh) return;
        child.castShadow = true;
        child.receiveShadow = true;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach(mat => {
            if (!mat) return;
            if (mat.map) mat.map.colorSpace = THREE.SRGBColorSpace;
            if (mat.emissiveMap) mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
            if ('envMapIntensity' in mat) mat.envMapIntensity = currentEnvIntensity;
        });
    });

    return { rootPivot, rawSize, scaledSize, scaleFactor };
}

/**
 * Wraps any sub-part inside a dedicated THREE.Group pivot centered on its Box3
 * while preserving its exact world transform via parent.attach(), so rotating
 * the pivot group moves the sub-part cleanly around its local X/Y/Z axes.
 */
function ensurePartPivot(partObj, anchorMode = 'center') {
    if (partObj.userData.axisPivotGroup) {
        return partObj.userData.axisPivotGroup;
    }
    const parent = partObj.parent;
    if (!parent) return partObj;

    if (pivotAxesHelper.parent) pivotAxesHelper.parent.remove(pivotAxesHelper);

    scene.updateMatrixWorld(true);
    const partBox = new THREE.Box3().setFromObject(partObj);
    const pivotWorld = partBox.getCenter(new THREE.Vector3());
    if (anchorMode === 'bottom') {
        pivotWorld.y = partBox.min.y;
    }

    const pivotLocal = parent.worldToLocal(pivotWorld.clone());
    const partPivot = new THREE.Group();
    partPivot.name = `${partObj.name || 'SubPart'}_Pivot`;
    partPivot.position.copy(pivotLocal);
    parent.add(partPivot);
    partPivot.updateMatrixWorld(true);

    // Preserves exact world position/rotation/scale while re-parenting under pivot
    partPivot.attach(partObj);
    partPivot.userData.baseRotation = partPivot.rotation.clone();
    partObj.userData.axisPivotGroup = partPivot;
    return partPivot;
}

function getActivePivotGroup() {
    const key = glbState.activePivotKey;
    if (builtInPivots[key]) return builtInPivots[key].group;
    if (key === 'glb:root') return glbState.rootPivot;
    if (glbState.subParts.has(key)) {
        const entry = glbState.subParts.get(key);
        if (!entry.pivotGroup) {
            entry.pivotGroup = ensurePartPivot(entry.object, 'center');
        }
        return entry.pivotGroup;
    }
    return tvHeadPivot;
}

const _tmpWorldScale = new THREE.Vector3();
function attachAxesToActivePivot() {
    const active = getActivePivotGroup();
    if (!active) return;
    if (pivotAxesHelper.parent) pivotAxesHelper.parent.remove(pivotAxesHelper);
    active.updateMatrixWorld(true);
    active.getWorldScale(_tmpWorldScale);
    pivotAxesHelper.position.set(0, 0, 0);
    pivotAxesHelper.scale.set(
        1 / Math.max(_tmpWorldScale.x, 1e-4),
        1 / Math.max(_tmpWorldScale.y, 1e-4),
        1 / Math.max(_tmpWorldScale.z, 1e-4)
    );
    active.add(pivotAxesHelper);
    pivotAxesHelper.visible = togglePivotAxes.checked;
}

function syncPivotSliderFromActive() {
    const active = getActivePivotGroup();
    if (!active) return;
    const baseRot = active.userData.baseRotation || new THREE.Euler();
    const deltaRad = active.rotation[glbState.activeAxis] - baseRot[glbState.activeAxis];
    const deg = Math.round(THREE.MathUtils.radToDeg(deltaRad));
    const clamped = Math.max(-180, Math.min(180, deg));
    pivotAngleSlider.value = String(clamped);
    pivotAngleVal.innerHTML = `${clamped}&deg;`;
    attachAxesToActivePivot();
}

function setActiveAxis(axis) {
    glbState.activeAxis = axis;
    pivotAxisBtns.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.axis === axis);
    });
    syncPivotSliderFromActive();
}

function rebuildPivotDropdown() {
    pivotTargetSelect.innerHTML = '';

    if (glbState.rootPivot) {
        const glbGroupOpt = document.createElement('optgroup');
        glbGroupOpt.label = `Loaded GLB (${glbState.fileName || 'Model'})`;

        const rootOpt = document.createElement('option');
        rootOpt.value = 'glb:root';
        rootOpt.textContent = 'GLB Root Pivot (Calibrated)';
        glbGroupOpt.appendChild(rootOpt);

        glbState.subParts.forEach((entry, key) => {
            const opt = document.createElement('option');
            opt.value = key;
            opt.textContent = `Sub-part: ${entry.label}`;
            glbGroupOpt.appendChild(opt);
        });
        pivotTargetSelect.appendChild(glbGroupOpt);
    }

    const roomGroupOpt = document.createElement('optgroup');
    roomGroupOpt.label = 'Room Sub-Part Pivots';
    Object.entries(builtInPivots).forEach(([key, info]) => {
        const opt = document.createElement('option');
        opt.value = key;
        opt.textContent = info.label;
        roomGroupOpt.appendChild(opt);
    });
    pivotTargetSelect.appendChild(roomGroupOpt);

    pivotTargetSelect.value = glbState.activePivotKey;
}

function updateGlbStatus(fileName, scaledSize, scaleFactor, placementKey) {
    const fmt = n => n.toFixed(2);
    const placeLabel = (GLB_PLACEMENTS[placementKey] || GLB_PLACEMENTS.table).label;
    glbStatusEl.innerHTML =
        `<div class="text-amber-300 font-medium truncate" title="${fileName}">${fileName}</div>` +
        `<div>Box3: <span class="text-zinc-200">${fmt(scaledSize.x)} &times; ${fmt(scaledSize.y)} &times; ${fmt(scaledSize.z)}m</span></div>` +
        `<div>Scale: <span class="text-zinc-200">&times;${scaleFactor.toFixed(3)}</span> &bull; ${placeLabel}</div>`;
}

function disposeObject3D(obj) {
    obj.traverse(child => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
            const mats = Array.isArray(child.material) ? child.material : [child.material];
            mats.forEach(m => {
                if (!m) return;
                Object.values(m).forEach(val => {
                    if (val && val.isTexture) val.dispose();
                });
                m.dispose();
            });
        }
    });
}

function clearGLB() {
    if (pivotAxesHelper.parent) pivotAxesHelper.parent.remove(pivotAxesHelper);
    if (glbState.rootPivot) {
        scene.remove(glbState.rootPivot);
        disposeObject3D(glbState.rootPivot);
        glbState.rootPivot = null;
        glbState.modelRoot = null;
    }
    if (glbState.objectUrl) {
        URL.revokeObjectURL(glbState.objectUrl);
        glbState.objectUrl = null;
    }
    glbState.fileName = '';
    glbState.subParts.clear();
    glbState.activePivotKey = 'builtin:tv';
    clearGlbBtn.classList.add('hidden');
    glbStatusEl.innerHTML = 'Drop a <span class="text-zinc-200">.glb</span> anywhere or click above to auto-center &amp; scale via <span class="text-amber-300">Box3</span>.';
    rebuildPivotDropdown();
    setActiveAxis('y');
    updateSpatialTagStatuses();
}

function recalibrateCurrentGLB(placementKey) {
    if (!glbState.modelRoot || !glbState.rootPivot) return;
    if (pivotAxesHelper.parent) pivotAxesHelper.parent.remove(pivotAxesHelper);

    // Reset any active sub-part pivot rotations so Box3 measures canonical bounds
    glbState.subParts.forEach(entry => {
        if (entry.pivotGroup && entry.pivotGroup.userData.baseRotation) {
            entry.pivotGroup.rotation.copy(entry.pivotGroup.userData.baseRotation);
        }
    });

    const modelRoot = glbState.modelRoot;
    scene.remove(glbState.rootPivot);
    glbState.rootPivot.remove(modelRoot);

    const { rootPivot, scaledSize, scaleFactor } = calibrateModelWithBox3(modelRoot, placementKey);
    glbState.rootPivot = rootPivot;
    scene.add(rootPivot);

    updateGlbStatus(glbState.fileName, scaledSize, scaleFactor, placementKey);
    syncPivotSliderFromActive();
}

function loadGLBFromUrl(url, displayName = 'model.glb', options = {}) {
    const placementKey = options.placement || glbPlacementSelect.value || 'table';
    glbStatusEl.innerHTML = `<span class="text-amber-300">Loading &amp; calibrating ${displayName}...</span>`;

    return new Promise((resolve, reject) => {
        gltfLoader.load(
            url,
            gltf => {
                clearGLB();
                const modelRoot = gltf.scene || gltf.scenes[0];
                if (!modelRoot) {
                    glbStatusEl.innerHTML = `<span class="text-red-300">GLB contains no scene.</span>`;
                    reject(new Error('GLB contains no scene'));
                    return;
                }

                const { rootPivot, scaledSize, scaleFactor } = calibrateModelWithBox3(modelRoot, placementKey, options);
                scene.add(rootPivot);

                glbState.rootPivot = rootPivot;
                glbState.modelRoot = modelRoot;
                glbState.fileName = displayName;
                if (options.isObjectUrl) glbState.objectUrl = url;

                // Discover meshes / sub-parts for per-part THREE.Group pivoting (up to 24 parts)
                let partIdx = 0;
                modelRoot.traverse(child => {
                    if (child.isMesh && partIdx < 24) {
                        partIdx++;
                        const label = child.name && child.name.trim() ? child.name.trim() : `Mesh_${partIdx}`;
                        glbState.subParts.set(`glb:part:${partIdx}`, {
                            label,
                            object: child,
                            pivotGroup: null
                        });
                    }
                });

                glbState.activePivotKey = 'glb:root';
                clearGlbBtn.classList.remove('hidden');
                updateGlbStatus(displayName, scaledSize, scaleFactor, placementKey);
                rebuildPivotDropdown();
                setActiveAxis('y');
                updateSpatialTagStatuses();

                resolve({ rootPivot, modelRoot, scaledSize, scaleFactor });
            },
            undefined,
            err => {
                console.error('GLB load error:', err);
                glbStatusEl.innerHTML = `<span class="text-red-300">Failed to load ${displayName}</span>`;
                reject(err);
            }
        );
    });
}

function loadGLBFile(file) {
    if (!file) return;
    const blobUrl = URL.createObjectURL(file);
    loadGLBFromUrl(blobUrl, file.name, { isObjectUrl: true }).catch(() => {
        URL.revokeObjectURL(blobUrl);
    });
}

// UI event wiring for Calibration & Pivot
glbFileInput.addEventListener('change', e => {
    const file = e.target.files && e.target.files[0];
    if (file) loadGLBFile(file);
    e.target.value = '';
});

glbPlacementSelect.addEventListener('change', e => {
    recalibrateCurrentGLB(e.target.value);
});

clearGlbBtn.addEventListener('click', () => {
    clearGLB();
});

pivotTargetSelect.addEventListener('change', e => {
    glbState.activePivotKey = e.target.value;
    const builtIn = builtInPivots[glbState.activePivotKey];
    if (builtIn && builtIn.defaultAxis) {
        setActiveAxis(builtIn.defaultAxis);
    } else {
        syncPivotSliderFromActive();
    }
});

pivotAxisBtns.forEach(btn => {
    btn.addEventListener('click', () => setActiveAxis(btn.dataset.axis));
});

pivotAngleSlider.addEventListener('input', e => {
    const deg = Number(e.target.value);
    pivotAngleVal.innerHTML = `${deg}&deg;`;
    const active = getActivePivotGroup();
    if (!active) return;
    const baseRot = active.userData.baseRotation || new THREE.Euler();
    active.rotation[glbState.activeAxis] = baseRot[glbState.activeAxis] + THREE.MathUtils.degToRad(deg);
    updateSpatialTagStatuses();
});

resetPivotBtn.addEventListener('click', () => {
    const active = getActivePivotGroup();
    if (!active) return;
    const baseRot = active.userData.baseRotation || new THREE.Euler();
    active.rotation.copy(baseRot);
    syncPivotSliderFromActive();
    updateSpatialTagStatuses();
});

togglePivotAxes.addEventListener('change', () => {
    attachAxesToActivePivot();
});

// Drag & Drop .glb/.gltf anywhere on the viewport
let dragDepth = 0;
window.addEventListener('dragenter', e => {
    e.preventDefault();
    dragDepth++;
    dropOverlay.style.opacity = '1';
});
window.addEventListener('dragover', e => {
    e.preventDefault();
});
window.addEventListener('dragleave', e => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.style.opacity = '0';
});
window.addEventListener('drop', e => {
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.style.opacity = '0';
    const files = e.dataTransfer && e.dataTransfer.files;
    if (!files || !files.length) return;
    const glbFile = Array.from(files).find(f => /\.(glb|gltf)$/i.test(f.name));
    if (glbFile) {
        loadGLBFile(glbFile);
    } else {
        glbStatusEl.innerHTML = `<span class="text-red-300">Please drop a .glb or .gltf file.</span>`;
    }
});

// =========================================================================
// 9C. SPATIAL 3D HTML STATUS TAGS (3D -> 2D Projection + Click Focus Lerp)
// =========================================================================

const _projVec = new THREE.Vector3();
const _anchorWorld = new THREE.Vector3();

const spatialTags = [
    {
        id: 'lights',
        title: 'Room Lights',
        getWorldPos: out => {
            roomInteractables.switchGroup.getWorldPosition(out);
            out.y += 0.14;
            return out;
        },
        getStatus: () => ({
            text: state.lightsOn ? 'ON' : 'OFF',
            dotClass: state.lightsOn ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]' : 'bg-zinc-500'
        }),
        onFocus: () => {
            focusCameraLerp(
                new THREE.Vector3(-0.62, 1.32, -1.15),
                new THREE.Vector3(-0.78, 1.22, -2.23),
                {
                    isoPos: new THREE.Vector3(-3.8, 3.6, 3.6),
                    orthoZoom: 2.3
                }
            );
        }
    },
    {
        id: 'tv',
        title: 'Smart TV',
        getWorldPos: out => {
            tvHeadPivot.getWorldPosition(out);
            out.y += 0.58;
            return out;
        },
        getStatus: () => ({
            text: state.tvOn ? 'ON' : 'OFF',
            dotClass: state.tvOn ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]' : 'bg-zinc-500'
        }),
        onFocus: () => {
            focusCameraLerp(
                new THREE.Vector3(0.18, 1.56, -0.22),
                new THREE.Vector3(0.42, 1.58, -1.96),
                {
                    isoPos: new THREE.Vector3(-3.8, 3.6, 3.6),
                    orthoZoom: 2.05
                }
            );
        }
    },
    {
        id: 'fans',
        title: 'Exhaust Fans',
        getWorldPos: out => out.set(2.12, 2.48, -1.50),
        getStatus: () => ({
            text: state.fansRunning ? `${state.fanRpm} RPM` : 'OFF',
            dotClass: state.fansRunning ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]' : 'bg-zinc-500'
        }),
        onFocus: () => {
            focusCameraLerp(
                new THREE.Vector3(0.40, 1.98, -0.55),
                new THREE.Vector3(2.18, 2.58, -1.50),
                {
                    isoPos: new THREE.Vector3(-3.6, 4.2, 3.8),
                    orthoZoom: 2.1
                }
            );
        }
    },
    {
        id: 'door',
        title: 'Glass Door',
        getWorldPos: out => {
            slidingDoorGroup.getWorldPosition(out);
            out.x -= 0.06;
            out.y += 1.65;
            return out;
        },
        getStatus: () => ({
            text: state.doorOpen ? 'OPEN' : 'CLOSED',
            dotClass: state.doorOpen ? 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)]' : 'bg-zinc-400'
        }),
        onFocus: () => {
            const doorZ = slidingDoorGroup.position.z;
            focusCameraLerp(
                new THREE.Vector3(0.32, 1.38, -0.45),
                new THREE.Vector3(2.15, 1.25, doorZ),
                {
                    isoPos: new THREE.Vector3(-3.6, 3.4, 3.4),
                    orthoZoom: 1.9
                }
            );
        }
    },
    {
        id: 'whiteboard',
        title: 'Whiteboard',
        getWorldPos: out => {
            wbBoardPivot.getWorldPosition(out);
            out.y += 0.72;
            return out;
        },
        getStatus: () => {
            const tiltDeg = Math.round(THREE.MathUtils.radToDeg(wbBoardPivot.rotation.x));
            return {
                text: tiltDeg !== 0 ? `Tilt ${tiltDeg}°` : 'Ready',
                dotClass: tiltDeg !== 0 ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]' : 'bg-emerald-400'
            };
        },
        onFocus: () => {
            focusCameraLerp(
                new THREE.Vector3(0.55, 1.35, 0.15),
                new THREE.Vector3(-1.58, 1.26, -0.05),
                {
                    isoPos: new THREE.Vector3(-4.2, 3.8, 4.2),
                    orthoZoom: 1.8
                }
            );
        }
    },
    {
        id: 'table',
        title: 'Table',
        getWorldPos: out => {
            if (glbState.rootPivot) {
                glbState.rootPivot.getWorldPosition(out);
                out.y += (glbPlacementSelect.value === 'floor' ? 1.75 : 0.78);
                return out;
            }
            return out.set(0.45, 0.96, 0.35);
        },
        getStatus: () => {
            if (glbState.rootPivot) {
                const shortName = glbState.fileName.length > 14
                    ? glbState.fileName.slice(0, 12) + '…'
                    : glbState.fileName;
                return {
                    text: shortName || 'GLB',
                    dotClass: 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]'
                };
            }
            return {
                text: '4 Seats',
                dotClass: 'bg-amber-300'
            };
        },
        onFocus: () => {
            const targetY = glbState.rootPivot
                ? (glbPlacementSelect.value === 'floor' ? 0.75 : 1.05)
                : 0.82;
            focusCameraLerp(
                new THREE.Vector3(-0.48, 1.48, 1.62),
                new THREE.Vector3(0.45, targetY, 0.35),
                {
                    isoPos: new THREE.Vector3(-3.8, 3.8, 4.0),
                    orthoZoom: 2.15
                }
            );
        }
    }
];

// Create DOM elements for floating 3D status tags
spatialTags.forEach(tag => {
    const wrapper = document.createElement('div');
    wrapper.className = 'spatial-tag';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'spatial-tag-btn pointer-events-auto flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] text-zinc-100 shadow-lg cursor-pointer whitespace-nowrap';
    btn.title = `Click to zoom & focus on ${tag.title}`;

    const dot = document.createElement('span');
    dot.className = 'w-2 h-2 rounded-full shrink-0';

    const label = document.createElement('span');
    label.className = 'font-medium text-zinc-100';
    label.textContent = tag.title;

    const sep = document.createElement('span');
    sep.className = 'text-zinc-500';
    sep.textContent = '•';

    const statusSpan = document.createElement('span');
    statusSpan.className = 'font-mono text-[10px] text-amber-300';

    btn.append(dot, label, sep, statusSpan);

    const stem = document.createElement('div');
    stem.className = 'w-px h-3 bg-white/35 mx-auto pointer-events-none';

    wrapper.append(btn, stem);
    spatialLayerEl.appendChild(wrapper);

    btn.addEventListener('click', e => {
        e.stopPropagation();
        document.querySelectorAll('.btn-preset').forEach(pBtn => pBtn.classList.remove('active'));
        tag.onFocus();
    });

    tag.el = wrapper;
    tag.dotEl = dot;
    tag.labelEl = label;
    tag.statusEl = statusSpan;
});

function updateSpatialTagStatuses() {
    spatialTags.forEach(tag => {
        if (!tag.el) return;
        if (tag.id === 'table') {
            tag.labelEl.textContent = glbState.rootPivot ? 'GLB Model' : 'Table';
        }
        const { text, dotClass } = tag.getStatus();
        tag.statusEl.textContent = text;
        tag.dotEl.className = `w-2 h-2 rounded-full shrink-0 ${dotClass}`;
    });
    if (typeof refreshSelectionCard === 'function') refreshSelectionCard();
}

function updateSpatialTagPositions() {
    if (!state.showSpatialTags) return;
    const width = window.innerWidth;
    const height = window.innerHeight;

    spatialTags.forEach(tag => {
        tag.getWorldPos(_anchorWorld);
        _projVec.copy(_anchorWorld).project(activeCamera);

        // Hide when behind camera or outside clip frustum
        const inView = _projVec.z >= -1 && _projVec.z <= 1 &&
            _projVec.x >= -1.08 && _projVec.x <= 1.08 &&
            _projVec.y >= -1.08 && _projVec.y <= 1.08;

        if (!inView) {
            tag.el.style.opacity = '0';
            tag.el.style.pointerEvents = 'none';
            return;
        }

        const x = (_projVec.x * 0.5 + 0.5) * width;
        const y = (-_projVec.y * 0.5 + 0.5) * height;
        tag.el.style.opacity = '1';
        tag.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
    });
}

// =========================================================================
// 9D. RAYCASTING PART SELECTION, HOVER FEEDBACK & TIGHT OBB HIGHLIGHT
// =========================================================================

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pointerDownPos = { x: 0, y: 0 };

// Skin-tight Oriented Bounding Box (OBB) wireframe so rotated chairs, TV, whiteboard,
// and GLB sub-parts have exact tight hitboxes without world-AABB diagonal bloat
const selectionLocalBox = new THREE.Box3();
const selectionWorldSize = new THREE.Vector3();
const _obbInvRoot = new THREE.Matrix4();
const _obbRelMatrix = new THREE.Matrix4();
const _obbMeshBox = new THREE.Box3();
const _obbLocalCenter = new THREE.Vector3();
const _obbLocalSize = new THREE.Vector3();
const _obbWorldQuat = new THREE.Quaternion();
const _obbWorldScale = new THREE.Vector3();

const selectionObbHelper = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
    new THREE.LineBasicMaterial({ color: 0xfbbf24 })
);
selectionObbHelper.visible = false;
selectionObbHelper.renderOrder = 999;
scene.add(selectionObbHelper);

const selectionCardEl = document.getElementById('selection-card');
const selNameEl = document.getElementById('sel-name');
const selCategoryEl = document.getElementById('sel-category');
const selMetaEl = document.getElementById('sel-meta');
const btnDeselect = document.getElementById('btn-deselect');
const btnSelAction = document.getElementById('btn-sel-action');
const btnSelFocus = document.getElementById('btn-sel-focus');
const btnSelPivot = document.getElementById('btn-sel-pivot');

selectionUiReady = true;

function computeCleanBox3(obj, targetBox) {
    const prevAxesParent = pivotAxesHelper.parent;
    if (prevAxesParent) prevAxesParent.remove(pivotAxesHelper);
    obj.updateWorldMatrix(true, true);
    if (obj.userData && obj.userData.instancedLocalBox) {
        targetBox.copy(obj.userData.instancedLocalBox).applyMatrix4(obj.matrixWorld);
    } else {
        targetBox.setFromObject(obj);
    }
    if (prevAxesParent) prevAxesParent.add(pivotAxesHelper);
    return targetBox;
}

function computeLocalBox3(obj, outBox) {
    const prevAxesParent = pivotAxesHelper.parent;
    if (prevAxesParent) prevAxesParent.remove(pivotAxesHelper);

    outBox.makeEmpty();
    obj.updateWorldMatrix(true, true);

    if (obj.userData && obj.userData.instancedLocalBox) {
        outBox.copy(obj.userData.instancedLocalBox);
        if (prevAxesParent) prevAxesParent.add(pivotAxesHelper);
        return outBox;
    }

    _obbInvRoot.copy(obj.matrixWorld).invert();

    obj.traverse(child => {
        if (!child.isMesh || !child.visible || !child.geometry) return;
        if (child.userData && (child.userData.isHoverIndicator || child.userData.isInteractHitProxy)) return;
        if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
        _obbMeshBox.copy(child.geometry.boundingBox);
        _obbRelMatrix.multiplyMatrices(_obbInvRoot, child.matrixWorld);
        _obbMeshBox.applyMatrix4(_obbRelMatrix);
        outBox.union(_obbMeshBox);
    });

    if (prevAxesParent) prevAxesParent.add(pivotAxesHelper);
    return outBox;
}

function isAttachedToScene(obj) {
    let cur = obj;
    while (cur) {
        if (cur === scene) return true;
        cur = cur.parent;
    }
    return false;
}

function focusOnSelectedObject(obj) {
    const b = computeCleanBox3(obj, new THREE.Box3());
    const center = b.getCenter(new THREE.Vector3());
    const size = b.getSize(new THREE.Vector3());
    const radius = Math.max(size.length() * 0.5, 0.35);

    // Aim from room-interior side so walls do not block the view
    const camDir = new THREE.Vector3(
        center.x > 0.6 ? -1.0 : (center.x < -0.6 ? 1.0 : -0.45),
        0.42,
        center.z < -0.8 ? 1.15 : 0.95
    ).normalize();
    const dist = Math.min(Math.max(radius * 2.35, 1.1), 3.4);
    const pos = center.clone().addScaledVector(camDir, dist);
    pos.x = THREE.MathUtils.clamp(pos.x, ROOM_BOUNDS.minX, ROOM_BOUNDS.maxX);
    pos.y = THREE.MathUtils.clamp(pos.y, ROOM_BOUNDS.minY, ROOM_BOUNDS.maxY);
    pos.z = THREE.MathUtils.clamp(pos.z, ROOM_BOUNDS.minZ, ROOM_BOUNDS.maxZ);

    focusCameraLerp(pos, center, {
        isoPos: new THREE.Vector3(-4.0, 3.8, 4.0),
        orthoZoom: THREE.MathUtils.clamp(2.8 / Math.max(radius, 0.5), 1.4, 3.2)
    });
}

// Register all separately selectable room objects (each with its own tight OBB hitbox)
const selectableCatalog = [
    {
        id: 'light_switch',
        name: 'Wall Light Switch',
        category: 'Lighting Control',
        object: roomInteractables.switchGroup,
        pivotKey: null,
        toggleOnClick: true,
        getStatus: () => (state.lightsOn ? 'Room Lights: ON' : 'Room Lights: OFF (Dark Mode)'),
        getActionLabel: () => (state.lightsOn ? 'Turn Lights Off' : 'Turn Lights On'),
        onAction: () => toggleRoomLights(),
        onFocus: () => spatialTags.find(t => t.id === 'lights').onFocus()
    },
    {
        id: 'tv_display',
        name: 'Smart TV Display',
        category: 'Display',
        object: tvHeadPivot,
        pivotKey: 'builtin:tv',
        toggleOnClick: true,
        getStatus: () => (state.tvOn ? 'Power: ON' : 'Power: OFF'),
        getActionLabel: () => (state.tvOn ? 'Turn TV Off' : 'Turn TV On'),
        onAction: () => toggleTVPower(),
        onFocus: () => spatialTags.find(t => t.id === 'tv').onFocus()
    },
    {
        id: 'tv_stand',
        name: 'TV Rolling Stand',
        category: 'Equipment',
        object: tvStandGroup,
        pivotKey: null,
        getStatus: () => 'Dual-Pillar Mobile Cart',
        onFocus: () => focusOnSelectedObject(tvStandGroup)
    },
    {
        id: 'tv_remote',
        name: 'TV Remote',
        category: 'Accessory',
        object: tvRemote,
        pivotKey: null,
        toggleOnClick: true,
        getStatus: () => (state.tvOn ? 'TV: ON' : 'TV: OFF'),
        getActionLabel: () => (state.tvOn ? 'Power Off TV' : 'Power On TV'),
        onAction: () => toggleTVPower(),
        onFocus: () => focusOnSelectedObject(tvRemote)
    },
    {
        id: 'tv_eraser',
        name: 'Blue Eraser',
        category: 'Accessory',
        object: tvEraser,
        pivotKey: null,
        getStatus: () => 'On Media Shelf',
        onFocus: () => focusOnSelectedObject(tvEraser)
    },
    {
        id: 'door',
        name: 'Sliding Glass Door',
        category: 'Architecture',
        object: slidingDoorGroup,
        pivotKey: null,
        toggleOnClick: true,
        getStatus: () => (state.doorOpen ? 'State: OPEN' : 'State: CLOSED'),
        getActionLabel: () => (state.doorOpen ? 'Close Door' : 'Slide Door Open'),
        onAction: () => toggleDoorOpen(),
        onFocus: () => spatialTags.find(t => t.id === 'door').onFocus()
    },
    {
        id: 'whiteboard_panel',
        name: 'Whiteboard Panel',
        category: 'Equipment',
        object: wbBoardPivot,
        pivotKey: 'builtin:whiteboard',
        getStatus: () => {
            const deg = Math.round(THREE.MathUtils.radToDeg(wbBoardPivot.rotation.x));
            return deg !== 0 ? `Tilt: ${deg}°` : 'Tilt: 0° (Upright)';
        },
        getActionLabel: () => 'Reset Board Tilt',
        onAction: () => {
            wbBoardPivot.rotation.copy(wbBoardPivot.userData.baseRotation);
            syncPivotSliderFromActive();
            updateSpatialTagStatuses();
        },
        onFocus: () => spatialTags.find(t => t.id === 'whiteboard').onFocus()
    },
    {
        id: 'whiteboard_stand',
        name: 'Whiteboard Rolling Stand',
        category: 'Equipment',
        object: wbStandGroup,
        pivotKey: null,
        getStatus: () => 'Tray & Caster Frame',
        onFocus: () => focusOnSelectedObject(wbStandGroup)
    },
    {
        id: 'toothbrush',
        name: 'Toothbrush',
        category: 'Grabbable Prop (GLB)',
        object: grabManager.toothbrushProp.root,
        pivotKey: null,
        getStatus: () => {
            const p = grabManager.toothbrushProp;
            if (!p.loaded) return 'Loading GLB...';
            if (p.heldBy) return 'Held in VR Hand';
            if (grabManager.getDesktopHeldProp() === p) return 'Inspecting (E: Drop • R: Reset)';
            if (p.isFalling) return 'Dropping...';
            if (p.restingSurface === 'floor') return 'On Floor (R: Reset to Table)';
            return 'On Table • Grabbable (19 cm)';
        },
        getActionLabel: () => {
            const p = grabManager.toothbrushProp;
            if (grabManager.getDesktopHeldProp() === p) return 'Drop Prop (E)';
            if (p.restingSurface === 'floor') return 'Reset to Table (R)';
            return 'Pick Up & Inspect (E)';
        },
        onAction: () => {
            const p = grabManager.toothbrushProp;
            if (grabManager.getDesktopHeldProp() === p) {
                grabManager.dropOnDesktop();
            } else if (p.restingSurface === 'floor') {
                grabManager.resetPropToTable(p);
            } else {
                grabManager.pickUpOnDesktop(p);
            }
            refreshSelectionCard();
        },
        onFocus: () => focusOnSelectedObject(grabManager.toothbrushProp.root)
    },
    {
        id: 'conference_table',
        name: 'Conference Table',
        category: 'Furniture (GLB)',
        object: tableGroup,
        pivotKey: null,
        getStatus: () => (tableGroup.userData.isGlbTable ? 'table.glb • Single Table' : 'Loading GLB...'),
        onFocus: () => focusOnSelectedObject(tableGroup)
    },
    {
        id: 'cabinet',
        name: 'Network & Electrical Cabinet',
        category: 'Utility',
        object: cabinetGroup,
        pivotKey: null,
        getStatus: () => 'Switch Active',
        onFocus: () => focusCameraLerp(
            new THREE.Vector3(-0.35, 1.05, -0.85),
            new THREE.Vector3(-1.62, 0.45, -2.45),
            { isoPos: new THREE.Vector3(-4.0, 3.6, 3.8), orthoZoom: 2.3 }
        )
    },
    ...fanGroups.map((fg, i) => ({
        id: `fan_${i + 1}`,
        name: `Exhaust Fan #${i + 1}`,
        category: 'Ventilation',
        object: fg,
        pivotKey: null,
        getStatus: () => (state.fansRunning ? `Speed: ${state.fanRpm} RPM` : 'Status: OFF'),
        getActionLabel: () => (state.fansRunning ? 'Turn Fans Off' : 'Turn Fans On'),
        onAction: () => {
            state.fansRunning = !state.fansRunning;
            if (state.fansRunning && state.fanRpm === 0) state.fanRpm = 600;
            syncFanUI();
        },
        onFocus: () => spatialTags.find(t => t.id === 'fans').onFocus()
    })),
    ...chairPivots.map((chair, i) => ({
        id: `chair_${i + 1}`,
        name: `Study Chair #${i + 1}`,
        category: 'Seating (GLB)',
        object: chair,
        pivotKey: `builtin:chair${i}`,
        getStatus: () => {
            const baseY = chair.userData.baseRotation ? chair.userData.baseRotation.y : 0;
            const deg = Math.round(THREE.MathUtils.radToDeg(chair.rotation.y - baseY));
            const src = chair.userData.isGlbChair ? 'chair.glb (Instanced)' : 'Loading GLB...';
            return `${src} • Swivel: ${deg}°`;
        },
        getActionLabel: () => 'Swivel +30°',
        onAction: () => {
            chair.rotation.y += THREE.MathUtils.degToRad(30);
            syncChairInstances();
            if (glbState.activePivotKey === `builtin:chair${i}`) syncPivotSliderFromActive();
            refreshSelectionCard();
        },
        onFocus: () => focusOnSelectedObject(chair)
    }))
];

function resolveSelectableFromHit(hitObj, instanceId) {
    // 0) Resolve InstancedMesh hits (e.g., instanced study chairs) directly via instanceId
    if (typeof instanceId === 'number' && hitObj.userData && hitObj.userData.chairInstancePivots) {
        const pivot = hitObj.userData.chairInstancePivots[instanceId];
        if (pivot) {
            const found = selectableCatalog.find(item => item.object === pivot);
            if (found) return found;
        }
    }

    // 1) Check if hit belongs to a loaded .glb sub-part first
    if (glbState.modelRoot) {
        let glbMatchKey = null;
        let glbMatchEntry = null;
        glbState.subParts.forEach((entry, key) => {
            let cur = hitObj;
            while (cur) {
                if (cur === entry.object) {
                    glbMatchKey = key;
                    glbMatchEntry = entry;
                    return;
                }
                cur = cur.parent;
            }
        });
        if (glbMatchEntry) {
            const geom = glbMatchEntry.object.geometry;
            const tris = geom
                ? Math.round((geom.index ? geom.index.count : geom.attributes.position.count) / 3)
                : 0;
            return {
                id: glbMatchKey,
                name: glbMatchEntry.label,
                category: 'GLB Sub-Part',
                object: glbMatchEntry.object,
                pivotKey: glbMatchKey,
                getStatus: () => (tris > 0 ? `${tris.toLocaleString()} tris` : 'GLB Mesh'),
                onFocus: () => focusOnSelectedObject(glbMatchEntry.object)
            };
        }
    }

    // 2) Match against built-in selectable room objects (closest ancestor wins)
    let cur = hitObj;
    while (cur) {
        const found = selectableCatalog.find(item => item.object === cur);
        if (found) return found;
        cur = cur.parent;
    }
    return null;
}

function getRaycastTargets() {
    const roots = selectableCatalog.map(item => item.object);
    roots.push(chairInstancedGroup);
    if (glbState.rootPivot) roots.unshift(glbState.rootPivot);
    return roots;
}

function updateSelectionHighlight() {
    if (!selectedEntry || !selectedEntry.object || !isAttachedToScene(selectedEntry.object)) {
        selectionObbHelper.visible = false;
        return;
    }
    const obj = selectedEntry.object;
    computeLocalBox3(obj, selectionLocalBox);
    if (selectionLocalBox.isEmpty()) {
        selectionObbHelper.visible = false;
        return;
    }

    selectionLocalBox.getCenter(_obbLocalCenter);
    selectionLocalBox.getSize(_obbLocalSize);
    obj.getWorldQuaternion(_obbWorldQuat);
    obj.getWorldScale(_obbWorldScale);

    // Transform local center to world space and orient OBB exactly with the object
    _obbLocalCenter.applyMatrix4(obj.matrixWorld);
    selectionWorldSize.set(
        _obbLocalSize.x * Math.abs(_obbWorldScale.x),
        _obbLocalSize.y * Math.abs(_obbWorldScale.y),
        _obbLocalSize.z * Math.abs(_obbWorldScale.z)
    );

    selectionObbHelper.position.copy(_obbLocalCenter);
    selectionObbHelper.quaternion.copy(_obbWorldQuat);
    selectionObbHelper.scale.set(
        Math.max(selectionWorldSize.x + 0.008, 0.02),
        Math.max(selectionWorldSize.y + 0.008, 0.02),
        Math.max(selectionWorldSize.z + 0.008, 0.02)
    );
    selectionObbHelper.visible = true;
}

function refreshSelectionCard() {
    if (!selectionUiReady) return;
    if (!selectedEntry) {
        selectionCardEl.classList.add('hidden');
        selectionObbHelper.visible = false;
        return;
    }
    if (!isAttachedToScene(selectedEntry.object)) {
        clearSelection();
        return;
    }

    updateSelectionHighlight();
    const statusText = selectedEntry.getStatus ? selectedEntry.getStatus() : '';

    selNameEl.textContent = selectedEntry.name;
    selCategoryEl.textContent = selectedEntry.category;
    selMetaEl.textContent = `Size: ${selectionWorldSize.x.toFixed(2)}×${selectionWorldSize.y.toFixed(2)}×${selectionWorldSize.z.toFixed(2)}m` +
        (statusText ? ` • ${statusText}` : '');

    if (selectedEntry.onAction && selectedEntry.getActionLabel) {
        btnSelAction.textContent = selectedEntry.getActionLabel();
        btnSelAction.classList.remove('hidden');
    } else {
        btnSelAction.classList.add('hidden');
    }

    if (selectedEntry.pivotKey) {
        btnSelPivot.classList.remove('hidden');
    } else {
        btnSelPivot.classList.add('hidden');
    }

    selectionCardEl.classList.remove('hidden');
}

function selectPart(entry) {
    selectedEntry = entry;
    if (!entry) {
        clearSelection();
        return;
    }

    // Automatically link to the part's THREE.Group pivot in the Control Panel
    if (entry.pivotKey) {
        glbState.activePivotKey = entry.pivotKey;
        rebuildPivotDropdown();
        const builtIn = builtInPivots[entry.pivotKey];
        setActiveAxis(builtIn && builtIn.defaultAxis ? builtIn.defaultAxis : 'y');
    }

    refreshSelectionCard();
}

function clearSelection() {
    selectedEntry = null;
    selectionObbHelper.visible = false;
    selectionCardEl.classList.add('hidden');
}

function pickSelectableAtClientPos(clientX, clientY) {
    pointer.x = (clientX / window.innerWidth) * 2 - 1;
    pointer.y = -(clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointer, activeCamera);

    const hits = raycaster.intersectObjects(getRaycastTargets(), true);
    for (const hit of hits) {
        if (!hit.object.isMesh || !hit.object.visible) continue;
        const entry = resolveSelectableFromHit(hit.object, hit.instanceId);
        if (entry) return entry;
    }
    return null;
}

// Hover cursor feedback (throttled via rAF-friendly timestamp check)
let lastHoverCheck = 0;
renderer.domElement.addEventListener('pointermove', e => {
    if (renderer.xr.isPresenting) return;
    const now = performance.now();
    if (now - lastHoverCheck < 50) return;
    lastHoverCheck = now;
    if (e.buttons !== 0) {
        renderer.domElement.style.cursor = 'grabbing';
        return;
    }
    const hovered = pickSelectableAtClientPos(e.clientX, e.clientY);
    renderer.domElement.style.cursor = hovered ? 'pointer' : 'grab';
});

renderer.domElement.addEventListener('pointerdown', e => {
    if (renderer.xr.isPresenting) return;
    pointerDownPos = { x: e.clientX, y: e.clientY };
});

renderer.domElement.addEventListener('pointerup', e => {
    if (renderer.xr.isPresenting) return;
    if (e.button !== 0) return; // Left-click only
    const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
    if (dist > 6) return; // Ignore orbit drags

    const picked = pickSelectableAtClientPos(e.clientX, e.clientY);
    if (picked) {
        selectPart(picked);
        // Keep direct click-to-slide interaction on the sliding glass door
        if (picked.toggleOnClick && picked.onAction) {
            picked.onAction();
        }
    } else {
        clearSelection();
    }
});

// Selection Inspector Card buttons & Esc shortcut
btnDeselect.addEventListener('click', () => clearSelection());

btnSelAction.addEventListener('click', () => {
    if (selectedEntry && selectedEntry.onAction) {
        selectedEntry.onAction();
        refreshSelectionCard();
    }
});

btnSelFocus.addEventListener('click', () => {
    if (selectedEntry && selectedEntry.onFocus) {
        document.querySelectorAll('.btn-preset').forEach(pBtn => pBtn.classList.remove('active'));
        selectedEntry.onFocus();
    }
});

btnSelPivot.addEventListener('click', () => {
    if (!selectedEntry || !selectedEntry.pivotKey) return;
    togglePivotAxes.checked = !togglePivotAxes.checked;
    attachAxesToActivePivot();
});

// Desktop WASD / Arrow-key walking + 'C' collision debug visualizer toggle
const pressedMoveKeys = new Set();
const DESKTOP_MOVE_CODES = new Set([
    'KeyW', 'KeyA', 'KeyS', 'KeyD',
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'
]);
const _deskForward = new THREE.Vector3();
const _deskRight = new THREE.Vector3();
const _deskMove = new THREE.Vector3();
const _deskUp = new THREE.Vector3(0, 1, 0);
const colliderHintEl = document.getElementById('collider-hint-status');

function isTypingInFormField(target) {
    if (!target) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function updateColliderHintUI() {
    if (!colliderHintEl) return;
    const on = collisionSystem.isDebugVisible();
    colliderHintEl.textContent = on ? 'C: Colliders ON' : 'C: Colliders';
    colliderHintEl.classList.toggle('text-cyan-300', on);
}

window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && selectedEntry) clearSelection();
    if (isTypingInFormField(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;

    if (e.code === 'KeyC' && !e.repeat) {
        collisionSystem.toggleDebug();
        updateColliderHintUI();
        return;
    }

    if (renderer.xr.isPresenting) return;

    // Desktop shortcuts for grabbable toothbrush prop: E (Pick Up / Drop), R (Reset to Table)
    if (e.code === 'KeyE' && !e.repeat) {
        const tb = grabManager.toothbrushProp;
        if (grabManager.getDesktopHeldProp() === tb) {
            grabManager.dropOnDesktop();
        } else if (selectedEntry && selectedEntry.id === 'toothbrush') {
            grabManager.pickUpOnDesktop(tb);
        }
        return;
    }

    if (e.code === 'KeyR' && !e.repeat) {
        const tb = grabManager.toothbrushProp;
        if (grabManager.getDesktopHeldProp() === tb || (selectedEntry && selectedEntry.id === 'toothbrush')) {
            grabManager.resetPropToTable(tb);
        }
        return;
    }

    if (DESKTOP_MOVE_CODES.has(e.code)) {
        pressedMoveKeys.add(e.code);
        e.preventDefault();
    }
});

window.addEventListener('keyup', e => {
    if (DESKTOP_MOVE_CODES.has(e.code)) {
        pressedMoveKeys.delete(e.code);
    }
});

window.addEventListener('blur', () => {
    pressedMoveKeys.clear();
});

function updateDesktopKeyboardWalk(dt) {
    if (renderer.xr.isPresenting) return;
    if (pressedMoveKeys.size === 0) return;
    if (state.projection !== 'perspective') return;

    let forwardInput = 0;
    let rightInput = 0;
    if (pressedMoveKeys.has('KeyW') || pressedMoveKeys.has('ArrowUp')) forwardInput += 1;
    if (pressedMoveKeys.has('KeyS') || pressedMoveKeys.has('ArrowDown')) forwardInput -= 1;
    if (pressedMoveKeys.has('KeyD') || pressedMoveKeys.has('ArrowRight')) rightInput += 1;
    if (pressedMoveKeys.has('KeyA') || pressedMoveKeys.has('ArrowLeft')) rightInput -= 1;

    if (forwardInput === 0 && rightInput === 0) return;

    isTransitioning = false;
    enforceOrbitCollision = true;

    perspectiveCamera.getWorldDirection(_deskForward);
    _deskForward.y = 0;
    if (_deskForward.lengthSq() < 1e-6) return;
    _deskForward.normalize();
    _deskRight.crossVectors(_deskForward, _deskUp).normalize();

    _deskMove
        .set(0, 0, 0)
        .addScaledVector(_deskForward, forwardInput)
        .addScaledVector(_deskRight, rightInput);
    if (_deskMove.lengthSq() > 1) _deskMove.normalize();

    const step = COLLISION_CONFIG.desktopMoveSpeed * dt;
    const prevX = perspectiveCamera.position.x;
    const prevZ = perspectiveCamera.position.z;
    const desiredX = prevX + _deskMove.x * step;
    const desiredZ = prevZ + _deskMove.z * step;

    const resolved = state.cutaway
        ? { x: desiredX, z: desiredZ }
        : collisionSystem.resolveCollision(desiredX, desiredZ);

    const appliedDx = resolved.x - prevX;
    const appliedDz = resolved.z - prevZ;

    perspectiveCamera.position.x += appliedDx;
    perspectiveCamera.position.z += appliedDz;
    controls.target.x += appliedDx;
    controls.target.z += appliedDz;
}

updateColliderHintUI();

// Initialize pivot UI, fan readout, spatial tags, and optional ?glb=<url> auto-load
rebuildPivotDropdown();
syncPivotSliderFromActive();
syncFanUI();
updateSpatialTagStatuses();

const initialGlbUrl = new URLSearchParams(window.location.search).get('glb');
if (initialGlbUrl) {
    const nameFromUrl = initialGlbUrl.split('/').pop() || 'model.glb';
    loadGLBFromUrl(initialGlbUrl, nameFromUrl).catch(() => {});
}

// =========================================================================
// 9D. WEBXR VR MANAGER (Player Rig, VRButton, Controllers & Locomotion)
// =========================================================================

const xrManager = setupWebXR({
    scene,
    renderer,
    perspectiveCamera,
    controls,
    collisionSystem,
    grabManager,
    roomInteractables,
    buttonMountEl: document.getElementById('vr-button-mount'),
    getDesktopSnapshot: () => ({
        projection: state.projection,
        cutaway: state.cutaway,
        camPos: activeCamera.position.clone(),
        camQuat: activeCamera.quaternion.clone(),
        orthoZoom: orthoCamera.zoom,
        controlsTarget: controls.target.clone(),
        controlsEnabled: controls.enabled
    }),
    prepareForVR: () => {
        isTransitioning = false;
        enforceOrbitCollision = false;
        pressedMoveKeys.clear();
        grabManager.releaseDesktopForVR();
        // WebXR requires the PerspectiveCamera and full enclosed room (no cutaway)
        if (state.projection !== 'perspective') {
            setProjectionMode('perspective');
        }
        if (state.cutaway) {
            setCutaway(false);
        }
        clearSelection();
    },
    restoreFromVR: snapshot => {
        isTransitioning = false;
        setCutaway(snapshot.cutaway);

        const aspect = window.innerWidth / window.innerHeight;
        perspectiveCamera.aspect = aspect;
        perspectiveCamera.updateProjectionMatrix();
        updateOrthoFrustum(aspect);

        if (snapshot.projection === 'isometric') {
            setProjectionMode('isometric');
            orthoCamera.position.copy(snapshot.camPos);
            orthoCamera.quaternion.copy(snapshot.camQuat);
            orthoCamera.zoom = snapshot.orthoZoom;
            orthoCamera.updateProjectionMatrix();
        } else {
            setProjectionMode('perspective');
            perspectiveCamera.position.copy(snapshot.camPos);
            perspectiveCamera.quaternion.copy(snapshot.camQuat);
        }

        controls.object = activeCamera;
        controls.target.copy(snapshot.controlsTarget);
        controls.enabled = snapshot.controlsEnabled;
        controls.update();

        spatialLayerEl.style.display = state.showSpatialTags ? 'block' : 'none';
        updateSpatialTagPositions();
    }
});

// Expose calibration, pivot, camera, spatial, raycasting & WebXR API for programmatic use
window.roomApp = {
    scene,
    playerRig: xrManager.playerRig,
    perspectiveCamera,
    orthoCamera,
    getActiveCamera: () => activeCamera,
    setProjectionMode,
    focusCameraLerp,
    renderer,
    xrManager,
    collisionSystem,
    grabManager,
    roomInteractables,
    setRoomLights,
    toggleRoomLights,
    setTVPower,
    toggleTVPower,
    setDoorOpen,
    toggleDoorOpen,
    loadGLBFromUrl,
    calibrateModelWithBox3,
    ensurePartPivot,
    clearGLB,
    getActivePivot: getActivePivotGroup,
    selectPart,
    clearSelection,
    getSelectedPart: () => selectedEntry
};

// =========================================================================
// 10. ANIMATION LOOP (WebXR-compatible via renderer.setAnimationLoop)
// =========================================================================

const clock = new THREE.Clock();

function animate() {
    const dt = Math.min(clock.getDelta(), 0.05);
    const isPresenting = renderer.xr.isPresenting;

    if (isPresenting) {
        // VR locomotion, snap turning & room-boundary clamping
        xrManager.update(dt);
    } else {
        // Smooth camera preset / focus zoom lerp (supports both Perspective & Isometric Ortho)
        if (isTransitioning) {
            const lerpAlpha = 1 - Math.exp(-5.5 * dt);
            activeCamera.position.lerp(targetCamPos, lerpAlpha);
            controls.target.lerp(targetLookAt, lerpAlpha);

            let zoomDone = true;
            if (activeCamera === orthoCamera) {
                orthoCamera.zoom += (targetOrthoZoom - orthoCamera.zoom) * lerpAlpha;
                orthoCamera.updateProjectionMatrix();
                zoomDone = Math.abs(orthoCamera.zoom - targetOrthoZoom) < 0.01;
            }

            if (activeCamera.position.distanceTo(targetCamPos) < 0.015 &&
                controls.target.distanceTo(targetLookAt) < 0.015 &&
                zoomDone) {
                isTransitioning = false;
            }
        }

        updateDesktopKeyboardWalk(dt);
        controls.update();

        // Enforce room/furniture collision during user-driven Perspective desktop navigation
        if (enforceOrbitCollision && !isTransitioning && state.projection === 'perspective' && !state.cutaway) {
            const res = collisionSystem.resolveCollision(
                perspectiveCamera.position.x,
                perspectiveCamera.position.z
            );
            if (res.collided) {
                perspectiveCamera.position.x = res.x;
                perspectiveCamera.position.z = res.z;
            }
        }

        collisionSystem.updateDebugPlayerPos(
            perspectiveCamera.position.x,
            perspectiveCamera.position.z
        );
    }

    // Smooth sliding glass door animation
    const desiredDoorZ = state.doorOpen ? doorOpenZ : doorClosedZ;
    slidingDoorGroup.position.z += (desiredDoorZ - slidingDoorGroup.position.z) * (1 - Math.exp(-6.5 * dt));

    // Rotate upper-right exhaust fan blades smoothly according to selected RPM with inertia
    const targetRadPerSec = state.fansRunning ? rpmToVisualRadPerSec(state.fanRpm) : 0;
    state.currentFanRadPerSec += (targetRadPerSec - state.currentFanRadPerSec) * (1 - Math.exp(-4.5 * dt));
    if (state.currentFanRadPerSec > 0.002) {
        fanBladesList.forEach(hub => {
            hub.rotation.x += dt * state.currentFanRadPerSec;
        });
    }

    // Update VR grab hover highlights, Desktop inspect hold, and dropped-prop landing gravity
    grabManager.update(dt, { isPresenting, desktopCamera: activeCamera });

    // Update VR controller ray hover feedback for Smart TV, Glass Door, and Wall Light Switch
    roomInteractables.update(isPresenting);

    // Sync InstancedMesh matrices & chair colliders only when a chair pivot actually moved/swiveled
    if (syncChairInstances()) {
        registerChairColliders();
    }

    // Keep 3D selection Box3 highlight tracking moving/rotating selected parts
    if (selectedEntry) {
        updateSelectionHighlight();
    }

    renderer.render(scene, activeCamera);

    if (!isPresenting) {
        updateSpatialTagPositions();
    }
}

renderer.setAnimationLoop(animate);
