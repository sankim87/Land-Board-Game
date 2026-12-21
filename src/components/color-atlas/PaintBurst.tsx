import React from 'react';

// The same SVG is placed in board coordinates in 2D and projected to the
// centre of a world-space tile in 3D. It never receives pointer events.
export interface Ink {
  key: string;
  color?: string;
  challengers: string[];
}
export function PaintBurst({ ink }: { ink: Ink }) {
  return (
    <svg viewBox="-60 -60 120 120" className="atlas-ink" width="100%" height="100%" aria-hidden>
      {ink.challengers.map((color, i) => (
        <g key={i} transform={`rotate(${(360 * i) / ink.challengers.length - 15})`}>
          <g className="ink-duel" fill={color} stroke="#fff" strokeWidth="2">
            <path d="M-54 -2 Q-18 -29 2 0 Q-19 28 -54 -2Z" />
            <circle cx="-43" cy="15" r="5" />
          </g>
        </g>
      ))}
      {ink.color && (
        <g
          className={ink.challengers.length ? 'ink-spread is-contested' : 'ink-spread'}
          fill={ink.color}
          stroke="white"
          strokeWidth="2"
        >
          <path d="M-28 -24 Q-38 -46 -14 -33 Q0 -26 6 -44 Q14 -50 17 -29 Q22 -19 37 -26 Q53 -26 36 -9 Q27 1 45 12 Q52 25 26 22 Q16 25 21 39 Q15 51 1 34 Q-6 29 -18 43 Q-33 47 -27 26 Q-24 17 -43 17 Q-56 12 -36 1 Q-26 -5 -46 -16 Q-49 -26 -28 -24Z" />
          <circle cx="-38" cy="32" r="5" />
          <circle cx="33" cy="-39" r="4" />
          <path
            d="M-14 0 L-4 10 L17 -12"
            fill="none"
            stroke="#123449"
            strokeWidth="10"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M-14 0 L-4 10 L17 -12"
            fill="none"
            strokeWidth="5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      )}
    </svg>
  );
}
