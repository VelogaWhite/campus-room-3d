import * as THREE from 'three';
import { COLLISION_CONFIG } from './config.js';

const _tmpBox = new THREE.Box3();
const _partBox = new THREE.Box3();
const _instMatrix = new THREE.Matrix4();
const _instWorldMatrix = new THREE.Matrix4();

/**
 * Computes a world-space THREE.Box3 for a single Object3D or array of Object3Ds.
 * Supports instanced pivot proxies storing `userData.instancedLocalBox`.
 * Never merges an entire InstancedMesh into one giant AABB (use registerInstancedObstacles instead).
 */
function computeWorldBounds(target, outBox) {
    outBox.makeEmpty();
    const list = Array.isArray(target) ? target : [target];

    for (const obj of list) {
        if (!obj) continue;
        if (obj.isInstancedMesh) {
            console.warn('[Collision] Skipping merged InstancedMesh in registerObstacle; use registerInstancedObstacles() instead.');
            continue;
        }
        obj.updateWorldMatrix(true, true);

        if (obj.userData && obj.userData.instancedLocalBox) {
            _partBox.copy(obj.userData.instancedLocalBox).applyMatrix4(obj.matrixWorld);
            outBox.union(_partBox);
        } else {
            _partBox.setFromObject(obj);
            if (!_partBox.isEmpty()) {
                outBox.union(_partBox);
            }
        }
    }

    return outBox;
}

/**
 * Lightweight 2D XZ collision system (Circle vs AABB + Room Inner Bounds)
 * shared by both Desktop movement and WebXR VR locomotion.
 */
export function createCollisionSystem({
    scene,
    roomBounds = COLLISION_CONFIG.innerRoomBounds,
    defaultRadius = COLLISION_CONFIG.playerRadius,
    iterations = COLLISION_CONFIG.solverIterations,
    debugVisible = COLLISION_CONFIG.debugVisible
} = {}) {
    const obstacles = new Map(); // id -> { id, label, minX, maxX, minZ, maxZ, height }

    // --- Toggleable Debug Wireframe Visualizer ---
    const debugGroup = new THREE.Group();
    debugGroup.name = 'Collision_Debug_Visuals';
    debugGroup.visible = Boolean(debugVisible);
    if (scene) scene.add(debugGroup);

    const staticDebugGroup = new THREE.Group();
    staticDebugGroup.name = 'Collision_Debug_Boxes';
    debugGroup.add(staticDebugGroup);

    // Player footprint ring on floor (y = 0.03)
    const ringPoints = [];
    const ringSegments = 32;
    for (let i = 0; i <= ringSegments; i++) {
        const theta = (i / ringSegments) * Math.PI * 2;
        ringPoints.push(new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta)));
    }
    const playerRing = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(ringPoints),
        new THREE.LineBasicMaterial({ color: 0x4ade80, depthTest: false })
    );
    playerRing.position.set(0, 0.03, 0);
    playerRing.scale.set(defaultRadius, 1, defaultRadius);
    playerRing.renderOrder = 998;
    debugGroup.add(playerRing);

    let debugDirty = true;

    function createWireframeBox(minX, maxX, minZ, maxZ, height, colorHex, yBase = 0.01) {
        const sx = Math.max(maxX - minX, 0.01);
        const sz = Math.max(maxZ - minZ, 0.01);
        const sy = Math.max(height, 0.08);
        const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(sx, sy, sz));
        const mat = new THREE.LineBasicMaterial({
            color: colorHex,
            transparent: true,
            opacity: 0.9
        });
        const line = new THREE.LineSegments(edges, mat);
        line.position.set((minX + maxX) / 2, yBase + sy / 2, (minZ + maxZ) / 2);
        line.renderOrder = 995;
        return line;
    }

    function rebuildDebugVisuals() {
        // Dispose old debug geometries/materials cleanly
        while (staticDebugGroup.children.length > 0) {
            const child = staticDebugGroup.children[0];
            staticDebugGroup.remove(child);
            if (child.geometry) child.geometry.dispose();
            if (child.material) child.material.dispose();
        }

        // 1. Room inner wall boundary (cyan)
        staticDebugGroup.add(
            createWireframeBox(
                roomBounds.minX,
                roomBounds.maxX,
                roomBounds.minZ,
                roomBounds.maxZ,
                2.8,
                0x22d3ee,
                0.01
            )
        );

        // 2. Effective player-center boundary inset by playerRadius (soft teal floor strip)
        staticDebugGroup.add(
            createWireframeBox(
                roomBounds.minX + defaultRadius,
                roomBounds.maxX - defaultRadius,
                roomBounds.minZ + defaultRadius,
                roomBounds.maxZ - defaultRadius,
                0.04,
                0x38bdf8,
                0.015
            )
        );

        // 3. Registered obstacle AABBs (coral red)
        obstacles.forEach(obs => {
            staticDebugGroup.add(
                createWireframeBox(
                    obs.minX,
                    obs.maxX,
                    obs.minZ,
                    obs.maxZ,
                    obs.height,
                    0xfb7185,
                    0.01
                )
            );
        });

        debugDirty = false;
    }

    /**
     * Registers or updates a solid obstacle's 2D XZ AABB from an Object3D (or array of Object3Ds).
     * Positive `padding` expands the collider; negative `padding` insets it to keep walkways navigable.
     * Supports separate `paddingX` / `paddingZ` overrides.
     */
    function registerObstacle(id, objectOrList, options = {}) {
        computeWorldBounds(objectOrList, _tmpBox);
        if (_tmpBox.isEmpty()) return null;

        const padX = options.paddingX ?? options.padding ?? 0;
        const padZ = options.paddingZ ?? options.padding ?? 0;

        let minX = _tmpBox.min.x - padX;
        let maxX = _tmpBox.max.x + padX;
        let minZ = _tmpBox.min.z - padZ;
        let maxZ = _tmpBox.max.z + padZ;

        // Prevent inverted AABB if inset exceeds half-size
        if (minX > maxX) {
            const mid = (minX + maxX) / 2;
            minX = mid - 0.02;
            maxX = mid + 0.02;
        }
        if (minZ > maxZ) {
            const mid = (minZ + maxZ) / 2;
            minZ = mid - 0.02;
            maxZ = mid + 0.02;
        }

        const height = Math.min(Math.max(_tmpBox.max.y, 0.35), 2.4);
        const entry = {
            id,
            label: options.label || id,
            minX,
            maxX,
            minZ,
            maxZ,
            height
        };

        obstacles.set(id, entry);
        debugDirty = true;
        if (debugGroup.visible) rebuildDebugVisuals();
        return entry;
    }

    /**
     * Registers individual 2D XZ AABBs for every instance inside one or more THREE.InstancedMesh objects
     * (e.g., chairInstancedGroup). Computes each instance's world AABB individually via
     * `geometry.boundingBox` transformed by `mesh.matrixWorld * instanceMatrix` so walkable space
     * between instances is never merged into a single giant box.
     */
    function registerInstancedObstacles(idPrefix, rootOrMesh, options = {}) {
        const instMeshes = [];
        if (rootOrMesh) {
            rootOrMesh.updateWorldMatrix(true, true);
            rootOrMesh.traverse(child => {
                if (child.isInstancedMesh && child.geometry && child.count > 0) {
                    if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
                    instMeshes.push(child);
                }
            });
        }
        if (instMeshes.length === 0) return [];

        const instanceCount = instMeshes[0].count;
        const padX = options.paddingX ?? options.padding ?? 0;
        const padZ = options.paddingZ ?? options.padding ?? 0;
        const registered = [];

        for (let i = 0; i < instanceCount; i++) {
            _tmpBox.makeEmpty();
            for (const mesh of instMeshes) {
                if (i >= mesh.count || !mesh.geometry.boundingBox) continue;
                mesh.getMatrixAt(i, _instMatrix);
                _instWorldMatrix.multiplyMatrices(mesh.matrixWorld, _instMatrix);
                _partBox.copy(mesh.geometry.boundingBox).applyMatrix4(_instWorldMatrix);
                _tmpBox.union(_partBox);
            }
            if (_tmpBox.isEmpty()) continue;

            let minX = _tmpBox.min.x - padX;
            let maxX = _tmpBox.max.x + padX;
            let minZ = _tmpBox.min.z - padZ;
            let maxZ = _tmpBox.max.z + padZ;

            if (minX > maxX) {
                const mid = (minX + maxX) / 2;
                minX = mid - 0.02;
                maxX = mid + 0.02;
            }
            if (minZ > maxZ) {
                const mid = (minZ + maxZ) / 2;
                minZ = mid - 0.02;
                maxZ = mid + 0.02;
            }

            const id = `${idPrefix}_${i + 1}`;
            const label = options.labelPrefix ? `${options.labelPrefix} #${i + 1}` : id;
            const height = Math.min(Math.max(_tmpBox.max.y, 0.35), 2.4);
            const entry = { id, label, minX, maxX, minZ, maxZ, height };
            obstacles.set(id, entry);
            registered.push(entry);
        }

        debugDirty = true;
        if (debugGroup.visible) rebuildDebugVisuals();
        return registered;
    }

    /** Logs roomBounds and all registered obstacle AABBs cleanly to console */
    let hasLoggedOnce = false;
    function logSummary(tag = 'Collision Bounds') {
        const rows = Array.from(obstacles.values()).map(o => ({
            id: o.id,
            label: o.label,
            minX: +o.minX.toFixed(3),
            maxX: +o.maxX.toFixed(3),
            minZ: +o.minZ.toFixed(3),
            maxZ: +o.maxZ.toFixed(3),
            widthX: +(o.maxX - o.minX).toFixed(3),
            depthZ: +(o.maxZ - o.minZ).toFixed(3)
        }));
        console.info(
            `[Collision] ${tag} | roomBounds: X[${roomBounds.minX.toFixed(2)}, ${roomBounds.maxX.toFixed(2)}] ` +
            `Z[${roomBounds.minZ.toFixed(2)}, ${roomBounds.maxZ.toFixed(2)}] | playerRadius: ${defaultRadius}m | obstacles: ${rows.length}`
        );
        console.table(rows);
        hasLoggedOnce = true;
    }

    function logSummaryOnce(tag = 'Collision Bounds') {
        if (!hasLoggedOnce) logSummary(tag);
    }

    /** Registers or updates a manual 2D XZ AABB obstacle directly */
    function registerBounds(id, { minX, maxX, minZ, maxZ, height = 1.0, label = id }) {
        const entry = { id, label, minX, maxX, minZ, maxZ, height };
        obstacles.set(id, entry);
        debugDirty = true;
        if (debugGroup.visible) rebuildDebugVisuals();
        return entry;
    }

    function removeObstacle(id) {
        if (obstacles.delete(id)) {
            debugDirty = true;
            if (debugGroup.visible) rebuildDebugVisuals();
        }
    }

    /**
     * Resolves 2D XZ Circle-vs-AABB collisions against all registered obstacles
     * and clamps the position inside the room's inner wall boundaries.
     * Runs multiple solver iterations so corners slide cleanly without snagging.
     */
    function resolveCollision(startX, startZ, radius = defaultRadius) {
        let x = startX;
        let z = startZ;
        let collided = false;

        const rSq = radius * radius;
        const clampMinX = roomBounds.minX + radius;
        const clampMaxX = roomBounds.maxX - radius;
        const clampMinZ = roomBounds.minZ + radius;
        const clampMaxZ = roomBounds.maxZ - radius;

        for (let iter = 0; iter < iterations; iter++) {
            // a) Circle vs every AABB obstacle (minimum-penetration push-out)
            obstacles.forEach(obs => {
                const closestX = THREE.MathUtils.clamp(x, obs.minX, obs.maxX);
                const closestZ = THREE.MathUtils.clamp(z, obs.minZ, obs.maxZ);
                const diffX = x - closestX;
                const diffZ = z - closestZ;
                const distSq = diffX * diffX + diffZ * diffZ;

                if (distSq > 1e-10) {
                    if (distSq < rSq) {
                        const dist = Math.sqrt(distSq);
                        const overlap = radius - dist;
                        x += (diffX / dist) * overlap;
                        z += (diffZ / dist) * overlap;
                        collided = true;
                    }
                } else {
                    // Circle center is strictly inside (or on edge of) the AABB:
                    // push out through the nearest face
                    const dLeft = x - obs.minX;
                    const dRight = obs.maxX - x;
                    const dBack = z - obs.minZ;
                    const dFront = obs.maxZ - z;
                    const minFace = Math.min(dLeft, dRight, dBack, dFront);

                    if (minFace === dLeft) {
                        x = obs.minX - radius;
                    } else if (minFace === dRight) {
                        x = obs.maxX + radius;
                    } else if (minFace === dBack) {
                        z = obs.minZ - radius;
                    } else {
                        z = obs.maxZ + radius;
                    }
                    collided = true;
                }
            });

            // b) Clamp strictly inside inner room boundaries
            const clampedX = THREE.MathUtils.clamp(x, clampMinX, clampMaxX);
            const clampedZ = THREE.MathUtils.clamp(z, clampMinZ, clampMaxZ);
            if (clampedX !== x || clampedZ !== z) {
                x = clampedX;
                z = clampedZ;
                collided = true;
            }
        }

        // Final guaranteed room-boundary clamp (also guards against NaN/Infinity)
        if (!Number.isFinite(x)) x = (clampMinX + clampMaxX) / 2;
        if (!Number.isFinite(z)) z = (clampMinZ + clampMaxZ) / 2;
        const finalX = THREE.MathUtils.clamp(x, clampMinX, clampMaxX);
        const finalZ = THREE.MathUtils.clamp(z, clampMinZ, clampMaxZ);
        if (finalX !== x || finalZ !== z) {
            x = finalX;
            z = finalZ;
            collided = true;
        }

        return {
            x,
            z,
            dx: x - startX,
            dz: z - startZ,
            collided
        };
    }

    function updateDebugPlayerPos(x, z, radius = defaultRadius) {
        if (!debugGroup.visible) return;
        playerRing.position.set(x, 0.03, z);
        playerRing.scale.set(radius, 1, radius);
    }

    function setDebugVisible(visible) {
        debugGroup.visible = Boolean(visible);
        if (debugGroup.visible && debugDirty) {
            rebuildDebugVisuals();
        }
        return debugGroup.visible;
    }

    function toggleDebug() {
        return setDebugVisible(!debugGroup.visible);
    }

    if (debugGroup.visible) {
        rebuildDebugVisuals();
    }

    return {
        roomBounds,
        defaultRadius,
        obstacles,
        debugGroup,
        registerObstacle,
        registerInstancedObstacles,
        registerBounds,
        removeObstacle,
        resolveCollision,
        updateDebugPlayerPos,
        setDebugVisible,
        toggleDebug,
        logSummary,
        logSummaryOnce,
        isDebugVisible: () => debugGroup.visible
    };
}
