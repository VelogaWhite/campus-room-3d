import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { ROOM_BOUNDS, XR_CONFIG } from './config.js';

const WORLD_UP = new THREE.Vector3(0, 1, 0);

/**
 * Builds a lightweight, self-contained 3D controller grip mesh (handle, tracking ring,
 * thumbstick cap, and amber status accent) so controllers are always visible in VR
 * and in the Immersive Web Emulator without external profile dependencies.
 */
function createControllerGripVisual() {
    const group = new THREE.Group();
    group.name = 'XR_Controller_Visual';

    const matBody = new THREE.MeshStandardMaterial({
        color: 0x26282e,
        roughness: 0.45,
        metalness: 0.25
    });
    const matAccent = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 0.45,
        roughness: 0.3,
        metalness: 0.2
    });
    const matThumb = new THREE.MeshStandardMaterial({
        color: 0x111215,
        roughness: 0.6,
        metalness: 0.1
    });

    // Ergonomic grip handle
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.014, 0.125, 14), matBody);
    handle.position.set(0, -0.025, 0.02);
    handle.rotation.x = Math.PI * 0.18;
    group.add(handle);

    // Top control face plate
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.022, 0.022, 18), matBody);
    head.position.set(0, 0.022, -0.015);
    head.rotation.x = -Math.PI * 0.08;
    group.add(head);

    // Thumbstick cap
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.006, 0.012, 12), matThumb);
    stick.position.set(0, 0.036, -0.014);
    group.add(stick);

    // Tracking ring
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.0045, 10, 28), matBody);
    ring.position.set(0, 0.012, -0.055);
    ring.rotation.x = Math.PI * 0.28;
    group.add(ring);

    // Subtle amber LED ring accent
    const led = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0018, 8, 24), matAccent);
    led.position.set(0, 0.033, -0.015);
    led.rotation.x = Math.PI / 2 - Math.PI * 0.08;
    group.add(led);

    return group;
}

/**
 * Builds a clean laser pointer ray extending along local -Z with a subtle tip dot.
 */
function createControllerRayVisual(rayLength) {
    const rayGroup = new THREE.Group();
    rayGroup.name = 'XR_Controller_Ray';

    const lineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0, -rayLength)
    ]);
    const lineMat = new THREE.LineBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.72
    });
    const line = new THREE.Line(lineGeo, lineMat);
    rayGroup.add(line);

    const tipGeo = new THREE.SphereGeometry(0.008, 10, 10);
    const tipMat = new THREE.MeshBasicMaterial({
        color: 0xfef3c7,
        transparent: true,
        opacity: 0.9
    });
    const tip = new THREE.Mesh(tipGeo, tipMat);
    tip.position.set(0, 0, -rayLength);
    rayGroup.add(tip);

    return { rayGroup, lineMat, tipMat };
}

/**
 * Extracts normalized (x, y) thumbstick axes from a WebXR Gamepad.
 * Standard 'xr-standard' controllers put the thumbstick at axes[2], axes[3];
 * falls back to axes[0], axes[1] for simpler/emulated 2-axis gamepads.
 */
function readThumbstickAxes(gamepad) {
    if (!gamepad || !gamepad.axes || gamepad.axes.length < 2) {
        return { x: 0, y: 0 };
    }

    if (gamepad.axes.length >= 4) {
        const sx = gamepad.axes[2] || 0;
        const sy = gamepad.axes[3] || 0;
        if (Math.abs(sx) > 0.01 || Math.abs(sy) > 0.01) {
            return { x: sx, y: sy };
        }
    }

    return {
        x: gamepad.axes[0] || 0,
        y: gamepad.axes[1] || 0
    };
}

/**
 * Computes a safe starting floor position (x, z) using the shared collision system
 * (falling back to ROOM_BOUNDS if no collisionSystem is provided).
 */
function computeSafeVRSpawnXZ(rawX, rawZ, collisionSystem) {
    if (collisionSystem) {
        const res = collisionSystem.resolveCollision(rawX, rawZ);
        return { x: res.x, z: res.z };
    }
    return {
        x: THREE.MathUtils.clamp(rawX, ROOM_BOUNDS.minX, ROOM_BOUNDS.maxX),
        z: THREE.MathUtils.clamp(rawZ, ROOM_BOUNDS.minZ, ROOM_BOUNDS.maxZ)
    };
}

/**
 * Sets up WebXR VR support with a floor-anchored playerRig, VRButton mounting,
 * controller visuals, headset-relative smooth locomotion (left stick),
 * snap turning (right stick), shared 2D XZ collision resolution, and clean desktop restoration.
 */
export function setupWebXR({
    scene,
    renderer,
    perspectiveCamera,
    controls,
    collisionSystem,
    grabManager,
    roomInteractables,
    getDesktopSnapshot,
    prepareForVR,
    restoreFromVR,
    buttonMountEl
}) {
    // 1. Enable WebXR with local-floor reference space so y = 0 equals physical floor
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local-floor');

    // 2. Player Rig (identity transform on desktop so OrbitControls/presets remain 100% unchanged)
    const playerRig = new THREE.Group();
    playerRig.name = 'XR_Player_Rig';
    playerRig.add(perspectiveCamera);
    scene.add(playerRig);

    // 3. VRButton creation & non-overlapping mount
    const vrButton = VRButton.createButton(renderer);
    vrButton.classList.add('vr-entry-btn');
    if (buttonMountEl) {
        buttonMountEl.appendChild(vrButton);
    } else {
        document.body.appendChild(vrButton);
    }

    // 4. Controllers (ray spaces + grip spaces) attached to playerRig
    const controllers = [];
    const controllerGrips = [];

    for (let i = 0; i < 2; i++) {
        const controller = renderer.xr.getController(i);
        controller.name = `XR_Controller_${i}`;
        const { rayGroup, lineMat, tipMat } = createControllerRayVisual(XR_CONFIG.controllerRayLength);
        controller.add(rayGroup);
        controller.visible = false;

        controller.userData.connected = false;
        controller.addEventListener('connected', e => {
            controller.userData.connected = true;
            controller.userData.handedness = e.data?.handedness || 'none';
            controller.visible = renderer.xr.isPresenting;
        });
        controller.addEventListener('disconnected', () => {
            controller.userData.connected = false;
            controller.userData.handedness = 'none';
            controller.visible = false;
        });
        controller.addEventListener('selectstart', () => {
            lineMat.color.setHex(0xffffff);
            lineMat.opacity = 1.0;
            tipMat.color.setHex(0xf59e0b);
        });
        controller.addEventListener('selectend', () => {
            lineMat.color.setHex(0xfbbf24);
            lineMat.opacity = 0.72;
            tipMat.color.setHex(0xfef3c7);
        });

        playerRig.add(controller);
        controllers.push(controller);

        const grip = renderer.xr.getControllerGrip(i);
        grip.name = `XR_Controller_Grip_${i}`;
        grip.add(createControllerGripVisual());
        grip.visible = false;

        grip.userData.connected = false;
        grip.addEventListener('connected', () => {
            grip.userData.connected = true;
            grip.visible = renderer.xr.isPresenting;
        });
        grip.addEventListener('disconnected', () => {
            grip.userData.connected = false;
            grip.visible = false;
        });

        playerRig.add(grip);
        controllerGrips.push(grip);
    }

    if (grabManager && typeof grabManager.attachVRControllers === 'function') {
        grabManager.attachVRControllers(controllers);
    }
    // Attach room interactables AFTER grabManager so grabbing props always gets priority
    if (roomInteractables && typeof roomInteractables.attachVRControllers === 'function') {
        roomInteractables.attachVRControllers(controllers);
    }

    // 5. Session lifecycle state & reusable math temporaries
    let savedDesktopState = null;
    let snapTurnArmed = true;
    let xrFrameCount = 0;

    const _headWorldMatrix = new THREE.Matrix4();
    const _headWorldPos = new THREE.Vector3();
    const _headForward = new THREE.Vector3();
    const _headRight = new THREE.Vector3();
    const _moveVec = new THREE.Vector3();
    const _offsetFromRig = new THREE.Vector3();

    /**
     * Computes the true headset world transform WITHOUT calling xrCam.getWorldPosition()
     * or xrCam.getWorldDirection().
     * (In Three.js, renderer.xr.getCamera() has parent === null, so calling getWorld*() on it
     * calls updateWorldMatrix() which strips playerRig.matrixWorld and resets it to local pose!)
     */
    function computeHeadWorldMatrix() {
        playerRig.updateMatrixWorld(true);
        perspectiveCamera.updateMatrixWorld(true);

        if (xrFrameCount > 0) {
            const xrCam = renderer.xr.getCamera();
            _headWorldMatrix.multiplyMatrices(playerRig.matrixWorld, xrCam.matrix);
        } else {
            // Frame 0 before first XR render: avoid stale xrCam.matrix from any previous session
            _headWorldMatrix.copy(playerRig.matrixWorld);
        }
        return _headWorldMatrix;
    }

    /** Reads the live, up-to-date headset world position */
    function readHeadWorldPosition(out) {
        computeHeadWorldMatrix();
        return out.setFromMatrixPosition(_headWorldMatrix);
    }

    /** Reads the live, up-to-date headset world forward direction */
    function readHeadWorldForward(out) {
        computeHeadWorldMatrix();
        return out.set(0, 0, -1).transformDirection(_headWorldMatrix);
    }

    /** Resolves Circle-vs-AABB + room-wall collisions using the headset's actual world XZ,
     *  applying ONLY the resulting correction delta (dx, dz) to playerRig.position. */
    function resolveRigCollisionForCurrentHead() {
        readHeadWorldPosition(_headWorldPos);

        if (collisionSystem) {
            const res = collisionSystem.resolveCollision(_headWorldPos.x, _headWorldPos.z);
            const dx = res.x - _headWorldPos.x;
            const dz = res.z - _headWorldPos.z;

            if (dx !== 0 || dz !== 0) {
                playerRig.position.x += dx;
                playerRig.position.z += dz;
            }
            playerRig.position.y = 0; // Lock to floor level (no flying)
            playerRig.updateMatrixWorld(true);

            _headWorldPos.x = res.x;
            _headWorldPos.z = res.z;
            collisionSystem.updateDebugPlayerPos(_headWorldPos.x, _headWorldPos.z);
            return;
        }

        const clampedX = THREE.MathUtils.clamp(_headWorldPos.x, ROOM_BOUNDS.minX, ROOM_BOUNDS.maxX);
        const clampedZ = THREE.MathUtils.clamp(_headWorldPos.z, ROOM_BOUNDS.minZ, ROOM_BOUNDS.maxZ);

        playerRig.position.x += clampedX - _headWorldPos.x;
        playerRig.position.z += clampedZ - _headWorldPos.z;
        playerRig.position.y = 0;
        playerRig.updateMatrixWorld(true);

        _headWorldPos.x = clampedX;
        _headWorldPos.z = clampedZ;
    }

    /** Rotates playerRig around the user's current headset XZ position (in-place snap turn) */
    function applySnapTurn(angleRad) {
        readHeadWorldPosition(_headWorldPos);

        _offsetFromRig.set(
            playerRig.position.x - _headWorldPos.x,
            0,
            playerRig.position.z - _headWorldPos.z
        );
        _offsetFromRig.applyAxisAngle(WORLD_UP, angleRad);

        playerRig.position.x = _headWorldPos.x + _offsetFromRig.x;
        playerRig.position.z = _headWorldPos.z + _offsetFromRig.z;
        playerRig.position.y = 0;
        playerRig.rotation.y += angleRad;
        playerRig.updateMatrixWorld(true);
    }

    renderer.xr.addEventListener('sessionstart', () => {
        savedDesktopState = typeof getDesktopSnapshot === 'function' ? getDesktopSnapshot() : null;

        if (typeof prepareForVR === 'function') {
            prepareForVR();
        }

        // Disable OrbitControls while XR owns the camera pose
        controls.enabled = false;

        // Place rig on the floor (y = 0) aligned with the user's current desktop XZ
        const srcPos = savedDesktopState?.camPos || perspectiveCamera.position;
        const srcTarget = savedDesktopState?.controlsTarget || controls.target;
        const spawn = computeSafeVRSpawnXZ(srcPos.x, srcPos.z, collisionSystem);

        playerRig.position.set(spawn.x, 0, spawn.z);

        // Orient playerRig yaw toward what the user was viewing on desktop
        const dx = srcTarget.x - spawn.x;
        const dz = srcTarget.z - spawn.z;
        playerRig.rotation.set(0, Math.hypot(dx, dz) > 0.05 ? Math.atan2(-dx, -dz) : 0, 0);

        // Zero local camera transform so desktop eye height (e.g. 1.48m) is never double-added
        perspectiveCamera.position.set(0, 0, 0);
        perspectiveCamera.rotation.set(0, 0, 0);
        playerRig.updateMatrixWorld(true);
        perspectiveCamera.updateMatrixWorld(true);

        snapTurnArmed = true;
        xrFrameCount = 0;
        controllers.forEach(c => { c.visible = Boolean(c.userData.connected); });
        controllerGrips.forEach(g => { g.visible = Boolean(g.userData.connected); });

        // Hide desktop-only HUD overlays during VR session
        document.body.classList.add('xr-active');
    });

    renderer.xr.addEventListener('sessionend', () => {
        // Release any VR-held props BEFORE resetting playerRig so they drop at their real world position
        if (grabManager && typeof grabManager.releaseAllVRHeld === 'function') {
            grabManager.releaseAllVRHeld();
        }
        if (roomInteractables && typeof roomInteractables.clearHoverVisuals === 'function') {
            roomInteractables.clearHoverVisuals();
        }

        // Return playerRig to identity so desktop OrbitControls & presets match world space
        playerRig.position.set(0, 0, 0);
        playerRig.rotation.set(0, 0, 0);

        xrFrameCount = 0;
        controllers.forEach(c => { c.visible = false; });
        controllerGrips.forEach(g => { g.visible = false; });

        document.body.classList.remove('xr-active');

        if (typeof restoreFromVR === 'function' && savedDesktopState) {
            restoreFromVR(savedDesktopState);
        } else {
            controls.enabled = true;
            controls.update();
        }

        savedDesktopState = null;
    });

    /**
     * Per-frame VR locomotion & snap-turn update. Call from renderer.setAnimationLoop
     * when renderer.xr.isPresenting is true.
     */
    function update(dt) {
        if (!renderer.xr.isPresenting) return;

        const session = renderer.xr.getSession();
        if (!session) return;

        let leftX = 0;
        let leftY = 0;
        let rightX = 0;

        for (const source of session.inputSources) {
            if (!source.gamepad) continue;
            const { x, y } = readThumbstickAxes(source.gamepad);

            if (source.handedness === 'left') {
                leftX = x;
                leftY = y;
            } else if (source.handedness === 'right') {
                rightX = x;
            }
        }

        // Left thumbstick: smooth headset-relative locomotion locked to XZ plane
        const deadzone = XR_CONFIG.stickDeadzone;
        const moveX = Math.abs(leftX) > deadzone ? leftX : 0;
        const moveY = Math.abs(leftY) > deadzone ? leftY : 0;

        if (moveX !== 0 || moveY !== 0) {
            readHeadWorldForward(_headForward);
            _headForward.y = 0;

            if (_headForward.lengthSq() > 1e-6) {
                _headForward.normalize();
                _headRight.crossVectors(_headForward, WORLD_UP).normalize();

                // Thumbstick up is negative Y in WebXR gamepad axes
                _moveVec
                    .set(0, 0, 0)
                    .addScaledVector(_headForward, -moveY)
                    .addScaledVector(_headRight, moveX);

                // Prevent diagonal movement from exceeding moveSpeed
                if (_moveVec.lengthSq() > 1) {
                    _moveVec.normalize();
                }

                const step = XR_CONFIG.moveSpeed * dt;
                playerRig.position.addScaledVector(_moveVec, step);
                playerRig.position.y = 0;
            }
        }

        // Right thumbstick: 30° snap turning with hysteresis
        if (snapTurnArmed) {
            if (rightX > XR_CONFIG.snapTurnThreshold) {
                applySnapTurn(-XR_CONFIG.snapTurnAngle);
                snapTurnArmed = false;
            } else if (rightX < -XR_CONFIG.snapTurnThreshold) {
                applySnapTurn(XR_CONFIG.snapTurnAngle);
                snapTurnArmed = false;
            }
        } else if (Math.abs(rightX) < XR_CONFIG.snapTurnResetThreshold) {
            snapTurnArmed = true;
        }

        // Enforce room wall boundaries & obstacle colliders using live playerRig * xrCam.matrix
        resolveRigCollisionForCurrentHead();
        xrFrameCount++;
    }

    return {
        playerRig,
        vrButton,
        controllers,
        controllerGrips,
        isPresenting: () => renderer.xr.isPresenting,
        update
    };
}
