import * as THREE from 'three';
import { CHAIR_CONFIG, MODEL_ASSETS } from './config.js';
import { createChairPerforationAlphaMap } from './textures.js';

/**
 * Creates a lightweight procedural yellow chair mesh used as an instant placeholder
 * while ./assets/models/chair.glb loads (and as an offline fallback).
 */
function createFallbackChairMesh(matChrome) {
    const fallbackGroup = new THREE.Group();
    fallbackGroup.name = 'Chair_Fallback_Procedural';

    const alphaMap = createChairPerforationAlphaMap();
    const matYellowPlastic = new THREE.MeshStandardMaterial({
        color: 0xf7db17,
        roughness: 0.36,
        metalness: 0.02
    });
    const matYellowPerforated = new THREE.MeshStandardMaterial({
        color: 0xf7db17,
        roughness: 0.36,
        metalness: 0.02,
        alphaMap,
        alphaTest: 0.5,
        side: THREE.DoubleSide
    });

    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.032, 0.43), matYellowPlastic);
    seat.position.set(0, 0.45, 0.02);
    seat.castShadow = true;
    seat.receiveShadow = true;
    fallbackGroup.add(seat);

    const backGeo = new THREE.CylinderGeometry(0.32, 0.30, 0.44, 24, 1, true, Math.PI * 0.72, Math.PI * 0.56);
    const backrest = new THREE.Mesh(backGeo, matYellowPerforated);
    backrest.position.set(0, 0.69, 0.07);
    backrest.rotation.x = -0.10;
    backrest.castShadow = true;
    fallbackGroup.add(backrest);

    [-0.21, 0.21].forEach(rx => {
        const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.28, 8), matYellowPlastic);
        rib.position.set(rx, 0.54, -0.17);
        rib.rotation.x = -0.16;
        fallbackGroup.add(rib);
    });

    const legPositions = [
        [-0.19, -0.17, -0.06, -0.06],
        [0.19, -0.17, 0.06, -0.06],
        [-0.19, 0.19, -0.06, 0.06],
        [0.19, 0.19, 0.06, 0.06]
    ];
    legPositions.forEach(([lx, lz, rx, rz]) => {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.009, 0.45, 10), matChrome);
        leg.position.set(lx, 0.225, lz);
        leg.rotation.z = rx;
        leg.rotation.x = rz;
        leg.castShadow = true;
        fallbackGroup.add(leg);
    });

    return fallbackGroup;
}

/**
 * Calibrates a loaded chair GLB scene using THREE.Box3:
 * - Uniformly scales height to CHAIR_CONFIG.targetHeight
 * - Centers X and Z around 0 and rests bottom (min.y) cleanly on floor y = 0
 * - Applies CHAIR_CONFIG.modelYawOffset so the chair faces local +Z
 */
function buildCalibratedChairTemplate(gltfScene, envMapIntensity) {
    const calibratedWrapper = new THREE.Group();
    calibratedWrapper.name = 'Chair_GLB_Calibrated';

    // Apply model-level yaw offset before measuring so X/Z centering stays exact
    const orientGroup = new THREE.Group();
    orientGroup.rotation.y = CHAIR_CONFIG.modelYawOffset;
    orientGroup.add(gltfScene);
    calibratedWrapper.add(orientGroup);

    calibratedWrapper.updateWorldMatrix(true, true);
    const rawBox = new THREE.Box3().setFromObject(orientGroup);
    const rawSize = rawBox.getSize(new THREE.Vector3());
    const scaleFactor = rawSize.y > 0 ? CHAIR_CONFIG.targetHeight / rawSize.y : 1;

    orientGroup.scale.setScalar(scaleFactor);
    calibratedWrapper.updateWorldMatrix(true, true);

    const scaledBox = new THREE.Box3().setFromObject(orientGroup);
    const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
    const scaledSize = scaledBox.getSize(new THREE.Vector3());

    orientGroup.position.x -= scaledCenter.x;
    orientGroup.position.z -= scaledCenter.z;
    orientGroup.position.y -= scaledBox.min.y;

    // Configure shadows, SRGBColorSpace maps, and RoomEnvironment IBL
    gltfScene.traverse(child => {
        if (!child.isMesh) return;
        child.castShadow = true;
        child.receiveShadow = true;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach(mat => {
            if (!mat) return;
            if (mat.map) mat.map.colorSpace = THREE.SRGBColorSpace;
            if (mat.emissiveMap) mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
            if ('envMapIntensity' in mat) mat.envMapIntensity = envMapIntensity;
        });
    });

    return { template: calibratedWrapper, scaledSize, scaleFactor };
}

/**
 * Creates 4 floor-anchored THREE.Group chair pivots around the conference table,
 * then loads ./assets/models/chair.glb once via GLTFLoader, calibrates it with
 * THREE.Box3, and populates all 4 chair pivots with shared-resource clones.
 */
export function setupRoomChairs({
    scene,
    gltfLoader,
    matChrome,
    getEnvMapIntensity,
    onLoaded
}) {
    const chairPivots = CHAIR_CONFIG.slots.map((slot, idx) => {
        const pivot = new THREE.Group();
        pivot.name = `Chair_${idx + 1}_Pivot`;
        pivot.position.set(slot.x, 0, slot.z);
        pivot.rotation.y = slot.rotY;
        pivot.userData.baseRotation = pivot.rotation.clone();
        pivot.userData.isGlbChair = false;

        // Instant lightweight placeholder while chair.glb loads
        const placeholder = createFallbackChairMesh(matChrome);
        pivot.userData.placeholder = placeholder;
        pivot.add(placeholder);

        scene.add(pivot);
        return pivot;
    });

    gltfLoader.load(
        MODEL_ASSETS.chair,
        gltf => {
            const rawScene = gltf.scene || gltf.scenes[0];
            if (!rawScene) return;

            const envIntensity = typeof getEnvMapIntensity === 'function' ? getEnvMapIntensity() : 0.45;
            const { template, scaledSize, scaleFactor } = buildCalibratedChairTemplate(rawScene, envIntensity);

            chairPivots.forEach((pivot, idx) => {
                // Remove temporary placeholder mesh
                if (pivot.userData.placeholder) {
                    pivot.remove(pivot.userData.placeholder);
                    pivot.userData.placeholder = null;
                }
                // Share geometries & textures across all 4 chairs via clone(true)
                const instance = idx === 0 ? template : template.clone(true);
                pivot.add(instance);
                pivot.userData.isGlbChair = true;
            });

            if (typeof onLoaded === 'function') {
                onLoaded({ scaledSize, scaleFactor, url: MODEL_ASSETS.chair });
            }
        },
        undefined,
        err => {
            console.warn(`Could not load ${MODEL_ASSETS.chair}; keeping procedural fallback chairs.`, err);
        }
    );

    return chairPivots;
}
