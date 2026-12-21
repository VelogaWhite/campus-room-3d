import * as THREE from 'three';

/**
 * Central room dimensions, asset paths, chair layout slots, and camera presets.
 * Add additional .glb models under ./assets/models/ and register them here.
 */

export const MODEL_ASSETS = {
    chair: './assets/models/chair.glb',
    table: './assets/models/table.glb',
    toothbrush: './assets/models/toothbrush.glb'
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

/**
 * Interior walk/camera boundary derived from ROOM_DIMS (4.4m x 5.2m, centered at 0,0)
 * with 0.35m wall clearance and 0.45m back-wall/column clearance.
 * Shared by desktop focus clamping and WebXR VR locomotion.
 */
export const ROOM_BOUNDS = {
    minX: -(ROOM_DIMS.width / 2) + 0.35,  // -1.85m
    maxX: (ROOM_DIMS.width / 2) - 0.35,   // +1.85m
    minY: 0.75,
    maxY: 2.55,
    minZ: -(ROOM_DIMS.depth / 2) + 0.45,  // -2.15m
    maxZ: (ROOM_DIMS.depth / 2) - 0.35    // +2.25m
};

/**
 * Shared 2D XZ Circle-vs-AABB collision configuration (1 unit = 1 meter).
 * Inner room walls include ~4cm trim/frame offset; playerRadius = 0.25m (0.50m body width)
 * keeps all 4 aisles around the conference table comfortably navigable.
 */
export const COLLISION_CONFIG = {
    playerRadius: 0.25,
    solverIterations: 3,
    wallTrim: 0.04,
    innerRoomBounds: {
        minX: -(ROOM_DIMS.width / 2) + 0.04,  // -2.16m
        maxX: (ROOM_DIMS.width / 2) - 0.04,   // +2.16m
        minZ: -(ROOM_DIMS.depth / 2) + 0.04,  // -2.56m
        maxZ: (ROOM_DIMS.depth / 2) - 0.04    // +2.56m
    },
    desktopMoveSpeed: 2.2,  // WASD / Arrow-key walk speed on desktop (m/s)
    debugVisible: false     // Toggle at runtime with 'C' key on desktop
};

/**
 * WebXR VR locomotion, snap-turn, and controller configuration (1 unit = 1 meter).
 */
export const XR_CONFIG = {
    moveSpeed: 1.8,                 // Smooth walk speed in m/s (left thumbstick)
    snapTurnAngle: Math.PI / 6,     // 30° snap turn (right thumbstick)
    stickDeadzone: 0.18,            // Ignore small thumbstick drift
    snapTurnThreshold: 0.65,        // Stick deflection to trigger a snap turn
    snapTurnResetThreshold: 0.30,   // Stick must return below this before next turn
    controllerRayLength: 3.5        // Visual laser ray length in meters
};

/**
 * Grabbable prop placement, VR grab detection, and landing gravity configuration.
 */
export const GRAB_CONFIG = {
    toothbrush: {
        targetLength: 0.19,                   // 19 cm realistic toothbrush length
        tableOffset: { x: -0.45, z: 0.92 },   // Front-left of tabletop (reachable in VR & visible in Photo Angle)
        restYaw: 0.42                         // Slight natural diagonal angle on tabletop
    },
    proximityRadius: 0.22,        // Direct hand proximity grab radius (meters)
    maxRayGrabDistance: 3.5,      // Maximum raycast grab distance (meters)
    raySnapRadius: 0.065,         // Forgiving ray-to-sphere radius for slim props like a toothbrush
    gravity: 9.81,                // Drop gravity acceleration (m/s^2)
    desktopHoldDistance: 0.42     // Distance in front of desktop camera when inspecting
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
