import React from 'react';
import type {
  JunctionGameSettings,
  MapVariation,
  MysteryBoxMode,
} from '../../../games/junction/shared/types.js';

/**
 * 분기점 로비 게임 설정.
 * - 라운드 수(1~12), 맵 변형, 물음표 상자, 비밀 미션, 단계 시간 프리셋
 * 값은 엔진 settings 에 저장되고, 시작 버튼이 rounds 를 그대로 쓴다.
 */
export const MAX_ROUNDS_UI = 12;

const TIME_PRESETS: Array<{ id: string; title: string; sub: string; v: Pick<JunctionGameSettings, 'quizSec' | 'negotiateSec' | 'finalizeSec' | 'resolveSec'> }> = [
  { id: 'short', title: '짧게', sub: '퀴즈 45 · 협상 90초', v: { quizSec: 45, negotiateSec: 90, finalizeSec: 30, resolveSec: 25 } },
  { id: 'normal', title: '보통', sub: '퀴즈 60 · 협상 120초', v: { quizSec: 60, negotiateSec: 120, finalizeSec: 45, resolveSec: 35 } },
  { id: 'long', title: '길게', sub: '퀴즈 90 · 협상 180초', v: { quizSec: 90, negotiateSec: 180, finalizeSec: 60, resolveSec: 45 } },
];

const MAP_OPTIONS: Array<{ id: MapVariation; title: string; sub: string }> = [
  { id: 'classic', title: '고정 맵', sub: '매번 같은 지도' },
  { id: 'shuffle', title: '섞인 맵', sub: '판마다 새 지도' },
  { id: 'chaos', title: '혼돈 맵', sub: '끊긴 길 더 많이' },
];

const BOX_OPTIONS: Array<{ id: MysteryBoxMode; title: string; sub: string }> = [
  { id: 'off', title: '상자 없음', sub: '규칙만으로' },
  { id: 'normal', title: '상자 보통', sub: '열차 2대당 1개' },
  { id: 'many', title: '상자 많이', sub: '열차 1대당 1개' },
];

export function estimateMinutes(s: JunctionGameSettings): number {
  const perRound = s.quizSec + s.negotiateSec + s.finalizeSec + s.resolveSec;
  return Math.round((perRound * s.rounds) / 60);
}

interface Props {
  settings: JunctionGameSettings;
  send: (action: string, payload?: Record<string, unknown>) => void;
}

export const JunctionSettingsPanel: React.FC<Props> = ({ settings, send }) => {
  const timePreset =
    TIME_PRESETS.find(
      (p) =>
        p.v.quizSec === settings.quizSec &&
        p.v.negotiateSec === settings.negotiateSec &&
        p.v.finalizeSec === settings.finalizeSec,
    )?.id ?? null;

  const setRounds = (n: number) =>
    send('teacher:updateSettings', { rounds: Math.max(1, Math.min(MAX_ROUNDS_UI, n)) });

  return (
    <div className="jx-setup-panel" aria-label="게임 설정">
      <div className="jx-setup-row is-inline">
        <span className="jx-setup-label">라운드</span>
        <div className="jx-stepper" role="group" aria-label="라운드 수">
          <button type="button" onClick={() => setRounds(settings.rounds - 1)} disabled={settings.rounds <= 1} aria-label="라운드 줄이기">
            −
          </button>
          <strong className="mono">{settings.rounds}</strong>
          <button type="button" onClick={() => setRounds(settings.rounds + 1)} disabled={settings.rounds >= MAX_ROUNDS_UI} aria-label="라운드 늘리기">
            +
          </button>
        </div>
        <span className="jx-setup-hint">약 {estimateMinutes(settings)}분 · 게임 중에도 늘리고 줄일 수 있어요</span>
      </div>

      <details className="jx-setup-more">
        <summary>
          <span>세부 설정</span>
          <em>
            {TIME_PRESETS.find((p) => p.id === timePreset)?.title ?? '사용자 시간'} ·{' '}
            {MAP_OPTIONS.find((o) => o.id === settings.mapVariation)?.title} ·{' '}
            {BOX_OPTIONS.find((o) => o.id === settings.mysteryBoxes)?.title} · 비밀 미션{' '}
            {settings.secretMissions ? '켬' : '끔'}
          </em>
        </summary>
      <div className="jx-setup-row">
        <span className="jx-setup-label">단계 시간</span>
        <div className="jx-mode-strip">
          {TIME_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`jx-mode-pill ${timePreset === p.id ? 'is-on' : ''}`}
              aria-pressed={timePreset === p.id}
              onClick={() => send('teacher:updateSettings', { ...p.v })}
            >
              <strong>{p.title}</strong>
              <span>{p.sub}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="jx-setup-row">
        <span className="jx-setup-label">지도</span>
        <div className="jx-mode-strip">
          {MAP_OPTIONS.map((o) => (
            <button
              key={o.id}
              type="button"
              className={`jx-mode-pill ${settings.mapVariation === o.id ? 'is-on' : ''}`}
              aria-pressed={settings.mapVariation === o.id}
              onClick={() => send('teacher:updateSettings', { mapVariation: o.id })}
            >
              <strong>{o.title}</strong>
              <span>{o.sub}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="jx-setup-row">
        <span className="jx-setup-label">물음표 상자</span>
        <div className="jx-mode-strip">
          {BOX_OPTIONS.map((o) => (
            <button
              key={o.id}
              type="button"
              className={`jx-mode-pill ${settings.mysteryBoxes === o.id ? 'is-on' : ''}`}
              aria-pressed={settings.mysteryBoxes === o.id}
              onClick={() => send('teacher:updateSettings', { mysteryBoxes: o.id })}
            >
              <strong>{o.title}</strong>
              <span>{o.sub}</span>
            </button>
          ))}
        </div>
      </div>

      <label className="jx-setup-toggle">
        <input
          type="checkbox"
          checked={settings.secretMissions}
          onChange={(e) => send('teacher:updateSettings', { secretMissions: e.target.checked })}
        />
        <span>
          <strong>비밀 미션</strong> 열차마다 자기 폰에만 보이는 미션 1개 (달성 +3점)
        </span>
      </label>
      </details>
    </div>
  );
};
