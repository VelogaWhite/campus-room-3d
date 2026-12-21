import * as THREE from 'three';

/**
 * Central room dimensions, asset paths, chair layout slots, and camera presets.
 * Add additional .glb models under ./assets/models/ and register them here.
 */

export const MODEL_ASSETS = {
    chair: './assets/models/chair.glb',
    table: './assets/models/table.glb'
};

export const TABLE_CONFIG = {
    center: { x: 0.45, z: 0.35 },
    targetWidth: 1.46,       // Total width along X (matches seating layout)
    targetLength: 2.52,      // Total length along Z
    targetHeight: 0.758,     // Tabletop height in meters (matches GLB_PLACEMENTS.table.y)
    modelYawOffset: Math.PI / 2 // Rotate table.glb so its long axis aligns with Z
};

export const ROOM_DIMS = {
    width: 4.4,
    depth: 5.2,
    height: 3.0
};

export const ORTHO_FRUSTUM = 6.2;

/**
 * Chair calibration and seating layout around the modular conference table
 * (table center: x = 0.45, z = 0.35; width = 1.46m -> left edge -0.28, right edge +1.18).
 */
export const CHAIR_CONFIG = {
    targetHeight: 0.89,      // Target calibrated height in meters via THREE.Box3
    modelYawOffset: 0,       // Adjust by Math.PI if a chair GLB's front faces -Z instead of +Z
    slots: [
        { x: -0.38, z: -0.35, rotY: Math.PI / 2 + 0.12 },
        { x: -0.42, z: 0.72,  rotY: Math.PI / 2 - 0.18 },
        { x: 1.28,  z: -0.25, rotY: -Math.PI / 2 - 0.14 },
        { x: 1.30,  z: 0.85,  rotY: -Math.PI / 2 + 0.22 }
    ]
};

export const GLB_PLACEMENTS = {
    table: { targetSize: 0.65, position: new THREE.Vector3(0.45, 0.758, 0.35), label: 'Table' },
    floor: { targetSize: 1.60, position: new THREE.Vector3(0.45, 0.0, 0.35), label: 'Floor' }
};

export const CAMERA_PRESETS = {
    photo: {
        pos: new THREE.Vector3(-0.28, 1.48, 2.38),
        target: new THREE.Vector3(0.32, 1.18, -1.15),
        cutaway: false,
        projection: 'perspective',
        orthoZoom: 1.0
    },
    isometric: {
        pos: new THREE.Vector3(-5.2, 4.8, 5.4),
        target: new THREE.Vector3(0.2, 0.9, -0.3),
        cutaway: true,
        projection: 'isometric',
        orthoZoom: 1.0
    },
    seat: {
        pos: new THREE.Vector3(-0.32, 1.12, 0.72),
        target: new THREE.Vector3(0.42, 1.45, -1.96),
        cutaway: false,
        projection: 'perspective',
        orthoZoom: 1.45
    },
    whiteboard: {
        pos: new THREE.Vector3(0.65, 1.38, 0.25),
        target: new THREE.Vector3(-1.58, 1.24, -0.05),
        cutaway: false,
        projection: 'perspective',
        orthoZoom: 1.6
    },
    tvdoor: {
        pos: new THREE.Vector3(-0.45, 1.35, 0.55),
        target: new THREE.Vector3(1.15, 1.32, -1.95),
        cutaway: false,
        projection: 'perspective',
        orthoZoom: 1.45
    }
};
