import * as THREE from 'three';
import { MODEL_ASSETS, TABLE_CONFIG } from './config.js';

/**
 * Creates a lightweight procedural Honey Oak conference table used as an instant placeholder
 * while ./assets/models/table.glb loads (and as an offline fallback).
 */
function createFallbackTableMesh(matOak, tableLegMat) {
    const fallbackGroup = new THREE.Group();
    fallbackGroup.name = 'Table_Fallback_Procedural';

    const { targetWidth: w, targetLength: l, targetHeight: h } = TABLE_CONFIG;
    const topThickness = 0.036;
    const legHeight = h - topThickness;

    const top = new THREE.Mesh(new THREE.BoxGeometry(w, topThickness, l), matOak);
    top.position.set(0, h - topThickness / 2, 0);
    top.castShadow = true;
    top.receiveShadow = true;
    fallbackGroup.add(top);

    [-w / 2 + 0.09, w / 2 - 0.09].forEach(lx => {
        [-l / 2 + 0.12, l / 2 - 0.12].forEach(lz => {
            const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, legHeight, 12), tableLegMat);
            leg.position.set(lx, legHeight / 2, lz);
            leg.castShadow = true;
            fallbackGroup.add(leg);
        });
    });

    return fallbackGroup;
}

/**
 * Calibrates the loaded table.glb scene using THREE.Box3:
 * - Applies TABLE_CONFIG.modelYawOffset so the long side aligns with local Z
 * - Scales to match TABLE_CONFIG.targetWidth x targetHeight x targetLength
 * - Centers X and Z around 0 and rests bottom (min.y) cleanly on floor y = 0
 */
function buildCalibratedTable(gltfScene, envMapIntensity) {
    const calibratedWrapper = new THREE.Group();
    calibratedWrapper.name = 'Table_GLB_Calibrated';

    const orientGroup = new THREE.Group();
    orientGroup.rotation.y = TABLE_CONFIG.modelYawOffset;
    orientGroup.add(gltfScene);
    calibratedWrapper.add(orientGroup);

    calibratedWrapper.updateWorldMatrix(true, true);
    const rawBox = new THREE.Box3().setFromObject(orientGroup);
    const rawSize = rawBox.getSize(new THREE.Vector3());

    const scaleX = rawSize.x > 0 ? TABLE_CONFIG.targetWidth / rawSize.x : 1;
    const scaleY = rawSize.y > 0 ? TABLE_CONFIG.targetHeight / rawSize.y : 1;
    const scaleZ = rawSize.z > 0 ? TABLE_CONFIG.targetLength / rawSize.z : 1;

    orientGroup.scale.set(scaleX, scaleY, scaleZ);
    calibratedWrapper.updateWorldMatrix(true, true);

    const scaledBox = new THREE.Box3().setFromObject(orientGroup);
    const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
    const scaledSize = scaledBox.getSize(new THREE.Vector3());

    orientGroup.position.x -= scaledCenter.x;
    orientGroup.position.z -= scaledCenter.z;
    orientGroup.position.y -= scaledBox.min.y;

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

    return {
        tableModel: calibratedWrapper,
        scaledSize,
        scaleVec: new THREE.Vector3(scaleX, scaleY, scaleZ)
    };
}

/**
 * Builds a single large conference table group in the center of the room,
 * loads ./assets/models/table.glb via GLTFLoader, calibrates it with THREE.Box3,
 * and replaces the temporary procedural placeholder once loaded.
 */
export function setupRoomTable({
    scene,
    gltfLoader,
    matOak,
    getEnvMapIntensity,
    onLoaded
}) {
    const tableGroup = new THREE.Group();
    tableGroup.name = 'Conference_Table';
    tableGroup.position.set(TABLE_CONFIG.center.x, 0, TABLE_CONFIG.center.z);
    tableGroup.userData.isGlbTable = false;
    scene.add(tableGroup);

    const tableLegMat = new THREE.MeshStandardMaterial({ color: 0x373a40, roughness: 0.45, metalness: 0.6 });

    // Instant lightweight placeholder while table.glb loads
    const placeholder = createFallbackTableMesh(matOak, tableLegMat);
    tableGroup.userData.placeholder = placeholder;
    tableGroup.add(placeholder);

    gltfLoader.load(
        MODEL_ASSETS.table,
        gltf => {
            const rawScene = gltf.scene || gltf.scenes[0];
            if (!rawScene) return;

            const envIntensity = typeof getEnvMapIntensity === 'function' ? getEnvMapIntensity() : 0.45;
            const { tableModel, scaledSize, scaleVec } = buildCalibratedTable(rawScene, envIntensity);

            if (tableGroup.userData.placeholder) {
                const ph = tableGroup.userData.placeholder;
                tableGroup.remove(ph);
                ph.traverse(child => {
                    if (child.isMesh && child.geometry) child.geometry.dispose();
                });
                tableLegMat.dispose();
                tableGroup.userData.placeholder = null;
            }

            tableGroup.add(tableModel);
            tableGroup.userData.isGlbTable = true;

            if (typeof onLoaded === 'function') {
                onLoaded({ scaledSize, scaleVec, url: MODEL_ASSETS.table });
            }
        },
        undefined,
        err => {
            console.warn(`Could not load ${MODEL_ASSETS.table}; keeping procedural fallback table.`, err);
        }
    );

    return tableGroup;
}
