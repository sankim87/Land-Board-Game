// 학생 폰 전용 지도. 교사용 화면 지도(요소 약 2,000개)를 그대로 쓰면 저가 폰이 버벅여서 따로 그린다.
// 1. 바뀌지 않는 바탕(강·선로·역)은 한 번만 그린다.
// 2. 옮기고 확대할 때는 viewBox만 바꾼다.
// 3. 우리 열차는 크게, 다른 열차는 작게 그린다.
import { memo, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { RelayPrivate } from '@junction/shared/relay.js';
import type { Board } from './RelayParts.js';
import { TurnMarkers } from './TurnMarkers.js';
import { TrainShape, trainNumber } from './TrainArt.js';

const CELL = 98;
const PAD = 74;
const MAX_ZOOM = 3.2;
type Point = { x: number; y: number };

/** 내용이 같으면 예전 객체를 돌려준다. 서버가 초마다 새 객체를 보내도 다시 그리지 않는다. */
export function useSame<T>(value: T): T {
  const kept = useRef<{ input: T; text: string | undefined; value: T } | null>(null);
  if (kept.current && Object.is(kept.current.input, value)) return kept.current.value;
  const text = JSON.stringify(value);
  if (!kept.current || kept.current.text !== text) kept.current = { input: value, text, value };
  else kept.current.input = value;
  return kept.current.value;
}

type MapState = Board['map'];
const place = (map: MapState, id: string): Point => ({
  x: PAD + (map.stations[id]?.col ?? 0) * CELL,
  y: PAD + (map.stations[id]?.row ?? 0) * CELL,
});

const Ground = memo(function Ground({ map }: { map: MapState }) {
  const h = PAD * 2 + (map.rows - 1) * CELL;
  const river = PAD + (map.riverAfterCol + 0.5) * CELL;
  const edges = Object.values(map.edges);
  const line = (e: (typeof edges)[number]) => {
    const a = place(map, e.from),
      b = place(map, e.to);
    return `M${a.x} ${a.y}L${b.x} ${b.y}`;
  };
  const all = edges.map(line).join('');
  const bridges = edges.filter((e) => e.isBridge).map(line).join('');
  return (
    <g>
      <rect x={-2000} y={-2000} width={6000} height={6000} fill="#f1ebdb" />
      <rect x={river - 33} y={-2000} width={66} height={4000 + h} fill="#8cc6e4" />
      {map.lakes?.map(({ row, col }) => (
        <ellipse key={`${row},${col}`} cx={PAD + col * CELL} cy={PAD + row * CELL} rx={62} ry={56} fill="#8cc6e4" stroke="#6fb0d3" strokeWidth={4} />
      ))}
      <path d={bridges} stroke="#b98a4e" strokeWidth={26} />
      <path d={all} stroke="#5d7280" strokeWidth={9} />
      <path d={all} stroke="#fbf8ef" strokeWidth={4} strokeDasharray="5 6" />
      {Object.keys(map.stations).map((id) => {
        const p = place(map, id);
        return <circle key={id} cx={p.x} cy={p.y} r={9} fill="#fff" stroke="#5d7280" strokeWidth={4} />;
      })}
    </g>
  );
});

interface LayerProps {
  /** 멀리서 봐도 열차가 작아지지 않게 키우는 배율 */
  big?: number;
  board: Board;
  mine: string;
  me: RelayPrivate;
  spyRoute?: string[];
  onStation?: (id: string) => void;
  onEdge?: (id: string) => void;
}
const Layers = memo(function Layers({ big = 1, board, mine, me, spyRoute, onStation, onEdge }: LayerProps) {
  const { map, trains } = board;
  const posOf = (id: string) => place(map, id);
  const self = trains.find((t) => t.id === mine);
  const at = self && posOf(self.stationId);
  const others = new Map<string, typeof trains>();
  for (const t of trains)
    if (t.id !== mine) others.set(t.stationId, [...(others.get(t.stationId) ?? []), t]);
  return (
    <>
      <TurnMarkers under board={board} posOf={posOf} mine={mine} me={me} />
      {spyRoute?.map((id) => {
        const e = map.edges[id];
        if (!e) return null;
        const a = posOf(e.from),
          b = posOf(e.to);
        return (
          <line key={id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#d3452f" strokeWidth={9} strokeDasharray="3 13" strokeLinecap="round" />
        );
      })}
      {[...others].map(([station, list]) => {
        const p = posOf(station);
        return list.map((t, i) => (
          <g key={t.id} transform={`translate(${p.x + (i - (list.length - 1) / 2) * 30 * big} ${p.y}) scale(${big})`}>
            <rect x={-17} y={-17} width={34} height={34} rx={10} fill={t.color} stroke="#fff" strokeWidth={3} />
            <text y={8} textAnchor="middle" fontSize={22} fontWeight={900} fill={t.textOnColor}>
              {trainNumber(t)}
            </text>
          </g>
        ));
      })}
      <TurnMarkers board={board} posOf={posOf} mine={mine} me={me} big={big} />
      {self && at && (
        <g transform={`translate(${at.x} ${at.y}) scale(${big})`} pointerEvents="none" data-mine={self.stationId}>
          <circle className="pm-ring" r={40} fill={self.color} />
          <g transform="translate(0 26) scale(.86)">
            <TrainShape t={self} />
          </g>
          {/* 위에 자리가 없으면 이름표를 열차 아래에 붙인다. */}
          <g transform={at.y < 91 * big ? 'translate(0 50)' : 'translate(0 -72)'}>
            <rect x={-46} y={-19} width={92} height={36} rx={18} fill="#133344" stroke="#fff" strokeWidth={4} />
            <text y={8} textAnchor="middle" fontSize={23} fontWeight={900} fill="#ffcd62">
              우리
            </text>
          </g>
        </g>
      )}
      {onEdge &&
        Object.values(map.edges).map((e) => {
          const a = posOf(e.from),
            b = posOf(e.to);
          return (
            <line key={e.id} data-edge-id={e.id} className="pm-hit" x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={46} onClick={() => onEdge(e.id)} />
          );
        })}
      {onStation &&
        Object.keys(map.stations)
          .filter((id) => id !== self?.stationId && id !== me.destination)
          .map((id) => {
            const p = posOf(id);
            return (
              <circle key={id} data-station-id={id} className="pm-hit" cx={p.x} cy={p.y} r={44} fill="transparent" onClick={() => onStation(id)} />
            );
          })}
    </>
  );
});

export function PhoneMap({
  board,
  mine,
  me,
  fit,
  focus,
  cameraKey,
  spyRoute,
  onStation,
  onEdge,
}: LayerProps & {
  /** 이 역들이 모두 보이게 맞춘다. */
  fit: string[];
  /** 단추가 가리면 안 되는 역. 없으면 우리 열차가 있는 역이다. */
  focus?: string;
  /** 바뀌면 다시 맞춘다. */
  cameraKey: string;
}) {
  // 시계처럼 지도와 상관없는 값은 빼고, 지도에 나오는 값이 바뀔 때만 다시 그린다.
  const map = useSame(board.map);
  const trains = useSame(board.trains);
  const relay = useSame(board.relay);
  const still = useMemo(() => ({ ...board, map, trains, relay }), [map, trains, relay]); // eslint-disable-line react-hooks/exhaustive-deps
  const self = useSame({ ...me, energy: 0, question: undefined });
  const spy = useSame(spyRoute ?? []);
  const tap = useRef({ onStation, onEdge });
  tap.current = { onStation, onEdge };
  const moved = useRef(false);
  const pickStation = useMemo(
    () => (onStation ? (id: string) => void (moved.current || tap.current.onStation?.(id)) : undefined),
    [!onStation], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const pickEdge = useMemo(
    () => (onEdge ? (id: string) => void (moved.current || tap.current.onEdge?.(id)) : undefined),
    [!onEdge], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const width = PAD * 2 + (map.cols - 1) * CELL,
    height = PAD * 2 + (map.rows - 1) * CELL;
  const box = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState(1);
  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => el.clientWidth && setRatio(el.clientHeight / el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const minZoom = Math.min(1, (width * ratio) / height);
  const keep = (z: number, c: Point) => {
    const w = width / z,
      h = (width / z) * ratio;
    return {
      z,
      x: w >= width ? width / 2 : Math.min(width - w / 2, Math.max(w / 2, c.x)),
      y: h >= height ? height / 2 : Math.min(height - h / 2, Math.max(h / 2, c.y)),
    };
  };
  const [cam, setCam] = useState({ z: 1, x: width / 2, y: height / 2 });
  const [free, setFree] = useState(false);
  useEffect(() => setFree(false), [cameraKey]);
  const spots = fit.filter((id) => map.stations[id]).join();
  useEffect(() => {
    if (free || !spots) return;
    const pts = spots.split(',').map((id) => place(map, id));
    const xs = pts.map((p) => p.x),
      ys = pts.map((p) => p.y);
    // 열차와 목적지의 이름표는 역 위나 아래에 붙으므로 위아래를 조금 더 비운다.
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys) - CELL * 0.9, Math.max(...ys) + CELL * 0.9];
    const margin = CELL * 0.95;
    const w = Math.max(x1 - x0 + margin * 2, (y1 - y0 + margin * 2) / ratio, CELL * 3);
    setCam(keep(Math.min(MAX_ZOOM, Math.max(minZoom, width / w)), { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spots, free, ratio, map]);

  // 손가락 하나로 옮기고 두 개로 확대한다. 화면 한 번에 한 번만 반영한다.
  const fingers = useRef(new Map<number, Point>());
  const from = useRef<{ cam: typeof cam; at: Point; gap: number } | null>(null);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const middle = () => {
    const f = [...fingers.current.values()];
    return {
      at: { x: f.reduce((a, p) => a + p.x, 0) / f.length, y: f.reduce((a, p) => a + p.y, 0) / f.length },
      gap: f.length > 1 ? Math.hypot(f[0].x - f[1].x, f[0].y - f[1].y) : 0,
    };
  };
  const grab = () => {
    from.current = fingers.current.size ? { cam, ...middle() } : null;
  };
  const down = (e: PointerEvent) => {
    cancelAnimationFrame(frame.current);
    if (!fingers.current.size) moved.current = false;
    // 누른 SVG 요소에서 캡처해야 짧은 탭도 원래 역에 전달된다.
    (e.target as Element).setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    grab();
  };
  const move = (e: PointerEvent) => {
    if (!fingers.current.has(e.pointerId) || !from.current) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = middle(),
      start = from.current;
    if (!moved.current) {
      if (Math.hypot(now.at.x - start.at.x, now.at.y - start.at.y) < 8 && Math.abs(now.gap - start.gap) < 8) return;
      moved.current = true;
      setFree(true);
    }
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const z = start.gap ? Math.min(MAX_ZOOM, Math.max(minZoom, (start.cam.z * now.gap) / start.gap)) : start.cam.z;
      const unit = width / z / (box.current?.clientWidth || 1);
      setCam(
        keep(z, {
          x: start.cam.x - (now.at.x - start.at.x) * unit,
          y: start.cam.y - (now.at.y - start.at.y) * unit,
        }),
      );
    });
  };
  const up = (e: PointerEvent) => {
    if (!fingers.current.delete(e.pointerId)) return;
    cancelAnimationFrame(frame.current);
    grab();
  };
  const zoom = (k: number) => {
    setFree(true);
    setCam((c) => keep(Math.min(MAX_ZOOM, Math.max(minZoom, c.z * k)), c));
  };
  const w = width / cam.z,
    h = w * ratio;
  // 0.25 단위로 끊어 확대하는 동안 매번 다시 그리지 않는다.
  const mySpot = focus ?? trains.find((t) => t.id === mine)?.stationId;
  const at = mySpot && map.stations[mySpot] ? place(map, mySpot) : null;
  // 목적지가 지도 밖에 있으면 가장자리에 방향과 이름을 붙인다. 누르면 목적지로 옮겨 간다.
  const goal = me.destination && map.stations[me.destination] ? place(map, me.destination) : null;
  const gone = goal && (Math.abs(goal.x - cam.x) > w / 2 - 20 || Math.abs(goal.y - cam.y) > h / 2 - 20) ? goal : null;
  const edgeAt = (v: number, mid: number, size: number, pad: number) =>
    Math.min(100 - pad, Math.max(pad, 50 + ((v - mid) / size) * 100)) + '%';
  const big = Math.min(2, Math.max(1, Math.round(6 / cam.z) / 4));
  // 확대 단추는 열차와 목적지를 가리지 않는 구석에 놓는다.
  const goals = me.destination ? [me.destination] : (relay?.teams.find((t) => t.id === mine)?.goals ?? []);
  const px = (box.current?.clientWidth || 360) / w;
  const keepClear = [
    ...goals.filter((id) => map.stations[id]).map((id) => place(map, id)),
    ...(at ? [at] : []),
  ].map((p) => ({
    x: Math.min(w, Math.max(0, p.x - cam.x + w / 2)) * px,
    y: Math.min(h, Math.max(0, p.y - cam.y + h / 2)) * px,
  }));
  const corner =
    ['', ' is-top', ' is-left', ' is-top is-left'].find((c) =>
      keepClear.every((p) => {
        const byX = c.includes('left') ? p.x : w * px - p.x;
        const byY = c.includes('top') ? p.y : h * px - p.y;
        return byX > (free ? 230 : 140) || byY > 95;
      }),
    ) ?? '';
  return (
    <div
      ref={box}
      className="pm"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onLostPointerCapture={up}
    >
      <svg viewBox={`${cam.x - w / 2} ${cam.y - h / 2} ${w} ${h}`} role="group" aria-label="작전 지도">
        <Ground map={map} />
        <Layers big={big} board={still} mine={mine} me={self} spyRoute={spy} onStation={pickStation} onEdge={pickEdge} />
      </svg>
      {gone && (
        <button
          className="pm-goal"
          style={{ left: edgeAt(gone.x, cam.x, w, 19), top: edgeAt(gone.y, cam.y, h, 12) }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => {
            setFree(true);
            setCam((c) => keep(c.z, gone));
          }}
        >
          <svg
            aria-hidden
            viewBox="0 0 16 16"
            width={16}
            height={16}
            style={{ transform: `rotate(${Math.atan2(gone.y - cam.y, gone.x - cam.x)}rad)` }}
          >
            <path d="M1 5.5H7V1L15 8L7 15V10.5H1Z" fill="currentColor" />
          </svg>
          목적지 {map.stations[me.destination!].code}
        </button>
      )}
      <div className={'pm-tools' + corner} onPointerDown={(e) => e.stopPropagation()}>
        <button aria-label="지도 크게" onClick={() => zoom(1.35)}>
          +
        </button>
        <button aria-label="지도 작게" onClick={() => zoom(1 / 1.35)}>
          −
        </button>
        {free && (
          <button className="is-mine" onClick={() => setFree(false)}>
            우리 열차로
          </button>
        )}
      </div>
    </div>
  );
}
