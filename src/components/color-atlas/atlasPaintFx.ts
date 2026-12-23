// ============================================================================
// 떠 있는 섬 3D 보드의 "그림" 연출 (2026-12-22, San: "물감이 칠한 듯한 화면").
// 1. createPaintedSky  붓 자국이 보이는 하늘과 발아래 구름 바다 (안쪽을 보는 큰 구)
// 2. createPainter     3D 장면을 한 번 그린 뒤, 붓 터치 필터를 씌워 화면에 옮긴다
//    - 붓 터치: 구와하라(Kuwahara) 필터. 가장자리는 남기고 면 안쪽만 붓 자국처럼 뭉친다
//    - 채색 등장: reveal 0 → 1 동안 연필 밑그림 위로 붓이 지나가며 색이 채워진다
// 3. MOODS             단계별 하늘·햇빛 색
// 화질 단계(level): 2 붓 터치(교사가 켤 때만) / 1 기본, 필터 없이 바로 그린다 / 0 느린 기기, 선명도를 낮춘다.
// 기본이던 붓 터치는 칸 경계를 뭉개 지저분해 보이고 가장 무거웠다 (2026-12-23).
// ============================================================================
import * as THREE from 'three';
import { hash01 } from './atlasTextures.js';

export type MoodId = 'CHARGE' | 'DEPLOY' | 'LIGHTNING' | 'REVEAL' | 'FINALE';

export interface Mood {
  skyTop: string;
  skyLow: string;
  cloud: string;
  shade: string;
  sun: string;
  sunPower: number;
  hemi: string;
  hemiPower: number;
}

/** 팀 색이 바뀌어 보이지 않도록 햇빛은 흰색에서 크게 벗어나지 않게 둔다. 분위기는 주로 하늘이 만든다. */
export const MOODS: Record<MoodId, Mood> = {
  CHARGE: { skyTop: '#3E9BEA', skyLow: '#9ADBF5', cloud: '#FFFDF6', shade: '#A9CDF0', sun: '#FFF2D6', sunPower: 2.5, hemi: '#EAF6FF', hemiPower: 1.35 },
  DEPLOY: { skyTop: '#6D6BD8', skyLow: '#F3B3C4', cloud: '#FFF1E2', shade: '#C79BD6', sun: '#FFE2BD', sunPower: 2.6, hemi: '#F6ECFF', hemiPower: 1.25 },
  LIGHTNING: { skyTop: '#2C3A78', skyLow: '#6E7FC0', cloud: '#D6DBF5', shade: '#5A639F', sun: '#FFF6E0', sunPower: 2.2, hemi: '#DCE4FF', hemiPower: 1.2 },
  REVEAL: { skyTop: '#14A3B8', skyLow: '#8FE3D2', cloud: '#FFF6E6', shade: '#FFD3C4', sun: '#FFEFCF', sunPower: 2.7, hemi: '#F2FAFF', hemiPower: 1.35 },
  FINALE: { skyTop: '#3B2A78', skyLow: '#F08A6B', cloud: '#FFE3C2', shade: '#A45C93', sun: '#FFE0B0', sunPower: 2.7, hemi: '#FBEFFF', hemiPower: 1.25 },
};

export interface MoodColors {
  skyTop: THREE.Color;
  skyLow: THREE.Color;
  cloud: THREE.Color;
  shade: THREE.Color;
  sun: THREE.Color;
  hemi: THREE.Color;
  sunPower: number;
  hemiPower: number;
}

export function moodColors(id: MoodId): MoodColors {
  const m = MOODS[id];
  const c = (hex: string) => new THREE.Color(hex);
  return { skyTop: c(m.skyTop), skyLow: c(m.skyLow), cloud: c(m.cloud), shade: c(m.shade), sun: c(m.sun), hemi: c(m.hemi), sunPower: m.sunPower, hemiPower: m.hemiPower };
}

/** a를 b 쪽으로 k(0~1)만큼 옮긴다. */
export function mixMood(a: MoodColors, b: MoodColors, k: number): void {
  for (const key of ['skyTop', 'skyLow', 'cloud', 'shade', 'sun', 'hemi'] as const) a[key].lerp(b[key], k);
  a.sunPower += (b.sunPower - a.sunPower) * k;
  a.hemiPower += (b.hemiPower - a.hemiPower) * k;
}

/** 이어 붙여도 이음매가 없는 256px 노이즈. R·G에 서로 다른 무늬를 담는다. */
function noiseTexture(): THREE.DataTexture {
  const n = 256;
  const data = new Uint8Array(n * n * 4);
  const layer = (x: number, y: number, cells: number, salt: number) => {
    const s = n / cells;
    const gx = Math.floor(x / s);
    const gy = Math.floor(y / s);
    const ease = (v: number) => v * v * (3 - 2 * v);
    const fx = ease(x / s - gx);
    const fy = ease(y / s - gy);
    const at = (i: number, j: number) => hash01(i % cells, j % cells, salt);
    const top = at(gx, gy) + (at(gx + 1, gy) - at(gx, gy)) * fx;
    const low = at(gx, gy + 1) + (at(gx + 1, gy + 1) - at(gx, gy + 1)) * fx;
    return top + (low - top) * fy;
  };
  const fbm = (x: number, y: number, salt: number) =>
    layer(x, y, 4, salt) * 0.5 + layer(x, y, 8, salt + 1) * 0.26 + layer(x, y, 16, salt + 2) * 0.15 + layer(x, y, 32, salt + 3) * 0.09;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4;
      data[i] = fbm(x, y, 100) * 255;
      data[i + 1] = fbm(x, y, 200) * 255;
      data[i + 2] = hash01(x, y, 300) * 255;
      data[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------------------
// 하늘
// ---------------------------------------------------------------------------
export interface PaintedSky {
  mesh: THREE.Mesh;
  update: (time: number, mood: MoodColors, flash: number) => void;
  dispose: () => void;
}

export function createPaintedSky(): PaintedSky {
  const noise = noiseTexture();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      uNoise: { value: noise },
      uTime: { value: 0 },
      uFlash: { value: 0 },
      uTop: { value: new THREE.Color() },
      uLow: { value: new THREE.Color() },
      uCloud: { value: new THREE.Color() },
      uShade: { value: new THREE.Color() },
      uSun: { value: new THREE.Color() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime;
      uniform float uFlash;
      uniform vec3 uTop;
      uniform vec3 uLow;
      uniform vec3 uCloud;
      uniform vec3 uShade;
      uniform vec3 uSun;
      varying vec3 vDir;

      void main() {
        vec3 d = normalize(vDir);
        // 카메라는 늘 내려다보므로, 화면에 보이는 것은 대부분 발아래 구름 바다다.
        float down = max(0.06, -d.y);
        vec2 p = d.xz / down;
        vec2 drift = vec2(uTime * 0.0035, uTime * 0.0016);

        // 소용돌이: 노이즈로 좌표를 두 번 비틀어 붓이 휘감은 결을 만든다
        vec2 q = p * 0.085 + drift;
        vec2 w1 = texture2D(uNoise, q).rg - 0.5;
        vec2 w2 = texture2D(uNoise, q * 1.7 + w1 * 0.55 - drift * 1.4).rg - 0.5;
        float body = texture2D(uNoise, q * 1.25 + w2 * 0.42).r;
        // 붓결: 흐름 방향으로 길게 늘인 줄무늬
        vec2 flow = normalize(w2 + vec2(0.35, 0.1));
        vec2 along = vec2(dot(p, flow), dot(p, vec2(-flow.y, flow.x)));
        float bristle = texture2D(uNoise, vec2(along.x * 0.06, along.y * 0.62) + w1 * 0.2).g - 0.5;

        float cover = smoothstep(0.43, 0.60, body + bristle * 0.16);
        float lit = smoothstep(0.50, 0.70, body + w2.x * 0.30 + bristle * 0.22);

        float h = smoothstep(-0.98, -0.10, d.y);
        vec3 air = mix(uTop, uLow, h) * (1.0 + bristle * 0.34);
        vec3 cloud = mix(uShade, uCloud, lit) * (1.0 + bristle * 0.16);
        vec3 col = mix(air, cloud, cover * 0.92);

        // 수평선 가까이는 빛 안개, 해가 있는 쪽은 따뜻하게
        float haze = smoothstep(0.42, 0.04, -d.y);
        col = mix(col, uLow * 1.08, haze * 0.75);
        float sunSide = max(0.0, dot(normalize(d.xz + 1e-4), normalize(vec2(-9.0, 8.0))));
        col += uSun * pow(sunSide, 3.0) * 0.12;
        col += vec3(0.62, 0.66, 0.9) * uFlash * (0.35 + 0.65 * cover);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const geo = new THREE.SphereGeometry(90, 32, 20);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return {
    mesh,
    update(time, mood, flash) {
      mat.uniforms.uTime.value = time;
      mat.uniforms.uFlash.value = flash;
      mat.uniforms.uTop.value.copy(mood.skyTop);
      mat.uniforms.uLow.value.copy(mood.skyLow);
      mat.uniforms.uCloud.value.copy(mood.cloud);
      mat.uniforms.uShade.value.copy(mood.shade);
      mat.uniforms.uSun.value.copy(mood.sun);
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      noise.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// 붓 터치 필터
// ---------------------------------------------------------------------------

/**
 * 채색 순서 지도. 어두운 곳부터 칠해진다 (R = 칠해지는 시각 0~1, G = 붓털 결).
 * 큰 붓질을 위에서 아래로, 좌우를 번갈아 겹쳐 그린다.
 */
function strokeOrderTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 288;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgb(236,128,0)';
  g.fillRect(0, 0, w, h);
  const rows = 7;
  // 늦게 칠해지는 붓질을 먼저 그려, 겹치는 곳은 이른 시각이 이기게 한다
  for (let i = rows - 1; i >= 0; i--) {
    const y = ((i + 0.5) / rows) * h;
    const ltr = i % 2 === 0;
    for (let b = 0; b < 26; b++) {
      const off = (b / 25 - 0.5) * (h / rows) * 1.7;
      const jitter = hash01(i, b, 7) * 46;
      const t0 = i / rows;
      const grd = g.createLinearGradient(ltr ? 0 : w, 0, ltr ? w : 0, 0);
      const tone = (t: number) => Math.round(Math.max(0, Math.min(1, t)) * 226 + hash01(b, i, 9) * 14);
      const bristle = Math.round(70 + hash01(b, i, 11) * 150);
      grd.addColorStop(0, `rgb(${tone(t0 * 0.72)},${bristle},0)`);
      grd.addColorStop(1, `rgb(${tone(t0 * 0.72 + 0.27)},${bristle},0)`);
      g.strokeStyle = grd;
      g.lineWidth = (h / rows / 26) * 2.4;
      g.beginPath();
      const slope = (hash01(i, 1, 13) - 0.5) * 34;
      g.moveTo(ltr ? -jitter : w + jitter, y + off - slope);
      g.quadraticCurveTo(w / 2, y + off + slope * 1.6, ltr ? w + jitter : -jitter, y + off + slope);
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export interface Painter {
  render: (scene: THREE.Scene, camera: THREE.Camera, level: number, reveal: number) => void;
  resize: (cssWidth: number, cssHeight: number) => void;
  dispose: () => void;
}

/** 붓 필터가 다룰 최대 픽셀 수. 4K 전광판에서도 필터 비용이 일정하게 유지된다. */
const MAX_PIXELS = 1_900_000;

export function createPainter(renderer: THREE.WebGLRenderer): Painter {
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const order = strokeOrderTexture();
  const mat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uScene: { value: target.texture },
      uOrder: { value: order },
      uTexel: { value: new THREE.Vector2() },
      uBrush: { value: 1 },
      uReveal: { value: 1 },
      uPaper: { value: new THREE.Color('#FBF4E4') },
      uPencil: { value: new THREE.Color('#4A4E69') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uScene;
      uniform sampler2D uOrder;
      uniform vec2 uTexel;
      uniform float uBrush;
      uniform float uReveal;
      uniform vec3 uPaper;
      uniform vec3 uPencil;
      varying vec2 vUv;

      float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float grain(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }

      // 네 방향 창 가운데 색이 가장 고른 창의 평균을 고른다. 경계는 지키고 면은 붓 자국처럼 뭉친다.
      vec3 brush(vec2 uv) {
        vec3 best = vec3(0.0);
        float total = 0.0;
        for (int k = 0; k < 4; k++) {
          vec2 dir = vec2(k == 0 || k == 3 ? -1.0 : 1.0, k < 2 ? -1.0 : 1.0);
          vec3 m = vec3(0.0);
          vec3 s = vec3(0.0);
          for (int i = 0; i < 4; i++) {
            for (int j = 0; j < 4; j++) {
              vec3 c = min(texture2D(uScene, uv + dir * vec2(float(i), float(j)) * uTexel).rgb, vec3(4.0));
              m += c;
              s += c * c;
            }
          }
          m /= 16.0;
          vec3 v = abs(s / 16.0 - m * m);
          float w = 1.0 / (0.00002 + pow(v.r + v.g + v.b, 2.0));
          best += m * w;
          total += w;
        }
        return best / total;
      }

      void main() {
        vec3 raw = texture2D(uScene, vUv).rgb;
        vec3 col = raw;
        vec2 px = vUv / uTexel;
        if (uBrush > 0.5) {
          col = mix(raw, brush(vUv), 0.86);
          // 색을 조금 진하게, 어두운 곳은 푸른 보라 쪽으로 (수채 물감의 그늘)
          float l = luma(col);
          col = max(vec3(0.0), mix(vec3(l), col, 1.14));
          col = mix(col, col * vec3(0.92, 0.94, 1.12), smoothstep(0.32, 0.0, l) * 0.6);
          // 캔버스 천 결과 붓 자국 두께
          float weave = sin(px.x * 1.9) * sin(px.y * 1.9) * 0.5 + (grain(px * 0.55) - 0.5);
          col *= 1.0 + weave * 0.035;
          // 가장자리는 물감이 살짝 진하게 고인다
          vec2 e = (vUv - 0.5) * vec2(1.0, 0.94);
          col *= 1.0 - smoothstep(0.42, 0.78, length(e)) * 0.22;
        }

        if (uReveal < 0.999) {
          vec2 o = texture2D(uOrder, vUv).rg;
          float at = o.r + (o.g - 0.5) * 0.10;
          float edge = uReveal * 1.16 - at;
          float wet = smoothstep(0.0, 0.035, edge);
          // 아직 칠하지 않은 곳: 종이 위 연필 밑그림
          vec2 t = uTexel * 1.4;
          float a = luma(texture2D(uScene, vUv + vec2(t.x, 0.0)).rgb) - luma(texture2D(uScene, vUv - vec2(t.x, 0.0)).rgb);
          float b = luma(texture2D(uScene, vUv + vec2(0.0, t.y)).rgb) - luma(texture2D(uScene, vUv - vec2(0.0, t.y)).rgb);
          float line = smoothstep(0.05, 0.32, sqrt(a * a + b * b));
          line *= 0.55 + 0.45 * grain(px * 0.8);
          vec3 sketch = mix(uPaper * (0.97 + 0.05 * grain(px * 0.35)), uPencil, line * 0.72);
          // 갓 칠한 붓 끝은 물감이 두껍고 밝다
          float ridge = smoothstep(0.0, 0.03, edge) * (1.0 - smoothstep(0.03, 0.12, edge));
          col = mix(sketch, col * (1.0 + ridge * 0.35), wet);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const stage = new THREE.Scene();
  stage.add(quad);
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let width = 4;
  let height = 4;

  return {
    render(scene, camera, level, reveal) {
      // 필터가 할 일이 없으면 화면에 바로 그린다
      if (level < 2 && reveal >= 0.999) {
        // 쓰지 않는 동안은 큰 도화지를 비워 그래픽 메모리를 돌려준다
        if (target.width !== 4) target.setSize(4, 4);
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        return;
      }
      if (target.width !== width || target.height !== height) target.setSize(width, height);
      mat.uniforms.uBrush.value = level >= 2 ? 1 : 0;
      mat.uniforms.uReveal.value = reveal;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(stage, flat);
    },
    resize(cssWidth, cssHeight) {
      const ratio = Math.min(renderer.getPixelRatio(), Math.sqrt(MAX_PIXELS / Math.max(1, cssWidth * cssHeight)));
      const w = (width = Math.max(8, Math.round(cssWidth * ratio)));
      const h = (height = Math.max(8, Math.round(cssHeight * ratio)));
      // 붓 크기는 화면 높이에 비례한다 (작은 노트북과 큰 전광판에서 같은 굵기로 보인다)
      const step = Math.max(0.75, h / 900);
      mat.uniforms.uTexel.value.set(step / w, step / h);
    },
    dispose() {
      target.dispose();
      order.dispose();
      mat.dispose();
      quad.geometry.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// 기기 성능에 맞춘 단계 조절
// ---------------------------------------------------------------------------
/** on: 붓 터치를 켜 둔다. auto: 필터 없이 그리고, 느리면 선명도를 낮춘다 */
export type PaintFxSetting = 'auto' | 'on';
const FX_KEY = 'atlas.paintfx';

export function readPaintFx(): PaintFxSetting {
  try {
    return window.localStorage.getItem(FX_KEY) === 'on' ? 'on' : 'auto';
  } catch {
    return 'auto';
  }
}

export function savePaintFx(v: PaintFxSetting): void {
  try {
    window.localStorage.setItem(FX_KEY, v);
  } catch {
    /* 저장 못 해도 이번 화면에는 적용된다 */
  }
}

/** 보기 도구의 붓 터치 버튼에 보일 내용. level은 지금 화면에 적용된 단계다. */
export function paintFxButton(level: number): { on: boolean; label: string; title: string } {
  if (level >= 2) return { on: true, label: '붓 터치', title: '화면이 느리면 꺼 주세요' };
  if (level === 1) return { on: false, label: '붓 터치', title: '누르면 그림처럼 붓 자국을 입혀요. 화면이 느려질 수 있어요' };
  return { on: false, label: '붓 터치', title: '화면이 느려서 선명도를 자동으로 낮췄어요. 붓 터치는 끈 채로 두세요' };
}

/**
 * 화면 간격을 재서 느리면 한 단계 낮춘다.
 * 간격 45개의 가운데 값이 limitMs보다 길면 낮추고, 다시 올리지는 않는다 (왔다 갔다 하지 않게).
 */
export function createFxGovernor(limitMs = 48) {
  let samples: number[] = [];
  return {
    push(deltaMs: number): boolean {
      // 탭 전환처럼 크게 멈춘 구간은 뺀다
      if (deltaMs > 1000) return false;
      samples.push(deltaMs);
      if (samples.length < 45) return false;
      const mid = samples.sort((a, b) => a - b)[22];
      samples = [];
      return mid > limitMs;
    },
    reset() {
      samples = [];
    },
  };
}
