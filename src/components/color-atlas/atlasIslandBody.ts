// ============================================================================
// 떠 있는 섬의 몸체 (2026-12-23, San: "3D 맵이 투박하고 지저분하다").
// 예전에는 육각 기둥을 6겹으로 쌓아 둑과 절벽이 톱니처럼 보였다. 이제 모양을 이렇게 단순하게 만든다.
// 1. 둑       둥근 육각 고리 하나. 폭포 자리 3곳만 물길로 파인다
// 2. 절벽     면이 큰 돌덩이 하나. 흙 → 돌 색이 아래로 옅게 바뀐다
// 3. 물       판 하나. 물거품은 둑 물가에만 가늘게 그린다
// 4. 나무     12그루 안팎의 무리로 모으고 나머지 풀밭은 비운다
// 모두 꼭짓점 색으로 칠해 그림(텍스처)을 쓰지 않는다. 그리는 횟수도 적다.
// ============================================================================
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { propGeometry, type TreeKind } from './atlasPaintMeshes.js';
import { quietGeometry, QUIET_RIM } from './atlasTerritory.js';
import { hash01 } from './atlasTextures.js';

export const WATER_Y = -0.06;
/** 물 밑바닥 높이. 게임 칸의 기둥도 여기까지 내려온다 */
export const SEABED_Y = -0.42;
const SQ3 = Math.sqrt(3);
/** 둑의 모서리를 둥글리는 정도. 클수록 각진 육각형이 된다 */
const ROUND = 12;
/** 폭포로 파인 물길의 방향(라디안). 처음 화면에서 앞 왼쪽, 오른쪽, 뒤 왼쪽 */
const FALL_ANGLES = [1.98, -0.3, 4.1];
const CHANNEL_HALF = 0.78;

export interface MistPuff {
  sprite: THREE.Sprite;
  baseY: number;
  phase: number;
  baseScale: number;
}

export interface FloatingIsle {
  mesh: THREE.Object3D;
  baseY: number;
  phase: number;
}

export interface IslandBuild {
  group: THREE.Group;
  lagoonMat: THREE.ShaderMaterial;
  fallMat: THREE.ShaderMaterial;
  mistPuffs: MistPuff[];
  isles: FloatingIsle[];
  dispose: () => void;
  radiusWorld: number;
}

/** 둑 안쪽 물가와 바깥 가장자리. 변 가운데까지의 거리로 나타낸다. */
export function shoreline(R: number): { inner: number; outer: number } {
  const corner = 0.866 * 2 ** (1 / ROUND);
  // 게임 칸의 변 쪽과 모서리 쪽 모두에서 칸과 둑 사이에 물이 보이게 한다
  const inner = Math.max(1.5 * R + 1.6, (SQ3 * R + 1.4) * corner);
  return { inner, outer: inner + 1.4 };
}

/** 변까지의 거리가 d인 둥근 육각형에서, 각도 a 방향의 반지름. 모서리는 0°, 60°, … 방향이다. */
export function roundHexRadius(a: number, d: number): number {
  let sum = 0;
  for (let i = 0; i < 3; i++) sum += Math.abs(Math.cos(a - Math.PI / 6 - (i * Math.PI) / 3)) ** ROUND;
  return d / sum ** (1 / ROUND);
}

const smooth = (a: number, b: number, v: number) => {
  const k = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/** 물길 한가운데면 1, 물길 밖이면 0. */
function channelAt(a: number, radius: number): number {
  let k = 0;
  for (const f of FALL_ANGLES) {
    const gap = Math.abs(Math.atan2(Math.sin(a - f), Math.cos(a - f))) * radius;
    k = Math.max(k, 1 - smooth(CHANNEL_HALF * 0.72, CHANNEL_HALF * 1.45, gap));
  }
  return k;
}

interface Ring {
  /** 각도별 반지름과 높이 */
  at: (a: number) => { r: number; y: number };
  /** 이 고리와 다음 고리 사이 면의 색 */
  color: (a: number) => THREE.Color;
}

/** 고리를 위에서 아래로(안에서 밖으로) 이어 붙인 면. 면마다 색이 하나라 경계가 또렷하다. */
function ringSurface(rings: Ring[], segs: number, flat: boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const nrm: number[] = [];
  const grid = rings.map((ring) =>
    Array.from({ length: segs }, (_, s) => {
      const a = (s / segs) * Math.PI * 2;
      const { r, y } = ring.at(a);
      return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    }),
  );
  const normals = grid.map((row, ri) =>
    row.map((_, s) => {
      const round = row[(s + 1) % segs].clone().sub(row[(s + segs - 1) % segs]);
      const out = grid[Math.min(grid.length - 1, ri + 1)][s].clone().sub(grid[Math.max(0, ri - 1)][s]);
      return round.cross(out).normalize();
    }),
  );
  for (let ri = 0; ri < rings.length - 1; ri++) {
    for (let s = 0; s < segs; s++) {
      const n = (s + 1) % segs;
      const c = rings[ri].color(((s + 0.5) / segs) * Math.PI * 2);
      for (const [i, j] of [[ri, s], [ri, n], [ri + 1, n], [ri, s], [ri + 1, n], [ri + 1, s]] as const) {
        pos.push(...grid[i][j].toArray());
        nrm.push(...normals[i][j].toArray());
        col.push(c.r, c.g, c.b);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (flat) geo.computeVertexNormals();
  return geo;
}

function rimGeometry(inner: number, outer: number): THREE.BufferGeometry {
  const sand = new THREE.Color('#F2E2B8');
  const wet = new THREE.Color('#9AD9D2');
  const grass = new THREE.Color('#9BD673');
  const grassIn = new THREE.Color('#ADDF80');
  const lip = new THREE.Color('#74BC58');
  const earth = new THREE.Color('#C8935F');
  const swell = (a: number) => 0.035 * Math.sin(a * 5 + 1) + 0.025 * Math.sin(a * 9);
  const ring = (d: number, y: number, dry: THREE.Color, hills = 0): Ring => ({
    at: (a) => {
      const r = roundHexRadius(a, d);
      const k = channelAt(a, r);
      return { r, y: (y + swell(a) * hills) * (1 - k) + Math.min(y, -0.36) * k };
    },
    color: (a) => (channelAt(a, roundHexRadius(a, d)) > 0.5 ? wet : dry),
  });
  return ringSurface(
    [
      ring(inner - 0.55, SEABED_Y, wet),
      ring(inner - 0.1, -0.13, sand),
      ring(inner + 0.14, 0.03, sand),
      ring(inner + 0.2, 0.13, grassIn),
      ring(inner + 0.42, 0.19, grass, 1),
      ring(outer - 0.3, 0.2, grass, 1),
      ring(outer - 0.06, 0.15, lip),
      ring(outer, 0.05, lip),
      ring(outer - 0.02, -0.1, earth),
      ring(outer - 0.08, -0.55, earth),
    ],
    168,
    false,
  );
}

function cliffGeometry(outer: number): THREE.BufferGeometry {
  const layers: Array<[scale: number, y: number, color: string]> = [
    [0.992, -0.5, '#BC8453'],
    [0.955, -1.15, '#A79ABB'],
    [0.84, -2.1, '#9489B2'],
    [0.65, -3.25, '#8078A6'],
    [0.42, -4.6, '#6F6B9E'],
    [0.2, -5.9, '#646298'],
    [0.002, -6.9, '#646298'],
  ];
  const segs = 40;
  return ringSurface(
    layers.map(([k, y, hex], i) => ({
      at: (a) => {
        const s = Math.round((a / (Math.PI * 2)) * segs) % segs;
        const bump = i === 0 || i === layers.length - 1 ? 0 : 1;
        const n = hash01(s, i, 5) - 0.5;
        return {
          r: roundHexRadius(a, outer) * k * (1 + bump * (n * 0.09 + 0.035 * Math.sin(a * 4 + i * 1.3))),
          y: y + bump * (hash01(s, i, 6) - 0.5) * 0.42,
        };
      },
      color: (a) => new THREE.Color(hex).multiplyScalar(0.97 + hash01(Math.round(a * 100), i, 7) * 0.07),
    })),
    segs,
    true,
  );
}

/** 석호 물: 둑 물가는 맑은 청록, 가운데는 조금 깊은 파랑. 물거품은 물가에 가는 선 하나로만 둔다. */
function createLagoonMaterial(shore: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uShore: { value: shore } },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uShore;
      varying vec3 vWorldPos;
      void main() {
        vec2 p = vWorldPos.xz;
        // 둑과 같은 둥근 육각형으로 잰 거리 (1이면 물가)
        vec3 k = abs(vec3(dot(p, vec2(0.8660254, 0.5)), p.y, dot(p, vec2(-0.8660254, 0.5)))) / uShore;
        k *= k * k;
        k *= k;
        float d = pow(dot(k, k), 1.0 / 12.0);
        float gap = (1.0 - d) * uShore;

        vec3 col = mix(vec3(0.44, 0.90, 0.89), vec3(0.17, 0.68, 0.86), smoothstep(0.05, 0.9, gap));
        // 느리게 흐르는 옅은 물결 무늬
        float wave = sin(p.x * 1.3 + p.y * 0.8 + uTime * 0.7) * sin(p.y * 1.5 - p.x * 0.5 - uTime * 0.55);
        col += vec3(0.05, 0.07, 0.06) * smoothstep(0.35, 0.95, wave);
        float line = 0.13 + 0.05 * sin(uTime * 1.1 + p.x * 1.7 + p.y * 1.4);
        col = mix(col, vec3(0.97, 1.0, 1.0), (1.0 - smoothstep(line, line + 0.05, abs(gap))) * 0.8);

        gl_FragColor = vec4(pow(col, vec3(2.2)), 0.9);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createWaterfallMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        // 굵은 물줄기와 가는 물줄기를 겹치고, 아래로 흐르는 밝기 변화를 얹는다
        float s = sin(vUv.x * 13.0 + 0.8) * 0.5 + sin(vUv.x * 37.0) * 0.28 + sin(vUv.y * 9.0 + vUv.x * 5.0 + uTime * 4.0) * 0.32;
        vec3 col = mix(vec3(0.50, 0.87, 0.94), vec3(0.94, 0.99, 1.0), smoothstep(-0.7, 0.9, s));
        col = mix(col, vec3(1.0), smoothstep(0.9, 1.0, vUv.y) * 0.7);
        float side = smoothstep(0.0, 0.1, vUv.x) * smoothstep(1.0, 0.9, vUv.x);
        gl_FragColor = vec4(pow(col, vec3(2.2)), side * smoothstep(0.0, 0.5, vUv.y) * 0.92);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/** 물길 끝에서 휘어져 떨어지는 폭포. 원점은 물이 넘어가는 곳, +z가 섬 바깥이다. */
function waterfallGeometry(width: number, height: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height, 6, 14);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = 0.5 - pos.getY(i) / height;
    pos.setY(i, -height * t * t * 0.45 - height * t * 0.55);
    pos.setZ(i, Math.sin(Math.min(1, t * 2.4) * (Math.PI / 2)) * 0.42 - 0.12);
  }
  geo.computeVertexNormals();
  return geo;
}

function mistTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,0.8)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 멀리 떠 있는 작은 섬. 풀·흙·돌·나무를 한 덩어리로 합친다. */
function isleGeometry(kind: TreeKind): THREE.BufferGeometry {
  const body = ringSurface(
    ([[0.002, 0.16, '#9BD673'], [0.86, 0.12, '#9BD673'], [1, 0.02, '#74BC58'], [0.97, -0.12, '#C8935F'], [0.78, -0.55, '#9489B2'], [0.4, -1.25, '#7570A2'], [0.002, -1.9, '#7570A2']] as const).map(([r, y, hex]) => ({
      at: () => ({ r, y }),
      color: () => new THREE.Color(hex),
    })),
    12,
    true,
  );
  const trees = ([[0, -0.1, 2.3], [0.42, 0.22, 1.5]] as const).map(([x, z, s]) => quietGeometry(propGeometry(kind), QUIET_RIM).scale(s, s, s).translate(x, 0.12, z));
  const out = mergeGeometries([body, ...trees])!;
  [body, ...trees].forEach((g) => g.dispose());
  return out;
}

export function buildIsland(R: number): IslandBuild {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(o: T) => {
    disposables.push(o);
    return o;
  };
  const { inner, outer } = shoreline(R);

  const paint = track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
  const rim = new THREE.Mesh(track(rimGeometry(inner, outer)), paint);
  rim.receiveShadow = true;
  group.add(rim);
  const cliff = new THREE.Mesh(track(cliffGeometry(outer)), paint);
  group.add(cliff);

  const bed = new THREE.Mesh(track(new THREE.CircleGeometry(roundHexRadius(0, inner), 48).rotateX(-Math.PI / 2)), track(new THREE.MeshLambertMaterial({ color: '#8FD6D2' })));
  bed.position.y = SEABED_Y - 0.01;
  group.add(bed);

  // 물은 둑 바깥 가장자리까지 깔아 둔다. 둑이 더 높아서 파인 물길에서만 보인다
  const shape = new THREE.Shape(Array.from({ length: 96 }, (_, i) => {
    const a = (i / 96) * Math.PI * 2;
    return new THREE.Vector2(Math.cos(a), -Math.sin(a)).multiplyScalar(roundHexRadius(a, outer - 0.03));
  }));
  const lagoonMat = track(createLagoonMaterial(inner));
  const water = new THREE.Mesh(track(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2)), lagoonMat);
  water.position.y = WATER_Y;
  water.renderOrder = 1;
  group.add(water);

  const fallMat = track(createWaterfallMaterial());
  const mistTex = track(mistTexture());
  const mistPuffs: MistPuff[] = [];
  FALL_ANGLES.forEach((a, fi) => {
    const h = 4.4 + (fi % 2) * 0.7;
    const r = roundHexRadius(a, outer);
    const fall = new THREE.Mesh(track(waterfallGeometry(CHANNEL_HALF * 2, h)), fallMat);
    fall.position.set(Math.cos(a) * r, WATER_Y, Math.sin(a) * r);
    fall.rotation.y = Math.PI / 2 - a;
    fall.renderOrder = 2;
    group.add(fall);
    const mist = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: mistTex, transparent: true, opacity: 0.6, depthWrite: false })));
    mist.position.set(Math.cos(a) * (r + 0.3), WATER_Y - h + 1, Math.sin(a) * (r + 0.3));
    mist.renderOrder = 3;
    group.add(mist);
    mistPuffs.push({ sprite: mist, baseY: mist.position.y, phase: fi * 1.7, baseScale: 2.4 });
  });

  // 둑의 나무: 한 무리에 같은 나무 3그루. 무리 사이 풀밭은 비워 둔다
  const spots = new Map<TreeKind, THREE.Matrix4[]>();
  const up = new THREE.Vector3(0, 1, 0);
  const place = (kind: TreeKind, a: number, d: number, scale: number, turn: number) => {
    const r = roundHexRadius(a, d);
    const list = spots.get(kind) ?? [];
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * r, 0.17, Math.sin(a) * r), new THREE.Quaternion().setFromAxisAngle(up, turn), new THREE.Vector3().setScalar(scale)));
    spots.set(kind, list);
  };
  const KINDS: TreeKind[] = ['pine', 'round', 'pine', 'blossom', 'round'];
  const mid = (inner + outer) / 2 + 0.1;
  const groves = 4 * R + 2;
  for (let i = 0; i < groves; i++) {
    const a = ((i + (hash01(i, 1, 71) - 0.5) * 0.5) / groves) * Math.PI * 2;
    if (channelAt(a, roundHexRadius(a, mid) * 0.6) > 0) continue;
    const kind = KINDS[i % KINDS.length];
    const step = 0.5 / mid;
    place(kind, a, mid, 2 + hash01(i, 2, 71) * 0.4, i);
    place(kind, a + step, mid - 0.2, 1.45, i * 2.1);
    if (i % 2) place(kind, a - step * 0.9, mid + 0.16, 1.25, i * 3.3);
    else place('boulder', a - step * 1.1, mid - 0.1, 1.05, i * 1.3);
  }
  for (const [kind, list] of spots) {
    const mesh = new THREE.InstancedMesh(track(quietGeometry(propGeometry(kind), QUIET_RIM)), paint, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = true;
    group.add(mesh);
    track(mesh);
  }

  const radiusWorld = roundHexRadius(0, outer);
  const isles = ([[3.55, 2.6, -0.4, 1.05, 'blossom'], [5.75, 2.9, 0.5, 0.9, 'pine']] as const).map(([a, away, y, s, kind], i) => {
    const mesh = new THREE.Mesh(track(isleGeometry(kind)), paint);
    mesh.scale.setScalar(s);
    mesh.position.set(Math.cos(a) * (radiusWorld + away), y, Math.sin(a) * (radiusWorld + away));
    group.add(mesh);
    return { mesh, baseY: y, phase: i * 2.1 };
  });

  return { group, lagoonMat, fallMat, mistPuffs, isles, radiusWorld, dispose: () => disposables.forEach((d) => d.dispose()) };
}
