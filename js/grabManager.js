import * as THREE from 'three';
import { COLLISION_CONFIG, GRAB_CONFIG, MODEL_ASSETS, TABLE_CONFIG } from './config.js';

const _raycaster = new THREE.Raycaster();
const _tempMatrix = new THREE.Matrix4();
const _ctrlWorldPos = new THREE.Vector3();
const _ctrlRayDir = new THREE.Vector3();
const _propBox = new THREE.Box3();
const _propSphere = new THREE.Sphere();
const _tableBox = new THREE.Box3();
const _closestRayPt = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _targetHoldPos = new THREE.Vector3();
const _targetFlatQuat = new THREE.Quaternion();
const _eulerYXZ = new THREE.Euler(0, 0, 0, 'YXZ');

const HOVER_TINT = new THREE.Color(0xf59e0b);

/**
 * Calibrates a grabbable prop GLB so:
 * - Its longest dimension equals `targetLength` (e.g., 0.19m for toothbrush)
 * - It lies flat horizontally (if longest axis is Y, lays it down 90 deg around X)
 * - X and Z are centered at 0 and bottom (min.y) rests cleanly at local y = 0
 */
function buildCalibratedPropModel(gltfScene, targetLength, envMapIntensity) {
    const wrapper = new THREE.Group();
    wrapper.name = 'Grabbable_Prop_Calibrated';

    const orientGroup = new THREE.Group();
    orientGroup.add(gltfScene);
    wrapper.add(orientGroup);

    wrapper.updateWorldMatrix(true, true);
    const initialBox = new THREE.Box3().setFromObject(orientGroup);
    const initialSize = initialBox.getSize(new THREE.Vector3());

    // Ensure slim vertical props lie flat horizontally on the table surface
    if (initialSize.y > initialSize.x && initialSize.y > initialSize.z) {
        orientGroup.rotation.x = Math.PI / 2;
        wrapper.updateWorldMatrix(true, true);
    }

    const rawBox = new THREE.Box3().setFromObject(orientGroup);
    const rawSize = rawBox.getSize(new THREE.Vector3());
    const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z);
    const scaleFactor = maxDim > 0 ? targetLength / maxDim : 1;

    orientGroup.scale.setScalar(scaleFactor);
    wrapper.updateWorldMatrix(true, true);

    const scaledBox = new THREE.Box3().setFromObject(orientGroup);
    const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
    const scaledSize = scaledBox.getSize(new THREE.Vector3());

    orientGroup.position.x -= scaledCenter.x;
    orientGroup.position.z -= scaledCenter.z;
    orientGroup.position.y -= scaledBox.min.y;
    wrapper.updateWorldMatrix(true, true);

    const materialRecords = [];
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
            if (mat.emissive) {
                materialRecords.push({
                    material: mat,
                    baseEmissive: mat.emissive.clone(),
                    baseEmissiveIntensity: mat.emissiveIntensity ?? 1
                });
            }
        });
    });

    return { model: wrapper, scaledSize, scaleFactor, materialRecords };
}

/**
 * Creates a subtle floor/table hover ring indicator around a grabbable prop.
 */
function createHoverRing(radius) {
    const ringGeo = new THREE.RingGeometry(radius * 0.82, radius, 28);
    const ringMat = new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.002;
    ring.visible = false;
    ring.userData.isHoverIndicator = true;
    return ring;
}

/**
 * WebXR Grab & Interact Manager (+ Desktop Pick-Up / Inspect / Reset support).
 * Grabbable props are deliberately excluded from `collision.js` so they never block player movement.
 */
export function createGrabManager({
    scene,
    gltfLoader,
    tableGroup,
    getEnvMapIntensity,
    onPropLoaded,
    onStateChange
}) {
    const props = []; // Array of grabbable prop descriptors
    const attachedControllers = [];
    const hoveredByController = new Map(); // controller -> prop | null
    let desktopHeldProp = null;
    let desktopInspectSpin = 0;

    /** Computes exact world-space tabletop bounding box from the live tableGroup */
    function getTableWorldBox(outBox) {
        if (tableGroup) {
            tableGroup.updateWorldMatrix(true, true);
            outBox.setFromObject(tableGroup);
            if (!outBox.isEmpty()) return outBox;
        }
        // Fallback from TABLE_CONFIG if tableGroup is empty
        const hw = TABLE_CONFIG.targetWidth / 2;
        const hl = TABLE_CONFIG.targetLength / 2;
        outBox.min.set(TABLE_CONFIG.center.x - hw, 0, TABLE_CONFIG.center.z - hl);
        outBox.max.set(TABLE_CONFIG.center.x + hw, TABLE_CONFIG.targetHeight, TABLE_CONFIG.center.z + hl);
        return outBox;
    }

    /** Computes the exact landing surface Y (table top if over table, otherwise floor y = 0) */
    function computeLandingSurface(worldX, worldZ, currentBottomY) {
        getTableWorldBox(_tableBox);
        const overTableXZ =
            worldX >= _tableBox.min.x + 0.02 &&
            worldX <= _tableBox.max.x - 0.02 &&
            worldZ >= _tableBox.min.z + 0.02 &&
            worldZ <= _tableBox.max.z - 0.02;

        // Land on the table surface if dropped over the tabletop (or slightly dipping into its top)
        if (overTableXZ && currentBottomY >= _tableBox.max.y - 0.12) {
            return { y: _tableBox.max.y, surface: 'table' };
        }
        return { y: 0, surface: 'floor' };
    }

    /** Updates hover highlight tint and indicator ring for a prop */
    function setPropHovered(prop, isHovered) {
        if (prop.isHovered === isHovered) return;
        prop.isHovered = isHovered;

        const showHighlight = isHovered && !prop.heldBy && desktopHeldProp !== prop;
        if (prop.hoverRing) {
            prop.hoverRing.visible = showHighlight;
        }
        prop.materialRecords.forEach(rec => {
            if (showHighlight) {
                rec.material.emissive.copy(HOVER_TINT);
                rec.material.emissiveIntensity = 0.36;
            } else {
                rec.material.emissive.copy(rec.baseEmissive);
                rec.material.emissiveIntensity = rec.baseEmissiveIntensity;
            }
        });
    }

    /** Places a prop cleanly back onto its default tabletop rest pose */
    function resetPropToTable(prop, { silent = false } = {}) {
        if (!prop) return;

        // Detach cleanly if currently held
        if (prop.heldBy) {
            prop.heldBy.userData.heldProp = null;
            prop.heldBy = null;
            scene.attach(prop.root);
        }
        if (desktopHeldProp === prop) {
            desktopHeldProp = null;
        }

        getTableWorldBox(_tableBox);
        const cx = (_tableBox.min.x + _tableBox.max.x) / 2;
        const cz = (_tableBox.min.z + _tableBox.max.z) / 2;

        prop.root.position.set(
            cx + prop.tableOffset.x,
            _tableBox.max.y,
            cz + prop.tableOffset.z
        );
        prop.root.rotation.set(0, prop.restYaw, 0);
        prop.velocityY = 0;
        prop.isFalling = false;
        prop.restingSurface = 'table';
        prop.root.updateMatrixWorld(true);

        setPropHovered(prop, false);
        if (!silent && typeof onStateChange === 'function') onStateChange(prop);
    }

    /** Re-snaps any resting tabletop props to the exact table max.y once table.glb loads */
    function syncTableSurface() {
        getTableWorldBox(_tableBox);
        props.forEach(prop => {
            if (!prop.heldBy && desktopHeldProp !== prop && !prop.isFalling && prop.restingSurface === 'table') {
                prop.root.position.y = _tableBox.max.y;
                prop.root.updateMatrixWorld(true);
            }
        });
    }

    /** Loads a grabbable GLB prop and places it flat on top of the conference table */
    function registerGrabbableGLB({
        id,
        name,
        url,
        targetLength,
        tableOffset,
        restYaw = 0
    }) {
        const root = new THREE.Group();
        root.name = `Grabbable_${id}`;
        scene.add(root);

        const prop = {
            id,
            name,
            url,
            root,
            tableOffset,
            restYaw,
            loaded: false,
            scaledSize: new THREE.Vector3(targetLength, 0.02, 0.02),
            materialRecords: [],
            hoverRing: null,
            isHovered: false,
            heldBy: null,        // XR controller currently holding this prop
            isFalling: false,
            velocityY: 0,
            landingY: 0,
            landingSurface: 'table',
            targetFlatQuat: new THREE.Quaternion(),
            restingSurface: 'table'
        };

        props.push(prop);
        // Silent initial placement so startup callbacks never fire before main.js finishes initializing
        resetPropToTable(prop, { silent: true });

        gltfLoader.load(
            url,
            gltf => {
                const rawScene = gltf.scene || gltf.scenes[0];
                if (!rawScene) return;

                const envIntensity = typeof getEnvMapIntensity === 'function' ? getEnvMapIntensity() : 0.45;
                const { model, scaledSize, materialRecords } = buildCalibratedPropModel(
                    rawScene,
                    targetLength,
                    envIntensity
                );

                root.add(model);
                prop.scaledSize.copy(scaledSize);
                prop.materialRecords = materialRecords;
                prop.loaded = true;

                const ringRadius = Math.max(scaledSize.x, scaledSize.z) * 0.62;
                const hoverRing = createHoverRing(ringRadius);
                root.add(hoverRing);
                prop.hoverRing = hoverRing;

                // Ensure it sits cleanly flush on the live table top surface
                if (!prop.heldBy && desktopHeldProp !== prop && prop.restingSurface === 'table') {
                    resetPropToTable(prop, { silent: true });
                }

                if (typeof onPropLoaded === 'function') {
                    onPropLoaded(prop);
                }
            },
            undefined,
            err => {
                console.warn(`Could not load grabbable prop ${url}:`, err);
            }
        );

        return prop;
    }

    /** Finds the best grabbable prop for a VR controller via proximity first, then raycast */
    function findTargetPropForController(controller) {
        if (!controller || props.length === 0) return null;

        controller.updateMatrixWorld(true);
        _ctrlWorldPos.setFromMatrixPosition(controller.matrixWorld);

        // 1. Direct Proximity Check (hand near prop)
        let nearestProp = null;
        let nearestDist = GRAB_CONFIG.proximityRadius;

        for (const prop of props) {
            if (!prop.loaded) continue;
            prop.root.updateMatrixWorld(true);
            _propBox.setFromObject(prop.root);
            if (_propBox.isEmpty()) continue;

            _propBox.getBoundingSphere(_propSphere);
            const dist = _ctrlWorldPos.distanceTo(_propSphere.center) - _propSphere.radius;
            if (dist <= nearestDist) {
                nearestDist = dist;
                nearestProp = prop;
            }
        }
        if (nearestProp) return nearestProp;

        // 2. Controller Raycast Check (exact mesh hit + forgiving ray-to-sphere fallback for slim props)
        _tempMatrix.identity().extractRotation(controller.matrixWorld);
        _ctrlRayDir.set(0, 0, -1).applyMatrix4(_tempMatrix).normalize();
        _raycaster.ray.origin.copy(_ctrlWorldPos);
        _raycaster.ray.direction.copy(_ctrlRayDir);
        _raycaster.near = 0.01;
        _raycaster.far = GRAB_CONFIG.maxRayGrabDistance;

        const propRoots = props.filter(p => p.loaded).map(p => p.root);
        const hits = _raycaster.intersectObjects(propRoots, true);
        for (const hit of hits) {
            if (hit.object.userData && hit.object.userData.isHoverIndicator) continue;
            let cur = hit.object;
            while (cur) {
                const match = props.find(p => p.root === cur);
                if (match) return match;
                cur = cur.parent;
            }
        }

        // Forgiving ray proximity pass for thin props (e.g. 1.3cm wide toothbrush in emulator)
        let bestRayProp = null;
        let bestRayDist = GRAB_CONFIG.maxRayGrabDistance;

        for (const prop of props) {
            if (!prop.loaded) continue;
            _propBox.setFromObject(prop.root);
            if (_propBox.isEmpty()) continue;
            _propBox.getBoundingSphere(_propSphere);

            _raycaster.ray.closestPointToPoint(_propSphere.center, _closestRayPt);
            const alongRayDist = _ctrlWorldPos.distanceTo(_closestRayPt);
            const toCenterDist = _closestRayPt.distanceTo(_propSphere.center);

            if (
                alongRayDist <= bestRayDist &&
                toCenterDist <= _propSphere.radius + GRAB_CONFIG.raySnapRadius
            ) {
                bestRayDist = alongRayDist;
                bestRayProp = prop;
            }
        }

        return bestRayProp;
    }

    /** Grabs a prop with the given VR controller (cleanly transferring if held by the other hand) */
    function grabPropWithController(prop, controller) {
        if (!prop || !controller) return;

        // Release from Desktop inspect mode if active
        if (desktopHeldProp === prop) {
            desktopHeldProp = null;
        }

        // Transfer cleanly if currently held by the other VR controller
        if (prop.heldBy && prop.heldBy !== controller) {
            prop.heldBy.userData.heldProp = null;
            setControllerRayVisibility(prop.heldBy, true);
        }

        prop.isFalling = false;
        prop.velocityY = 0;
        prop.restingSurface = 'hand';
        setPropHovered(prop, false);

        // Attach to controller without snapping/jumping (preserves exact world transform)
        controller.updateMatrixWorld(true);
        controller.attach(prop.root);

        prop.heldBy = controller;
        controller.userData.heldProp = prop;
        setControllerRayVisibility(controller, false);

        if (typeof onStateChange === 'function') onStateChange(prop);
    }

    /** Initiates gravity landing from a prop's current world pose */
    function startDropPhysics(prop) {
        // Clamp XZ strictly inside room walls so a prop cannot drop into the void
        const bounds = COLLISION_CONFIG.innerRoomBounds;
        const margin = 0.12;
        prop.root.position.x = THREE.MathUtils.clamp(prop.root.position.x, bounds.minX + margin, bounds.maxX - margin);
        prop.root.position.z = THREE.MathUtils.clamp(prop.root.position.z, bounds.minZ + margin, bounds.maxZ - margin);

        prop.root.updateMatrixWorld(true);
        _propBox.setFromObject(prop.root);
        const currentBottomY = _propBox.isEmpty() ? prop.root.position.y : _propBox.min.y;

        const landing = computeLandingSurface(prop.root.position.x, prop.root.position.z, currentBottomY);
        prop.landingY = landing.y;
        prop.landingSurface = landing.surface;

        // Preserve world yaw while gently leveling pitch/roll flat upon landing
        _eulerYXZ.setFromQuaternion(prop.root.quaternion, 'YXZ');
        prop.targetFlatQuat.setFromEuler(new THREE.Euler(0, _eulerYXZ.y, 0, 'YXZ'));

        // If released already below surface (e.g. hand dipped into table), lift immediately onto surface
        if (prop.root.position.y <= prop.landingY + 0.004) {
            prop.root.position.y = prop.landingY;
            prop.root.quaternion.copy(prop.targetFlatQuat);
            prop.velocityY = 0;
            prop.isFalling = false;
            prop.restingSurface = prop.landingSurface;
        } else {
            prop.velocityY = 0;
            prop.isFalling = true;
            prop.restingSurface = 'air';
        }
    }

    /** Releases any prop held by the given VR controller and starts gravity landing */
    function releaseFromController(controller) {
        if (!controller || !controller.userData.heldProp) return;

        const prop = controller.userData.heldProp;
        controller.userData.heldProp = null;
        prop.heldBy = null;
        setControllerRayVisibility(controller, true);

        // Re-parent back to scene preserving world transform
        scene.attach(prop.root);
        startDropPhysics(prop);

        if (typeof onStateChange === 'function') onStateChange(prop);
    }

    function setControllerRayVisibility(controller, visible) {
        const rayObj = controller.getObjectByName('XR_Controller_Ray');
        if (rayObj) rayObj.visible = visible;
    }

    /** Binds Grip (squeeze) and Trigger (select, emulator fallback) events on VR controllers */
    function attachVRControllers(controllers) {
        controllers.forEach(controller => {
            if (attachedControllers.includes(controller)) return;
            attachedControllers.push(controller);
            hoveredByController.set(controller, null);

            const tryGrab = buttonName => {
                if (controller.userData.heldProp) return;
                const target = findTargetPropForController(controller);
                if (target) {
                    controller.userData.grabButton = buttonName;
                    grabPropWithController(target, controller);
                }
            };

            const tryRelease = buttonName => {
                if (!controller.userData.heldProp) return;
                if (buttonName && controller.userData.grabButton && controller.userData.grabButton !== buttonName) {
                    return;
                }
                controller.userData.grabButton = null;
                releaseFromController(controller);
            };

            // Primary: Grip / Squeeze button; Fallback: Trigger / Select (ideal for Immersive Web Emulator)
            controller.addEventListener('squeezestart', () => tryGrab('squeeze'));
            controller.addEventListener('squeezeend', () => tryRelease('squeeze'));
            controller.addEventListener('selectstart', () => tryGrab('select'));
            controller.addEventListener('selectend', () => tryRelease('select'));
            controller.addEventListener('disconnected', () => tryRelease(null));
        });
    }

    /** Releases all VR-held props cleanly (e.g., on VR sessionend) */
    function releaseAllVRHeld() {
        attachedControllers.forEach(ctrl => {
            if (ctrl.userData.heldProp) {
                releaseFromController(ctrl);
            }
            hoveredByController.set(ctrl, null);
        });
        props.forEach(p => setPropHovered(p, false));
    }

    // --- Desktop Pick Up / Inspect / Drop / Reset Helpers ---
    function pickUpOnDesktop(prop) {
        if (!prop || !prop.loaded) return;
        if (prop.heldBy) releaseFromController(prop.heldBy);

        if (desktopHeldProp && desktopHeldProp !== prop) {
            dropOnDesktop();
        }

        prop.isFalling = false;
        prop.velocityY = 0;
        prop.restingSurface = 'desktop-hand';
        desktopHeldProp = prop;
        desktopInspectSpin = 0;
        setPropHovered(prop, false);

        if (typeof onStateChange === 'function') onStateChange(prop);
    }

    function dropOnDesktop() {
        if (!desktopHeldProp) return;
        const prop = desktopHeldProp;
        desktopHeldProp = null;
        startDropPhysics(prop);
        if (typeof onStateChange === 'function') onStateChange(prop);
    }

    function releaseDesktopForVR() {
        if (!desktopHeldProp) return;
        const prop = desktopHeldProp;
        desktopHeldProp = null;
        resetPropToTable(prop);
    }

    /** Per-frame update for VR hover detection, Desktop inspect follow, and landing gravity */
    function update(dt, { isPresenting = false, desktopCamera = null } = {}) {
        // 1. VR Hover Feedback
        if (isPresenting) {
            const hoveredSet = new Set();
            attachedControllers.forEach(ctrl => {
                if (ctrl.userData.heldProp || !ctrl.userData.connected) {
                    hoveredByController.set(ctrl, null);
                    return;
                }
                const target = findTargetPropForController(ctrl);
                hoveredByController.set(ctrl, target);
                if (target) hoveredSet.add(target);
            });

            props.forEach(prop => {
                setPropHovered(prop, hoveredSet.has(prop));
            });
        } else if (desktopHeldProp && desktopCamera) {
            // 2. Desktop Inspect Mode: float smoothly in front of desktop camera
            desktopCamera.updateMatrixWorld(true);
            desktopCamera.getWorldPosition(_ctrlWorldPos);
            desktopCamera.getWorldDirection(_camForward);
            _camRight.setFromMatrixColumn(desktopCamera.matrixWorld, 0).normalize();
            _camUp.setFromMatrixColumn(desktopCamera.matrixWorld, 1).normalize();

            _targetHoldPos
                .copy(_ctrlWorldPos)
                .addScaledVector(_camForward, GRAB_CONFIG.desktopHoldDistance)
                .addScaledVector(_camUp, -0.05);

            const lerpAlpha = 1 - Math.exp(-12 * dt);
            desktopHeldProp.root.position.lerp(_targetHoldPos, lerpAlpha);

            desktopInspectSpin += dt * 0.7;
            _targetFlatQuat.setFromEuler(new THREE.Euler(0.35, desktopInspectSpin, 0.15, 'YXZ'));
            _targetFlatQuat.premultiply(desktopCamera.quaternion);
            desktopHeldProp.root.quaternion.slerp(_targetFlatQuat, lerpAlpha);
        }

        // 3. Simple Gravity & Flat Surface Landing for Dropped Props
        for (const prop of props) {
            if (!prop.isFalling || prop.heldBy || desktopHeldProp === prop) continue;

            prop.velocityY += GRAB_CONFIG.gravity * dt;
            prop.root.position.y -= prop.velocityY * dt;

            // Smoothly level pitch & roll flat as it falls so bottom rests cleanly on surface
            prop.root.quaternion.slerp(prop.targetFlatQuat, 1 - Math.exp(-10 * dt));

            if (prop.root.position.y <= prop.landingY) {
                prop.root.position.y = prop.landingY;
                prop.root.quaternion.copy(prop.targetFlatQuat);
                prop.velocityY = 0;
                prop.isFalling = false;
                prop.restingSurface = prop.landingSurface;
                if (typeof onStateChange === 'function') onStateChange(prop);
            }
        }
    }

    // Load default grabbable toothbrush prop on startup
    const toothbrushProp = registerGrabbableGLB({
        id: 'toothbrush',
        name: 'Toothbrush',
        url: MODEL_ASSETS.toothbrush,
        targetLength: GRAB_CONFIG.toothbrush.targetLength,
        tableOffset: GRAB_CONFIG.toothbrush.tableOffset,
        restYaw: GRAB_CONFIG.toothbrush.restYaw
    });

    return {
        props,
        toothbrushProp,
        registerGrabbableGLB,
        attachVRControllers,
        hasTargetForController: ctrl => Boolean(findTargetPropForController(ctrl)),
        releaseAllVRHeld,
        syncTableSurface,
        resetPropToTable,
        pickUpOnDesktop,
        dropOnDesktop,
        releaseDesktopForVR,
        getDesktopHeldProp: () => desktopHeldProp,
        update
    };
}
