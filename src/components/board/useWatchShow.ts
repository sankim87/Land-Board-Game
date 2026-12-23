// 턴제 관람 연출(3D). 동선을 한꺼번에 공개한 뒤, 카메라가 한 모둠씩 따라간다.
// 첫 턴은 모든 열차가 함께 달리고, 카메라는 부딪힌 곳에만 다가간다.
// 규칙은 계산하지 않는다. 서버가 보낸 장면 대본(turn.act)을 시각표대로 그리기만 한다.
// 새 방해 요소는 대본에 종류를 더하고 아래 play()에 효과를 하나 더하면 된다.
import { useEffect, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { PublicBoardView } from '@junction/shared/types.js';
import { getOtherStation } from '@junction/shared/maps.js';
import type { ActStep, TurnAct } from '@junction/shared/relayTurns.js';
import { laneOf } from '../relay/TurnMarkers.js';
import { reducedMotion } from './motion.js';
import { actPlace, actStatus, cueOf, liveRace, raceStatus } from './actScene.js';

type Ref<T> = MutableRefObject<T>;
interface Stage {
  board: PublicBoardView;
  scene: Ref<THREE.Scene | null>;
  camera: Ref<THREE.PerspectiveCamera | null>;
  controls: Ref<OrbitControls | null>;
  cameraGoal: Ref<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>;
  host: Ref<HTMLDivElement | null>;
  render: Ref<() => void>;
  fleet: Ref<Map<string, THREE.Group>>;
  /** 열차를 옮긴 자리. 보드가 다시 그려져도 이름표와 열차가 제자리에 있게 한다. */
  moved: (id: string, model: THREE.Group | null) => void;
  stationWorld: (id: string, y?: number) => THREE.Vector3;
  homePose: (preset: 'diorama') => { pos: THREE.Vector3; target: THREE.Vector3 };
}

/** 동선 공개 4초의 시간표(초). 교사용 화면 자막(turns.css)도 같은 시각에 맞춘다. */
const ROUTES_AT = 0.4;
const ROUTES_FOR = 1.7;
const WALLS_AT = 2.3;
const FALL = 0.42;

/** 한 역에 여러 열차가 서면 둥글게 비켜 세운다. */
export function berth(trains: PublicBoardView['trains'], id: string, at: THREE.Vector3) {
  const here = trains.filter((t) => t.stationId === trains.find((x) => x.id === id)?.stationId);
  if (here.length < 2) return at;
  const angle = (2 * Math.PI * here.findIndex((t) => t.id === id)) / here.length;
  at.x += Math.cos(angle) * 0.42;
  at.z += Math.sin(angle) * 0.42;
  return at;
}

const glowTexture = () => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const light = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  light.addColorStop(0, '#fff');
  light.addColorStop(0.3, '#ffffffb0');
  light.addColorStop(1, '#fff0');
  g.fillStyle = light;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
};

/** 불꽃·파편·증기를 한 번에 그리는 점 묶음. 자리가 차면 가장 오래된 점부터 다시 쓴다. */
class Sparks {
  static SIZE = 1400;
  readonly points: THREE.Points;
  private pos = new Float32Array(Sparks.SIZE * 3).fill(-99);
  private shown = new Float32Array(Sparks.SIZE * 3);
  private tint = new Float32Array(Sparks.SIZE * 3);
  private vel = new Float32Array(Sparks.SIZE * 3);
  private life = new Float32Array(Sparks.SIZE);
  private span = new Float32Array(Sparks.SIZE).fill(1);
  private fall = new Float32Array(Sparks.SIZE);
  private next = 0;
  constructor(map: THREE.Texture) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.shown, 3));
    this.points = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        size: 0.34,
        map,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    this.points.frustumCulled = false;
  }
  emit(at: THREE.Vector3, color: THREE.Color, v: [number, number, number], span: number, fall: number) {
    const i = this.next;
    this.next = (i + 1) % Sparks.SIZE;
    this.pos.set([at.x, at.y, at.z], i * 3);
    this.tint.set([color.r, color.g, color.b], i * 3);
    this.vel.set(v, i * 3);
    this.life[i] = this.span[i] = span;
    this.fall[i] = fall;
  }
  step(dt: number) {
    for (let i = 0; i < Sparks.SIZE; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const left = Math.max(0, this.life[i] / this.span[i]);
      const drag = Math.exp(-dt * 1.5);
      this.vel[i * 3 + 1] -= this.fall[i] * dt;
      for (let k = 0; k < 3; k++) {
        this.vel[i * 3 + k] *= drag;
        this.pos[i * 3 + k] += this.vel[i * 3 + k] * dt;
        this.shown[i * 3 + k] = this.tint[i * 3 + k] * left;
      }
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

type V3 = [number, number, number];
interface Rail {
  team: number;
  order: number;
  start: THREE.Vector3;
  end: THREE.Vector3;
  core: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  halo: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  id: string;
}
interface Wall {
  edge: string;
  group: THREE.Group;
  planks: THREE.Mesh[];
  lamp: THREE.Sprite;
  landed: boolean;
  /** 뚫린 뒤 지난 시간. 뚫리기 전에는 -1 */
  gone: number;
  home: { p: THREE.Vector3; r: THREE.Euler }[];
}
interface Ripple {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  age: number;
  span: number;
  size: number;
}

export function useWatchShow(stage: Stage) {
  const latest = useRef(stage);
  latest.current = stage;
  const { board } = stage;
  const turn = board.relay?.turn;
  const on = !!turn && board.relay!.stage === 'watch';
  const racing = on && !!liveRace(turn);
  const wakeRef = useRef<(() => void) | null>(null);

  // 1. 관람이 시작되면 교실 조명을 낮추듯 보드를 어둡게 하고, 끝나면 되돌린다.
  const mood = useRef({ level: 0, base: new WeakMap<THREE.Light, number>() });
  useEffect(() => {
    const m = mood.current;
    // 함께 달릴 때는 지도 전체를 보므로 덜 어둡게 한다.
    const goal = on ? (racing ? 0.6 : 1) : 0;
    if (m.level === goal) return;
    const from = m.level;
    const started = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const { scene, render } = latest.current;
      const p = reducedMotion() ? 1 : Math.min(1, Math.max(0, (now - started) / 700));
      m.level = from + (goal - from) * p;
      scene.current?.children.forEach((child) => {
        const light = child as THREE.Light;
        if (!light.isLight) return;
        if (!m.base.has(light)) m.base.set(light, light.intensity);
        const floor = (light as THREE.HemisphereLight).isHemisphereLight ? 0.3 : 0.16;
        light.intensity = m.base.get(light)! * (1 - (1 - floor) * m.level);
      });
      render.current();
      if (p < 1) frame = requestAnimationFrame(draw);
    };
    draw(started);
    return () => cancelAnimationFrame(frame);
  }, [on, racing]);

  // 2. 무대 장치. 한 번의 관람 동안 하나만 만들고, 끝나면 모두 치운다.
  useEffect(() => {
    const scene = latest.current.scene.current;
    if (!on || !scene) return;
    const calm = reducedMotion();
    const first = latest.current.board.relay!.turn!;
    // 관람 도중에 들어온 화면은 공개 장면을 건너뛴다.
    let time = first.reveal && !calm ? 0 : 60;
    const map = latest.current.board.map;
    const at = latest.current.stationWorld;
    const color = (id: string) =>
      new THREE.Color(latest.current.board.trains.find((t) => t.id === id)?.color ?? '#ffffff');
    /** 어두운 보드에서도 모둠 색이 살아나도록 밝게 */
    const neon = (id: string) => color(id).offsetHSL(0, 0.1, 0.16);

    const root = new THREE.Group();
    scene.add(root);
    const dot = glowTexture();
    const box = new THREE.BoxGeometry(1, 1, 1);
    const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const ringShape = new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2);
    const light = (hex: THREE.ColorRepresentation, opacity: number, map?: THREE.Texture) =>
      new THREE.MeshBasicMaterial({
        color: hex,
        map,
        transparent: true,
        opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
    const sparks = new Sparks(dot);
    root.add(sparks.points);

    // --- 동선 ---
    const rails: Rail[] = [];
    first.teams.forEach((x, team) => {
      let here = latest.current.board.trains.find((t) => t.id === x.id)!.stationId;
      // 관람 도중이면 이미 지난 칸을 거꾸로 되짚어 출발역을 찾는다.
      for (const edge of x.route.slice(0, x.done).reverse()) here = getOtherStation(map.edges[edge], here);
      x.route.forEach((edge, order) => {
        const there = getOtherStation(map.edges[edge], here);
        const start = at(here, 0.24);
        const end = at(there, 0.24);
        const shift = laneOf(first.teams, x.id, edge) * 0.17;
        const upright = Math.abs(start.x - end.x) < 0.01;
        for (const p of [start, end]) p[upright ? 'x' : 'z'] += shift;
        const core = new THREE.Mesh(
          box,
          new THREE.MeshBasicMaterial({ color: neon(x.id), transparent: true, toneMapped: false }),
        );
        const halo = new THREE.Mesh(flat, light(neon(x.id), 0.5, dot));
        core.rotation.y = halo.rotation.y = Math.atan2(end.x - start.x, end.z - start.z);
        root.add(core, halo);
        rails.push({ team, order, start, end, core, halo, id: x.id });
        here = there;
      });
    });

    // --- 바리케이드 ---
    const walls: Wall[] = first.barriers.map((b) => {
      const edge = map.edges[b.edge];
      const a = at(edge.from, 0);
      const c = at(edge.to, 0);
      const group = new THREE.Group();
      group.position.copy(a).lerp(c, 0.5);
      group.rotation.y = -Math.atan2(c.z - a.z, c.x - a.x);
      const planks: THREE.Mesh[] = [];
      const part = (hex: THREE.ColorRepresentation, size: V3, place: V3, turn: V3 = [0, 0, 0]) => {
        const mesh = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: hex, transparent: true }));
        mesh.scale.set(...size);
        mesh.position.set(...place);
        mesh.rotation.set(...turn);
        group.add(mesh);
        planks.push(mesh);
      };
      // 모둠이 놓은 바리케이드와 공사는 가로대, 낙석은 바윗돌, 차량 고장은 기울어진 화차로 구분한다.
      const look = b.teams.length ? 'works' : b.hazard;
      if (look === 'rocks')
        for (let i = 0; i < 9; i++) {
          const size = 0.42 - (i % 4) * 0.06;
          const up = i < 6 ? 0.18 : 0.46;
          part(
            ['#8d8178', '#6f655e', '#a3968b'][i % 3],
            [size, size * 0.85, size],
            [Math.sin(i * 2.4) * 0.3, up, Math.cos(i * 2.4) * (i < 6 ? 0.45 : 0.2)],
            [i * 0.7, i * 1.3, i * 0.4],
          );
        }
      else if (look === 'breakdown') {
        part('#a8452f', [0.95, 0.42, 0.5], [0, 0.5, 0], [0.32, 0.3, 0.12]);
        part('#5d2a20', [0.8, 0.12, 0.38], [0, 0.74, -0.08], [0.32, 0.3, 0.12]);
        for (const [x, z] of [[-0.3, -0.24], [0.3, -0.24], [-0.3, 0.3], [0.45, 0.5]])
          part('#23272d', [0.22, 0.22, 0.08], [x, 0.2, z], [0, 0.3, 0.78]);
      } else {
        const stripe = b.teams.length ? '#ffb521' : '#ff6a2b';
        for (let i = 0; i < 6; i++) part(i % 2 ? (b.teams.length ? '#20242b' : '#fff4e6') : stripe, [0.16, 0.32, 0.2], [0, 0.56, (i - 2.5) * 0.2]);
        for (const z of [-0.45, 0.45]) part('#59616b', [0.1, 0.56, 0.1], [0, 0.28, z]);
      }
      const lamp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: dot,
          color: '#ff4a2e',
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
        }),
      );
      lamp.position.y = look === 'works' ? 0.86 : 1.05;
      group.add(lamp);
      group.visible = b.brokenAt === undefined;
      root.add(group);
      return { edge: b.edge, group, planks, lamp, landed: time > 50, gone: -1, home: planks.map((k) => ({ p: k.position.clone(), r: k.rotation.clone() })) };
    });

    // --- 효과 ---
    const ripples: Ripple[] = [];
    const ripple = (p: THREE.Vector3, hex: THREE.ColorRepresentation, size: number, span: number) => {
      const mesh = new THREE.Mesh(ringShape, light(hex, 1));
      mesh.position.set(p.x, 0.3, p.z);
      root.add(mesh);
      ripples.push({ mesh, age: 0, span, size });
    };
    const beams: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; age: number }[] = [];
    const tube = new THREE.CylinderGeometry(0.34, 0.5, 7, 20, 1, true).translate(0, 3.5, 0);
    const pending: { wait: number; run: () => void }[] = [];
    const v = new THREE.Vector3();
    const burst = (p: THREE.Vector3, tints: THREE.Color[], count: number, speed: number, up: number) => {
      for (let i = 0; i < count; i++) {
        v.randomDirection().multiplyScalar(speed * (0.55 + Math.random() * 0.45));
        sparks.emit(p, tints[i % tints.length], [v.x, v.y + up, v.z], 0.8 + Math.random() * 0.8, 3.2);
      }
    };
    const shake = (px: number) =>
      latest.current.host.current?.animate?.(
        [0, 1, -0.8, 0.6, -0.4, 0.2, 0].map((k, i) => ({
          transform: `translate(${k * px}px, ${(i % 2 ? -k : k) * px * 0.6}px)`,
        })),
        { duration: 380 },
      );
    const gold = new THREE.Color('#ffd257');
    const white = new THREE.Color('#ffffff');
    const deliver = (id: string, station: string, big: boolean) => {
      const p = at(station, 0.3);
      const mine = neon(id);
      ripple(p, big ? gold : mine, big ? 3.1 : 1.9, 0.9);
      const mesh = new THREE.Mesh(tube, light(big ? gold : mine, 0.4));
      mesh.position.copy(p);
      root.add(mesh);
      beams.push({ mesh, age: 0 });
      for (let k = 0; k < (big ? 3 : 1); k++)
        pending.push({
          wait: k * 0.24,
          run: () => {
            const sky = p.clone();
            sky.x += k ? (k === 1 ? 1.1 : -1.1) : 0;
            sky.y = 2.6 + k * 0.5;
            burst(sky, k % 2 ? [gold, white] : [mine, mine, white], big ? 90 : 60, big ? 5 : 3.6, 0.8);
          },
        });
    };
    /** 막힌 모둠이 낸 석탄이 막은 모둠 열차로 날아간다. 누가 이득을 봤는지 눈으로 따라가게 한다. */
    const coins: { mesh: THREE.Sprite; from: THREE.Vector3; to: string; age: number }[] = [];
    const pay = (from: THREE.Vector3, owners: string[]) => {
      for (let k = 0; k < 6; k++) {
        const to = owners[k % owners.length];
        const mesh = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: dot, color: k % 2 ? gold : neon(to), transparent: true, depthWrite: false, toneMapped: false }),
        );
        mesh.scale.setScalar(0.01);
        root.add(mesh);
        coins.push({ mesh, from: from.clone(), to, age: -0.12 * k });
      }
    };
    /** 학생이 기적을 울리면 그 열차에서 증기가 솟고 이름이 떠오른다. */
    const names: { mesh: THREE.Sprite; team: string; age: number; side: number }[] = [];
    let blown = first.whistles.length;
    const cheer = (team: string, name: string) => {
      const c = document.createElement('canvas');
      c.width = 384;
      c.height = 96;
      const g = c.getContext('2d')!;
      g.font = '800 58px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 14;
      g.lineJoin = 'round';
      g.strokeStyle = '#0b1c2a';
      g.strokeText(name, 192, 50, 360);
      g.fillStyle = '#ffffff';
      g.fillText(name, 192, 50, 360);
      const mesh = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false, toneMapped: false }),
      );
      mesh.renderOrder = 30;
      root.add(mesh);
      names.push({ mesh, team, age: 0, side: ((names.length % 3) - 1) * 0.9 });
      const p = latest.current.fleet.current.get(team)?.position;
      if (!p) return;
      const steam = p.clone().setY(1);
      for (let k = 0; k < 34; k++)
        sparks.emit(steam, k % 4 ? white : neon(team), [(Math.random() - 0.5) * 1.1, 1.6 + Math.random() * 1.8, (Math.random() - 0.5) * 1.1], 1 + Math.random() * 0.6, 0);
    };
    /** 장면 속 동작 하나가 일어나는 순간의 효과 */
    const play = (act: TurnAct, step: ActStep) => {
      if (step.kind === 'move') return;
      if (step.kind === 'deliver') return deliver(act.team, step.station, step.first);
      const place = actPlace(map, act, cueOf(step));
      const p = at(place.from, 0.5).lerp(at(place.to, 0.5), 0.5);
      const stop = step.kind === 'stop';
      burst(p, [new THREE.Color('#ff8a2a'), gold, new THREE.Color('#ff4a2e')], stop ? 40 : 110, stop ? 2.6 : 5, 1.6);
      ripple(p, '#ff6a3a', stop ? 1.2 : 2.3, 0.6);
      shake(stop ? 4 : 9);
      // 주인이 없는 사고(owners가 빈 배열)는 석탄을 받는 모둠도 없다.
      if (!stop && step.owners.length) pay(p, step.owners);
    };

    // --- 지금 장면의 주인공: 조명, 목적지 기둥 ---
    const lamp = new THREE.PointLight('#fff3dc', 0, 11, 1.4);
    const pool = new THREE.Mesh(flat, light('#ffffff', 0, dot));
    pool.scale.set(5.2, 1, 5.2);
    const beacon = new THREE.Mesh(tube, light('#ffffff', 0));
    const target = new THREE.Mesh(ringShape, light('#ffffff', 0));
    root.add(lamp, pool, beacon, target);

    // --- 카메라 ---
    const { camera, controls, cameraGoal } = latest.current;
    let held = false;
    const hold = () => (held = true);
    controls.current?.addEventListener('start', hold);
    const wide = () => {
      const h = latest.current.homePose('diorama');
      return {
        pos: new THREE.Vector3(0, h.pos.y * 0.8, h.pos.z * 0.86),
        target: new THREE.Vector3(0, 0, 0.35),
      };
    };
    /** target을 dist만큼 떨어져 내려다보는 자리. turn은 좌우로 도는 각도다. */
    const look = (subject: THREE.Vector3, dist: number, turn: number, height = 0.72) => {
      // 왼쪽 아래 상황판에 가리지 않도록 주인공을 화면 오른쪽 위로 조금 밀어 둔다.
      const target = new THREE.Vector3(Math.sin(turn) - 1.3 * Math.cos(turn), 0, Math.cos(turn) + 1.3 * Math.sin(turn))
        .multiplyScalar(dist * 0.09)
        .add(subject);
      return {
        target,
        pos: new THREE.Vector3(Math.sin(turn) * dist, dist * height, Math.cos(turn) * dist).add(target),
      };
    };
    /** 지금 장면에서 카메라가 있을 자리 */
    const shot = (act: TurnAct, t: number) => {
      const s = actStatus(act, t);
      const model = latest.current.fleet.current.get(act.team);
      const here = (model?.position ?? at(act.from)).clone().setY(0.4);
      const goal = act.goal ? at(act.goal, 0.4) : here;
      const side = goal.x > here.x ? -0.42 : 0.42;
      const reached = act.steps.some((x) => x.kind === 'deliver');
      // 넓은 화면이 아니면 조금 더 물러난다.
      const fit = Math.max(1, 1.25 / (camera.current?.aspect ?? 1));
      if (s.phase === 'intro') return look(here, 5 * fit, side + t * 0.25, 0.55);
      if (s.phase === 'end' && reached) return look(here, 5.4 * fit, side - t * 0.12, 0.62);
      // 도착하지 못했으면 열차와 목적지를 한 화면에 담아 얼마나 남았는지 보여 준다.
      if (s.phase === 'end') {
        const gap = here.distanceTo(goal);
        return look(here.clone().lerp(goal, 0.5), Math.max(6.5, gap * 1.15 + 3) * fit, side * 0.5, 0.95);
      }
      const crash = s.now?.kind === 'break' || s.now?.kind === 'stop';
      const place = actPlace(map, act, t);
      const ahead = at(place.to, 0.4).sub(at(place.from, 0.4)).multiplyScalar(crash ? 0.3 : 0.9);
      return look(here.add(ahead), (crash ? 5.2 : 7.6) * fit, side, crash ? 0.6 : 0.82);
    };
    /** 함께 달리는 장면: 넓게 보다가 부딪힌 곳으로 다가가고, 끝나면 가장 멀리 간 열차를 비춘다. */
    const raceShot = (race: TurnAct[], t: number) => {
      const { crash, over, best } = raceStatus(race, t);
      const fit = Math.max(1, 1.25 / (camera.current?.aspect ?? 1));
      if (crash.length) {
        const spot = actPlace(map, crash[0].act, t);
        return look(at(spot.from, 0.4).lerp(at(spot.to, 0.4), 0.4), 5.6 * fit, 0.42, 0.66);
      }
      if (over && best.length === 1) {
        const model = latest.current.fleet.current.get(best[0].team);
        if (model) return look(model.position.clone().setY(0.4), 6.4 * fit, -0.3 + t * 0.02, 0.72);
      }
      const h = wide();
      // 왼쪽 상황판에 가리지 않게 지도를 오른쪽으로 민다.
      const shift = new THREE.Vector3(-1.7, 0, 0);
      return { pos: h.pos.multiplyScalar(1.06).add(shift), target: h.target.add(shift) };
    };
    const swing = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    // 화면 시계: 1초마다 오는 서버 시계 사이를 이어 준다.
    const clock = { server: first.clock, paused: board.paused, got: performance.now(), shown: first.clock };
    const played = new Set<string>();
    let current = '';
    const last = new Map<string, THREE.Vector3>();
    let puff = 0;
    let frame = 0;
    let before = performance.now();
    const draw = (now: number) => {
      // 느린 컴퓨터에서도 장면이 밀리지 않도록 실제로 흐른 시간을 쓴다.
      const dt = Math.min(0.5, Math.max(0.001, (now - before) / 1000));
      before = now;
      const live = latest.current.board.relay?.turn;
      if (!live) return;
      const paused = latest.current.board.paused;
      const step = paused ? 0 : dt;
      time += step;
      // 공개 장면이 늦게 그려져도 출발하면 바로 따라잡는다.
      if (!live.reveal) time = Math.max(time, 8);

      if (live.clock !== clock.server || paused !== clock.paused) {
        clock.paused = paused;
        clock.server = live.clock;
        clock.got = now;
      }
      const due = clock.server + (paused ? 0 : Math.min(1.1, (now - clock.got) / 1000));
      clock.shown = Math.abs(due - clock.shown) > 1.5 || calm ? due : clock.shown + step + (due - clock.shown - step) * Math.min(1, dt * 5);
      const act = live.act;
      const race = liveRace(live);
      /** 지금 달리는 모둠들의 대본 */
      const acts = act ? [act] : (race ?? []);
      const t = acts.length ? Math.max(0, clock.shown - acts[0].start) : 0;
      const scene = act ? board.round + act.team : race ? board.round + 'race' : '';
      if (scene !== current) {
        // 장면이 바뀌면 선생님이 잡고 있던 카메라를 돌려받는다.
        current = scene;
        held = false;
        played.clear();
        // 장면 도중에 들어온 화면은 지난 효과를 다시 터뜨리지 않는다.
        for (const a of acts) for (const [i, x] of a.steps.entries()) if (cueOf(x) < t - 1.5) played.add(a.team + i);
      }
      for (const a of acts)
        for (const [i, x] of a.steps.entries())
          if (!played.has(a.team + i) && cueOf(x) <= t) {
            played.add(a.team + i);
            if (!calm) play(a, x);
          }
      for (; blown < live.whistles.length; blown++)
        if (!calm) cheer(live.whistles[blown].team, live.whistles[blown].name);

      // 열차: 주인공은 대본대로 달리고, 나머지는 자기 역에 서 있다.
      const { trains } = latest.current.board;
      for (const [id, model] of latest.current.fleet.current) {
        const train = trains.find((x) => x.id === id);
        if (!train) continue;
        let goal: THREE.Vector3;
        const own = acts.find((a) => a.team === id);
        const place = own ? actPlace(map, own, t) : null;
        // 서버 위치는 최대 1초 늦게 바뀐다. 장면의 자리와 같아진 뒤에만 역 안의 대기 자리로 옮긴다.
        if (place && (place.part > 0 || place.from !== train.stationId)) {
          goal = at(place.from).lerp(at(place.to), place.part);
          const dir = at(place.to).sub(at(place.from));
          if (dir.lengthSq() > 0.01) {
            const want = Math.atan2(dir.x, dir.z);
            const off = Math.atan2(Math.sin(want - model.rotation.y), Math.cos(want - model.rotation.y));
            model.rotation.y += off * (calm ? 1 : 1 - Math.exp(-dt * 12));
          }
        } else goal = berth(trains, id, at(train.stationId));
        goal.y = model.position.y;
        const gap = goal.distanceTo(model.position);
        if (gap < 0.0005) continue;
        // 화면이 오래 멈췄다 돌아오면 미끄러지지 않고 바로 제자리로 간다.
        if (calm || gap > 5) model.position.copy(goal);
        else model.position.lerp(goal, 1 - Math.exp(-dt * 14));
        latest.current.moved(id, model);
      }

      const star = act && latest.current.fleet.current.get(act.team);
      const glow = 1 - Math.exp(-dt * 5);
      lamp.intensity += ((star ? 7 : 0) - lamp.intensity) * glow;
      pool.material.opacity += ((star ? 0.28 : 0) - pool.material.opacity) * glow;
      const waiting = act?.goal && !act.steps.some((x) => x.kind === 'deliver' && x.at <= t);
      beacon.material.opacity += ((waiting ? 0.34 : 0) - beacon.material.opacity) * glow;
      target.material.opacity += ((waiting ? 0.95 : 0) - target.material.opacity) * glow;
      if (star && act) {
        lamp.position.copy(star.position).add(v.set(0.8, 2.6, 1.6));
        pool.position.copy(star.position).setY(0.22);
        for (const m of [pool, beacon, target]) m.material.color.copy(neon(act.team));
        if (act.goal) {
          beacon.position.copy(at(act.goal, 0.2));
          target.position.copy(at(act.goal, 0.32));
          target.scale.setScalar(calm ? 0.9 : 0.8 + 0.2 * Math.sin(time * 4));
        }
      }

      const state = new Map(acts.map((a) => [a.team, actStatus(a, t)]));
      for (const r of rails) {
        const x = live.teams[r.team];
        const status = state.get(r.id);
        const lead = !!status;
        const done = status?.done ?? x.done;
        const fuel = status?.fuel ?? x.fuel ?? 0;
        // 한 모둠의 장면에서는 그 모둠의 동선만 밝게 남긴다.
        const dim = live.reveal || lead ? 1 : act ? 0.16 : 0.4;
        const grown = calm
          ? 1
          : THREE.MathUtils.clamp(
              ((time - ROUTES_AT) / ROUTES_FOR) * Math.max(1, x.route.length) - r.order,
              0,
              1,
            );
        const passed = r.order < done;
        // 석탄이 모자라 가지 못할 칸은 흐리게 남긴다.
        const short = !live.reveal && r.order >= done + fuel;
        const beat = calm ? 1 : 0.78 + 0.22 * Math.sin(time * 7 - r.order * 1.1);
        r.core.visible = r.halo.visible = grown > 0.01;
        const length = r.start.distanceTo(r.end) * grown;
        r.core.position.lerpVectors(r.start, r.end, grown / 2);
        r.core.scale.set(passed ? 0.05 : lead ? 0.2 : 0.15, 0.05, length);
        r.core.material.opacity = (passed ? 0.3 : short ? 0.4 : 1) * dim;
        r.halo.position.copy(r.core.position);
        r.halo.scale.set(1.25, 1, length * 1.5);
        r.halo.material.opacity = (passed ? 0.1 : short ? 0.12 : 0.8 * beat) * dim * dim;
      }
      walls.forEach((w, i) => {
        const since = time - WALLS_AT - i * 0.14;
        // 서버는 돌파를 조금 늦게 알린다. 화면에서는 부딪히는 순간에 맞춰 부순다.
        const rams = acts.flatMap((a) => a.steps.flatMap((x, i) => (x.kind === 'break' || x.kind === 'stop') && x.edge === w.edge ? [{ key: a.team + i, kind: x.kind }] : []));
        const ahead = rams.some((x) => !played.has(x.key));
        const broken = rams.length
          ? rams.some((x) => x.kind === 'break' && played.has(x.key))
          : live.barriers.find((b) => b.edge === w.edge)?.brokenAt !== undefined;
        // 같은 순간에 부딪힌 다른 모둠의 장면에서는 바리케이드를 다시 세워 둔다.
        if (ahead && !broken && !w.group.visible) {
          w.group.visible = w.lamp.visible = true;
          w.gone = -1;
          w.planks.forEach((p, k) => {
            p.position.copy(w.home[k].p);
            p.rotation.copy(w.home[k].r);
            (p.material as THREE.MeshBasicMaterial).opacity = 1;
          });
        }
        if (broken && w.gone < 0 && w.group.visible) w.gone = 0;
        if (w.gone >= 0) {
          w.lamp.visible = false;
          if (step > 0) {
            w.gone += step;
            w.planks.forEach((p, k) => {
              const side = k % 2 ? 1 : -1;
              p.position.x += side * (1.6 + k * 0.3) * step;
              p.position.z += (k - 3) * 0.7 * step;
              p.position.y = Math.max(0.1, 0.56 + 3.4 * w.gone - 6 * w.gone * w.gone);
              p.rotation.x += 7 * step;
              p.rotation.z += side * 9 * step;
              (p.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - w.gone / 1.3);
            });
          }
          if (w.gone > 1.3 || calm) {
            w.group.visible = false;
            w.gone = -1;
          }
          return;
        }
        const drop = THREE.MathUtils.clamp(since / FALL, 0, 1);
        w.group.position.y = calm ? 0 : 8 * (1 - drop * drop);
        w.group.scale.setScalar(calm || since > 0 ? 1 : 0.001);
        if (drop === 1 && !w.landed) {
          w.landed = true;
          ripple(w.group.position, '#ffb521', 1.6, 0.6);
          burst(w.group.position.clone().setY(0.3), [gold, new THREE.Color('#ffb521')], 26, 2.4, 0.6);
          shake(5);
        }
        w.lamp.scale.setScalar(calm ? 1 : 0.8 + 0.6 * Math.max(0, Math.sin(time * 9 + i)));
      });

      if (step > 0) {
        for (let i = pending.length - 1; i >= 0; i--)
          if ((pending[i].wait -= step) <= 0) pending.splice(i, 1)[0].run();
        for (let i = ripples.length - 1; i >= 0; i--) {
          const r = ripples[i];
          const p = Math.min(1, (r.age += step) / r.span);
          r.mesh.scale.setScalar(0.2 + r.size * (1 - (1 - p) ** 3));
          r.mesh.material.opacity = 1 - p;
          if (p === 1) {
            root.remove(r.mesh);
            r.mesh.material.dispose();
            ripples.splice(i, 1);
          }
        }
        for (let i = beams.length - 1; i >= 0; i--) {
          const b = beams[i];
          const p = Math.min(1, (b.age += step) / 1.6);
          b.mesh.material.opacity = 0.4 * (1 - p);
          b.mesh.scale.set(1 - p * 0.6, Math.min(1, p * 6), 1 - p * 0.6);
          if (p === 1) {
            root.remove(b.mesh);
            b.mesh.material.dispose();
            beams.splice(i, 1);
          }
        }
        for (let i = coins.length - 1; i >= 0; i--) {
          const c = coins[i];
          const p = (c.age += step) / 1.1;
          if (p < 0) continue;
          const home = latest.current.fleet.current.get(c.to)?.position;
          if (home) c.mesh.position.lerpVectors(c.from, home, Math.min(1, p));
          c.mesh.position.y = 0.6 + Math.sin(Math.PI * Math.min(1, p)) * 2.4;
          c.mesh.scale.setScalar(0.75);
          if (p >= 1) {
            if (home) ripple(home, neon(c.to), 1.1, 0.5);
            root.remove(c.mesh);
            c.mesh.material.dispose();
            coins.splice(i, 1);
          }
        }
        for (let i = names.length - 1; i >= 0; i--) {
          const n = names[i];
          const p = (n.age += step) / 2.6;
          const home = latest.current.fleet.current.get(n.team)?.position;
          if (home) n.mesh.position.set(home.x + n.side, 1.5 + p * 1.9, home.z);
          // 멀리서 보는 장면에서도 이름이 읽히도록 카메라 거리에 맞춘다.
          const size = (camera.current?.position.distanceTo(n.mesh.position) ?? 10) * 0.055 * Math.min(1, n.age * 6);
          n.mesh.scale.set(size * 4, size, 1);
          n.mesh.material.opacity = Math.min(1, (1 - p) * 3);
          if (p >= 1) {
            root.remove(n.mesh);
            n.mesh.material.map?.dispose();
            n.mesh.material.dispose();
            names.splice(i, 1);
          }
        }
        // 달리는 열차는 모둠 색 불티를 뒤로 흘린다.
        if (!calm && (puff += step) > 0.035) {
          puff = 0;
          for (const [id, model] of latest.current.fleet.current) {
            const old = last.get(id);
            if (old && old.distanceTo(model.position) > 0.015) {
              v.copy(model.position).setY(0.55);
              for (let k = 0; k < 2; k++)
                sparks.emit(v, k ? white : neon(id), [(Math.random() - 0.5) * 0.7, 0.9, (Math.random() - 0.5) * 0.7], 0.75, 0);
            }
            last.set(id, model.position.clone());
          }
        }
        sparks.step(step);

        // 한 모둠의 장면은 열차를 따라가고, 공개와 마무리 때는 지도 전체를 천천히 돈다. 누가 지도를 잡으면 멈춘다.
        if (!held && !calm && camera.current && controls.current) {
          const goal = act ? shot(act, t) : race ? raceShot(race, t) : wide();
          if (!act && !race) goal.pos.copy(swing.copy(goal.pos).applyAxisAngle(upAxis, Math.sin(time * 0.22) * 0.13));
          cameraGoal.current = null;
          const ease = 1 - Math.exp(-step * (act ? 2.8 : 1.6));
          camera.current.position.lerp(goal.pos, ease);
          controls.current.target.lerp(goal.target, ease);
        }
      }
      // 동작 줄이기를 켠 기기는 움직이는 카메라 대신 장면마다 한 번 자리를 바꾼다.
      if (calm && !held && camera.current && controls.current) {
        const goal = act ? shot(act, 1e6) : race ? raceShot(race, 0) : wide();
        cameraGoal.current = null;
        camera.current.position.copy(goal.pos);
        controls.current.target.copy(goal.target);
      }
      latest.current.render.current();
      if (!calm && !paused) frame = requestAnimationFrame(draw);
      else frame = 0;
    };
    wakeRef.current = () => {
      if (!frame) {
        before = performance.now();
        frame = requestAnimationFrame(draw);
      }
    };
    draw(before);
    return () => {
      cancelAnimationFrame(frame);
      wakeRef.current = null;
      controls.current?.removeEventListener('start', hold);
      for (const id of latest.current.fleet.current.keys()) latest.current.moved(id, null);
      cameraGoal.current = latest.current.homePose('diorama');
      scene.remove(root);
      root.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        m?.dispose();
      });
      for (const n of names) n.mesh.material.map?.dispose();
      for (const g of [box, flat, ringShape, tube, sparks.points.geometry]) g.dispose();
      dot.dispose();
      latest.current.render.current();
    };
  }, [on, board.round, board.roomCode]);

  const stepsKey = board.relay?.teams.map((t) => t.steps).join('|') ?? '';
  useEffect(() => {
    if (on) wakeRef.current?.();
  }, [on, board.paused, turn?.reveal, turn?.act?.team, racing, turn?.log.length, turn?.whistles.length, stepsKey]);
}
