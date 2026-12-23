// ============================================================================
// 게임 칸 한 개의 땅과 소품을 한 덩어리로 만든다 (2026-12-23, San: "3D 맵이 지저분하다").
// - 칸 윗면은 무늬 없이 깨끗한 색 한 가지, 모서리는 비스듬히 깎아 밝은 선이 보이게 한다.
// - 소품은 풍경마다 한 종류만 둔다: 숲 = 나무 3그루, 산지 = 봉우리 1~2개, 평지 = 거의 비움.
// - 땅과 소품을 합쳐 칸마다 한 번만 그린다 (예전에는 칸 하나에 최대 12번 그렸다).
// ============================================================================
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Biome } from './atlasBiomes.js';
import { peakGeometry, propGeometry, type TreeKind } from './atlasPaintMeshes.js';
import { QUIET_LAND, quietGeometry } from './atlasTerritory.js';
import { hash01 } from './atlasTextures.js';

/** 칠하지 않은 땅의 색. 연하고 채도가 낮아 팀 물감만 진하게 보인다 */
export const LAND_COLOR: Record<string, { top: string; edge: string }> = {
  PLAINS: { top: '#E4EED2', edge: '#C3D6A6' },
  FOREST: { top: '#D2E4C6', edge: '#A9C79A' },
  HIGHLAND: { top: '#EDE5D2', edge: '#D2C2A0' },
  MEADOW: { top: '#E4EED2', edge: '#C3D6A6' },
  HARBOR: { top: '#D6EBEE', edge: '#A9CFD6' },
  FOG_RUINS: { top: '#E4DFF0', edge: '#C2B9DA' },
  LANDMARK: { top: '#F4E7D0', edge: '#DCC49A' },
  CRYSTAL: { top: '#DDE8F8', edge: '#B2C8E8' },
  CAPITAL: { top: '#F8EAC0', edge: '#E0B95A' },
};
const EARTH = '#CDA985';
/** 모서리를 깎은 육각 기둥. 원점은 물 높이(y=0)의 칸 가운데다. */
export function landGeometry(kind: string, r: number, height: number, bottom: number): THREE.BufferGeometry {
  const look = LAND_COLOR[kind] ?? LAND_COLOR.PLAINS;
  const rows: Array<[radius: number, y: number, color: string]> = [
    [0, height, look.top],
    [r * 0.93, height, look.top],
    [r, height - 0.05, look.edge],
    [r, height - 0.14, EARTH],
    [r, bottom, EARTH],
  ];
  const pos: number[] = [];
  const col: number[] = [];
  const at = ([radius, y]: (typeof rows)[number], i: number) => [Math.sin((i * Math.PI) / 3) * radius, y, Math.cos((i * Math.PI) / 3) * radius];
  for (let k = 0; k < rows.length - 1; k++) {
    // 깎은 면은 윗면보다 밝게 두어 칸의 테두리가 깨끗한 선으로 보인다
    const c = new THREE.Color(k === 0 ? look.top : k === 1 ? '#FBFAF2' : rows[k][2]);
    for (let i = 0; i < 6; i++) {
      const tri = [at(rows[k], i), at(rows[k + 1], i), at(rows[k + 1], i + 1)];
      if (k > 0) tri.push(at(rows[k], i), at(rows[k + 1], i + 1), at(rows[k], i + 1));
      for (const p of tri) {
        pos.push(...p);
        col.push(c.r, c.g, c.b);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

type PropId = TreeKind | 'peak1' | 'peak2';
const props = new Map<string, THREE.BufferGeometry>();
/** 소품 원본은 한 번만 만들어 두고 칸마다 복사해 쓴다. */
function prop(id: PropId, vivid: boolean): THREE.BufferGeometry {
  const key = `${id}|${vivid}`;
  let geo = props.get(key);
  if (!geo) {
    geo = id === 'peak1' || id === 'peak2' ? peakGeometry(id === 'peak1' ? 1 : 2) : propGeometry(id);
    if (!vivid) quietGeometry(geo, QUIET_LAND);
    props.set(key, geo);
  }
  return geo;
}

export interface TileLook {
  q: number;
  r: number;
  /** 풍경 이름 또는 지형 이름 */
  kind: Biome | string;
  height: number;
  /** 팀이 칠한 칸이면 소품을 제 색으로 두고 수를 줄인다 */
  owned: boolean;
  /** 강·보물 상자가 있는 칸은 소품을 두지 않는다 */
  bare: boolean;
  /** 0~1. 소품이 모이는 방향 */
  jitter: number;
}

/** 칸 하나에 놓을 소품 목록. 표식이 서는 칸 가운데는 비운다. */
export function tileProps(t: TileLook): Array<{ id: PropId; ang: number; dist: number; scale: number; turn: number }> {
  if (t.bare) return [];
  const side = t.jitter * Math.PI * 2;
  if (t.kind === 'FOREST') {
    const id: PropId = hash01(t.q, t.r, 64) < 0.6 ? 'pine' : 'round';
    return [
      { id, ang: side, dist: 0.5, scale: 1.75, turn: side },
      { id, ang: side + 0.95, dist: 0.58, scale: 1.3, turn: side + 2 },
      { id, ang: side - 0.9, dist: 0.6, scale: 1.15, turn: side + 4 },
    ].slice(0, t.owned ? 2 : 3);
  }
  if (t.kind === 'HIGHLAND') {
    return [
      { id: 'peak1' as const, ang: side, dist: 0.36, scale: 1.45 + t.jitter * 0.2, turn: side },
      { id: 'peak2' as const, ang: side + 1.25, dist: 0.56, scale: 0.85, turn: side + 1 },
    ].slice(0, t.owned ? 1 : 2);
  }
  if (t.kind === 'PLAINS' && !t.owned && t.jitter < 0.3) return [{ id: 'bush', ang: side, dist: 0.55, scale: 1.5, turn: side }];
  return [];
}

export function tileGeometry(t: TileLook, r: number, bottom: number): THREE.BufferGeometry {
  const parts = [landGeometry(t.kind, r, t.height, bottom)];
  for (const p of tileProps(t)) {
    parts.push(
      prop(p.id, t.owned)
        .clone()
        .rotateY(p.turn)
        .scale(p.scale, p.scale, p.scale)
        .translate(Math.cos(p.ang) * p.dist, t.height, Math.sin(p.ang) * p.dist),
    );
  }
  const out = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return out;
}
