import * as THREE from 'three';

/** Creates a warm beige/cream mottled vinyl floor texture */
export function createVinylFloorTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#e6dcc5';
    ctx.fillRect(0, 0, 512, 512);

    // Subtle mottled speckles
    for (let i = 0; i < 4500; i++) {
        const x = Math.random() * 512;
        const y = Math.random() * 512;
        const r = Math.random() * 2.5 + 0.5;
        const tone = Math.random();
        if (tone < 0.45) ctx.fillStyle = 'rgba(210, 196, 168, 0.35)';
        else if (tone < 0.85) ctx.fillStyle = 'rgba(244, 236, 218, 0.35)';
        else ctx.fillStyle = 'rgba(182, 168, 142, 0.22)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }

    // Very faint vinyl sheet seam
    ctx.strokeStyle = 'rgba(165, 150, 128, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 256);
    ctx.lineTo(512, 256);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 3.5);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

/** Creates a warm honey-amber oak wood-grain texture for the conference table */
export function createHoneyOakTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    // Base warm honey amber
    const grad = ctx.createLinearGradient(0, 0, 1024, 0);
    grad.addColorStop(0, '#c88b46');
    grad.addColorStop(0.5, '#d1944c');
    grad.addColorStop(1, '#c3843e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 512);

    // Fine longitudinal wood grain streaks
    for (let y = 0; y < 512; y += 2) {
        const alpha = 0.04 + Math.random() * 0.09;
        ctx.strokeStyle = Math.random() > 0.5
            ? `rgba(118, 66, 20, ${alpha})`
            : `rgba(235, 185, 115, ${alpha * 0.8})`;
        ctx.lineWidth = 1 + Math.random() * 2;
        ctx.beginPath();
        ctx.moveTo(0, y);
        let cy = y;
        for (let x = 0; x <= 1024; x += 64) {
            cy += (Math.random() - 0.5) * 2.5;
            ctx.lineTo(x, cy);
        }
        ctx.stroke();
    }

    // Subtle cathedral grain ovals
    for (let i = 0; i < 6; i++) {
        const cx = Math.random() * 1024;
        const cy = Math.random() * 512;
        for (let r = 8; r < 55; r += 7) {
            ctx.strokeStyle = 'rgba(110, 60, 18, 0.07)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.ellipse(cx, cy, r * 4.2, r * 0.45, 0, 0, Math.PI * 2);
            ctx.stroke();
        }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

/** Creates a high-res alpha map for the fallback procedural chair's perforated backrest */
export function createChairPerforationAlphaMap() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 512, 512);

    ctx.fillStyle = '#000000';
    const rows = 7;
    const cols = 15;
    const marginX = 56;
    const marginTop = 64;
    const marginBottom = 72;
    const usableW = 512 - marginX * 2;
    const usableH = 512 - marginTop - marginBottom;
    const stepX = usableW / (cols - 1);
    const stepY = usableH / (rows - 1);

    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            if ((r === 0 || r === rows - 1) && (c === 0 || c === cols - 1)) continue;
            const cx = marginX + c * stepX;
            const cy = marginTop + r * stepY;
            const w = 11;
            const h = 30;
            const rad = w / 2;

            ctx.beginPath();
            ctx.roundRect(cx - w / 2, cy - h / 2, w, h, rad);
            ctx.fill();
        }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
}

/** Creates a subtle yellowish printed notice poster for the back-right lower panel */
export function createNoticePosterTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 200;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#e7ecc1';
    ctx.fillRect(0, 0, 256, 200);
    ctx.strokeStyle = '#c5cc98';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 248, 192);

    ctx.fillStyle = '#4a5538';
    ctx.fillRect(68, 22, 120, 10);
    ctx.fillStyle = '#6b7559';
    for (let i = 0; i < 6; i++) {
        ctx.fillRect(28, 52 + i * 20, 180 + (i % 3) * 12, 5);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

/** Creates an illuminated presentation slide texture for the Smart TV when turned ON */
export function createTVSlideTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 576;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, 1024, 576);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(1, '#1e293b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 576);

    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(64, 68, 84, 8);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 46px Inter, sans-serif';
    ctx.fillText('Q4 Architecture & Space Review', 64, 138);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '24px Inter, sans-serif';
    ctx.fillText('Collaborative Study & Meeting Room Overview', 64, 180);

    const cards = [
        { x: 64, title: 'Room Utilization', val: '86%', color: '#38bdf8' },
        { x: 374, title: 'Energy Efficiency', val: '94%', color: '#34d399' },
        { x: 684, title: 'Acoustic Rating', val: 'A+', color: '#fbbf24' }
    ];
    cards.forEach(card => {
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.beginPath();
        ctx.roundRect(card.x, 235, 276, 170, 18);
        ctx.fill();

        ctx.fillStyle = '#cbd5e1';
        ctx.font = '600 20px Inter, sans-serif';
        ctx.fillText(card.title, card.x + 26, 282);

        ctx.fillStyle = card.color;
        ctx.font = 'bold 58px Inter, sans-serif';
        ctx.fillText(card.val, card.x + 26, 360);
    });

    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(64, 465, 896, 2);
    ctx.fillStyle = '#64748b';
    ctx.font = '18px Inter, sans-serif';
    ctx.fillText('Smart Display Interactive Mode  •  HDMI 1 Connected', 64, 510);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}
