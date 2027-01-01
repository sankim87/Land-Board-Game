// ============================================================================
// 컬러 아틀라스 진행자(교사) 화면 = 교실 전광판.
// 로비(QR 입장) → 라운드 진행(보드 + 점수판 + 리빌 요약) → 결산.
// ============================================================================
import { currentReveal } from './currentReveal.js';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { decodeCsvBytes, parseCsvText } from '../../../platform/csv/parser.js';
import { MIXED_SAMPLE_ID, SAMPLE_CSV_PACKS, getMixedSampleQuestions, getSamplePackQuestions } from '../../../platform/csv/samples.js';
import { buildAppUrl } from '../../../platform/shell/joinUrl.js';
import { ClassSolved } from './ClassSolved.js';
import { MAX_QUESTIONS, MIN_LEFT_MS, PACE_LABEL, PHASE_SECONDS, phaseSeconds, teamCountFor, type AtlasPhase, type AtlasPublicView, type TimePace } from '../../../games/color-atlas/engine/atlasGame.js';
import { submissionLabel } from './atlasReadout.js';
import { AtlasBoardView } from './AtlasBoardView.js';
import { SidePanel } from '../shell/SidePanel.js';
import type { BoardPing } from './AtlasBoard.js';
import { atlasAsset, emblemAsset, svgFallback } from './atlasAssets.js';
import { useAtlasHost } from './useAtlasHost.js';
import { AtlasGuide } from './AtlasGuide.js';
import { AwardIcon } from './AwardIcon.js';
import { AudioControls } from '../../audio/AudioControls.js';
import { useAtlasHostAudio } from '../../audio/useAtlasAudio.js';
import {
  BoltIcon,
  BookIcon,
  CoinIcon,
  CrownIcon,
  EyeOffIcon,
  FlaskIcon,
  GiftIcon,
  HandshakeIcon,
  LockIcon,
  MedalIcon,
  PaletteIcon,
  SparkIcon,
  TargetIcon,
  TrophyIcon,
} from '../icons/GameIcons.js';
import './atlas.css';
import { ConfirmDialog } from '../shell/ConfirmDialog.js';
import { LiveJoinDock } from '../shell/LiveJoinDock.js';
import { StageFlair } from '../shell/StageFlair.js';
import { ReducedMotionNotice } from '../shell/ReducedMotionNotice.js';
import { AtlasFinale } from './AtlasFinale.js';
import { CURTAIN_COVER_MS, CURTAIN_MS, PaintCurtain } from './PaintCurtain.js';
import { FLIP_WAIT_MS, LAND_MS, PAINT_MS } from './atlasRevealTiming.js';
import { DuelArena } from './DuelArena.js';
import { useDuelStage } from './useDuelStage.js';
import { MeteorAlarm, MeteorNote } from './Meteor.js';
import { meteorPings, useMeteorStage } from './useMeteorStage.js';
import { meteorRound } from '../../../games/color-atlas/engine/meteor.js';
import { duelPaintMs } from '../../../games/color-atlas/engine/revealStage.js';
import { CountUp, RevealCaption, RevealOrder, stepFocus } from './RevealCaption.js';
import { useAnnounceHostStage } from '../shell/hostPhase.js';
import { friendlyError } from '../shell/friendlyError.js';

const PHASE_STEPS: Array<{ id: AtlasPhase; label: string; hint: string }> = [
  { id: 'CHARGE', label: '퀴즈 충전', hint: '문제를 풀어 물감을 모아요' },
  { id: 'DEPLOY', label: '비밀 출격', hint: '타일·행동·물감을 정해요' },
  { id: 'LIGHTNING', label: '번개 퀴즈', hint: `충돌한 칸만 ${PHASE_SECONDS.LIGHTNING}초 퀴즈` },
  { id: 'REVEAL', label: '리빌', hint: '동시에 판정해요' },
];
const EMPTY_KEYS: string[] = [];

export function atlasStudentUrl(room: string) {
  return buildAppUrl({ game: 'color-atlas', view: 'student', room });
}

function useQr(text: string | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!text) return;
    let alive = true;
    QRCode.toDataURL(text, { margin: 1, width: 360, color: { dark: '#1E293B', light: '#FFFFFF' } })
      .then((u) => alive && setUrl(u))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [text]);
  return url;
}

/** 지금 단계의 남은 초 (멈춤이면 멈춘 시점 값) */
/** −15초 버튼은 남은 시간이 이보다 적으면 막는다 (엔진도 이 아래로는 줄이지 않는다). */
const MIN_LEFT_SEC = MIN_LEFT_MS / 1000;
const CRATE_BANNER_MS = 6000;

function remainingSec(pub: AtlasPublicView): number | null {
  if (pub.paused || pub.timerEndsAt === null) return pub.pausedRemainingSec ?? null;
  return Math.max(0, Math.ceil((pub.timerEndsAt - Date.now()) / 1000));
}

export const Timer: React.FC<{ pub: AtlasPublicView; big?: boolean }> = ({ pub, big }) => {
  const [, setNow] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setNow((n) => n + 1), 250);
    return () => window.clearInterval(id);
  }, []);
  const sec = pub.paused || pub.timerEndsAt === null ? pub.pausedRemainingSec ?? 0 : Math.max(0, Math.ceil((pub.timerEndsAt - Date.now()) / 1000));
  const urgent = sec <= 10 && !pub.paused;
  return (
    <div className={`atlas-timer ${big ? 'is-big' : ''} ${urgent ? 'is-urgent' : ''}`} role="timer" aria-live="off">
      {pub.paused ? '일시정지' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`}
    </div>
  );
};

export const AtlasHost: React.FC<{ onExit: () => void; resumeRoom?: string | null }> = ({ onExit, resumeRoom }) => {
  // 기본은 샘플 3팩을 섞은 90문항 (한 라운드에 같은 문제만 도는 것을 줄인다)
  const initial = useMemo(() => getMixedSampleQuestions(), []);
  const host = useAtlasHost(initial, resumeRoom);
  const { pub } = host;
  // 새로고침으로 복구한 방도 실제 문제팩과 선택 표시를 일치시킨다.
  const activeQuestions = host.state?.questions;
  const packId = useMemo(() => {
    if (!activeQuestions || activeQuestions === initial) return MIXED_SAMPLE_ID;
    const saved = JSON.stringify(activeQuestions);
    if (saved === JSON.stringify(initial)) return MIXED_SAMPLE_ID;
    return SAMPLE_CSV_PACKS.find((pack) => JSON.stringify(getSamplePackQuestions(pack.id)) === saved)?.id ?? 'custom';
  }, [activeQuestions, initial]);
  useAtlasHostAudio(pub);
  const joinUrl = host.roomCode ? atlasStudentUrl(host.roomCode) : null;
  const qr = useQr(joinUrl);
  const csvRequest = React.useRef(0);
  const [csvLoading, setCsvLoading] = useState(false);
  useEffect(() => () => { csvRequest.current += 1; }, []);
  const [csvNote, setCsvNote] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const closeGuide = useCallback(() => setGuideOpen(false), []);
  const [endAsk, setEndAsk] = useState(false);
  // 언더독 상자 배너는 CRATE_BANNER_MS 동안만 보이고 사라진다 (단계가 끝날 때까지 남던 버그)
  const [crateShownFor, setCrateShownFor] = useState<number | null>(null);
  // 엔딩 시퀀스: 이 화면에서 게임이 끝나는 순간을 본 경우에만 한 번 보여 준다 (새로고침·재입장 때는 바로 리포트).
  const [finaleArmed, setFinaleArmed] = useState(false);
  useEffect(() => {
    if (pub && pub.phase !== 'RESULT') setFinaleArmed(pub.phase !== 'LOBBY');
  }, [pub?.phase]);
  const endFinale = useCallback(() => setFinaleArmed(false), []);
  const camRef = React.useRef<HTMLDivElement | null>(null);
  const reveal = currentReveal(pub);
  const steps = reveal?.steps;
  // 장면 정보가 없는 옛 저장본은 점수 장면으로 다룬다
  const step = reveal ? steps?.[pub!.revealStep] ?? null : null;
  const duelStage = useDuelStage(pub);
  const inArena = duelStage.stage !== 'paint';
  const meteorStage = useMeteorStage(pub, duelStage.tiles);
  const focusKey = pub ? stepFocus(step, pub.tiles) : undefined;
  // 번개 승부는 승부 화면이 걷힌 뒤에 칸을 칠한다
  const paintWait = step?.kind === 'duel' ? duelPaintMs(step.ms) : 0;
  // 장면 박자: 물감이 날아가고(painting) → 칸에 떨어지고(landed) → 다음 장면. 화면을 막 열었을 때는 연출 없이 결과만 그린다.
  const stepKey = reveal ? `${reveal.round}-${pub!.revealStep}` : null;
  const [beatOf, setBeatOf] = useState<{ key: string | null; landed: boolean; painting: boolean }>({ key: null, landed: true, painting: false });
  const lastStepRef = React.useRef<{ key: string | null } | null>(null);
  const staged =
    Boolean(stepKey && lastStepRef.current && lastStepRef.current.key !== stepKey) &&
    !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const settled = beatOf.key === stepKey;
  const landed = settled ? beatOf.landed : !staged;
  const painting = settled ? beatOf.painting : staged && !paintWait;
  React.useLayoutEffect(() => {
    if (!pub) return undefined;
    lastStepRef.current = { key: stepKey };
    if (!staged) {
      setBeatOf({ key: stepKey, landed: true, painting: false });
      return undefined;
    }
    setBeatOf({ key: stepKey, landed: false, painting: !paintWait });
    const patch = (next: { landed?: boolean; painting?: boolean }) => setBeatOf((v) => (v.key === stepKey ? { ...v, ...next } : v));
    const timers = [
      window.setTimeout(() => patch({ painting: true }), paintWait),
      window.setTimeout(() => patch({ landed: true }), step?.kind === 'flip' ? FLIP_WAIT_MS : paintWait + LAND_MS),
      window.setTimeout(() => patch({ painting: false }), paintWait + PAINT_MS),
    ];
    return () => timers.forEach((id) => window.clearTimeout(id));
    // staged는 새 장면이 시작될 때의 값만 쓴다 (stepKey가 바뀔 때 다시 계산된다)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(pub), stepKey]);
  useCameraShot(camRef, `${pub?.round ?? 0}-${pub?.phase ?? ''}`);
  const crateRound = pub?.lastCrate && pub.lastCrate.round === pub.round && pub.phase === 'CHARGE' ? pub.lastCrate.round : null;
  useEffect(() => {
    if (crateRound === null) {
      setCrateShownFor(null);
      return undefined;
    }
    const id = window.setTimeout(() => setCrateShownFor(crateRound), CRATE_BANNER_MS);
    return () => window.clearTimeout(id);
  }, [crateRound]);
  const closeEndAsk = useCallback(() => setEndAsk(false), []);
  useAnnounceHostStage(!pub ? null : pub.phase === 'LOBBY' ? 'lobby' : pub.phase === 'RESULT' ? 'result' : 'playing');
  const guideBtn = (
    <>
      <AudioControls buttonClassName="atlas-btn is-ghost" iconSize={18} />
      <button type="button" className="atlas-btn is-ghost atlas-guide-btn" onClick={() => setGuideOpen(true)}>
        <img src={atlasAsset('ui-trophy')} alt="" />
        게임 설명
      </button>
    </>
  );
  const guide = <AtlasGuide open={guideOpen} onClose={closeGuide} />;

  if (host.status === 'error') {
    return (
      <div className="atlas-shell atlas-center">
        <div className="atlas-card atlas-error">
          <h2>방을 열지 못했어요</h2>
          <p>{friendlyError(host.error)}</p>
          <button type="button" className="atlas-btn" onClick={onExit}>게임 선택으로</button>
        </div>
      </div>
    );
  }
  if (!pub || !host.roomCode) {
    return <div className="atlas-shell atlas-center"><div className="atlas-spinner" aria-label="방 여는 중" /></div>;
  }

  const mainOf = (id: string | null | undefined) => pub.teams.find((t) => t.id === id)?.main;
  const ink = !painting || !step ? []
    : step.kind === 'team' ? (step.captures ?? []).map((c) => ({ key: c.key, color: mainOf(step.teamId), challengers: [] as string[] }))
    : step.kind === 'duel' ? (step.duels ?? []).map((d) => ({ key: d.key, color: mainOf(d.winner), challengers: d.teams.flatMap((id) => mainOf(id) ?? []) }))
    : [];
  // 작은 별 칸의 이름표는 점수를 줄 때만 켠다. 떨어지는 장면에서 켜면 별보다 자리가 먼저 드러난다.
  const stepKeys = step?.kind === 'team' ? (step.captures ?? []).map((c) => c.key)
    : step?.kind === 'duel' ? (step.duels ?? []).map((d) => d.key)
    : step?.kind === 'meteor' && meteorStage.landed ? meteorStage.meteor?.act === 'AWARD' ? [...meteorStage.meteor.keys, ...(meteorStage.meteor.bits ?? []).map((b) => b.key)] : step.meteor?.keys ?? EMPTY_KEYS
    : EMPTY_KEYS;
  const flipKeys = step?.kind === 'flip' ? (step.flips ?? []).flatMap((f) => f.keys) : EMPTY_KEYS;
  const flipAnchors = step?.kind === 'flip' ? (step.flips ?? []).flatMap((f) => f.anchor ?? []) : EMPTY_KEYS;
  const teamsForBoard = pub.teams.map((t) => ({ id: t.id, name: t.name, main: t.main, border: t.border }));
  const rankedTeams = pub.teams.slice().sort((a, b) => a.rank - b.rank);
  // 블라인드 구간(4~5라운드)에는 순위 순서도 숨기고 고정 팀 순서로 보여 준다.
  const boardTeams = pub.blindRanking ? pub.teams : rankedTeams;

  const onCsvFile = async (file: File) => {
    const request = ++csvRequest.current;
    setCsvLoading(true);
    setCsvNote('문제 파일을 읽는 중이에요…');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (request !== csvRequest.current) return;
      const { text, encoding } = decodeCsvBytes(bytes);
      const res = parseCsvText(text, encoding);
      if (res.questions.length === 0) {
        setCsvNote(`기존 문제팩 유지 · ${res.issues[0]?.message ?? '문제를 읽지 못했어요.'}`);
        return;
      }
      host.setQuestions(res.questions);
      const excluded = res.issues.length ? ` · 오류 ${res.issues.length}건 제외 (첫 오류: ${res.issues[0].rowNumber}행)` : '';
      const over = res.questions.length > MAX_QUESTIONS ? ` · 최대 ${MAX_QUESTIONS}문항이라 앞 ${MAX_QUESTIONS}문항만 써요` : '';
      setCsvNote(`${file.name} · ${Math.min(MAX_QUESTIONS, res.questions.length)}문항 적용${over}${excluded}`);
    } catch {
      if (request === csvRequest.current) setCsvNote('파일을 읽지 못했어요. CSV 파일을 다시 선택해 주세요.');
    } finally {
      if (request === csvRequest.current) setCsvLoading(false);
    }
  };

  // ------------------------------------------------------------------ 로비 (전광판: QR을 크게, 설정은 한쪽으로)
  if (pub.phase === 'LOBBY') {
    const lobby = (pub as AtlasPublicView & { lobby?: Array<{ id: string; name: string; isBot: boolean; connected: boolean }> }).lobby ?? [];
    const n = lobby.length;
    const teams = teamCountFor(Math.max(n, 1));
    return (
      <div className="atlas-shell atlas-lobby">
        <header className="atlas-topbar">
          <div className="atlas-brand">
            <img onError={svgFallback} src={atlasAsset('terrain-capital')} alt="" />
            <div>
              <strong>컬러 아틀라스</strong>
              <span>{host.mode === 'FIREBASE' ? '여러 기기 실시간 연결' : '같은 브라우저 체험 모드'}</span>
            </div>
          </div>
          <div className="atlas-row">
            {guideBtn}
            <button type="button" className="atlas-btn is-ghost" onClick={onExit}>← 게임 선택</button>
          </div>
        </header>
        {guide}

        <ReducedMotionNotice className="atlas-lobby-notice" />
        <main className="atlas-lobby2">
          <section className="atlas-join2" aria-label="학생 입장">
            <div className="atlas-join2-qr">
              {qr ? <img src={qr} alt="학생 입장 QR 코드" /> : <div className="atlas-qr-blank" />}
            </div>
            <div className="atlas-join2-text">
              <p className="atlas-join2-kicker">휴대폰 카메라로 찍으면 바로 입장</p>
              <div className="atlas-room-code is-huge" aria-label={`방 코드 ${host.roomCode}`}>
                {host.roomCode.split('').map((c, i) => <span key={i}>{c}</span>)}
              </div>
              <a className="atlas-join-url" href={joinUrl ?? '#'} target="_blank" rel="noreferrer">{joinUrl}</a>
              {host.mode === 'LOCAL' && <p className="atlas-note">체험 모드: 이 브라우저의 새 탭에서만 입장할 수 있어요.</p>}
            </div>
            <ol className="atlas-flow" aria-label="한 라운드 흐름">
                {PHASE_STEPS.map((s, i) => (
                  <li key={s.id}>
                    <span className="atlas-flow-icon" aria-hidden>{renderPhaseIcon(s.id)}</span>
                    <b>{s.label}</b>
                    <small>{i === 0 ? `${paceSec('CHARGE', pub.pace)}초` : i === 1 ? `${paceSec('DEPLOY', pub.pace)}초` : i === 2 ? `${PHASE_SECONDS.LIGHTNING}초` : '동시 판정'}</small>
                  </li>
                ))}
              </ol>
          </section>

          <section className="atlas-roster2" aria-label="참가자">
            <div className="atlas-roster2-head">
              <strong className="atlas-count">{n}<small>명</small></strong>
              <span>시작하면 <b>{teams}팀</b>으로 자동 배정</span>
            </div>
            <ul className="atlas-roster-list is-big">
              {lobby.map((p) => (
                <li key={p.id} className={p.connected ? '' : 'is-off'}>
                  <span>{p.name}</span>
                  <button type="button" aria-label={`${p.name} 내보내기`} onClick={() => host.kick(p.id)}>×</button>
                </li>
              ))}
              {n === 0 && <li className="atlas-empty">QR을 찍으면 이름이 여기에 나타나요.</li>}
            </ul>
            <div className="atlas-setup2">
              <label className="atlas-setup2-field">
                <span>문제 팩</span>
                <select
                  value={packId}
                  onChange={(e) => {
                    const id = e.target.value;
                    csvRequest.current += 1;
                    setCsvLoading(false);
                    if (id !== 'custom') {
                      host.setQuestions(id === MIXED_SAMPLE_ID ? getMixedSampleQuestions() : getSamplePackQuestions(id));
                      setCsvNote(null);
                    }
                  }}
                >
                  <option value={MIXED_SAMPLE_ID}>샘플 3팩 섞기 · 90문항</option>
                  {SAMPLE_CSV_PACKS.map((p) => <option key={p.id} value={p.id}>{p.name} · 30문항</option>)}
                  {packId === 'custom' && <option value="custom">직접 올린 CSV</option>}
                </select>
              </label>
              <label className="atlas-btn is-ghost atlas-file">
                CSV 올리기
                <input type="file" accept=".csv,text/csv" onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = '';
                  if (file) void onCsvFile(file);
                }} />
              </label>
              <a className="atlas-btn is-ghost" href={`${import.meta.env.BASE_URL}templates/junction-quiz-template.csv`} download>빈 양식</a>
              <button type="button" className="atlas-btn is-ghost" onClick={() => host.addBotPlayers(5)}>봇 +5</button>
            </div>
            <p role="status" className="atlas-note">{csvNote ?? `지금 문제팩 ${pub.questionCount}문항 (최대 ${MAX_QUESTIONS}) · 보기 순서는 학생마다 섞여요`}</p>
            <div className="atlas-setup2 atlas-game-settings" aria-label="게임 설정">
              <RoundStepper value={pub.maxRounds} min={pub.roundMin} max={pub.roundMax} onChange={host.setRounds} />
              <label className="atlas-setup2-field">
                <span>단계 시간</span>
                <select value={pub.pace} onChange={(e) => host.setPace(e.target.value as TimePace)}>
                  {(Object.keys(PACE_LABEL) as TimePace[]).map((k) => (
                    <option key={k} value={k}>{PACE_LABEL[k]} · 충전 {paceSec('CHARGE', k)}초</option>
                  ))}
                </select>
              </label>
              <label className="atlas-setup2-check">
                <input type="checkbox" checked={pub.meteorOn} onChange={(e) => host.setMeteorOn(e.target.checked)} />
                <span>운석 경보<small>{meteorRound(pub.maxRounds)}라운드에 반 전체가 함께 막는 이벤트</small></span>
              </label>
              <span className="atlas-note">예상 {estimateMinutes(pub.maxRounds, pub.pace)}분 · 지도는 시작할 때마다 새로 섞여요</span>
            </div>
            <button type="button" className="atlas-btn is-primary is-xl atlas-start" disabled={n === 0 || csvLoading} onClick={host.next}>
              게임 시작 ▶
            </button>
          </section>
        </main>
      </div>
    );
  }

  // ------------------------------------------------------------------ 결산 (3관왕: 우승 팀 · MVP TOP 3 · 학급 어워드 6종)
  if (pub.phase === 'RESULT' && pub.awards) {
    if (finaleArmed && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      return <div className="atlas-shell atlas-result"><AtlasFinale pub={pub} onDone={endFinale} /></div>;
    const aw = pub.awards;
    const champions = pub.teams.filter(t => t.rank === 1);
    const winner = pub.teams.find((t) => t.id === aw.winnerTeamId);
    const teamOf = (id: string) => pub.teams.find((t) => t.id === id);
    const podium = [aw.mvpTop3[1], aw.mvpTop3[0], aw.mvpTop3[2]];
    return (
      <div className="atlas-shell atlas-result">
        <StageFlair sec={null} burstKey="result" burstOnMount burstColors={['#FACC15', '#FFFFFF', ...champions.map(t => t.main)]} />
        <header className="atlas-topbar">
          <div className="atlas-brand">
            <img onError={svgFallback} src={atlasAsset('ui-trophy')} alt="" />
            <div><strong>아틀라스 리포트</strong><span>{pub.round}라운드 종료</span></div>
          </div>
          <div className="atlas-row">
            <AudioControls buttonClassName="atlas-btn is-ghost" iconSize={18} />
            <button type="button" className="atlas-btn is-ghost" onClick={host.restart}>같은 인원으로 다시</button>
            <button type="button" className="atlas-btn is-ghost" onClick={onExit}>← 게임 선택</button>
          </div>
        </header>
        <main className="atlas-result2">
          <section className="atlas-card atlas-winner" style={{ ['--team' as string]: winner?.main ?? '#F59E0B' }}>
            <span className="atlas-crown-tag"><TrophyIcon size={16} /> 대륙 패권</span>
            <div className="atlas-winner-rays" aria-hidden />
            {champions.length > 1 ? (
              <div className="atlas-joint">
                <h1>공동 우승!</h1>
                {champions.map(t => <div key={t.id}><img onError={svgFallback} src={emblemAsset(t.id)} alt="" />{t.name} · {t.score.total}점</div>)}
              </div>
            ) : (
              <>
                {winner && <img onError={svgFallback} src={emblemAsset(winner.id)} alt="" />}
                <h1>{winner?.name ?? '-'} 우승!</h1>
                <p>{winner?.score.total ?? 0}점 · 영토 {winner?.score.tiles ?? 0}칸</p>
              </>
            )}
            <ol className="atlas-final is-compact">
              {rankedTeams.map((t) => (
                <li key={t.id} style={{ ['--team' as string]: t.main }}>
                  <span className="atlas-rank">{t.rank}</span>
                  <img onError={svgFallback} src={emblemAsset(t.id)} alt="" />
                  <b>{t.name}</b>
                  <span className="atlas-final-break">영토 {t.score.tilePoints} · 노선 {t.score.routeBonus} · 포위 {t.score.encircleBonus} · 현상금 {t.score.bountyBonus}{t.score.starBonus ? ` · 별조각 ${t.score.starBonus}` : ''}{t.score.boxBonus ? ` · 상자 ${t.score.boxBonus}` : ''}</span>
                  <strong>{t.score.total}</strong>
                </li>
              ))}
            </ol>
          </section>

          <div className="atlas-result-side">
            <section className="atlas-card atlas-mvp">
              <h2><CrownIcon size={20} color="#D97706" /> 개인 종합 MVP</h2>
              <ol className="atlas-podium">
                {podium.map((m, i) => {
                  const place = i === 1 ? 1 : i === 0 ? 2 : 3;
                  if (!m) return <li key={i} className="is-empty" />;
                  const team = teamOf(m.teamId);
                  return (
                    <li key={m.name + i} className={`is-p${place}`} style={{ ['--team' as string]: team?.main ?? '#94A3B8' }}>
                      <span className="atlas-podium-name">{m.name}</span>
                      <span className="atlas-podium-team">{team?.name}</span>
                      <span className="atlas-podium-block"><b>{place}</b><small>{m.score}점</small></span>
                      <span className="atlas-podium-mission">{m.mission ? '비밀 미션 ✓' : ''}</span>
                    </li>
                  );
                })}
              </ol>
              <dl className="atlas-mvp-how">
                <div><dt>기여</dt><dd>점령 · 충돌 · 협동 · 보급 · 퀴즈</dd></div>
                <div><dt>가산점</dt><dd>비밀 미션, 팀 순위(1위 +30 · 2위 +20 · 3위 +10)</dd></div>
              </dl>
            </section>

            <section className="atlas-card atlas-review">
              <h2><BookIcon size={20} color="#0284C7" /> 다시 볼 문제 TOP 3</h2>
              {aw.hardestQuestions.length > 0 ? (
                <ol className="atlas-hard">
                  {aw.hardestQuestions.map((q, i) => (
                    <li key={i}>
                      <span className="atlas-hard-no" aria-hidden>{i + 1}</span>
                      <p>{q.question}</p>
                      <b className="atlas-hard-answer">정답 {q.answer}</b>
                      <span className="atlas-hard-rate">오답률 {q.wrongRate}% ({q.attempts}회)</span>
                    </li>
                  ))}
                </ol>
              ) : <p className="atlas-result-empty">두 번 이상 풀고 틀린 문제가 없어요.</p>}
            </section>

            <section className="atlas-card atlas-class-awards">
              <h2><MedalIcon size={20} color="#4F46E5" /> 학급 명장면 어워드</h2>
              {aw.classAwards.length > 0 ? (
                <ul>
                  {aw.classAwards.map((a) => (
                    <li key={a.id} style={{ ['--team' as string]: teamOf(a.teamId)?.main ?? '#94A3B8' }}>
                      <span className="atlas-award-icon" aria-hidden><AwardIcon id={a.id} size={22} colored /></span>
                      <div>
                        <small>{a.title}</small>
                        <b>{a.name}</b>
                        <em>{a.value}</em>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : <p className="atlas-result-empty">기록이 쌓이지 않았어요.</p>}
            </section>
          </div>
        </main>
      </div>
    );
  }

  // ------------------------------------------------------------------ 진행
  const stepIdx = PHASE_STEPS.findIndex((s) => s.id === pub.phase);
  const totalPlayers = pub.teams.reduce((a, t) => a + t.members.length, 0);
  const ready = pub.teams.reduce((a, t) => a + t.readyCount, 0);
  const submitted = submissionLabel(pub.phase, ready, totalPlayers);
  const pings: BoardPing[] = pub.teams
    .filter((t) => t.diplomacy?.kind === 'TARGET')
    .map((t) => ({ tileKey: (t.diplomacy as { tileKey: string }).tileKey, color: t.main, text: t.name.split(' ')[0] }));
  const duelPings: BoardPing[] = (pub.duel?.teams ?? []).flatMap((id) => {
    const t = pub.teams.find((x) => x.id === id);
    return t ? [{ tileKey: pub.duel!.key, color: t.main, text: t.name.split(' ')[0] }] : [];
  });
  const meteorMarks = meteorPings(pub, meteorStage);
  const alarm = pub.phase === 'CHARGE' && pub.meteor?.round === pub.round;
  const peace = pub.teams.filter((t) => t.diplomacy?.kind === 'PEACE');
  const crateNow = pub.lastCrate && pub.lastCrate.round === pub.round && pub.phase === 'CHARGE' && crateShownFor !== pub.round ? pub.lastCrate : null;
  const supportNow = pub.phase === 'CHARGE' && pub.lastSupport?.round === pub.round ? pub.lastSupport : null;
  const teamName = (id: string) => pub.teams.find((t) => t.id === id)?.name ?? '';

  return (
    <div className="atlas-shell atlas-play">
      <header className="atlas-topbar">
        <div className="atlas-brand">
          <img onError={svgFallback} src={atlasAsset('terrain-capital')} alt="" />
          <div>
            <strong>{pub.round} / {pub.maxRounds} 라운드{pub.feverRound ? ' · 피버' : ''}</strong>
            <span>방 코드 {host.roomCode}</span>
          </div>
        </div>
        <ol className="atlas-steps" aria-label="라운드 단계">
          {PHASE_STEPS.map((s, i) => (
            <li key={s.id} className={i === stepIdx ? 'is-now' : i < stepIdx ? 'is-done' : ''}>
              <span>{i + 1}</span>
              {s.label}
            </li>
          ))}
        </ol>
        <div className="atlas-controls">
          <AudioControls buttonClassName="atlas-btn is-ghost" iconSize={18} />
          <Timer pub={pub} big />
          <button type="button" className="atlas-btn is-ghost" onClick={host.pause}>{pub.paused ? '계속' : '멈춤'}</button>
          <button type="button" className="atlas-btn is-primary" onClick={host.next}>
            {pub.phase === 'REVEAL' ? (pub.round >= pub.maxRounds ? '결산 ▶' : '다음 라운드 ▶') : '다음 단계 ▶'}
          </button>
          <MoreMenu>
            <div className="atlas-time-adjust" role="group" aria-label="남은 시간 조절">
              <button type="button" className="atlas-btn is-ghost" aria-label="15초 줄이기" disabled={pub.paused ? (pub.pausedRemainingSec ?? 0) <= MIN_LEFT_SEC : (remainingSec(pub) ?? 0) <= MIN_LEFT_SEC} onClick={() => host.addTime(-15)}>−15초</button>
              <button type="button" className="atlas-btn is-ghost" aria-label="15초 늘리기" onClick={() => host.addTime(15)}>+15초</button>
            </div>
            <RoundStepper compact value={pub.maxRounds} min={pub.roundMin} max={pub.roundMax} onChange={host.setRounds} />
            <button type="button" className="atlas-btn is-ghost" data-close onClick={() => setGuideOpen(true)}>게임 설명</button>
            <button type="button" className="lbg-endgame-btn" data-close onClick={() => setEndAsk(true)}>게임 종료</button>
          </MoreMenu>
        </div>
      </header>
      {guide}
      <ConfirmDialog
        open={endAsk}
        title="게임을 끝내고 대기실로 돌아갈까요?"
        lines={[`지금 ${pub.round}라운드까지의 영토와 점수가 모두 사라져요.`, '학생들은 그대로 방에 남아요.', '되돌릴 수 없어요.']}
        icon={<SparkIcon size={28} color="#B91C1C" />}
        confirmLabel="게임 종료"
        cancelLabel="계속 진행"
        onCancel={closeEndAsk}
        onConfirm={() => {
          setEndAsk(false);
          host.restart();
        }}
      />
      <LiveJoinDock
        roomCode={host.roomCode}
        qrSrc={qr}
        people={pub.teams.flatMap((t) =>
          t.members.filter((m) => !m.isBot).map((m) => ({ id: m.id, name: m.name, connected: m.connected, group: t.name.split(' ')[0] })),
        )}
      />
      <StageFlair
        sec={pub.phase === 'REVEAL' ? null : remainingSec(pub)}
        paused={pub.paused}
        burstKey={null}
        burstColors={pub.teams.map((t) => t.main)}
        sweepKey={pub.round}
      />

      <main className="atlas-play-grid is-board-first has-side-dock">
        <section className="atlas-board-panel">
          {!reveal && <PhaseStinger phase={pub.phase} round={pub.round} fever={pub.feverRound} colors={pub.teams.map((t) => t.main)} />}
          <aside key={`banner-${pub.round}-${pub.phase}`} className="atlas-phase-banner" aria-label="라운드 현황">
            <div className="atlas-phase-title">
              {renderPhaseIcon(pub.phase)}
              <b>{PHASE_STEPS[stepIdx]?.label}</b>
              {submitted && <strong role="status">{submitted}</strong>}
            </div>
            {reveal ? (steps && <RevealOrder pub={pub} steps={steps} />)
              : pub.duel ? <DuelTeaser pub={pub} />
              : <ClassSolved solved={alarm ? null : pub.classSolved} hint={PHASE_STEPS[stepIdx]?.hint} />}
            <MeteorNote pub={pub} />
            {supportNow && (
              <ul className="atlas-support" aria-label="지원 물감">
                <li className="is-title">지원 물감</li>
                {supportNow.teams.map((x) => (
                  <li key={x.teamId}>
                    <img src={emblemAsset(x.teamId)} onError={svgFallback} alt="" />
                    <span>{teamName(x.teamId).split(' ')[0]} {x.missing}명 부족</span>
                    <b>+{x.total}</b>
                  </li>
                ))}
              </ul>
            )}
            {pub.phase === 'DEPLOY' && (
              <ul className="atlas-checkin" aria-label="팀별 출격 등록 현황">
                {pub.teams.map((t) => (
                  <li key={t.id}>
                    <img src={emblemAsset(t.id)} onError={svgFallback} alt="" />
                    <span>{t.name.split(' ')[0]}</span>
                    <i aria-hidden><i style={{ width: `${100 * t.readyCount / Math.max(1, t.members.length)}%`, background: t.main }} /></i>
                    <b>{t.readyCount}/{t.members.length}</b>
                  </li>
                ))}
              </ul>
            )}
          </aside>
          {crateNow && (
            <div className="atlas-crate-banner" role="status" key={`crate-${crateNow.round}`}>
              <span className="atlas-crate-ic" aria-hidden><GiftIcon size={24} color="#D97706" /></span>
              <div>
                <b>언더독 상자 도착!</b>
                <p>{crateNow.teamIds.map(teamName).join(' · ')} 팀이 폰에서 도구를 골라요</p>
              </div>
            </div>
          )}
          <MeteorAlarm pub={pub} />
          {inArena && duelStage.duel && <DuelArena key={duelStage.key} pub={pub} duel={duelStage.duel} ms={duelStage.ms} verdict={duelStage.stage === 'verdict'} />}
          {step && !inArena && <div className="atlas-act-slot" role="status" key={stepKey}><RevealCaption pub={pub} step={step} meteorLanded={meteorStage.landed} /></div>}
          <div className={`atlas-cam-shot ${step?.kind === 'open' ? 'is-hushed' : step?.kind === 'meteor' && meteorStage.falling && meteorStage.landed && meteorStage.meteor?.act === 'HIT' ? 'is-quake' : ''}`} ref={camRef}>
            <AtlasBoardView
              tiles={meteorStage.tiles}
              lakeKeys={pub.lakes}
              teams={teamsForBoard}
              ink={ink}
              freezeCamera={Boolean(reveal || pub.paused)}
              capturedKeys={stepKeys}
              flippedKeys={landed ? reveal?.flippedKeys ?? EMPTY_KEYS : (reveal?.flippedKeys ?? EMPTY_KEYS).filter((k) => !flipKeys.includes(k))}
              anchorKeys={flipAnchors}
              pings={[...(pub.phase === 'REVEAL' ? [] : pub.duel ? duelPings : pings), ...meteorMarks]}
              clashKeys={reveal?.clashes?.map((c) => c.key) ?? EMPTY_KEYS}
              pendingKeys={landed ? EMPTY_KEYS : flipKeys}
              scene={{
                key: reveal ? `${stepKey}-${inArena ? 'ARENA' : 'REVEAL'}` : `${pub.round}-${pub.phase}`,
                mood: pub.phase === 'DEPLOY' || pub.phase === 'LIGHTNING' || pub.phase === 'REVEAL' ? pub.phase : 'CHARGE',
                focusKey,
                coverMs: CURTAIN_COVER_MS,
                duel: duelStage.duel && !inArena ? { key: duelStage.duel.key, from: !landed && duelStage.duel.changed ? duelStage.duel.from ?? null : undefined } : undefined,
              }}
            />
          </div>
        </section>

        {/* 점수판·판정 기록: 평소엔 닫힌 오른쪽 패널. 리빌의 점수 장면에서 잠깐 떴다가 들어간다. */}
        <SidePanel
          dock title="점수판 · 판정 기록"
          tabLabel="점수판"
          tabIcon={<TrophyIcon size={18} color="#F2C96B" />}
          storageKey="atlas.host.side"
          peekKey={reveal && (!step || step.kind === 'score') ? `score-${reveal.round}` : null}
          peekMs={9000}
          width={400}
          className="atlas-side-panel"
        >
        <div className="atlas-side">
          <ul className="atlas-scoreboard" aria-label="팀 점수">
            {boardTeams.map((t, i) => (
              <li key={t.id} className={pub.bountyTeamId === t.id ? 'is-bounty' : ''} style={{ ['--i' as string]: i, ['--team' as string]: t.main, ['--team-head' as string]: t.header, ['--team-ink' as string]: t.headerText }}>
                <div className="atlas-team-head">
                  <img onError={svgFallback} src={emblemAsset(t.id)} alt="" />
                  <b>{t.name}</b>
                  <strong>{pub.blindRanking ? '???' : <CountUp value={t.score.total} />}</strong>
                </div>
                <div className="atlas-team-body">
                  <span>영토 {t.score.tiles}칸</span>
                  <span>노선 +{t.score.routeBonus}</span>
                  <span>포위 +{t.score.encircleBonus}</span>
                  {t.score.bountyBonus > 0 && <span>현상금 +{t.score.bountyBonus}</span>}
                  {Boolean(t.score.starBonus) && <span>별조각 +{t.score.starBonus}</span>}
                  {Boolean(t.score.boxBonus) && <span>상자 +{t.score.boxBonus}</span>}
                </div>
                {(pub.bountyTeamId === t.id || t.tools > 0 || t.missionsDone > 0 || t.diplomacy) && (
                  <div className="atlas-team-badges">
                    {pub.bountyTeamId === t.id && <span className="is-bounty"><CoinIcon size={14} /> 현상금 걸림</span>}
                    {t.tools > 0 && <span className="is-card"><GiftIcon size={14} /> 가방 도구 {t.tools}개</span>}
                    {t.missionsDone > 0 && <span className="is-mission"><LockIcon size={14} /> 미션 {t.missionsDone}명 달성</span>}
                    {t.diplomacy?.kind === 'TARGET' && <span className="is-diplo"><TargetIcon size={14} /> 표적 지정</span>}
                    {t.diplomacy?.kind === 'PEACE' && <span className="is-diplo"><HandshakeIcon size={14} /> {teamName(t.diplomacy.teamId)} 불가침</span>}
                  </div>
                )}
                {/* 공개 상태에는 팀 합계만 있다. 명단 앞쪽 학생을 제출자로 표시하지 않는다. */}
                <div className="atlas-team-members">
                  {submitted && <b>{submissionLabel(pub.phase, t.readyCount, t.members.length)}</b>}
                  <span>접속 {t.members.filter((m) => m.connected).length} / {t.members.length}명</span>
                </div>
              </li>
            ))}
          </ul>
          {pub.blindRanking && <p className="atlas-note atlas-note-ic"><EyeOffIcon size={15} /> {pub.maxRounds - 1}라운드부터 총점을 가려요. 결산에서 공개합니다.</p>}
          {peace.length > 0 && (
            <p className="atlas-note atlas-note-ic"><HandshakeIcon size={15} /> 불가침은 약속일 뿐이에요. 출격은 비밀이라 지킬지 뒤집을지는 팀이 정해요.</p>
          )}

          <section className="atlas-card atlas-reveal" aria-live="polite">
            <h3>{pub.lastReveal ? `${pub.lastReveal.round}라운드 판정` : '판정 기록'}</h3>
            <ul>
              {(pub.lastReveal?.lines ?? ['첫 리빌을 기다리는 중이에요.']).slice(0, 8).map((l, i) => <li key={i}>{l}</li>)}
            </ul>
          </section>
          <details className="atlas-card atlas-log">
            <summary>진행 기록</summary>
            <ul>{pub.log.map((l, i) => <li key={i}><span>R{l.round}</span>{l.text}</li>)}</ul>
          </details>
        </div>
        </SidePanel>
      </main>
    </div>
  );
};

function paceSec(phase: 'CHARGE' | 'DEPLOY', pace: TimePace) {
  return phaseSeconds(phase, pace);
}

/** 한 라운드 ≈ 충전 + 출격 + 번개(가끔) + 리빌 */
function estimateMinutes(rounds: number, pace: TimePace) {
  const perRound = paceSec('CHARGE', pace) + paceSec('DEPLOY', pace) + PHASE_SECONDS.LIGHTNING / 2 + PHASE_SECONDS.REVEAL;
  return Math.round((rounds * perRound) / 60);
}

/** 가끔 쓰는 교사 조작을 접어 두어 전광판에는 라운드·단계·시간이 먼저 보이게 한다. */
const MoreMenu: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [open, setOpen] = useState(false);
  const box = React.useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div className="atlas-more" ref={box}>
      <button type="button" className="atlas-btn is-ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)}>더보기</button>
      {open && (
        <div className="atlas-more-panel" onClick={(e) => (e.target as HTMLElement).closest('[data-close]') && setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
};

/** 번개 퀴즈 동안 어느 칸에서 누가 붙었는지 알려 관전자가 승자를 고를 수 있게 한다. */
const DuelTeaser: React.FC<{ pub: AtlasPublicView }> = ({ pub }) => (
  <div className="atlas-duel-teaser">
    <p>{pub.duel!.label} 번개 승부! 누가 이길까요?</p>
    <ul>
      {pub.duel!.teams.map((id, i) => (
        <li key={id}>
          <img src={emblemAsset(id)} onError={svgFallback} alt="" />
          {pub.teams.find((t) => t.id === id)?.name.split(' ')[0]}{pub.duel!.members ? ` ${pub.duel!.members[i]}명 출격` : ''}
        </li>
      ))}
    </ul>
    {pub.duelVotes && pub.duelVotes.total > 0 && <p className="atlas-duel-voted">승자 투표 {pub.duelVotes.voted} / {pub.duelVotes.total}명</p>}
  </div>
);

/** 교사용 라운드 수 조절 (로비: 3~12 / 진행 중: 지금 라운드 아래로는 못 줄인다) */
const RoundStepper: React.FC<{ value: number; min: number; max: number; onChange: (n: number) => void; compact?: boolean }> = ({ value, min, max, onChange, compact }) => (
  <div className={`atlas-round-stepper ${compact ? 'is-compact' : ''}`} role="group" aria-label="라운드 수">
    {!compact && <span>라운드</span>}
    <button type="button" aria-label="라운드 줄이기" disabled={value <= min} onClick={() => onChange(value - 1)}>−</button>
    <b aria-live="polite">{compact ? `총 ${value}R` : `${value}라운드`}</b>
    <button type="button" aria-label="라운드 늘리기" disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
  </div>
);

function renderPhaseIcon(phase: AtlasPhase, color?: string) {
  switch (phase) {
    case 'CHARGE': return <FlaskIcon size={20} color={color ?? '#0284C7'} />;
    case 'DEPLOY': return <PaletteIcon size={20} color={color ?? '#7C3AED'} />;
    case 'LIGHTNING': return <BoltIcon size={20} color={color ?? '#D97706'} />;
    case 'REVEAL': return <SparkIcon size={20} color={color ?? '#059669'} />;
    default: return <PaletteIcon size={20} color="#475569" />;
  }
}

const PHASE_NO: Record<string, string> = { CHARGE: '01', DEPLOY: '02', LIGHTNING: '03', REVEAL: '04' };
/**
 * 단계가 바뀔 때 보드를 "카메라가 다가가듯" 천천히 밀어 넣는다.
 * 평면 보드에서만 쓴다. 3D 섬은 진짜 카메라가 움직인다 (AtlasIsland3D의 scene).
 * 보드를 다시 만들지 않도록 key 대신 Web Animations API로 같은 요소에 재생한다.
 */
function useCameraShot(ref: React.RefObject<HTMLDivElement | null>, shotKey: string) {
  useEffect(() => {
    const el = ref.current;
    if (shotKey.endsWith('-REVEAL') || !el || el.querySelector('.atlas-island') || typeof el.animate !== 'function') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const a = el.animate(
      [
        { transform: 'scale(1.06)', filter: 'saturate(.7) brightness(.85)' },
        { transform: 'scale(1)', filter: 'none' },
      ],
      { duration: 1600, easing: 'cubic-bezier(.2,.8,.2,1)' },
    );
    return () => a.cancel();
  }, [ref, shotKey]);
}

/** 단계가 바뀔 때 2.5초 동안 붓칠이 보드를 덮었다가 걷히는 장면 전환. */
const PhaseStinger: React.FC<{ phase: AtlasPhase; round: number; fever: boolean; colors: string[] }> = ({ phase, round, fever, colors }) => {
  const [show, setShow] = useState<{ key: string; phase: AtlasPhase } | null>(null);
  useEffect(() => {
    if (!PHASE_NO[phase]) return undefined;
    setShow({ key: `${round}-${phase}`, phase });
    const id = window.setTimeout(() => setShow(null), CURTAIN_MS);
    return () => window.clearTimeout(id);
  }, [phase, round]);
  if (!show) return null;
  const step = PHASE_STEPS.find((s) => s.id === show.phase);
  return (
    <PaintCurtain
      key={show.key}
      phase={show.phase}
      kicker={`PHASE ${PHASE_NO[show.phase]}`}
      title={step?.label ?? ''}
      sub={`${round}라운드${fever ? ' · 피버' : ''}`}
      icon={renderPhaseIcon(show.phase, '#FFFFFF')}
      colors={colors}
    />
  );
};
