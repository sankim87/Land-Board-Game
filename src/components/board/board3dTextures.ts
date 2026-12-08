import * as THREE from 'three';

function createCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function hash01(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export interface WoodTableTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

/**
 * Satin-varnished sunlit European oak / warm honey-walnut tabletop textures.
 * Includes paired albedo, fine grain bumpMap, and satin-finish roughnessMap
 * so overhead studio light reflects smoothly and naturally across the wood grain.
 */
export function createWoodTableTextures(): WoodTableTextureSet {
  const size = 512;
  const [albedoCanvas, ctx] = createCanvas(size);
  const [bumpCanvas, bCtx] = createCanvas(size);
  const [roughCanvas, rCtx] = createCanvas(size);

  const plankCount = 6;
  const plankH = size / plankCount;
  const plankPalettes: Array<[string, string, string]> = [
    ['#C69B6D', '#B98C5E', '#C19567'],
    ['#BC9062', '#AF8355', '#B78B5D'],
    ['#CAA073', '#BD9164', '#C4996B'],
    ['#B68A5C', '#AA7E50', '#B28658'],
    ['#C3986A', '#B5895B', '#BD9163'],
    ['#BE9264', '#B28557', '#B98D5F'],
  ];

  // Base satin-varnished roughness fill (darker = cleaner light reflection, ~0.21..0.28)
  rCtx.fillStyle = '#3B3B3B';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let p = 0; p < plankCount; p += 1) {
    const y0 = p * plankH;
    const [c0, c1, c2] = plankPalettes[p % plankPalettes.length];
    const grad = ctx.createLinearGradient(0, y0, size, y0 + plankH);
    grad.addColorStop(0, c0);
    grad.addColorStop(0.52, c1);
    grad.addColorStop(1, c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, y0, size, plankH);

    // Subtle per-plank gloss variation for authentic varnished hardwood reflection
    const plankRough = 54 + (p % 3) * 8;
    rCtx.fillStyle = `rgb(${plankRough}, ${plankRough}, ${plankRough})`;
    rCtx.fillRect(0, y0, size, plankH);

    // Flowing wood grain bands along plank length
    const phase = p * 2.13 + 0.7;
    const freq = 1.5 + (p % 3) * 0.5;
    const grainLines = 26;
    for (let g = 0; g < grainLines; g += 1) {
      const gy = y0 + (g / grainLines) * plankH;
      const isDarkFiber = g % 3 === 0;
      const alpha = isDarkFiber ? 0.16 : 0.08;
      ctx.strokeStyle = isDarkFiber
        ? `rgba(68, 40, 18, ${alpha})`
        : `rgba(248, 228, 198, ${alpha})`;
      ctx.lineWidth = isDarkFiber ? 1.4 : 0.9;

      bCtx.strokeStyle = isDarkFiber ? 'rgba(90, 90, 90, 0.40)' : 'rgba(160, 160, 160, 0.28)';
      bCtx.lineWidth = 1.1;

      rCtx.strokeStyle = isDarkFiber ? 'rgba(118, 118, 118, 0.34)' : 'rgba(42, 42, 42, 0.26)';
      rCtx.lineWidth = 1.3;

      const amp = 3.2 + (g % 4) * 1.1;
      ctx.beginPath();
      bCtx.beginPath();
      rCtx.beginPath();
      for (let x = 0; x <= size; x += 24) {
        const wave =
          Math.sin((x / size) * Math.PI * 2 * freq + phase + g * 0.21) * amp +
          Math.cos((x / size) * Math.PI * 4 + g * 0.45) * 1.2;
        const py = Math.max(y0 + 1, Math.min(y0 + plankH - 1, gy + wave));
        if (x === 0) {
          ctx.moveTo(x, py);
          bCtx.moveTo(x, py);
          rCtx.moveTo(x, py);
        } else {
          ctx.lineTo(x, py);
          bCtx.lineTo(x, py);
          rCtx.lineTo(x, py);
        }
      }
      ctx.stroke();
      bCtx.stroke();
      rCtx.stroke();
    }

    // Fine natural wood pores
    for (let i = 0; i < 180; i += 1) {
      const rx = hash01(p * 1000 + i * 3.1) * size;
      const ry = y0 + 2 + hash01(p * 1000 + i * 7.7) * (plankH - 4);
      const len = 6 + hash01(p * 1000 + i * 11.3) * 18;
      ctx.fillStyle = 'rgba(66, 38, 16, 0.09)';
      ctx.fillRect(rx, ry, len, 1);
      rCtx.fillStyle = 'rgba(145, 145, 145, 0.32)';
      rCtx.fillRect(rx, ry, len, 1);
    }

    // Clean furniture plank joinery seam (micro-chamfered groove)
    ctx.fillStyle = 'rgba(56, 32, 14, 0.38)';
    ctx.fillRect(0, y0, size, 1.8);
    ctx.fillStyle = 'rgba(255, 240, 214, 0.20)';
    ctx.fillRect(0, y0 + 1.8, size, 1.1);

    bCtx.fillStyle = '#303030';
    bCtx.fillRect(0, y0, size, 2.0);
    rCtx.fillStyle = '#D0D0D0';
    rCtx.fillRect(0, y0, size, 2.0);

    // Occasional staggered end-joint between boards
    const jointX = Math.floor(((p * 193 + 96) % (size - 90)) + 45);
    ctx.fillStyle = 'rgba(56, 32, 14, 0.26)';
    ctx.fillRect(jointX, y0, 1.4, plankH);
    bCtx.fillStyle = '#484848';
    bCtx.fillRect(jointX, y0, 1.6, plankH);
    rCtx.fillStyle = '#BEBEBE';
    rCtx.fillRect(jointX, y0, 1.6, plankH);
  }

  const configure = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3.4, 3.4);
    tex.anisotropy = 4;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  return {
    map: configure(albedoCanvas, true),
    bumpMap: configure(bumpCanvas, false),
    roughnessMap: configure(roughCanvas, false),
  };
}

/**
 * Lightweight baked studio skylight environment map (computed once at scene init).
 * Produces clean, soft architectural reflections across satin wood, brass rims,
 * glazed locomotives, and calm canal water at near-zero runtime cost.
 */
export function createSunlitStudioEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0xefe6d6);

  // Overhead warm gallery softbox skylight
  const skylight = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 14),
    new THREE.MeshBasicMaterial({ color: 0xfffaf0, side: THREE.DoubleSide }),
  );
  skylight.position.set(-4, 12, 5);
  skylight.rotation.x = Math.PI / 2;
  envScene.add(skylight);

  // Secondary cool daylight window strip for crisp specular definition on wood & brass
  const sideWindow = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 7),
    new THREE.MeshBasicMaterial({ color: 0xe9f4fb, side: THREE.DoubleSide }),
  );
  sideWindow.position.set(-14, 6, 4);
  sideWindow.rotation.y = Math.PI / 2;
  envScene.add(sideWindow);

  // Warm rim accent panel on opposite side
  const warmPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 6),
    new THREE.MeshBasicMaterial({ color: 0xffe8c2, side: THREE.DoubleSide }),
  );
  warmPanel.position.set(14, 5, -6);
  warmPanel.rotation.y = -Math.PI / 2;
  envScene.add(warmPanel);

  // Subtle warm wood floor bounce
  const floorBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(36, 36),
    new THREE.MeshBasicMaterial({ color: 0xb99268, side: THREE.DoubleSide }),
  );
  floorBounce.position.set(0, -8, 0);
  floorBounce.rotation.x = -Math.PI / 2;
  envScene.add(floorBounce);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt.texture;
}

export interface BoardSurfaceLayout {
  cols: number;
  rows: number;
  riverAfterCol: number;
  cellSize: number;
  marginX: number;
  marginZ: number;
  westWidth: number;
  eastWidth: number;
  plazas: Array<{ col: number; row: number }>;
}

export interface DetailedBoardTextureSet {
  westMap: THREE.CanvasTexture;
  westBump: THREE.CanvasTexture;
  westRough: THREE.CanvasTexture;
  eastMap: THREE.CanvasTexture;
  eastBump: THREE.CanvasTexture;
  eastRough: THREE.CanvasTexture;
}

/**
 * Board-aligned high-craft 1024x1024 architectural & cartographic board surface textures.
 * Weaves woven archival linen grain, planned stone boulevard grids, courtyard paving inlays,
 * river stone quay promenades, subtle topographic contours, and a vintage atlas frame —
 * paired with matching bumpMap and roughnessMap for crisp micro-relief under sunlight.
 */
export function createDetailedBoardSurfaceTextures(
  layout: BoardSurfaceLayout,
): DetailedBoardTextureSet {
  const size = 1024;
  const [albedoCanvas, ctx] = createCanvas(size);
  const [bumpCanvas, bCtx] = createCanvas(size);
  const [roughCanvas, rCtx] = createCanvas(size);

  const boardW = (layout.cols - 1) * layout.cellSize;
  const boardD = (layout.rows - 1) * layout.cellSize;
  const totalW = boardW + layout.marginX * 2;
  const totalD = boardD + layout.marginZ * 2;
  const riverX = (layout.riverAfterCol + 0.5) * layout.cellSize - boardW / 2;
  const riverW = layout.cellSize * 0.72;

  const toPxX = (wx: number) => ((wx + totalW / 2) / totalW) * size;
  const toPxY = (wz: number) => ((wz + totalD / 2) / totalD) * size;
  const scaleX = size / totalW;
  const scaleY = size / totalD;

  // 1. Warm archival travertine & cotton cardstock base
  const baseGrad = ctx.createLinearGradient(0, 0, size, size);
  baseGrad.addColorStop(0, '#F6F0E3');
  baseGrad.addColorStop(0.5, '#EFE7D6');
  baseGrad.addColorStop(1, '#E8DEC9');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#C6C6C6';
  rCtx.fillRect(0, 0, size, size);

  // 2. Woven archival board-game linen cross-hatch micro-texture
  ctx.fillStyle = 'rgba(138, 120, 94, 0.032)';
  bCtx.fillStyle = 'rgba(150, 150, 150, 0.16)';
  for (let i = 0; i < size; i += 4) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
    if (i % 8 === 0) {
      bCtx.fillRect(0, i, size, 1);
      bCtx.fillRect(i, 0, 1, size);
    }
  }

  // Subtle mineral stone speckles & warm mottling
  for (let i = 0; i < 6200; i += 1) {
    const px = hash01(i * 1.37) * size;
    const py = hash01(i * 2.91 + 17) * size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(124, 106, 80, 0.055)' : 'rgba(255, 253, 248, 0.11)';
    ctx.fillRect(px, py, 2, 2);
  }

  // 3. Delicate organic topographic contour rings across the landmass
  ctx.strokeStyle = 'rgba(164, 146, 118, 0.18)';
  ctx.lineWidth = 1.2;
  const contourCenters: Array<[number, number, number]> = [
    [size * 0.22, size * 0.72, 160],
    [size * 0.18, size * 0.24, 130],
    [size * 0.84, size * 0.30, 115],
    [size * 0.82, size * 0.74, 125],
  ];
  for (const [cx, cy, maxR] of contourCenters) {
    for (let r = 34; r <= maxR; r += 26) {
      ctx.beginPath();
      for (let a = 0; a <= Math.PI * 2 + 0.2; a += 0.22) {
        const wobble = Math.sin(a * 3 + r * 0.08) * 10 + Math.cos(a * 2 - r * 0.05) * 6;
        const x = cx + Math.cos(a) * (r + wobble);
        const y = cy + Math.sin(a) * (r * 0.78 + wobble * 0.8);
        if (a === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }

  // 4. Sculpted City Block Courtyards & Stone Paver Patterns inside each grid block
  const plazaSet = new Set(layout.plazas.map((p) => `${p.col},${p.row}`));
  const padBlock = layout.cellSize * 0.18;

  for (let r = 0; r < layout.rows - 1; r += 1) {
    for (let c = 0; c < layout.cols - 1; c += 1) {
      if (c === layout.riverAfterCol) continue;
      if (plazaSet.has(`${c},${r}`)) continue;

      const wx0 = c * layout.cellSize - boardW / 2 + padBlock;
      const wz0 = r * layout.cellSize - boardD / 2 + padBlock;
      const bw = (layout.cellSize - padBlock * 2) * scaleX;
      const bh = (layout.cellSize - padBlock * 2) * scaleY;
      const bx = toPxX(wx0);
      const by = toPxY(wz0);

      // Raised travertine courtyard slab
      const tint = (r * 3 + c * 5) % 3;
      ctx.fillStyle = tint === 0 ? '#EAE0CC' : tint === 1 ? '#EEE5D3' : '#E6DBC6';
      ctx.fillRect(bx, by, bw, bh);

      // Crisp inner sidewalk border
      ctx.strokeStyle = 'rgba(136, 118, 92, 0.34)';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(bx + 1, by + 1, bw - 2, bh - 2);

      ctx.strokeStyle = 'rgba(255, 252, 245, 0.55)';
      ctx.lineWidth = 1.1;
      ctx.strokeRect(bx + 3, by + 3, bw - 6, bh - 6);

      // Subtle bump elevation for courtyard block
      bCtx.fillStyle = '#8F8F8F';
      bCtx.fillRect(bx + 2, by + 2, bw - 4, bh - 4);
      bCtx.strokeStyle = '#585858';
      bCtx.lineWidth = 1.8;
      bCtx.strokeRect(bx + 1, by + 1, bw - 2, bh - 2);

      // Alternating cobblestone / ashlar courtyard inlay pattern
      ctx.save();
      ctx.beginPath();
      ctx.rect(bx + 5, by + 5, bw - 10, bh - 10);
      ctx.clip();

      if ((r + c) % 2 === 0) {
        // Running-bond limestone courtyard pavers
        const rowsN = 6;
        const stepY = (bh - 10) / rowsN;
        const stepX = (bw - 10) / 4;
        ctx.strokeStyle = 'rgba(138, 120, 96, 0.20)';
        ctx.lineWidth = 1;
        bCtx.strokeStyle = 'rgba(98, 98, 98, 0.45)';
        bCtx.lineWidth = 1;
        for (let pr = 0; pr <= rowsN; pr += 1) {
          const ly = by + 5 + pr * stepY;
          ctx.beginPath();
          ctx.moveTo(bx + 5, ly);
          ctx.lineTo(bx + bw - 5, ly);
          ctx.stroke();
          bCtx.beginPath();
          bCtx.moveTo(bx + 5, ly);
          bCtx.lineTo(bx + bw - 5, ly);
          bCtx.stroke();
          const stagger = (pr % 2) * (stepX * 0.5);
          for (let pc = 0; pc <= 4; pc += 1) {
            const lx = bx + 5 + pc * stepX + stagger;
            if (lx > bx + 5 && lx < bx + bw - 5) {
              ctx.beginPath();
              ctx.moveTo(lx, ly);
              ctx.lineTo(lx, Math.min(by + bh - 5, ly + stepY));
              ctx.stroke();
            }
          }
        }
      } else {
        // Architectural diamond courtyard mosaic with center medallion
        ctx.strokeStyle = 'rgba(138, 120, 96, 0.17)';
        ctx.lineWidth = 1;
        const diagStep = 14;
        for (let d = -bh; d < bw + bh; d += diagStep) {
          ctx.beginPath();
          ctx.moveTo(bx + 5 + d, by + 5);
          ctx.lineTo(bx + 5 + d - bh, by + bh - 5);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(bx + 5 + d, by + 5);
          ctx.lineTo(bx + 5 + d + bh, by + bh - 5);
          ctx.stroke();
        }
        // Subtle inner plaza frame
        ctx.fillStyle = 'rgba(247, 241, 229, 0.55)';
        ctx.fillRect(bx + bw * 0.24, by + bh * 0.24, bw * 0.52, bh * 0.52);
        ctx.strokeStyle = 'rgba(148, 128, 98, 0.30)';
        ctx.strokeRect(bx + bw * 0.24, by + bh * 0.24, bw * 0.52, bh * 0.52);
      }
      ctx.restore();
    }
  }

  // 5. Planned Stone Avenues & Station Plaza Aprons along every grid corridor
  const roadHalfW = layout.cellSize * 0.135;
  const roadColor = '#E1D6C1';
  const curbColor = 'rgba(122, 106, 84, 0.32)';

  // Horizontal avenues (west & east of river)
  const westEndX = riverX - riverW / 2;
  const eastStartX = riverX + riverW / 2;
  for (let r = 0; r < layout.rows; r += 1) {
    const wz = r * layout.cellSize - boardD / 2;
    const py = toPxY(wz);
    const rh = roadHalfW * 2 * scaleY;

    const xWest0 = toPxX(-boardW / 2);
    const xWest1 = toPxX(westEndX);
    const xEast0 = toPxX(eastStartX);
    const xEast1 = toPxX(boardW / 2);

    for (const [xa, xb] of [
      [xWest0, xWest1],
      [xEast0, xEast1],
    ]) {
      ctx.fillStyle = roadColor;
      ctx.fillRect(xa, py - rh / 2, xb - xa, rh);
      ctx.strokeStyle = curbColor;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(xa, py - rh / 2);
      ctx.lineTo(xb, py - rh / 2);
      ctx.moveTo(xa, py + rh / 2);
      ctx.lineTo(xb, py + rh / 2);
      ctx.stroke();

      // Slightly smoother satin stone avenue in roughnessMap
      rCtx.fillStyle = '#AEAEAE';
      rCtx.fillRect(xa, py - rh / 2, xb - xa, rh);
    }
  }

  // Vertical avenues
  for (let c = 0; c < layout.cols; c += 1) {
    const wx = c * layout.cellSize - boardW / 2;
    const px = toPxX(wx);
    const rw = roadHalfW * 2 * scaleX;
    const y0 = toPxY(-boardD / 2);
    const y1 = toPxY(boardD / 2);

    ctx.fillStyle = roadColor;
    ctx.fillRect(px - rw / 2, y0, rw, y1 - y0);
    ctx.strokeStyle = curbColor;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(px - rw / 2, y0);
    ctx.lineTo(px - rw / 2, y1);
    ctx.moveTo(px + rw / 2, y0);
    ctx.lineTo(px + rw / 2, y1);
    ctx.stroke();

    rCtx.fillStyle = '#AEAEAE';
    rCtx.fillRect(px - rw / 2, y0, rw, y1 - y0);
  }

  // Carved stone intersection medallions beneath every station node
  for (let r = 0; r < layout.rows; r += 1) {
    for (let c = 0; c < layout.cols; c += 1) {
      const px = toPxX(c * layout.cellSize - boardW / 2);
      const py = toPxY(r * layout.cellSize - boardD / 2);
      const rad = roadHalfW * 1.48 * Math.min(scaleX, scaleY);
      ctx.fillStyle = '#EBE2CF';
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(118, 102, 78, 0.34)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }

  // 6. Riverbank Carved Ashlar Stone Quay Promenades flanking the canal
  const quayW = 24;
  for (const quayX of [toPxX(westEndX) - quayW, toPxX(eastStartX)]) {
    ctx.fillStyle = '#E5DAC5';
    ctx.fillRect(quayX, 0, quayW, size);
    ctx.strokeStyle = 'rgba(116, 98, 74, 0.36)';
    ctx.lineWidth = 1.3;
    ctx.strokeRect(quayX, 0, quayW, size);
    for (let qy = 0; qy < size; qy += 26) {
      ctx.beginPath();
      ctx.moveTo(quayX, qy);
      ctx.lineTo(quayX + quayW, qy);
      ctx.stroke();
      bCtx.strokeStyle = '#555555';
      bCtx.lineWidth = 1.4;
      bCtx.beginPath();
      bCtx.moveTo(quayX, qy);
      bCtx.lineTo(quayX + quayW, qy);
      bCtx.stroke();
    }
  }

  // 7. Vintage Railway Atlas Double-Rule Border & Engraved Compass Rose in Margin
  const inset1 = 18;
  const inset2 = 26;
  ctx.strokeStyle = 'rgba(116, 96, 68, 0.42)';
  ctx.lineWidth = 2.2;
  ctx.strokeRect(inset1, inset1, size - inset1 * 2, size - inset1 * 2);
  ctx.strokeStyle = 'rgba(116, 96, 68, 0.25)';
  ctx.lineWidth = 1.1;
  ctx.strokeRect(inset2, inset2, size - inset2 * 2, size - inset2 * 2);

  // Subtle brass-ink scale ticks along outer border
  ctx.strokeStyle = 'rgba(116, 96, 68, 0.30)';
  ctx.lineWidth = 1;
  for (let t = inset2 + 24; t < size - inset2 - 20; t += 32) {
    ctx.beginPath();
    ctx.moveTo(t, inset1);
    ctx.lineTo(t, inset2);
    ctx.moveTo(t, size - inset2);
    ctx.lineTo(t, size - inset1);
    ctx.moveTo(inset1, t);
    ctx.lineTo(inset2, t);
    ctx.moveTo(size - inset2, t);
    ctx.lineTo(size - inset1, t);
    ctx.stroke();
  }

  // Delicate engraved compass rose in quiet top-left margin
  const crx = 58;
  const cry = 58;
  ctx.save();
  ctx.translate(crx, cry);
  ctx.strokeStyle = 'rgba(122, 98, 66, 0.34)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, 0, 22, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 17, 0, Math.PI * 2);
  ctx.stroke();
  for (let k = 0; k < 4; k += 1) {
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = k === 0 ? 'rgba(138, 96, 36, 0.48)' : 'rgba(122, 98, 66, 0.30)';
    ctx.beginPath();
    ctx.moveTo(0, -21);
    ctx.lineTo(4.2, 0);
    ctx.lineTo(0, -5);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  const makeSlice = (
    canvas: HTMLCanvasElement,
    offsetX: number,
    repeatX: number,
    isColor: boolean,
  ): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.offset.set(offsetX, 0);
    tex.repeat.set(repeatX, 1);
    tex.anisotropy = 4;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  const westRatio = layout.westWidth / totalW;
  const eastRatio = layout.eastWidth / totalW;
  const eastOffset = (totalW - layout.eastWidth) / totalW;

  return {
    westMap: makeSlice(albedoCanvas, 0, westRatio, true),
    westBump: makeSlice(bumpCanvas, 0, westRatio, false),
    westRough: makeSlice(roughCanvas, 0, westRatio, false),
    eastMap: makeSlice(albedoCanvas, eastOffset, eastRatio, true),
    eastBump: makeSlice(bumpCanvas, eastOffset, eastRatio, false),
    eastRough: makeSlice(roughCanvas, eastOffset, eastRatio, false),
  };
}

/** Calm crystal-clear poured-resin turquoise canal water texture (static, zero GPU churn) */
export function createTurquoiseWaterTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512);
  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, '#1B8DA3');
  grad.addColorStop(0.22, '#2EB2C4');
  grad.addColorStop(0.5, '#3EC4D2');
  grad.addColorStop(0.78, '#2EB2C4');
  grad.addColorStop(1, '#1B8DA3');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle architectural resin water depth ripples (still & glass-like)
  for (let i = 0; i < 28; i += 1) {
    const y = (i / 28) * 512;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(222, 252, 255, 0.22)' : 'rgba(176, 244, 250, 0.11)';
    ctx.lineWidth = i % 3 === 0 ? 2.4 : 1.4;
    ctx.beginPath();
    for (let x = 0; x <= 512; x += 32) {
      const wy = y + Math.sin((x / 512) * Math.PI * 3 + i * 0.85) * 6;
      if (x === 0) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.stroke();
  }

  // Soft underwater stone-bed dappled caustics
  for (let i = 0; i < 90; i += 1) {
    const sx = hash01(i * 19.3) * 512;
    const sy = hash01(i * 41.7 + 9) * 512;
    ctx.fillStyle = 'rgba(235, 254, 255, 0.16)';
    ctx.beginPath();
    ctx.ellipse(sx, sy, 10 + (i % 8), 3.2, 0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3.2);
  tex.anisotropy = 4;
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
      ctx.strokeStyle = 'rgba(130, 110, 82, 0.28)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(x + 1.5, y + 1.5, 61, rh - 3);
    }
  }

  for (let i = 0; i < 1600; i += 1) {
    const px = hash01(i * 17.1) * 256;
    const py = hash01(i * 63.7 + 5) * 256;
    ctx.fillStyle = 'rgba(110, 92, 66, 0.06)';
    ctx.fillRect(px, py, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1.5);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Layered botanical garden turf with stone walkways, hedged rim & dappled lawn grain */
export function createMeadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512);
  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#AECB92');
  grad.addColorStop(0.5, '#96BA7C');
  grad.addColorStop(1, '#82A96B');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle mowed-lawn architectural stripes
  for (let i = 0; i < 12; i += 1) {
    if (i % 2 === 0) {
      ctx.fillStyle = 'rgba(255, 255, 232, 0.055)';
      ctx.fillRect(0, i * (512 / 12), 512, 512 / 12);
    }
  }

  // Fine botanical grass blades & dappled shade
  for (let i = 0; i < 3800; i += 1) {
    const px = hash01(i * 31.4) * 512;
    const py = hash01(i * 53.2 + 3) * 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 254, 235, 0.09)' : 'rgba(42, 82, 42, 0.10)';
    ctx.fillRect(px, py, 2, 3);
  }

  // Curved sunlit sandstone garden footpath cutting gracefully through the park
  ctx.strokeStyle = 'rgba(232, 222, 198, 0.78)';
  ctx.lineWidth = 22;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(36, 480);
  ctx.bezierCurveTo(160, 340, 310, 350, 476, 86);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(154, 138, 112, 0.34)';
  ctx.lineWidth = 24;
  ctx.setLineDash([8, 8]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Manicured darker-green hedge border around park perimeter
  ctx.strokeStyle = 'rgba(66, 108, 56, 0.42)';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 498, 498);

  // Tiny botanical flowerbed flecks
  const bloomColors = ['rgba(255, 245, 214, 0.55)', 'rgba(242, 198, 176, 0.50)', 'rgba(255, 232, 152, 0.52)'];
  for (let i = 0; i < 42; i += 1) {
    const fx = 28 + hash01(i * 23.1) * 456;
    const fy = 28 + hash01(i * 67.9 + 11) * 456;
    ctx.fillStyle = bloomColors[i % bloomColors.length];
    ctx.beginPath();
    ctx.arc(fx, fy, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft grounded contact shadow texture placed beneath the board plinth on the wood table */
export function createTableContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256);
  ctx.clearRect(0, 0, 256, 256);

  // Rounded-rect soft tabletop drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(34, 20, 8, 0.55)';
  ctx.shadowBlur = 28;
  ctx.fillStyle = 'rgba(34, 20, 8, 0.42)';
  ctx.fillRect(36, 36, 184, 184);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
