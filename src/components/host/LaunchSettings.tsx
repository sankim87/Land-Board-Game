// 대기실 경기 설정: 자주 바꾸지 않는 값을 창 하나에 모아 첫 화면을 비운다.
import { useEffect, useRef, useState } from 'react';
import { STAR_POINTS } from '@junction/shared/relayRoutes.js';
import type { EnergyVisibility, QuizOrder } from '@junction/shared/relay.js';
import type { Send } from '../relay/RelayParts.js';

export interface Launch {
  size: '8x8' | '10x10';
  mixed: boolean;
  balanced: boolean;
  visibility: EnergyVisibility;
  quizOrder: QuizOrder;
  shuffleChoices: boolean;
}
const FIRST: Launch = {
  size: '10x10',
  mixed: false,
  balanced: true,
  visibility: 'private',
  quizOrder: 'tiered',
  shuffleChoices: true,
};

/** 출발 설정. 문제팩을 새로 고르면 그 문제팩으로 출제한다. */
export function useLaunch(pack: string) {
  const [launch, setLaunch] = useState(FIRST);
  const change = (patch: Partial<Launch>) => setLaunch((v) => ({ ...v, ...patch }));
  useEffect(() => setLaunch((v) => ({ ...v, mixed: false })), [pack]);
  return { launch, change };
}
export const launchSummary = (v: Launch, pack: string, count: number) => [
  '5턴 약 14분',
  v.size.replace('x', '×') + ' 지도',
  v.mixed ? '통합 샘플 90문항' : pack + ' ' + count + '문항',
  '추격 지원 ' + (v.balanced ? '켬' : '끔'),
];

export function EnergyScope({
  value,
  change,
}: {
  value: EnergyVisibility;
  change: (v: EnergyVisibility) => void;
}) {
  return (
    <select aria-label="상대 석탄" value={value} onChange={(ev) => change(ev.target.value as EnergyVisibility)}>
      <option value="private">비공개</option>
      <option value="meeting">회의·확정 때만 공개</option>
      <option value="live">항상 공개</option>
    </select>
  );
}

export function LaunchSettings({
  launch,
  change,
  pack,
  packCount,
  studentUrl,
  send,
  onPickPack,
  onClose,
}: {
  launch: Launch;
  change: (patch: Partial<Launch>) => void;
  pack: string;
  packCount: number;
  studentUrl: string;
  send: Send;
  onPickPack: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog
      ref={ref}
      className="hs-dialog"
      aria-labelledby="hs-settings"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
    >
      <div className="hs-dialog-body">
        <header>
          <h2 id="hs-settings">경기 설정</h2>
          <button type="button" className="hs-close" aria-label="닫기" onClick={() => ref.current?.close()}>
            ✕
          </button>
        </header>
        <div className="hs-field">
          <b>지도</b>
          <div className="hs-seg" role="group" aria-label="지도 크기">
            {(['8x8', '10x10'] as const).map((size) => (
              <button key={size} type="button" aria-pressed={size === launch.size} onClick={() => change({ size })}>
                {size.replace('x', ' × ')}
              </button>
            ))}
          </div>
        </div>
        <div className="hs-field">
          <b>문제</b>
          <div>
            <select
              aria-label="문제팩"
              value={+launch.mixed}
              onChange={(e) => change({ mixed: e.target.value === '1' })}
            >
              <option value={0}>
                {pack} · {packCount}문항
              </option>
              <option value={1}>통합 샘플 90문항</option>
            </select>
            <button type="button" onClick={onPickPack}>
              문제팩 바꾸기 · CSV 올리기
            </button>
          </div>
        </div>
        <div className="hs-field">
          <b>출제 순서</b>
          <div>
            <select
              aria-label="출제 순서"
              value={launch.quizOrder}
              onChange={(e) => change({ quizOrder: e.target.value as QuizOrder })}
            >
              <option value="tiered">턴마다 난이도를 올려 무작위</option>
              <option value="random">전체 문항에서 무작위</option>
              <option value="sequence">문제팩 순서대로</option>
            </select>
            <label>
              <input
                type="checkbox"
                checked={launch.shuffleChoices}
                onChange={(e) => change({ shuffleChoices: e.target.checked })}
              />
              객관식 보기 섞기
            </label>
          </div>
        </div>
        <div className="hs-field">
          <b>추격 지원</b>
          <label>
            <input
              type="checkbox"
              checked={launch.balanced}
              onChange={(e) => change({ balanced: e.target.checked })}
            />
            선두와 1점 차이마다 석탄 0.2칸을 더 줘요. ★길을 지나면 {STAR_POINTS}점을 더 줘요.
          </label>
        </div>
        <div className="hs-field">
          <b>상대 석탄</b>
          <EnergyScope value={launch.visibility} change={(visibility) => change({ visibility })} />
        </div>
        <div className="hs-field">
          <b>미리 해 보기</b>
          <div>
            <button type="button" onClick={() => send('teacher:spawnBots', { count: 4 })}>
              봇 4명 넣기
            </button>
            <button type="button" onClick={() => window.open(studentUrl, '_blank')}>
              학생 폰 화면 열기
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
