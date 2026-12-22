// 규칙 극장 무대 부품: 선로·역·열차. 열차 색은 게임과 같은 TRAIN_THEMES를 쓴다.
import React from 'react';
import { TRAIN_THEMES } from '../../../games/junction/shared/themes.js';
import './junction-rules.css';

type Pt = readonly [number, number];

/** color를 주면 그 색으로 칠한 경로가 된다. */
export const Rail: React.FC<{ a: Pt; b: Pt; color?: string; glow?: boolean }> = ({ a, b, color = '#4B5563', glow }) => {
  const d = `M ${a[0]} ${a[1]} L ${b[0]} ${b[1]}`;
  return (
    <g>
      {glow && <path d={d} stroke={color} strokeWidth={40} strokeLinecap="round" opacity={0.25} />}
      <path d={d} stroke="#3F3324" strokeWidth={26} strokeLinecap="round" opacity={0.25} transform="translate(0 5)" />
      <path d={d} stroke={color} strokeWidth={22} strokeLinecap="round" fill="none" />
      <path d={d} stroke="rgba(255,255,255,.75)" strokeWidth={8} strokeDasharray="4 16" fill="none" />
    </g>
  );
};

export const Station: React.FC<{ p: Pt; label?: string; big?: boolean; tone?: 'dest' | 'block' }> = ({ p, label, big, tone }) => (
  <g transform={`translate(${p[0]} ${p[1]})`}>
    <circle r={big ? 34 : 24} fill={tone === 'dest' ? '#F59E0B' : tone === 'block' ? '#FEE2E2' : '#FFFDF8'} stroke={tone === 'block' ? '#DC2626' : '#1F2937'} strokeWidth={7} />
    {label && (
      <text y={big ? 72 : 60} textAnchor="middle" className="jr-st-label">
        {label}
      </text>
    )}
  </g>
);

/** 경로(꺾은선)를 따라 달리는 열차. at = 지나간 구간 수(소수 가능) */
export const Train: React.FC<{ path: Pt[]; at: number; no: number; dy?: number; dim?: boolean; z?: number; className?: string }> = ({ path, at, no, dy = 0, dim, z = 50, className = '' }) => {
  const segs = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], p[1] - path[i][1]));
  const total = segs.reduce((s, v) => s + v, 0) || 1;
  const whole = Math.floor(at);
  const done = segs.slice(0, whole).reduce((s, v) => s + v, 0) + (segs[whole] ?? 0) * (at - whole);
  const d = `M ${path.map((p) => `${p[0]} ${p[1] + dy}`).join(' L ')}`;
  const th = TRAIN_THEMES[no - 1];
  return (
    <div
      className={`jr-train ${dim ? 'is-dim' : ''} ${className}`}
      style={{ offsetPath: `path('${d}')`, offsetDistance: `${(done / total) * 100}%`, zIndex: z }}
    >
      <img src="./assets/png/locomotive-icon.png" alt="" />
      <span className="jr-train-no" style={{ background: th.color, color: th.textOnColor }}>
        {th.numberLabel}
      </span>
    </div>
  );
};
