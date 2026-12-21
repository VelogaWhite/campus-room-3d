import * as THREE from 'three';
import { CHAIR_CONFIG, MODEL_ASSETS } from './config.js';
import { createChairPerforationAlphaMap } from './textures.js';

/**
 * Creates a lightweight procedural yellow chair mesh used as an instant placeholder
 * while ./assets/models/chair.glb loads (and as an offline fallback).
 */
function createFallbackChairMesh(matChrome, sharedFallbackMats) {
    const fallbackGroup = new THREE.Group();
    fallbackGroup.name = 'Chair_Fallback_Procedural';

    const { matYellowPlastic, matYellowPerforated } = sharedFallbackMats;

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
 * - Extracts mesh parts + calibrated local matrices for THREE.InstancedMesh rendering
 */
function buildCalibratedChairData(gltfScene, envMapIntensity) {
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
    calibratedWrapper.updateWorldMatrix(true, true);

    // Exact pivot-local bounds for tight OBB highlight & camera focus
    const localBounds = new THREE.Box3().setFromObject(calibratedWrapper);

    // Collect every mesh (supports both single-mesh and multi-mesh GLBs)
    const meshParts = [];
    gltfScene.traverse(child => {
        if (!child.isMesh || !child.geometry) return;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach(mat => {
            if (!mat) return;
            if (mat.map) mat.map.colorSpace = THREE.SRGBColorSpace;
            if (mat.emissiveMap) mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
            if ('envMapIntensity' in mat) mat.envMapIntensity = envMapIntensity;
        });

        meshParts.push({
            geometry: child.geometry,
            material: child.material,
            localMatrix: child.matrixWorld.clone()
        });
    });

    return { meshParts, localBounds, scaledSize, scaleFactor };
}

/**
 * Creates 4 floor-anchored THREE.Group chair pivots around the conference table,
 * then loads ./assets/models/chair.glb once via GLTFLoader, calibrates it with
 * THREE.Box3, and renders all 4 chairs via THREE.InstancedMesh (1 draw call per
 * unique mesh part instead of 4 separate cloned subtrees) while preserving
 * per-chair pivot swiveling, raycasting selection, and tight OBB bounds.
 */
export function setupRoomChairs({
    scene,
    gltfLoader,
    matChrome,
    getEnvMapIntensity,
    onLoaded
}) {
    // Shared fallback materials for procedural placeholders (disposed once GLB loads)
    const fallbackAlphaMap = createChairPerforationAlphaMap();
    const sharedFallbackMats = {
        matYellowPlastic: new THREE.MeshStandardMaterial({
            color: 0xf7db17,
            roughness: 0.36,
            metalness: 0.02
        }),
        matYellowPerforated: new THREE.MeshStandardMaterial({
            color: 0xf7db17,
            roughness: 0.36,
            metalness: 0.02,
            alphaMap: fallbackAlphaMap,
            alphaTest: 0.5,
            side: THREE.DoubleSide
        })
    };

    const chairPivots = CHAIR_CONFIG.slots.map((slot, idx) => {
        const pivot = new THREE.Group();
        pivot.name = `Chair_${idx + 1}_Pivot`;
        pivot.position.set(slot.x, 0, slot.z);
        pivot.rotation.y = slot.rotY;
        pivot.userData.baseRotation = pivot.rotation.clone();
        pivot.userData.isGlbChair = false;
        pivot.userData.chairIndex = idx;

        // Instant lightweight placeholder while chair.glb loads
        const placeholder = createFallbackChairMesh(matChrome, sharedFallbackMats);
        pivot.userData.placeholder = placeholder;
        pivot.add(placeholder);

        scene.add(pivot);
        return pivot;
    });

    // Container holding the InstancedMesh(es) for all 4 chairs (included in raycasting)
    const chairInstancedGroup = new THREE.Group();
    chairInstancedGroup.name = 'Chairs_GLB_InstancedGroup';
    scene.add(chairInstancedGroup);

    const instancedParts = [];
    const _instanceMatrix = new THREE.Matrix4();
    const lastTransforms = chairPivots.map(() => new Float32Array(9));
    let hasSyncedOnce = false;

    /**
     * Checks if any chair pivot moved/swiveled and updates InstancedMesh matrices.
     * Zero GPU uploads on idle frames.
     */
    function syncInstances(force = false) {
        if (instancedParts.length === 0) return false;

        let dirty = force || !hasSyncedOnce;
        if (!dirty) {
            for (let i = 0; i < chairPivots.length; i++) {
                const p = chairPivots[i];
                const prev = lastTransforms[i];
                if (
                    prev[0] !== p.position.x || prev[1] !== p.position.y || prev[2] !== p.position.z ||
                    prev[3] !== p.rotation.x || prev[4] !== p.rotation.y || prev[5] !== p.rotation.z ||
                    prev[6] !== p.scale.x || prev[7] !== p.scale.y || prev[8] !== p.scale.z
                ) {
                    dirty = true;
                    break;
                }
            }
        }

        if (!dirty) return false;

        for (let i = 0; i < chairPivots.length; i++) {
            const p = chairPivots[i];
            p.updateMatrixWorld(true);

            const prev = lastTransforms[i];
            prev[0] = p.position.x; prev[1] = p.position.y; prev[2] = p.position.z;
            prev[3] = p.rotation.x; prev[4] = p.rotation.y; prev[5] = p.rotation.z;
            prev[6] = p.scale.x;    prev[7] = p.scale.y;    prev[8] = p.scale.z;

            for (let j = 0; j < instancedParts.length; j++) {
                const part = instancedParts[j];
                _instanceMatrix.multiplyMatrices(p.matrixWorld, part.localMatrix);
                part.instancedMesh.setMatrixAt(i, _instanceMatrix);
            }
        }

        for (let j = 0; j < instancedParts.length; j++) {
            const mesh = instancedParts[j].instancedMesh;
            mesh.instanceMatrix.needsUpdate = true;
            mesh.computeBoundingSphere();
        }

        hasSyncedOnce = true;
        return true;
    }

    gltfLoader.load(
        MODEL_ASSETS.chair,
        gltf => {
            const rawScene = gltf.scene || gltf.scenes[0];
            if (!rawScene) return;

            const envIntensity = typeof getEnvMapIntensity === 'function' ? getEnvMapIntensity() : 0.45;
            const { meshParts, localBounds, scaledSize, scaleFactor } = buildCalibratedChairData(rawScene, envIntensity);

            // Build one THREE.InstancedMesh per unique mesh part in the GLB
            meshParts.forEach((part, partIdx) => {
                const instMesh = new THREE.InstancedMesh(part.geometry, part.material, chairPivots.length);
                instMesh.name = `Chair_GLB_Instanced_${partIdx}`;
                instMesh.castShadow = true;
                instMesh.receiveShadow = true;
                instMesh.userData.chairInstancePivots = chairPivots;
                chairInstancedGroup.add(instMesh);

                instancedParts.push({
                    instancedMesh: instMesh,
                    localMatrix: part.localMatrix
                });
            });

            // Remove & dispose temporary procedural placeholders and store exact pivot-local bounds
            chairPivots.forEach(pivot => {
                if (pivot.userData.placeholder) {
                    const ph = pivot.userData.placeholder;
                    pivot.remove(ph);
                    ph.traverse(child => {
                        if (child.isMesh && child.geometry) child.geometry.dispose();
                    });
                    pivot.userData.placeholder = null;
                }
                pivot.userData.instancedLocalBox = localBounds.clone();
                pivot.userData.isGlbChair = true;
            });

            sharedFallbackMats.matYellowPlastic.dispose();
            sharedFallbackMats.matYellowPerforated.dispose();
            fallbackAlphaMap.dispose();

            syncInstances(true);

            if (typeof onLoaded === 'function') {
                onLoaded({ scaledSize, scaleFactor, url: MODEL_ASSETS.chair, instancedCount: chairPivots.length });
            }
        },
        undefined,
        err => {
            console.warn(`Could not load ${MODEL_ASSETS.chair}; keeping procedural fallback chairs.`, err);
        }
    );

    return { chairPivots, chairInstancedGroup, syncInstances };
}
