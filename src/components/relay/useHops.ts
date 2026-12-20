import { useEffect, useRef, useState } from 'react';
import type { PublicBoardView } from '@junction/shared/types';

export function positions(b: PublicBoardView) {
  return (
    b.relay?.teams.flatMap((team) => {
      const train = b.trains.find((t) => t.id === team.id);
      return train
        ? [
            {
              id: team.id,
              steps: team.steps,
              at: train.stationId,
              number: train.numberLabel,
              color: train.color,
              score: train.score,
            },
          ]
        : [];
    }) ?? []
  );
}
type Positions = ReturnType<typeof positions>;
export function confirmed(before: Positions, after: Positions) {
  return after.flatMap((t) => {
    const old = before.find((p) => p.id === t.id);
    return old && old.steps + 1 === t.steps && old.at !== t.at
      ? [{ ...t, from: old.at, gain: t.score - old.score, until: Date.now() + 1700 }]
      : [];
  });
}
// Compare consecutive authoritative snapshots. Never infer a route after a reconnect.
export function useHops(b: PublicBoardView) {
  const now = positions(b),
    key = JSON.stringify(now);
  const previous = useRef(now);
  const prevRoom = useRef(b.roomCode);
  const [hops, setHops] = useState<ReturnType<typeof confirmed>>([]);
  useEffect(() => {
    if (prevRoom.current !== b.roomCode) {
      prevRoom.current = b.roomCode;
      previous.current = now;
      setHops([]);
      return;
    }
    const next = confirmed(previous.current, now);
    previous.current = now;
    if (next.length) setHops((old) => [...old.filter((h) => !next.some((n) => n.id === h.id)), ...next]);
  }, [b.roomCode, key]);
  useEffect(() => {
    if (!hops.length) return;
    const timers = hops.map((h) =>
      window.setTimeout(
        () => setHops((old) => old.filter((x) => x !== h)),
        Math.max(0, h.until - Date.now()),
      ),
    );
    return () => timers.forEach((t) => clearTimeout(t));
  }, [hops]);
  return hops;
}
