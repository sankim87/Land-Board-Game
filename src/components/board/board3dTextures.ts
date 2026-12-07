import * as THREE from 'three';

function createCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

/** Warm tactile archival travertine / board-stock texture for the sculpted city deck */
export function createBoardGroundTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512);
  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#F8F4EA');
  grad.addColorStop(0.5, '#F2EBDC');
  grad.addColorStop(1, '#EBE2CF');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle architectural stone / heavy cotton paper grain
  for (let i = 0; i < 6500; i += 1) {
    const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const y = (Math.sin(i * 78.233) * 43758.5453) % 1;
    const px = Math.abs(x) * 512;
    const py = Math.abs(y) * 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(130, 114, 88, 0.045)' : 'rgba(255, 255, 255, 0.09)';
    ctx.fillRect(px, py, 2, 2);
  }

  // Faint travertine warm veins
  ctx.strokeStyle = 'rgba(165, 148, 120, 0.06)';
  ctx.lineWidth = 1.5;
  for (let r = 0; r < 10; r += 1) {
    ctx.beginPath();
    ctx.moveTo(0, r * 54 + 12);
    ctx.bezierCurveTo(170, r * 54 + 28, 340, r * 54 - 8, 512, r * 54 + 16);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Sunlit shimmering turquoise-cerulean ocean & river water with bright caustics */
export function createTurquoiseWaterTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512);
  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#1B9EB5');
  grad.addColorStop(0.35, '#2BB8C7');
  grad.addColorStop(0.7, '#22A8BE');
  grad.addColorStop(1, '#1995AD');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Soft sunlit caustic wave ribbons
  for (let i = 0; i < 42; i += 1) {
    const y = (i / 42) * 512;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(218, 252, 255, 0.24)' : 'rgba(168, 244, 248, 0.14)';
    ctx.lineWidth = i % 3 === 0 ? 3.2 : 1.8;
    ctx.beginPath();
    for (let x = 0; x <= 512; x += 32) {
      const wy = y + Math.sin((x / 512) * Math.PI * 4 + i * 0.9) * 9;
      if (x === 0) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.stroke();
  }

  // Sparkling sun glints
  for (let i = 0; i < 180; i += 1) {
    const sx = Math.abs((Math.sin(i * 41.3) * 9123.7) % 1) * 512;
    const sy = Math.abs((Math.sin(i * 19.7) * 5421.3) % 1) * 512;
    ctx.fillStyle = 'rgba(240, 255, 255, 0.22)';
    ctx.beginPath();
    ctx.ellipse(sx, sy, 6 + (i % 6), 2.2, 0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.6, 4.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Carved warm sandstone masonry texture for stone arch bridges & embankments */
export function createSandstoneTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256);
  ctx.fillStyle = '#E4D6BC';
  ctx.fillRect(0, 0, 256, 256);

  const rows = 8;
  const rh = 256 / rows;
  for (let r = 0; r < rows; r += 1) {
    const offset = (r % 2) * 32;
    for (let c = -1; c < 5; c += 1) {
      const x = c * 64 + offset;
      const y = r * rh;
      const shade = ((r * 7 + c * 13) % 5) * 4 - 8;
      ctx.fillStyle = `rgb(${226 + shade}, ${211 + shade}, ${184 + shade})`;
      ctx.fillRect(x + 1.5, y + 1.5, 61, rh - 3);
      ctx.strokeStyle = 'rgba(130, 110, 82, 0.26)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(x + 1.5, y + 1.5, 61, rh - 3);
    }
  }

  for (let i = 0; i < 1600; i += 1) {
    const px = Math.abs((Math.sin(i * 17.1) * 9999) % 1) * 256;
    const py = Math.abs((Math.sin(i * 63.7) * 9999) % 1) * 256;
    ctx.fillStyle = 'rgba(110, 92, 66, 0.06)';
    ctx.fillRect(px, py, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Botanical meadow turf texture for sculpted parks */
export function createMeadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256);
  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#A9CE92');
  grad.addColorStop(0.5, '#92BD7B');
  grad.addColorStop(1, '#7FA968');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 2400; i += 1) {
    const px = Math.abs((Math.sin(i * 31.4) * 7777) % 1) * 256;
    const py = Math.abs((Math.sin(i * 53.2) * 7777) % 1) * 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 255, 230, 0.08)' : 'rgba(42, 82, 42, 0.09)';
    ctx.fillRect(px, py, 2, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
