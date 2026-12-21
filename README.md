# Interactive 3D Campus Study Room (Three.js + WebXR)

An interactive, true-to-scale (`1 unit = 1 meter`) 3D university study & meeting room built with **Three.js** and **WebXR**. Explore the room on **Desktop** or step inside in **VR** (headset or desktop Chrome via the Immersive Web Emulator), walk around with collision detection, grab props, and toggle room fixtures in real time.

> **Zero build step required** — runs directly in any modern browser using native ES Modules and a CDN Import Map.

---

## Features

### 3D Room & Calibrated GLB Assets
- **1:1 Architectural Scale (`4.4m × 5.2m × 3.0m`)** with Physically Based Lighting (`RoomEnvironment` PMREM IBL + soft shadows) and procedural canvas textures (`js/textures.js`).
- **Calibrated `.glb` Models** auto-scaled and floor-anchored via `THREE.Box3`:
  - `assets/models/table.glb` — Single large conference table (`1.46m × 2.52m × 0.758m`).
  - `assets/models/chair.glb` — 4 study chairs rendered via **`THREE.InstancedMesh`** (1 draw call for all chairs) with individual swivel pivots and tight OBB selection.
  - `assets/models/toothbrush.glb` — Grabbable `19 cm` prop resting on the tabletop.
- **Compressed Asset Ready:** Shared `GLTFLoader` is pre-configured with both **`DRACOLoader`** and **`MeshoptDecoder`**.

### WebXR VR Exploration & Interactions
- **Floor-Anchored Player Rig (`local-floor`):** Preserves real-world eye height in VR and cleanly restores your Desktop camera, projection, and HUD when exiting VR.
- **Smooth Locomotion & Snap Turning:** Left thumbstick moves relative to headset heading (locked to the XZ floor plane); right thumbstick performs 30° in-place snap turns.
- **Grab & Drop Physics (`js/grabManager.js`):** Grab the toothbrush via hand proximity or controller raycast, pass it hand-to-hand, and release it to fall naturally onto either the conference table or the floor (`y = 0`).
- **Interactive Room Fixtures (`js/roomInteractables.js`):** Point and press Trigger (`select`) on the **Smart TV**, **Sliding Glass Door**, or **3D Wall Light Switch** — synced via a single source of truth with the Desktop HUD and floating 3D status tags.
- **Realistic Dark-Room Mode:** Flipping the wall switch turns off the ceiling fixtures (`emissiveIntensity = 0`) and main lights while keeping ~10% dim ambient visibility, a glowing LED locator on the wall switch, and a soft bounce light from the Smart TV when powered on.

### Shared 2D XZ Collision System
- Lightweight **Circle-vs-AABB** solver (3 iterations + inner room wall clamp) in `js/collision.js` shared by both Desktop walking and WebXR VR locomotion.
- Automatically computes individual per-instance bounding boxes for `InstancedMesh` chairs and re-registers colliders after async `.glb` loading completes.
- Press **`C`** on Desktop to toggle the live wireframe collision debugger (room bounds, obstacle boxes, and player footprint ring).

### Desktop Viewer & Custom GLB Calibration
- **Perspective & Isometric (Orthographic) Views** with 5 camera presets (`Photo Angle`, `Isometric Cutaway`, `Table Seat`, `Whiteboard`, `TV & Door`) and smooth lerp focus transitions.
- **Interactive Controls Panel:** Toggle `Room Lights`, `TV Power`, `Slide Door`, `Exhaust Fans` (0–2400 RPM slider), `Wall Cutaway`, `Spatial Status Tags`, and `Lighting Mood` (`Warm Office`, `Bright Daylight`, `Evening Ambient`).
- **Drag & Drop `.glb` Importer:** Drop any `.glb`/`.gltf` file onto the viewport to auto-calibrate it onto the table or floor and rotate individual sub-parts around X/Y/Z pivot axes.

---

## Controls

### Desktop
| Input | Action |
| :--- | :--- |
| **Left-Drag / Scroll / Right-Drag** | Orbit, zoom, and pan camera |
| **W / A / S / D** or **Arrow Keys** | Walk around the room (Perspective mode, with collision) |
| **Click 3D Object** | Select part / toggle Smart TV, Glass Door, or Wall Light Switch |
| **E** | Pick up & inspect selected toothbrush / drop prop |
| **R** | Reset toothbrush back onto the conference table |
| **C** | Toggle 2D XZ collision wireframe debug visualizer |
| **Esc** | Clear current part selection |

### WebXR VR Controllers
| Input | Action |
| :--- | :--- |
| **Left Thumbstick** | Smooth walk (headset-relative, XZ plane) |
| **Right Thumbstick (Left / Right)** | 30° Snap Turn |
| **Grip (Squeeze)** *(or Trigger on prop)* | Grab / transfer / release grabbable props (e.g. toothbrush) |
| **Trigger (Select)** | Point & toggle Smart TV, Glass Door, or 3D Wall Light Switch |

---

## Project Structure

```text
campus-room-3d/
├── index.html                  # Main entry page, Three.js r160 importmap & HUD layout
├── css/
│   └── styles.css              # Glassmorphism HUD, spatial tags & VRButton styling
├── js/
│   ├── main.js                 # Scene assembly, lighting, desktop controls & XR animation loop
│   ├── config.js               # Room dimensions, bounds, camera presets, XR & grab configs
│   ├── textures.js             # Procedural canvas textures (vinyl floor, oak, poster, TV slide)
│   ├── tableLoader.js          # Calibrated table.glb loader with procedural placeholder
│   ├── chairLoader.js          # Calibrated chair.glb loader using THREE.InstancedMesh
│   ├── collision.js            # Shared 2D XZ Circle-vs-AABB collision solver & debug visuals
│   ├── xrManager.js            # WebXR session lifecycle, playerRig, controllers & locomotion
│   ├── grabManager.js          # VR & desktop prop grabbing, hover feedback & drop gravity
│   └── roomInteractables.js    # 3D wall light switch & VR ray interaction for room fixtures
└── assets/
    └── models/
        ├── table.glb           # Conference table 3D model
        ├── chair.glb           # Study chair 3D model (instanced x4)
        └── toothbrush.glb      # Grabbable toothbrush prop
```

---

## Getting Started

Because ES Modules and `.glb` fetches require HTTP(S) (not `file://`), serve the repository with any local static server:

### 1. Clone the repository
```bash
git clone https://github.com/VelogaWhite/campus-room-3d.git
cd campus-room-3d
```

### 2. Start a local server
Using **Python 3**:
```bash
python -m http.server 8080
```
Or using **Node.js**:
```bash
npx serve -l 8080 .
```

### 3. Open in your browser
Navigate to **[http://localhost:8080](http://localhost:8080)**.

---

## Testing WebXR VR

- **On Desktop (No Headset Required):**
  1. Install the **Immersive Web Emulator** extension in Google Chrome.
  2. Open `http://localhost:8080` and click **ENTER VR** in the top-left corner.
  3. Open DevTools → **WebXR** tab to move the virtual headset/controllers, test thumbstick locomotion, grab the toothbrush, and click room fixtures.
- **On a Standalone Headset (e.g. Meta Quest):**
  - WebXR requires HTTPS on non-localhost origins. Enable **GitHub Pages** on the `main` branch of this repository and open the resulting `https://<username>.github.io/campus-room-3d/` URL directly in the Quest Browser.

---

## Optional: Compressing `.glb` Assets for Higher VR FPS

Both `DRACOLoader` and `MeshoptDecoder` are already enabled in `js/main.js`. To shrink textures to `1024px` WebP and compress geometry with Meshopt (recommended for fast Quest decoding) without overwriting your originals:

```bash
npx @gltf-transform/cli optimize assets/models/chair.glb assets/models/chair.opt.glb --compress meshopt --texture-compress webp --texture-size 1024 --simplify false
npx @gltf-transform/cli optimize assets/models/table.glb assets/models/table.opt.glb --compress meshopt --texture-compress webp --texture-size 1024 --simplify false
```

Update `MODEL_ASSETS` in `js/config.js` to point to the `.opt.glb` files once you have verified their appearance.

---

## Tech Stack
- [Three.js `0.160.0`](https://threejs.org/) (`OrbitControls`, `RoomEnvironment`, `GLTFLoader`, `DRACOLoader`, `MeshoptDecoder`, `VRButton`)
- [WebXR Device API](https://developer.mozilla.org/en-US/docs/Web/API/WebXR_Device_API)
- [Tailwind CSS](https://tailwindcss.com/) (CDN)
