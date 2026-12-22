// ============================================================================
// 떠 있는 섬 3D 보드의 모형 (2026-12-22): 물감 덮개, 나무, 뭉게구름, 열기구, 새, 무지개.
// 모양은 모두 좌표 난수로 만들어 매번 같다. 나무·구름은 한 덩어리로 합쳐 그리는 횟수를 줄인다.
// ============================================================================
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash01 } from './atlasTextures.js';

/** 각도 a에서 육각형(꼭짓점이 ±z 방향) 가장자리까지의 거리. */
function hexEdge(a: number, r: number) {
  const step = Math.PI / 3;
  const off = ((a % step) + step) % step;
  return (r * Math.cos(Math.PI / 6)) / Math.cos(off - step / 2);
}

/**
 * 칸 위에 부은 물감. 윗면은 붓이 지나간 듯 조금 울퉁불퉁하고, 가장자리에서 옆면으로 흘러내린다.
 * 원점은 칸 윗면이다. y 방향으로 키우면 물감이 아래로 흘러내리는 것처럼 보인다.
 */
export function paintCapGeometry(r: number, seed: number): THREE.BufferGeometry {
  const segs = 96;
  const lift = 0.036;
  const drips = Array.from({ length: 8 }, (_, i) => ({
    at: ((i + hash01(seed, i, 1) * 0.8) / 8) * Math.PI * 2,
    width: 0.05 + hash01(seed, i, 2) * 0.055,
    length: 0.1 + hash01(seed, i, 3) ** 1.6 * 0.3,
  }));
  const dripAt = (a: number) => {
    let d = 0;
    for (const p of drips) {
      const gap = Math.atan2(Math.sin(a - p.at), Math.cos(a - p.at));
      d = Math.max(d, p.length * Math.exp(-((gap / p.width) ** 2)));
    }
    return d;
  };
  const dome = (a: number, k: number) =>
    lift + 0.012 * (1 - k * k) + 0.007 * Math.sin(a * 3 + seed) * Math.sin(k * 7 + seed * 2) + 0.005 * Math.cos(k * 15 - a * 2);

  const pos: number[] = [0, dome(0, 0), 0];
  const uv: number[] = [0.5, 0.5];
  const index: number[] = [];
  const rings = [0.3, 0.6, 0.85, 0.955, 1, 1.014, 1.018, 1.014];
  rings.forEach((k, ri) => {
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const edge = hexEdge(a, r);
      const drip = dripAt(a);
      let y: number;
      if (ri < 4) y = dome(a, k);
      else if (ri === 4) y = lift * 0.55;
      else if (ri === 5) y = -0.012;
      else if (ri === 6) y = -0.035 - drip * 0.75;
      else y = -0.05 - drip;
      const x = Math.sin(a) * edge * k;
      const z = Math.cos(a) * edge * k;
      pos.push(x, y, z);
      const inside = Math.min(0.93, k);
      uv.push((Math.sin(a) * edge * inside) / r / 2 + 0.5, (Math.cos(a) * edge * inside) / r / 2 + 0.5);
    }
  });
  for (let s = 0; s < segs; s++) index.push(0, 1 + s, 1 + ((s + 1) % segs));
  for (let ri = 0; ri < rings.length - 1; ri++) {
    for (let s = 0; s < segs; s++) {
      const a = 1 + ri * segs + s;
      const b = 1 + ri * segs + ((s + 1) % segs);
      index.push(a, a + segs, b, b, a + segs, b + segs);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

/** 꼭짓점마다 색을 칠한다. fn은 정규화된 높이(0 아래 ~ 1 위)와 법선 y를 받는다. */
function tint(geo: THREE.BufferGeometry, low: string, high: string, seed: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  g.computeBoundingBox();
  const box = g.boundingBox!;
  const pos = g.attributes.position;
  const a = new THREE.Color(low);
  const b = new THREE.Color(high);
  const c = new THREE.Color();
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const k = (pos.getY(i) - box.min.y) / Math.max(1e-4, box.max.y - box.min.y);
    const dab = (hash01(Math.round(pos.getX(i) * 90), Math.round(pos.getZ(i) * 90) + Math.round(pos.getY(i) * 70), seed) - 0.5) * 0.26;
    c.copy(a).lerp(b, Math.max(0, Math.min(1, k + dab)));
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}

/** 살짝 찌그러뜨려 손으로 빚은 듯한 덩어리로 만든다. 같은 자리의 꼭짓점은 같이 움직인다. */
function lump(radius: number, detail: number, amount: number, seed: number): THREE.BufferGeometry {
  // 꼭짓점을 합쳐야 면이 각지지 않고 부드럽게 이어진다
  const raw = new THREE.IcosahedronGeometry(radius, detail);
  raw.deleteAttribute('uv');
  raw.deleteAttribute('normal');
  const g = mergeVertices(raw);
  raw.dispose();
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = v.clone().normalize();
    const k = 1 + amount * (Math.sin(n.x * 5 + seed) * Math.cos(n.y * 4 - seed) + Math.sin(n.z * 6 + seed * 2) * 0.6);
    v.multiplyScalar(k);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return out;
}

export type TreeKind = 'pine' | 'round' | 'blossom' | 'autumn' | 'bush' | 'mushroom' | 'flowers' | 'boulder';

/** 높이 약 0.36인 작은 모형. 원점은 바닥이다. 재질은 꼭짓점 색을 쓴다. */
export function propGeometry(kind: TreeKind): THREE.BufferGeometry {
  const trunk = (h = 0.13, low = '#5B3A26', high = '#94623C') => {
    const t = tint(new THREE.CylinderGeometry(0.02, 0.036, h, 7), low, high, 3);
    t.translate(0, h / 2, 0);
    return t;
  };
  if (kind === 'pine') {
    const parts = [trunk(0.1)];
    for (let i = 0; i < 4; i++) {
      const cone = tint(new THREE.ConeGeometry(0.135 - i * 0.028, 0.15, 9, 1), i === 0 ? '#14523F' : '#1F6A4B', i === 3 ? '#A6DC78' : '#4DA868', 11 + i);
      cone.rotateY(i * 0.7);
      cone.translate(0, 0.145 + i * 0.075, 0);
      parts.push(cone);
    }
    return merge(parts);
  }
  if (kind === 'round' || kind === 'blossom' || kind === 'autumn') {
    const pal = kind === 'round' ? ['#2F7F3E', '#C3E86F'] : kind === 'blossom' ? ['#D8608F', '#FFE3EC'] : ['#C8501F', '#FFD35C'];
    const parts = [trunk(0.17)];
    const blobs: Array<[number, number, number, number]> = [
      [0, 0.25, 0, 0.115],
      [0.085, 0.215, 0.03, 0.08],
      [-0.08, 0.22, 0.04, 0.085],
      [0.01, 0.215, -0.085, 0.082],
      [0.02, 0.325, 0.01, 0.08],
    ];
    blobs.forEach(([x, y, z, r], i) => {
      const b = lump(r, 2, 0.09, i * 2 + 1);
      b.translate(x, y, z);
      parts.push(b);
    });
    const crown = tint(merge(parts.splice(1)), pal[0], pal[1], 21);
    return merge([parts[0], crown]);
  }
  if (kind === 'bush') {
    const parts = [
      [0, 0.05, 0, 0.09],
      [0.09, 0.04, 0.02, 0.065],
      [-0.075, 0.04, 0.045, 0.07],
    ].map(([x, y, z, r], i) => {
      const b = lump(r, 2, 0.1, i + 5);
      b.translate(x, y, z);
      return b;
    });
    return tint(merge(parts), '#3B8A3F', '#BFE56C', 33);
  }
  if (kind === 'mushroom') {
    const parts: THREE.BufferGeometry[] = [];
    [[0, 0, 1], [0.1, 0.05, 0.62], [-0.07, 0.08, 0.5]].forEach(([x, z, s], i) => {
      const stem = tint(new THREE.CylinderGeometry(0.02 * s, 0.03 * s, 0.1 * s, 8), '#E8D9BE', '#FFF7E6', 41);
      stem.translate(x, 0.05 * s, z);
      const cap = tint(new THREE.SphereGeometry(0.075 * s, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), '#C81E3A', i === 1 ? '#FFB84D' : '#FF6B5E', 43);
      cap.translate(x, 0.092 * s, z);
      parts.push(stem, cap);
    });
    return merge(parts);
  }
  if (kind === 'flowers') {
    const parts: THREE.BufferGeometry[] = [];
    const cols = ['#FF5C8A', '#FFD21F', '#FF7F50', '#9B6BFF', '#FFFFFF', '#FFD21F', '#FF5C8A'];
    cols.forEach((col, i) => {
      const a = i * 2.4;
      const d = 0.05 + i * 0.026;
      const h = 0.06 + hash01(i, 5, 2) * 0.05;
      const stem = tint(new THREE.CylinderGeometry(0.006, 0.008, h, 5), '#2F7F3E', '#7BC95B', 51);
      stem.translate(Math.cos(a) * d, h / 2, Math.sin(a) * d);
      const head = tint(new THREE.SphereGeometry(0.042, 8, 6), col, col, 53);
      head.scale(1, 0.62, 1);
      head.translate(Math.cos(a) * d, h + 0.008, Math.sin(a) * d);
      parts.push(stem, head);
    });
    return merge(parts);
  }
  // 이끼 낀 바위
  const rock = lump(0.15, 1, 0.16, 8);
  rock.scale(1.1, 0.72, 0.95);
  rock.translate(0, 0.07, 0);
  const small = lump(0.075, 1, 0.16, 4);
  small.translate(0.17, 0.03, 0.06);
  return tint(merge([rock, small]), '#6D7690', '#C7DDA0', 61);
}

/** 산봉우리: 아래는 풀, 가운데는 바위, 꼭대기는 눈. */
export function peakGeometry(seed: number): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(0.3, 0.42, 9, 5).toNonIndexed();
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const tones = [new THREE.Color('#79AE4F'), new THREE.Color('#A58C6A'), new THREE.Color('#8D8AA3'), new THREE.Color('#FFFFFF')];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) + 0.21;
    const k = y / 0.42;
    const n = hash01(Math.round(p.getX(i) * 100), Math.round(p.getZ(i) * 100) + Math.round(y * 100), seed);
    if (k > 0.02 && k < 0.98) {
      p.setX(i, p.getX(i) * (0.82 + n * 0.34));
      p.setZ(i, p.getZ(i) * (0.82 + n * 0.34));
    }
    p.setY(i, y);
    const band = Math.min(3, Math.floor(k * 3.6 + n * 0.7));
    const c = tones[band];
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

/** 부드러운 뭉게구름 한 덩어리. */
export function cloudGeometry(seed: number): THREE.BufferGeometry {
  const n = 12;
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const mid = 1 - Math.abs(i / (n - 1) - 0.5) * 1.5;
    const r = 0.42 + hash01(seed, i + 2) * 0.62 + Math.max(0, mid) * 0.42;
    const b = lump(r, 4, 0.025, seed + i * 3);
    b.scale(1.12, 0.82, 1);
    b.translate((i - (n - 1) / 2) * 0.5, mid * 0.42 + hash01(seed, i + 20) * 0.3, (hash01(seed, i + 30) - 0.5) * 2.3);
    parts.push(b);
  }
  return merge(parts);
}

/** 구름 재질: 위는 햇빛 색, 아래는 그늘 색. 가장자리는 하늘에 스며든다. */
export function cloudMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    toneMapped: false,
    uniforms: { uLight: { value: new THREE.Color('#fff') }, uShade: { value: new THREE.Color('#9cc') }, uFlash: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vP;
      varying vec3 vView;
      void main() {
        vN = normalize(mat3(modelMatrix) * normal);
        vP = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vView = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      uniform vec3 uShade;
      uniform float uFlash;
      varying vec3 vN;
      varying vec3 vP;
      varying vec3 vView;
      void main() {
        vec3 n = normalize(vN);
        // 붓을 여러 번 누른 듯한 얼룩
        float dab = sin(vP.x * 2.3 + sin(vP.y * 2.1) * 1.7) * sin(vP.y * 2.9 + sin(vP.z * 2.4) * 1.4) * 0.09;
        float lit = dot(n, normalize(vec3(-0.45, 0.8, 0.4))) * 0.5 + 0.5 + dab;
        // 봉우리 사이 골은 그늘로 가라앉혀 뭉게뭉게한 덩어리가 보이게 한다
        lit -= smoothstep(0.75, 0.15, dot(n, vView)) * 0.24;
        vec3 col = mix(uShade, uLight, smoothstep(0.30, 0.88, lit));
        col = mix(col, vec3(1.0, 0.985, 0.95), smoothstep(0.80, 0.98, lit) * 0.6);
        col += vec3(0.4, 0.42, 0.55) * uFlash;
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

/** 줄무늬 열기구. 팀 색 두 가지를 번갈아 칠한다. */
export function balloonGeometry(colorA: string, colorB: string): THREE.BufferGeometry {
  const env = new THREE.SphereGeometry(0.8, 24, 18).toNonIndexed();
  const p = env.attributes.position;
  const a = new THREE.Color(colorA);
  const b = new THREE.Color(colorB);
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i += 3) {
    const cx = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3;
    const cz = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    const c = Math.floor(((Math.atan2(cz, cx) + Math.PI) / (Math.PI * 2)) * 12 + 0.001) % 2 ? a : b;
    for (let j = 0; j < 3; j++) col.set([c.r, c.g, c.b], (i + j) * 3);
  }
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y < 0) {
      const k = 1 - (-y / 0.8) ** 2 * 0.45;
      p.setXYZ(i, p.getX(i) * k, y * 1.32, p.getZ(i) * k);
    }
  }
  env.setAttribute('color', new THREE.BufferAttribute(col, 3));
  env.deleteAttribute('uv');
  env.computeVertexNormals();
  const basket = tint(new THREE.CylinderGeometry(0.16, 0.13, 0.2, 10), '#6B4226', '#C98B4E', 71);
  basket.translate(0, -1.5, 0);
  const ropes = [0, 1, 2, 3].map((i) => {
    const r = tint(new THREE.CylinderGeometry(0.008, 0.008, 0.42, 4), '#6B4226', '#6B4226', 72);
    r.translate(Math.cos(i * 1.57) * 0.14, -1.2, Math.sin(i * 1.57) * 0.14);
    return r;
  });
  return merge([env, basket, ...ropes]);
}

/** 날개 두 장짜리 새. userData.wing을 흔들면 날갯짓이 된다. */
export function buildBird(mat: THREE.Material, geo: THREE.BufferGeometry): THREE.Group {
  const g = new THREE.Group();
  const l = new THREE.Mesh(geo, mat);
  const r = new THREE.Mesh(geo, mat);
  r.scale.x = -1;
  g.add(l, r);
  g.userData.flap = (k: number) => {
    l.rotation.z = k;
    r.rotation.z = -k;
  };
  return g;
}

export function birdWingGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.13, 0, 0, -0.1, 0.36, 0.03, -0.05, 0.36, 0.03, -0.05, 0, 0, -0.1, 0.05, 0, -0.18], 3));
  g.computeVertexNormals();
  return g;
}

/** 폭포 물보라에 걸린 무지개. 붓으로 일곱 줄을 그은 모양. */
export function buildRainbow(radius: number): { mesh: THREE.Mesh; dispose: () => void } {
  const geo = new THREE.RingGeometry(radius * 0.84, radius, 72, 1, 0, Math.PI);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
    uniforms: { uR: { value: radius } },
    vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uR;
      varying vec2 vP;
      void main() {
        float a = atan(vP.y, vP.x) / 3.14159265;
        float k = (length(vP) / uR - 0.84) / 0.16 + sin(a * 60.0) * 0.012;
        vec3 col = clamp(abs(mod((1.0 - k) * 4.6 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
        col = mix(vec3(1.0), col, 0.72);
        float edge = smoothstep(0.0, 0.14, k) * smoothstep(1.0, 0.86, k);
        float ends = smoothstep(0.02, 0.3, a) * smoothstep(0.98, 0.7, a);
        gl_FragColor = vec4(col * col, edge * ends * 0.5);
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  return { mesh, dispose: () => { geo.dispose(); mat.dispose(); } };
}
