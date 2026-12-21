import * as THREE from 'three';

const _raycaster = new THREE.Raycaster();
const _tempMatrix = new THREE.Matrix4();
const _ctrlOrigin = new THREE.Vector3();
const _ctrlDir = new THREE.Vector3();
const _hoverBox = new THREE.Box3();
const _hoverCenter = new THREE.Vector3();
const _hoverSize = new THREE.Vector3();

const DEFAULT_RAY_COLOR = 0xfbbf24;
const HOVER_RAY_COLOR = 0x38bdf8;
const ACTIVE_RAY_COLOR = 0xffffff;

/**
 * Builds a realistic 3D wall light switch assembly (beveled plate, inner bezel,
 * tilting rocker paddle, and tiny glowing indicator LED visible in dark-room mode).
 */
function buildWallLightSwitchMesh() {
    const switchGroup = new THREE.Group();
    switchGroup.name = 'Wall_Light_Switch';

    const matPlate = new THREE.MeshStandardMaterial({
        color: 0xf4f4f0,
        roughness: 0.34,
        metalness: 0.04
    });
    const matRecess = new THREE.MeshStandardMaterial({
        color: 0xd4d4d0,
        roughness: 0.48,
        metalness: 0.05
    });
    const matRocker = new THREE.MeshStandardMaterial({
        color: 0xfafaf8,
        roughness: 0.28,
        metalness: 0.03
    });
    const matLed = new THREE.MeshStandardMaterial({
        color: 0x34d399,
        emissive: 0x34d399,
        emissiveIntensity: 1.8,
        roughness: 0.2,
        metalness: 0.0
    });

    // Outer wall mounting plate (8.6cm x 12cm x 1.2cm)
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.12, 0.012), matPlate);
    plate.position.set(0, 0, 0.006);
    plate.castShadow = true;
    plate.receiveShadow = true;
    switchGroup.add(plate);

    // Subtle recessed inner frame
    const recess = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.068, 0.006), matRecess);
    recess.position.set(0, 0.004, 0.012);
    switchGroup.add(recess);

    // Rocker pivot so paddle tilts cleanly on X axis between ON and OFF
    const rockerPivot = new THREE.Group();
    rockerPivot.name = 'Light_Switch_Rocker_Pivot';
    rockerPivot.position.set(0, 0.004, 0.015);
    switchGroup.add(rockerPivot);

    const rocker = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.058, 0.014), matRocker);
    rocker.position.set(0, 0, 0.004);
    rocker.castShadow = true;
    rockerPivot.add(rocker);

    // Tiny glowing indicator LED bar on the bottom of the plate (easy to spot when room is dark)
    const ledDot = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.0045, 0.004), matLed);
    ledDot.position.set(0, -0.042, 0.013);
    switchGroup.add(ledDot);

    // Invisible slightly padded hitbox (18cm x 22cm) so pointing with a VR ray is effortless
    const hitAssist = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.22, 0.06),
        new THREE.MeshBasicMaterial({
            transparent: true,
            opacity: 0,
            depthWrite: false
        })
    );
    hitAssist.position.set(0, 0, 0.02);
    hitAssist.userData.isInteractHitProxy = true;
    switchGroup.add(hitAssist);

    return { switchGroup, rockerPivot, matLed };
}

/**
 * Manages interactive room fixtures in WebXR VR (Smart TV, Sliding Glass Door,
 * and 3D Wall Light Switch) using Trigger (select) with non-conflicting priority
 * behind grabManager (never fires while holding or pointing at a grabbable prop).
 */
export function createRoomInteractables({
    scene,
    switchPosition = new THREE.Vector3(-0.78, 1.22, -2.232),
    switchRotationY = 0,
    maxInteractDistance = 5.0,
    grabManager = null
}) {
    const interactables = []; // { id, label, object, onActivate }
    const attachedControllers = [];
    const hoveredByController = new Map(); // controller -> interactable | null

    // 1. Build and place the 3D Wall Light Switch
    const { switchGroup, rockerPivot, matLed } = buildWallLightSwitchMesh();
    switchGroup.position.copy(switchPosition);
    switchGroup.rotation.y = switchRotationY;
    scene.add(switchGroup);

    // 2. Subtle VR hover outline wireframe box (hidden on desktop / when not hovering)
    const vrHoverOutline = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
        new THREE.LineBasicMaterial({
            color: HOVER_RAY_COLOR,
            transparent: true,
            opacity: 0.9
        })
    );
    vrHoverOutline.visible = false;
    vrHoverOutline.renderOrder = 996;
    scene.add(vrHoverOutline);

    /** Syncs the 3D wall light switch rocker tilt & dark-mode indicator LED */
    function syncLightSwitchVisual(lightsOn) {
        // Flip rocker cleanly: tilted up when ON, down when OFF
        rockerPivot.rotation.x = lightsOn ? -0.24 : 0.24;

        // LED stays softly lit green when ON, glows warmer bright amber in dark room so it's easy to find
        if (lightsOn) {
            matLed.color.setHex(0x34d399);
            matLed.emissive.setHex(0x10b981);
            matLed.emissiveIntensity = 1.1;
        } else {
            matLed.color.setHex(0xfbbf24);
            matLed.emissive.setHex(0xf59e0b);
            matLed.emissiveIntensity = 2.6;
        }
    }

    /** Registers a 3D fixture as trigger-interactive in WebXR VR */
    function registerInteractable({ id, label, object, onActivate }) {
        if (!object || typeof onActivate !== 'function') return;
        interactables.push({ id, label: label || id, object, onActivate });
    }

    /** Raycasts from a VR controller against registered room interactables */
    function findInteractableForController(controller) {
        if (!controller || interactables.length === 0) return null;

        // Never interact with room fixtures while holding a grabbable prop (e.g. toothbrush)
        if (controller.userData && controller.userData.heldProp) return null;

        // Yield priority to grabbable props if the controller is currently aiming at / near one
        if (
            grabManager &&
            typeof grabManager.hasTargetForController === 'function' &&
            grabManager.hasTargetForController(controller)
        ) {
            return null;
        }

        controller.updateMatrixWorld(true);
        _ctrlOrigin.setFromMatrixPosition(controller.matrixWorld);
        _tempMatrix.identity().extractRotation(controller.matrixWorld);
        _ctrlDir.set(0, 0, -1).applyMatrix4(_tempMatrix).normalize();

        _raycaster.ray.origin.copy(_ctrlOrigin);
        _raycaster.ray.direction.copy(_ctrlDir);
        _raycaster.near = 0.02;
        _raycaster.far = maxInteractDistance;

        const roots = interactables.map(item => item.object);
        const hits = _raycaster.intersectObjects(roots, true);

        for (const hit of hits) {
            if (!hit.object.isMesh || !hit.object.visible) continue;
            let cur = hit.object;
            while (cur) {
                const match = interactables.find(item => item.object === cur);
                if (match) return match;
                cur = cur.parent;
            }
        }
        return null;
    }

    /** Updates controller ray tint for clear VR hover/click feedback */
    function setControllerRayColor(controller, hexColor, opacity = 0.78) {
        const rayObj = controller.getObjectByName('XR_Controller_Ray');
        if (!rayObj) return;
        rayObj.traverse(child => {
            if (child.isLine && child.material) {
                child.material.color.setHex(hexColor);
                child.material.opacity = opacity;
            }
        });
    }

    /** Attaches Trigger (selectstart) listeners to VR controllers */
    function attachVRControllers(controllers) {
        controllers.forEach(controller => {
            if (attachedControllers.includes(controller)) return;
            attachedControllers.push(controller);
            hoveredByController.set(controller, null);

            controller.addEventListener('selectstart', () => {
                // Ignore if currently holding a grabbable item or grabbing one this frame
                if (controller.userData && controller.userData.heldProp) return;
                const target = findInteractableForController(controller);
                if (!target) return;

                setControllerRayColor(controller, ACTIVE_RAY_COLOR, 1.0);
                target.onActivate();
            });

            controller.addEventListener('selectend', () => {
                // Re-evaluate hover color cleanly on the next frame after releasing Trigger
                hoveredByController.set(controller, null);
            });

            controller.addEventListener('disconnected', () => {
                hoveredByController.set(controller, null);
            });
        });
    }

    /** Computes tight visual bounds (excluding invisible hit proxies) for VR hover outline */
    function updateHoverOutline(target) {
        if (!target || !target.object) {
            vrHoverOutline.visible = false;
            return;
        }

        _hoverBox.makeEmpty();
        target.object.updateWorldMatrix(true, true);
        target.object.traverse(child => {
            if (!child.isMesh || !child.visible || !child.geometry) return;
            if (child.userData && (child.userData.isInteractHitProxy || child.userData.isHoverIndicator)) return;
            if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
            const b = child.geometry.boundingBox.clone().applyMatrix4(child.matrixWorld);
            _hoverBox.union(b);
        });

        if (_hoverBox.isEmpty()) {
            vrHoverOutline.visible = false;
            return;
        }

        _hoverBox.getCenter(_hoverCenter);
        _hoverBox.getSize(_hoverSize);
        vrHoverOutline.position.copy(_hoverCenter);
        vrHoverOutline.scale.set(
            Math.max(_hoverSize.x + 0.025, 0.04),
            Math.max(_hoverSize.y + 0.025, 0.04),
            Math.max(_hoverSize.z + 0.025, 0.04)
        );
        vrHoverOutline.visible = true;
    }

    /** Per-frame VR hover feedback (called from animation loop) */
    function update(isPresenting) {
        if (!isPresenting) {
            if (vrHoverOutline.visible) vrHoverOutline.visible = false;
            return;
        }

        let activeHovered = null;

        attachedControllers.forEach(ctrl => {
            if (!ctrl.userData.connected || ctrl.userData.heldProp) {
                hoveredByController.set(ctrl, null);
                return;
            }

            const target = findInteractableForController(ctrl);
            const prev = hoveredByController.get(ctrl);
            hoveredByController.set(ctrl, target);

            if (target) {
                activeHovered = target;
                if (prev !== target) {
                    setControllerRayColor(ctrl, HOVER_RAY_COLOR, 0.95);
                }
            } else if (prev) {
                setControllerRayColor(ctrl, DEFAULT_RAY_COLOR, 0.72);
            }
        });

        updateHoverOutline(activeHovered);
    }

    function clearHoverVisuals() {
        vrHoverOutline.visible = false;
        attachedControllers.forEach(ctrl => {
            hoveredByController.set(ctrl, null);
            setControllerRayColor(ctrl, DEFAULT_RAY_COLOR, 0.72);
        });
    }

    return {
        switchGroup,
        rockerPivot,
        syncLightSwitchVisual,
        registerInteractable,
        attachVRControllers,
        clearHoverVisuals,
        update
    };
}
