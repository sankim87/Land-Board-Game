// 결과가 나오기 전(회의·채굴·확정)에 카메라가 열차를 한 대씩 천천히 돌아본다.
// 지금 비추는 모둠은 작은 저장소에 두고, 지도 위 안내 카드(TourCard)가 읽는다.
import { useEffect, useRef, useSyncExternalStore, type MutableRefObject } from 'react';
import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { PublicBoardView } from '@junction/shared/types.js';
import { reducedMotion } from './motion.js';

/** 전체 지도와 열차 한 대를 비추는 시간(초) */
export const TOUR_WIDE = 7;
export const TOUR_TRAIN = 6;
/** 선생님이 지도를 만지면 이만큼 쉬었다가 다시 돈다. */
const REST = 20;
const KEY = 'junction.tour';

interface Tour {
  on: boolean;
  /** 지금 비추는 모둠. 전체 지도면 null */
  team: string | null;
}
let state: Tour = {
  on: typeof localStorage === 'undefined' || localStorage.getItem(KEY) !== 'off',
  team: null,
};
let restUntil = 0;
const listeners = new Set<() => void>();
const set = (next: Partial<Tour>) => {
  if (Object.entries(next).every(([k, v]) => state[k as keyof Tour] === v)) return;
  state = { ...state, ...next };
  listeners.forEach((f) => f());
};
export const useTour = () =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => void listeners.delete(f);
    },
    () => state,
  );
export function switchTour(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // 저장이 막힌 브라우저에서는 이번 화면에서만 기억한다.
  }
  restUntil = 0;
  set({ on, team: null });
}
/** 선생님이 시점을 직접 고르면 순회를 잠시 쉰다. */
export function restTour() {
  restUntil = performance.now() + REST * 1000;
  set({ team: null });
}

export const isTourStage = (b: PublicBoardView) =>
  !!b.relay?.turn && ['meet', 'mine', 'commit'].includes(b.relay.stage);

/** 순회 순서: 전체 지도 한 번, 열차 네 대, 다시 전체 지도… */
export function tourStops(teams: string[]) {
  const stops: (string | null)[] = [];
  teams.forEach((id, i) => {
    if (i % 4 === 0) stops.push(null);
    stops.push(id);
  });
  return stops;
}

export function useTrainTour(stage: {
  board: PublicBoardView;
  camera: MutableRefObject<THREE.PerspectiveCamera | null>;
  controls: MutableRefObject<OrbitControls | null>;
  cameraGoal: MutableRefObject<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>;
  render: MutableRefObject<() => void>;
  fleet: MutableRefObject<Map<string, THREE.Group>>;
  homePose: (preset: 'diorama') => { pos: THREE.Vector3; target: THREE.Vector3 };
}) {
  const latest = useRef(stage);
  latest.current = stage;
  const { on } = useTour();
  const { board } = stage;
  const run = on && isTourStage(board) && !board.paused && board.trains.length > 0;
  /** 몇 번째 장면까지 봤는지. 단계가 바뀌어도 이어서 돈다. */
  const seat = useRef(0);

  useEffect(() => {
    if (!run || reducedMotion()) return;
    const { controls } = latest.current;
    const grab = () => restTour();
    controls.current?.addEventListener('start', grab);
    let frame = 0;
    let before = performance.now();
    let spent = 0;
    // 단계가 바뀐 직후에는 전체 지도부터 보여 준다.
    let wide = true;
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      // 기다리는 동안 내내 도는 연출이라 초당 30장이면 충분하다.
      if (now - before < 30) return;
      const dt = Math.min(0.5, (now - before) / 1000);
      before = now;
      const { board: b, camera, cameraGoal, fleet, homePose, render } = latest.current;
      if (!camera.current || !controls.current) return;
      if (now < restUntil) {
        spent = 0;
        wide = true;
        return;
      }
      const stops = tourStops(b.trains.map((t) => t.id));
      // 단계가 끝나기 직전에는 전체 지도로 돌아온다.
      const closing = b.timerRemainingSec <= 4;
      const id = wide || closing ? null : stops[seat.current % stops.length];
      if ((spent += dt) > (id ? TOUR_TRAIN : TOUR_WIDE) && !closing) {
        spent = 0;
        // 단계 첫머리에 전체 지도를 이미 보여 줬으면 순서표의 전체 지도는 건너뛴다.
        if (!wide || stops[seat.current % stops.length] === null) seat.current++;
        wide = false;
      }
      set({ team: id });
      const model = id ? fleet.current.get(id) : undefined;
      const home = homePose('diorama');
      let { pos, target } = home;
      if (model) {
        target = model.position.clone().setY(0.35);
        const dist = 6.6 * Math.max(1, 1.25 / camera.current.aspect);
        const turn = -0.4 + spent * 0.09;
        pos = new THREE.Vector3(Math.sin(turn) * dist, dist * 0.66, Math.cos(turn) * dist).add(target);
      } else if (camera.current.position.distanceTo(pos) < 0.02) return;
      cameraGoal.current = null;
      const ease = 1 - Math.exp(-dt * 1.9);
      camera.current.position.lerp(pos, ease);
      controls.current.target.lerp(target, ease);
      render.current();
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      controls.current?.removeEventListener('start', grab);
      set({ team: null });
      latest.current.cameraGoal.current = latest.current.homePose('diorama');
      latest.current.render.current();
    };
  }, [run, board.relay?.stage, board.roomCode]);
}
