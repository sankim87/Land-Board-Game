// ============================================================================
// 컬러 아틀라스 학생 휴대폰 화면 (390×844 기준).
// 이슈 #8 U-1: 교사 전환 버튼 없이 내 팀 정보와 내 할 일만 보인다.
// 이슈 #8 U-2: 출격은 "타일 → 행동 → 물감 → 확정" 4단계를 하단 시트 한 곳에 둔다.
// ============================================================================
import { currentReveal, visibleReceipt } from './currentReveal.js';
import { LastCall, RouteResult, RouteStrip, boardRoutes, routeChip } from './RoutePhone.js';
import { useKeepAwake } from '../../hooks/useKeepAwake.js';
import { DuelCard, GuessNote, GuessPicker, RevealEnvelope, guessResult, useEnvelope } from './RevealPhone.js';
import { useDuelStage } from './useDuelStage.js';
import { BagRow, ToolNews, ToolOfferCard } from './ToolBag.js';
import { BAG_SIZE, DEVICE_REWARD, TOOLS } from '../../../games/color-atlas/engine/toolbag.js';
import { MeteorResult, MeteorStrip } from './Meteor.js';
import { meteorPings, useMeteorStage } from './useMeteorStage.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DRONE_MS, SECRET_LUCKY_PAINT, SPREAD_COST, WRONG_COOLDOWN_MS, phaseSeconds, type CardKind, type DeviceKind } from '../../../games/color-atlas/engine/atlasGame.js';
import type {
  AskedQuestion,
  AtlasAction,
  AtlasPrivateView,
  AtlasPublicView,
  DeployAction,
} from '../../../games/color-atlas/engine/atlasGame.js';
import { joinAtlasRoom, type AtlasStudentClient } from '../../../platform/transport/atlas/atlasTransport.js';
import { Brush } from './Brush';
import { AtlasBoard, type BoardMarker, type BoardPing } from './AtlasBoard.js';
import { COOP_BONUS, INK_TRAP_COST, SHIELD_COST } from '../../../games/color-atlas/engine/boardResolver.js';
import { TERRAIN_META } from '../../../games/color-atlas/shared/themeTokens.js';
import { deployBlocker, paintPreview } from './atlasReadout.js';
import { useCoordToggle } from './AtlasBoardView.js';
import { atlasAsset, emblemAsset, svgFallback } from './atlasAssets.js';
import { AtlasGuide } from './AtlasGuide.js';
import { Timer } from './AtlasHost.js';
import { AwardIcon } from './AwardIcon.js';
import { useAtlasStudentAudio } from '../../audio/useAtlasAudio.js';
import {
  BoltIcon,
  BombIcon,
  CheckCircleIcon,
  CrownIcon,
  FlaskIcon,
  PaletteIcon,
  XCircleIcon,
  CoinIcon,
  DroneIcon,
  GiftIcon,
  HandshakeIcon,
  LockIcon,
  MapIcon,
  MegaphoneIcon,
  PlayIcon,
  SparkIcon,
  TargetIcon,
  TrophyIcon,
  UsersIcon,
} from '../icons/GameIcons.js';
import './atlas.css';
import { useRefreshGuard } from '../shell/useRefreshGuard.js';
import { friendlyError } from '../shell/friendlyError.js';

const NAME_KEY = 'lbg_atlas_student_name';
type StudentTab = 'now' | 'map' | 'mission' | 'team';
const ACTIONS: Array<{ id: DeployAction; label: string; cost: string; asset: 'action-capture' | 'action-shield' | 'action-ink-trap'; help: string }> = [
  { id: 'CAPTURE', label: '점령', cost: '물감 걸기', asset: 'action-capture', help: '인접한 빈 땅·상대 땅에 물감을 걸어 차지해요.' },
  { id: 'SHIELD', label: '방어 코팅', cost: String(SHIELD_COST), asset: 'action-shield', help: `지키기: 우리 땅 1칸의 공격을 한 번 막아요. 막으면 물감 +${DEVICE_REWARD}, 아무도 안 오면 가방으로 돌아와요.` },
  { id: 'INK_TRAP', label: '먹물 함정', cost: String(INK_TRAP_COST), asset: 'action-ink-trap', help: `빼앗기: 우리 땅이나 붙은 빈 땅에 숨겨요. 걸리면 물감 +${DEVICE_REWARD}, 아무도 안 오면 가방으로 돌아와요.` },
];
const DIFFS = [
  { id: 'easy', label: '쉬움', reward: 10, stars: 1 },
  { id: 'medium', label: '보통', reward: 15, stars: 2 },
  { id: 'hard', label: '어려움', reward: 25, stars: 3 },
] as const;

/** 단계마다 "지금 할 일" 한 줄 (학생 폰 상단 안내 카드) */
const PHASE_GUIDE: Record<string, { label: string; todo: string; step: number }> = {
  CHARGE: { label: '퀴즈 충전', todo: '문제를 풀어 물감을 모아요', step: 1 },
  DEPLOY: { label: '비밀 출격', todo: '지도에서 칸을 고르고 출격을 확정해요', step: 2 },
  LIGHTNING: { label: '번개 퀴즈', todo: '충돌한 칸! 빨리 맞히면 전투력 +20', step: 3 },
  REVEAL: { label: '리빌', todo: '전광판에서 결과를 함께 봐요', step: 4 },
};
const CHOICE_TONES = ['#2563EB', '#DB2777', '#D97706', '#059669', '#7C3AED', '#0891B2'];

/** 상단 "지금 할 일" 카드: 단계 아이콘 · 할 일 한 줄 · 남은 시간 막대 · 라운드 4단계 점 */
const PhaseHero: React.FC<{ pub: AtlasPublicView; priv: AtlasPrivateView }> = ({ pub, priv }) => {
  const [, setNow] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setNow((n) => n + 1), 250);
    return () => window.clearInterval(id);
  }, []);
  const g = PHASE_GUIDE[pub.phase];
  if (!g) return null;
  const todo = pub.phase === 'LIGHTNING' && !priv.lightningQuestion
    ? (priv.lightningAnswered ? '답을 냈어요! 결과를 기다려요' : priv.guessOpen ? '누가 이길지 골라 봐요' : '충돌한 칸의 친구들이 풀고 있어요')
    : pub.phase === 'DEPLOY' && priv.deployment?.gateQuestion
      ? '관문 퀴즈를 풀어 출격을 확정해요'
      : g.todo;
  const leftMs = pub.paused || pub.timerEndsAt === null ? (pub.pausedRemainingSec ?? 0) * 1000 : Math.max(0, pub.timerEndsAt - Date.now());
  const total = Math.max(1, phaseSeconds(pub.phase, pub.pace) * 1000);
  const frac = Math.max(0, Math.min(1, leftMs / total));
  const sec = Math.ceil(leftMs / 1000);
  const urgent = sec <= 10 && !pub.paused;
  return (
    <section className={`st-hero is-${pub.phase.toLowerCase()} ${urgent ? 'is-urgent' : ''}`} aria-label="지금 할 일">
      <div className="st-hero-row">
        <span className="st-hero-ic" aria-hidden>{renderPhaseGlyph(pub.phase)}</span>
        <div className="st-hero-text">
          <small>{pub.round}/{pub.maxRounds} 라운드{pub.feverRound ? ' · 피버 ×2' : ''} · {g.label}</small>
          <b key={pub.phase}>{todo}</b>
        </div>
        <strong className="st-hero-time" role="timer">{pub.paused ? '멈춤' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`}</strong>
      </div>
      {pub.phase === 'CHARGE' && priv.support && (
        <p className="st-hero-support">지원 물감 +{priv.support.amount} <span>우리 팀이 {priv.support.missing}명 적어서 받았어요</span></p>
      )}
      {pub.phase === 'CHARGE' && priv.deviceBonus > 0 && <p className="st-hero-support">내 도구가 작동했어요! 물감 +{priv.deviceBonus}</p>}
      {pub.phase === 'CHARGE' && priv.guessBonus > 0 && <p className="st-hero-support">승자 투표 적중! 물감 +{priv.guessBonus}</p>}
      <div className="st-hero-bar" aria-hidden><i style={{ transform: `scaleX(${frac})` }} /></div>
      <ol className="st-hero-steps" aria-hidden>
        {[1, 2, 3, 4].map((n) => <li key={n} className={n === g.step ? 'is-now' : n < g.step ? 'is-done' : ''} />)}
      </ol>
    </section>
  );
};

function renderPhaseGlyph(phase: string) {
  switch (phase) {
    case 'CHARGE': return <FlaskIcon size={24} />;
    case 'DEPLOY': return <PaletteIcon size={24} />;
    case 'LIGHTNING': return <BoltIcon size={24} />;
    default: return <SparkIcon size={24} />;
  }
}

/** 물감 부자 상점: 물감이 기준 이상이면 열린다 (정찰 망원경 · 물감 후원). */
const RichShop: React.FC<{
  priv: AtlasPrivateView;
  pub: AtlasPublicView;
  send: (a: AtlasAction) => void;
}> = ({ priv, pub, send }) => {
  const r = priv.rich;
  const [pickTeam, setPickTeam] = useState(false);
  if (!r) return null;
  const others = pub.teams.filter((t) => t.id !== priv.me.teamId);
  const scoutTeam = r.scout ? pub.teams.find((t) => t.id === r.scout!.teamId) : null;
  if (!r.open && !r.scout) {
    if (pub.phase !== 'CHARGE') return null;
    const k = Math.min(1, priv.me.paint / r.threshold);
    return (
      <div className="st-rich-goal" aria-label={`부자 상점까지 물감 ${Math.max(0, r.threshold - priv.me.paint)}`}>
        <CrownIcon size={18} color="#B45309" />
        <div><i style={{ width: `${k * 100}%` }} /></div>
        <span>{priv.me.paint}/{r.threshold} <b>부자 상점</b></span>
      </div>
    );
  }
  return (
    <section className="st-rich" aria-label="물감 부자 상점">
      <header>
        <span className="st-rich-crown" aria-hidden><CrownIcon size={22} color="#78350F" /></span>
        <div>
          <b>물감 부자 상점</b>
          <small>물감 {r.threshold} 이상만 열려요 · 라운드마다 1번씩</small>
        </div>
      </header>
      <div className="st-rich-items">
        <button
          type="button"
          disabled={!r.open || r.scoutUsed || pub.phase !== 'DEPLOY'}
          aria-expanded={pickTeam}
          onClick={() => setPickTeam((v) => !v)}
        >
          <TargetIcon size={22} />
          <b>정찰 망원경</b>
          <small>{r.scoutUsed ? '이번 라운드 사용함' : pub.phase !== 'DEPLOY' ? '비밀 출격 때 열려요' : `물감 ${r.scoutCost} · 다른 팀 출격 칸 엿보기`}</small>
        </button>
        <button
          type="button"
          disabled={!r.open || r.giftUsed || !r.giftTo}
          onClick={() => send({ type: 'rich:gift', recipientId: r.giftToId ?? undefined })}
        >
          <GiftIcon size={22} />
          <b>물감 후원</b>
          <small>{r.giftUsed ? '이번 라운드 후원함' : r.giftTo ? `물감 ${r.giftAmount} → ${r.giftTo}` : '후원할 팀원이 없어요'}</small>
        </button>
      </div>
      {pickTeam && !r.scoutUsed && pub.phase === 'DEPLOY' && (
        <div className="st-rich-teams" role="group" aria-label="엿볼 팀">
          {others.map((t) => (
            <button key={t.id} type="button" style={{ ['--team' as string]: t.main }} onClick={() => { setPickTeam(false); send({ type: 'rich:scout', teamId: t.id }); }}>
              <img src={emblemAsset(t.id)} onError={svgFallback} alt="" />
              {t.name.split(' ')[0]}
            </button>
          ))}
        </div>
      )}
      {r.scout && (
        <div className="st-rich-scout" role="status">
          <b className="st-inline-ic"><TargetIcon size={16} /> {scoutTeam?.name.split(' ')[0]} 팀 출격 칸 (산 순간 기준)</b>
          {r.scout.tiles.length ? (
            <ul>{r.scout.tiles.map((t) => <li key={t.tileKey}><span>{t.label}</span><em>{t.count}명</em></li>)}</ul>
          ) : <p>아직 아무 칸도 등록하지 않았어요.</p>}
        </div>
      )}
    </section>
  );
};

const QuestionCard: React.FC<{
  q: AskedQuestion;
  tag: string;
  onAnswer: (answer: string) => void;
}> = ({ q, tag, onAnswer }) => {
  const [text, setText] = useState('');
  useEffect(() => setText(''), [q.id]);
  return (
    <div className="st-question">
      <span className="st-tag">{tag}{q.gold ? ' · 황금 문제 ×2' : ''}</span>
      <p className="st-q">{q.question}</p>
      {q.choices.length > 0 ? (
        <div className={`st-choices ${q.choices.length === 2 ? 'is-two' : ''}`}>
          {q.choices.map((c, i) => (
            <button key={`${q.id}-${c}`} type="button" style={{ ['--tone' as string]: CHOICE_TONES[i % CHOICE_TONES.length], animationDelay: `${i * 60}ms` }} onClick={() => onAnswer(c)}>
              <span>{String.fromCharCode(65 + i)}</span>
              {c}
            </button>
          ))}
        </div>
      ) : (
        <form
          className="st-short"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) onAnswer(text.trim());
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="정답 입력" aria-label="정답 입력" autoFocus />
          <button type="submit" className="atlas-btn is-primary">제출</button>
        </form>
      )}
    </div>
  );
};

/** "쉿!" 비밀 팝업이 떠 있는 시간 */
const SECRET_FLASH_MS = 2600;

/** 엠블럼을 2.5초 안에 7번 누르면 이스터에그 */
const EMBLEM_TAPS = 7;
const EMBLEM_LINES = [
  '엠블럼이 어지럽대요. 그만 돌려 주세요!',
  '팀 엠블럼이 윙크했어요.',
  '이 정도면 엠블럼 회전 장인!',
  '엠블럼: "오늘 우리 팀 컨디션 최고!"',
  '비밀 탐험가는 이미 당신이에요.',
];

export const AtlasStudent: React.FC<{ roomCode: string; onExit: () => void }> = ({ roomCode, onExit }) => {
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem(NAME_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [code, setCode] = useState(roomCode);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [client, setClient] = useState<AtlasStudentClient | null>(null);
  const [pub, setPub] = useState<AtlasPublicView | null>(null);
  const [priv, setPriv] = useState<AtlasPrivateView | null>(null);
  useAtlasStudentAudio(pub, priv);
  useKeepAwake(Boolean(pub) && pub!.phase !== 'RESULT');
  const envelope = useEnvelope(pub, priv);
  const duelStage = useDuelStage(pub);
  const meteorStage = useMeteorStage(pub, duelStage.tiles);
  const [toast, setToast] = useState<{ ok: boolean; msg: string; id: number } | null>(null);
  const [online, setOnline] = useState(true);
  const [guideOpen, setGuideOpen] = useState(false);
  const closeGuide = useCallback(() => setGuideOpen(false), []);
  const clientRef = useRef<AtlasStudentClient | null>(null);
  // 입장한 뒤에는 실수로 새로고침하지 않게 한 번 더 묻는다.
  const refreshGuard = useRefreshGuard(Boolean(client));
  const privRef = useRef<AtlasPrivateView | null>(null);
  privRef.current = priv;
  // 오답 대기 시간은 학생 기기 시계로 센다 (교사 기기와 시계가 달라도 3초 그대로)
  const [localCooldownUntil, setLocalCooldownUntil] = useState(0);
  const [, setTick] = useState(0);
  const lastResultAt = priv?.lastResult?.at ?? null;
  useEffect(() => {
    if (priv?.lastResult && !priv.lastResult.correct) {
      setLocalCooldownUntil(Date.now() + WRONG_COOLDOWN_MS);
      const id = window.setTimeout(() => setTick((n) => n + 1), WRONG_COOLDOWN_MS + 50);
      return () => window.clearTimeout(id);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastResultAt]);

  // 출격 초안 (확정 전 로컬 상태)
  const [selKey, setSelKey] = useState<string | null>(null);
  const [act, setAct] = useState<DeployAction>('CAPTURE');
  const [paint, setPaint] = useState<number | null>(null);
  const [card, setCard] = useState<CardKind | null>(null);
  const [spread, setSpread] = useState<string | null>(null);
  // 가방에서 꺼낸 코팅·함정을 놓을 칸을 고르는 중
  const [placingDraft, setPlacing] = useState<DeviceKind | null>(null);
  const placing = priv?.toolReservedBy ? null : placingDraft;
  const [focusTile, setFocusTile] = useState<string | null>(null);
  const [tab, setTab] = useState<StudentTab>('now');
  const [peek, setPeek] = useState(false);
  const [coords, toggleCoords] = useCoordToggle('atlas.coords.student');
  // 드론 남은 시간은 학생 기기 시계로 센다 (교사 기기와 시계가 달라도 20초 그대로)
  const [localDroneUntil, setLocalDroneUntil] = useState(0);
  useEffect(() => {
    if (!priv?.drone.flying || localDroneUntil <= Date.now()) return undefined;
    const id = window.setInterval(() => {
      setTick((n) => n + 1);
      if (Date.now() >= localDroneUntil) window.clearInterval(id);
    }, 500);
    return () => window.clearInterval(id);
  }, [localDroneUntil, priv?.drone.flying]);

  useEffect(() => () => clientRef.current?.close(), []);
  useEffect(() => {
    if (!toast) return undefined;
    const id = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(id);
  }, [toast]);

  const join = async () => {
    if (!name.trim()) {
      setJoinError('이름을 적어 주세요.');
      return;
    }
    setJoining(true);
    setJoinError(null);
    try {
      localStorage.setItem(NAME_KEY, name.trim());
    } catch {
      // ignore
    }
    const res = await joinAtlasRoom(code.trim(), name.trim(), {
      onPublic: setPub,
      onPrivate: setPriv,
      onToast: (ok, msg) => setToast({ ok, msg, id: Date.now() }),
      onConnection: setOnline,
    }).catch((e: Error) => ({ ok: false as const, error: friendlyError(e) }));
    setJoining(false);
    if (!res.ok) {
      setJoinError(res.error);
      return;
    }
    clientRef.current = res.client;
    setClient(res.client);
  };

  // 자동 재입장: 이름이 저장돼 있고 QR로 들어온 경우
  const autoTried = useRef(false);
  useEffect(() => {
    if (!autoTried.current && name && /^\d{6}$/.test(roomCode)) {
      autoTried.current = true;
      void join();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = (a: AtlasAction) => {
    void clientRef.current?.send(a).catch((e: Error) => setToast({ ok: false, msg: friendlyError(e), id: Date.now() }));
  };

  const myTeam = pub?.teams.find((t) => t.id === priv?.me.teamId) ?? null;

  // ---- 비밀 기믹 (본인 폰에만): 엠블럼 연타 · 황금 붓 · 행운 문제 연출
  const taps = useRef<number[]>([]);
  const [emblemFx, setEmblemFx] = useState<'wiggle' | 'spin' | null>(null);
  const onEmblemTap = () => {
    const now = Date.now();
    taps.current = [...taps.current.filter((t) => now - t < 2500), now];
    if (taps.current.length >= EMBLEM_TAPS) {
      taps.current = [];
      setEmblemFx('spin');
      if (!privRef.current?.secret.explorer) send({ type: 'secret:tap' });
      else setToast({ ok: true, msg: EMBLEM_LINES[Math.floor(Math.random() * EMBLEM_LINES.length)], id: now });
    } else {
      setEmblemFx('wiggle');
    }
  };
  useEffect(() => {
    if (!emblemFx) return undefined;
    const id = window.setTimeout(() => setEmblemFx(null), emblemFx === 'spin' ? 1200 : 380);
    return () => window.clearTimeout(id);
  }, [emblemFx]);
  // 황금 붓은 7초마다 2초만 나타난다. 숨은 동안에는 그리지 않아 다른 버튼 터치를 막지 않는다.
  const brushOn = priv?.secret.brushSpot != null;
  const [brushPeek, setBrushPeek] = useState(false);
  useEffect(() => {
    if (!brushOn) {
      setBrushPeek(false);
      return undefined;
    }
    let hide = 0;
    const show = () => {
      setBrushPeek(true);
      hide = window.setTimeout(() => setBrushPeek(false), 2000);
    };
    const first = window.setTimeout(show, 4000);
    const loop = window.setInterval(show, 7000);
    return () => {
      window.clearTimeout(first);
      window.clearTimeout(hide);
      window.clearInterval(loop);
    };
  }, [brushOn]);
  const seenResultRef = useRef<{ id: string; at: number } | null>(null);
  const [secretFlash, setSecretFlash] = useState<{ id: number; text: string } | null>(null);
  // 띄우기와 닫기를 따로 둔다. 예전에는 닫기 타이머가 "다음 답"이 오면 지워져서
  // 2.6초 안에 다음 문제를 풀면 "쉿!" 팝업이 영영 남았다.
  useEffect(() => {
    if (!priv) return;
    const curAt = priv.lastResult?.at ?? 0;
    if (!seenResultRef.current || seenResultRef.current.id !== priv.me.id) {
      seenResultRef.current = { id: priv.me.id, at: curAt };
      return;
    }
    if (curAt === seenResultRef.current.at) return;
    seenResultRef.current.at = curAt;
    const r = priv.lastResult;
    if (!r?.secret) return;
    setSecretFlash({
      id: r.at,
      text: r.secret === 'BRUSH' ? `황금 붓 · 물감 +${r.gained}` : `행운 문제 · 물감 +${SECRET_LUCKY_PAINT}`,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastResultAt, priv?.me.id]);
  useEffect(() => {
    if (!secretFlash) return undefined;
    const id = window.setTimeout(() => setSecretFlash(null), SECRET_FLASH_MS);
    return () => window.clearTimeout(id);
  }, [secretFlash]);

  // 단계가 바뀌면 초안 초기화 + "지금" 탭으로
  useEffect(() => {
    setTab('now');
    setFocusTile(null);
    setCard(null);
    setSpread(null);
    setPlacing(null);
    if (pub?.phase !== 'DEPLOY') {
      setSelKey(null);
      setAct('CAPTURE');
    } else {
      // 단계 전환보다 늦게 온 드론 보급도 반영한다. 직접 조절한 뒤에는 초안을 유지한다.
      setPaint(null);
    }
  }, [pub?.phase, pub?.round]);
  useEffect(() => {
    if (priv?.deployment && pub?.phase === 'DEPLOY') {
      setSelKey(priv.deployment.tileKey);
      setAct(priv.deployment.action);
      setCard(priv.deployment.card ?? null);
      setSpread(priv.deployment.spread ?? null);
      if (priv.deployment.action === 'CAPTURE') setPaint(priv.deployment.paint);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priv?.deployment?.updatedAt]);

  // 팀원이 먼저 도구를 쓰기로 했거나 가방에서 사라진 도구는 초안에 남아 있어도 쓰지 않는다
  const useCard = act === 'CAPTURE' && priv && !priv.toolReservedBy && !priv.bagPlace && priv.bag.some((t) => t.kind === card) ? card : null;
  const legalFor = useMemo(() => {
    if (!priv) return [];
    if (useCard === 'EXPRESS') return priv.expressTargets;
    return priv.legal[act];
  }, [priv, act, useCard]);
  // 번짐: 고른 칸 옆 빈 땅 1칸. 최소량을 채우고도 20이 남을 때만 열린다.
  const spreadKeys = (act === 'CAPTURE' && selKey && legalFor.includes(selKey) && priv?.spreadTargets?.[selKey]) || [];
  const spreadNeed = (selKey ? priv?.minInvest[selKey] ?? 10 : 10) + SPREAD_COST;
  const spreadKey = spread && spreadKeys.includes(spread) && (priv?.me.paint ?? 0) >= spreadNeed ? spread : null;
  const markers: BoardMarker[] = useMemo(() => {
    if (!priv || !myTeam) return [];
    const mark = (d: { tileKey: string; action: DeployAction; spread?: string | null }, label: string): BoardMarker[] =>
      [d.tileKey, d.spread].flatMap((k) => (k ? [{ tileKey: k, teamId: myTeam.id, kind: d.action, label }] : []));
    const m = priv.teammates.flatMap((t) => (t.deployment ? mark(t.deployment, t.name) : []));
    if (priv.deployment) m.push(...mark(priv.deployment, '나'));
    const placed = (k: DeviceKind) => ({ teamId: myTeam.id, kind: k });
    for (const t of priv.teammates) if (t.bagPlace) m.push({ tileKey: t.bagPlace.tileKey, ...placed(t.bagPlace.kind), label: t.name });
    if (priv.bagPlace) m.push({ tileKey: priv.bagPlace.tileKey, ...placed(priv.bagPlace.kind), label: '나' });
    // 확정하기 전에도 번질 칸을 지도에서 보여 준다
    if (spreadKey && priv.deployment?.spread !== spreadKey) m.push({ tileKey: spreadKey, teamId: myTeam.id, kind: 'CAPTURE', label: '번짐' });
    return m;
  }, [priv, myTeam, spreadKey]);
  const pings: BoardPing[] = useMemo(() => {
    const list: BoardPing[] = (pub?.teams ?? [])
      .filter((t) => t.diplomacy?.kind === 'TARGET')
      .map((t) => ({ tileKey: (t.diplomacy as { tileKey: string }).tileKey, color: t.main, text: t.name.split(' ')[0] }));
    // 정찰 망원경으로 본 다른 팀 출격 칸 (내 폰에만)
    const sc = priv?.rich?.scout;
    const scTeam = sc ? pub?.teams.find((t) => t.id === sc.teamId) : null;
    if (sc && scTeam) for (const t of sc.tiles) list.push({ tileKey: t.tileKey, color: scTeam.main, text: `정찰 ${t.count}` });
    return list;
  }, [pub, priv?.rich?.scout]);

  // ------------------------------------------------------------- 입장 화면
  if (!client) {
    return (
      <div className="st-shell st-join">
        <img className="st-join-art" src={atlasAsset('terrain-capital')} alt="" />
        <h1>컬러 아틀라스</h1>
        <p>방 코드와 이름을 넣고 입장하세요.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void join();
          }}
        >
          <label>
            방 코드
            <input inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="6자리" />
          </label>
          <label>
            이름
            <input maxLength={14} value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 지우" autoFocus={!name} />
          </label>
          {joinError && <p className="st-error" role="alert">{joinError}</p>}
          <button type="submit" className="atlas-btn is-primary is-xl" disabled={joining}>{joining ? '입장 중…' : '입장하기'}</button>
        </form>
        <button type="button" className="st-link" onClick={onExit}>처음으로</button>
      </div>
    );
  }

  if (!pub || !priv) {
    return <div className="st-shell atlas-center"><div className="atlas-spinner" aria-label="연결 중" /></div>;
  }

  const teamStyle = myTeam
    ? ({ ['--team' as string]: myTeam.main, ['--team-head' as string]: myTeam.header, ['--team-ink' as string]: myTeam.headerText } as React.CSSProperties)
    : undefined;
  const selTile = selKey ? pub.tiles.find((t) => t.key === selKey) ?? null : null;
  const minInvest = selKey ? priv.minInvest[selKey] ?? 10 : 10;
  // 슬라이더 값은 보유 물감을 넘을 수 없다. 표시·검사·전송 모두 같은 값을 쓴다.
  const maxPaint = priv.me.paint - (spreadKey ? SPREAD_COST : 0);
  const effectivePaint = Math.max(0, Math.min(paint ?? maxPaint, maxPaint));
  const cost = act === 'CAPTURE' ? effectivePaint : act === 'SHIELD' ? SHIELD_COST : INK_TRAP_COST;
  const blocker = deployBlocker(act, legalFor, selKey, priv.me.paint, cost);
  const isTarget = !!selKey && legalFor.includes(selKey);
  const preview = act === 'CAPTURE' && selKey && isTarget
    ? paintPreview(priv.teammates, selKey, effectivePaint, minInvest) : null;
  const terrain = selTile && TERRAIN_META[selTile.terrain as keyof typeof TERRAIN_META];
  const ownerName = selTile?.owner === myTeam?.id ? '우리 땅'
    : pub.teams.find((t) => t.id === selTile?.owner)?.name.split(' ')[0] ?? '중립';
  const accepted = priv.deployment;
  const acceptedTile = pub.tiles.find((t) => t.key === accepted?.tileKey);
  const reveal = currentReveal(pub);
  // 봉투를 열기 전에는 다른 탭에서도 결과를 보여 주지 않는다
  const receipt = envelope.state === 'open' ? visibleReceipt(pub, priv.receipt) : null;
  const guessNote = guessResult(pub, priv.guess, duelStage.stage);
  const mapPicking = pub.phase === 'DEPLOY' && !accepted?.gateQuestion;
  const confirmed =
    accepted &&
    accepted.tileKey === selKey &&
    accepted.action === act &&
    (accepted.card ?? null) === useCard &&
    (accepted.spread ?? null) === spreadKey &&
    (act !== 'CAPTURE' || accepted.paint === effectivePaint);
  const coolingDown = Date.now() < localCooldownUntil;
  const richOn = Boolean(priv.rich?.open || priv.rich?.scout);
  const droneLeft = Math.max(0, Math.ceil((localDroneUntil - Date.now()) / 1000));
  const inGame = pub.phase !== 'LOBBY' && pub.phase !== 'RESULT';
  const phaseLabel = ({ CHARGE: '퀴즈 충전', DEPLOY: '비밀 출격', LIGHTNING: '번개 퀴즈', REVEAL: '리빌' } as Record<string, string>)[pub.phase];
  const otherTeams = pub.teams.filter((t) => t.id !== myTeam?.id);
  const myAwards = pub.awards?.classAwards.filter((a) => a.name === priv.me.name) ?? [];
  const myMvp = pub.awards?.mvpTop3.findIndex((m) => m.name === priv.me.name) ?? -1;

  const placeTool = (tileKey: string) => {
    if (!placing || !priv.legal[placing].includes(tileKey)) {
      setToast({ ok: false, msg: '점선 칸에만 놓을 수 있어요.', id: Date.now() });
      return;
    }
    send({ type: 'tool:place', kind: placing, tileKey });
    setPlacing(null);
  };

  const board = (interactive: boolean) => (
    <AtlasBoard
      tiles={meteorStage.tiles}
      lakeKeys={pub.lakes}
      teams={pub.teams.map((t) => ({ id: t.id, name: t.name, main: t.main, border: t.border }))}
      highlightKeys={interactive ? (placing ? priv.legal[placing] : legalFor) : []}
      capturedKeys={duelStage.stage === 'paint' ? reveal?.capturedKeys : reveal?.capturedKeys.filter((k) => k !== duelStage.duel?.key)}
      flippedKeys={reveal?.flippedKeys}
      focusKey={!interactive && reveal ? focusTile : null}
      selectedKey={interactive ? (placing ? null : selKey) : reveal ? focusTile : null}
      selectColor={interactive ? (isTarget ? myTeam?.main : '#9F1239') : receipt?.ok ? myTeam?.main : '#9F1239'}
      trapKeys={priv.teamTrapKeys}
      markers={markers}
      pings={[...pings, ...meteorPings(pub, meteorStage)]}
      routes={boardRoutes(pub, priv.me.teamId)}
      onTileClick={interactive ? (k) => (placing ? placeTool(k) : setSelKey(k)) : undefined}
      showLabels={coords}
      labelKeys={interactive && !placing ? spreadKeys : undefined}
      onToggleLabels={toggleCoords}
      compact
    />
  );

  const targetTitle = selTile
    ? `${terrain?.label ?? '타일'} · ${ownerName}`
    : legalFor.length ? '지도에서 점선 칸을 누르세요' : '다른 행동을 골라요';
  const actionName = ACTION_LABEL[act];
  const targetHint = !legalFor.length ? `${actionName} 가능한 칸이 없어요`
    : selTile && !isTarget ? `${actionName} 불가 · 다른 칸이나 행동을 골라요`
    : `${actionName} 가능 ${legalFor.length}칸${selTile?.treasure ? ' · 보물 상자' : ''}`;
  const targetReadout = placing ? (
    <div className="st-target" role="status" aria-atomic="true">
      <b><TargetIcon size={20} /></b>
      <div>
        <strong>{TOOLS[placing].name} 놓을 칸을 누르세요</strong>
        <small>점선 {priv.legal[placing].length}칸 · 물감은 들지 않아요</small>
      </div>
    </div>
  ) : (
    <div className={`st-target ${selTile && !isTarget ? 'is-invalid' : ''}`} role="status" aria-atomic="true">
      <b key={selKey}>{selTile?.label ?? <TargetIcon size={20} />}</b>
      <div>
        <strong>{targetTitle}</strong>
        <small>{targetHint}</small>
      </div>
    </div>
  );

  const needsGate = act === 'CAPTURE' && Boolean(selKey) && priv.gateKeys?.includes(selKey!) === true;
  const routeNow = routeChip(pub, priv.me.teamId);

  const missionCard = priv.mission && (
    <section className={`st-mission ${priv.mission.done ? 'is-done' : ''}`} aria-label="비밀 미션">
      <header>
        <span className="st-inline-ic"><LockIcon size={16} /> 나의 비밀 미션</span>
        <em>+{priv.mission.reward} 개인 점수</em>
      </header>
      <button
        type="button"
        className={`st-mission-face ${peek ? 'is-open' : ''}`}
        onPointerDown={() => setPeek(true)}
        onPointerUp={() => setPeek(false)}
        onPointerLeave={() => setPeek(false)}
        onPointerCancel={() => setPeek(false)}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setPeek((v) => !v)}
        aria-pressed={peek}
      >
        {peek || priv.mission.done ? (
          <>
            <b>{priv.mission.title}</b>
            <span>{priv.mission.text}</span>
            <small>{priv.mission.done ? '달성 완료 ✓' : `진행 ${priv.mission.progress}`}</small>
          </>
        ) : (
          <>
            <b>꾹 눌러서 보기</b>
            <span>옆 친구에게 보이지 않게 가려 두었어요.</span>
          </>
        )}
      </button>
    </section>
  );

  const mine =
    reveal && receipt?.action
      ? pub.tiles.find((t) => t.label === receipt?.tileLabel)
      : undefined;
  const receiptCard = receipt && (
    <section className={`st-receipt ${receipt.ok ? 'is-ok' : 'is-bad'}`} aria-label="이번 라운드 영수증">
      <header>
        <span>{receipt.round}라운드 영수증</span>
        {receipt.card && (
          <em className="st-inline-ic">
            {receipt.card === 'EXPRESS' ? <BoltIcon size={14} /> : <BombIcon size={14} />} {TOOLS[receipt.card].name}
          </em>
        )}
      </header>
      <b>{receipt.headline}</b>
      {mine && (
        <button type="button" className="st-find" onClick={() => { setFocusTile(mine.key); setTab('map'); }}>
          {receipt.ok ? '성공' : '실패'} · 내 칸 보기 {mine.label} →
        </button>
      )}
      {receipt.detail && <p>{receipt.detail}</p>}
      <ToolNews receipt={receipt} />
      <dl>
        <div><dt>쓴 물감</dt><dd>{receipt.paintSpent}</dd></div>
        <div><dt>남은 물감</dt><dd>{receipt.paintLeft}</dd></div>
        <div><dt>다음 라운드로</dt><dd>{receipt.carryNext}</dd></div>
      </dl>
    </section>
  );

  return (
    <div className={`st-shell ${mapPicking && tab === 'now' ? 'is-planning' : ''}`} style={teamStyle}>
      {refreshGuard}
      {envelope.flash && <div className="st-flash" aria-hidden />}
      <header className="st-head">
        <div className="st-team">
          {myTeam ? (
            <button
              type="button"
              className={`st-emblem-btn ${emblemFx ? `is-${emblemFx}` : ''}`}
              onClick={onEmblemTap}
              aria-label={`${myTeam.name} 엠블럼`}
            >
              <img onError={svgFallback} src={emblemAsset(myTeam.id)} alt="" />
            </button>
          ) : null}
          <div>
            <b>{myTeam?.name ?? '팀 배정 대기'}</b>
            <span>{online ? priv.me.name : '연결 끊김'}</span>
          </div>
        </div>
        <div className="st-head-right">
          {brushOn && <span className="st-brush-slot">{brushPeek && !guideOpen && <Brush spot={priv.secret.brushSpot!} onClick={()=>send({type:'secret:brush'})}><SparkIcon size={22} color="#F59E0B"/></Brush>}</span>}
          <button type="button" className="st-qa" onClick={() => setGuideOpen(true)} aria-label="규칙과 자주 묻는 질문 보기">규칙·Q&amp;A</button>
          <div className="st-paint" aria-label={`보유 물감 ${priv.me.paint}`}>
            <img onError={svgFallback} src={atlasAsset('ui-paint')} alt="" />
            <strong key={priv.me.paint} className="st-paint-num">{priv.me.paint}</strong>
          </div>
        </div>
      </header>
      {(toast || secretFlash) && (
        <div
          key={toast ? `t-${toast.id}` : `s-${secretFlash!.id}`}
          className={`st-notice ${toast ? (toast.ok ? 'is-ok' : 'is-bad') : 'is-secret'}`}
          role="status"
        >
          {toast ? toast.msg : secretFlash!.text}
        </div>
      )}
      <AtlasGuide open={guideOpen} onClose={closeGuide} initialTab="faq" />
      {inGame && tab === 'now' && !mapPicking && <PhaseHero pub={pub} priv={priv} />}
      {inGame && (tab !== 'now' || mapPicking) && (
        <div className="st-status">
          <span className="st-phase-chip">{pub.round}/{pub.maxRounds}R · {phaseLabel}{pub.feverRound ? ' · 피버' : ''}</span>
          {routeNow && <span className={`st-route-chip is-${routeNow.tone}`}>{routeNow.text}</span>}
          <Timer pub={pub} />
        </div>
      )}
      {inGame && tab === 'now' && pub.phase === 'CHARGE' && <RouteStrip pub={pub} teamId={priv.me.teamId} slim={Boolean(priv.question)} />}
      {inGame && tab !== 'mission' && tab !== 'team' && <MeteorStrip pub={pub} />}
      {pub.phase === 'DEPLOY' && !priv.deployment && <LastCall pub={pub} />}

      <main className={`st-main is-tab-${tab}`}>
        {/* ---------------- 지금 탭 ---------------- */}
        {tab === 'now' && (
          <>
            {pub.phase === 'LOBBY' && (
              <div className="st-wait">
                <img onError={svgFallback} src={atlasAsset('terrain-meadow')} alt="" />
                <h2>입장 완료!</h2>
                <p>선생님이 시작하면 팀이 정해져요.</p>
                <p className="st-dim">현재 {pub.playerCount}명 입장</p>
              </div>
            )}

            {pub.phase === 'CHARGE' && (
              <div className="st-charge">
                {priv.sos.teamPing && priv.sos.teamPing.name !== priv.me.name && (
                  <p className="st-sos-ping" role="status"><MegaphoneIcon size={16} /> {priv.sos.teamPing.name} 님이 팀 SOS를 썼어요. 같이 힘내요!</p>
                )}
                {priv.question ? (
                  <>
                    <QuestionCard
                      q={priv.question}
                      tag={`${DIFFS.find((d) => d.id === priv.question!.difficulty)?.label ?? ''} 문제`}
                      onAnswer={(a) => send({ type: 'quiz:answer', questionId: priv.question!.id, answer: a })}
                    />
                    {priv.question.choices.length >= 3 && !priv.sos.usedThisRound && (
                      <button type="button" className="st-sos" onClick={() => send({ type: 'quiz:sos' })}>
                        <MegaphoneIcon size={16} /> 팀 SOS · 보기 2개 지우기 <small>라운드 1번</small>
                      </button>
                    )}
                  </>
                ) : priv.drone.flying ? (
                  <div className="st-drone-fly" role="status">
                    <span className="st-drone-icon" aria-hidden><DroneIcon size={36} color="#0284C7" /></span>
                    <b>보급 드론 비행 중</b>
                    <strong>{droneLeft > 0 ? `${droneLeft}초` : '곧 도착'}</strong>
                    <p>돌아오면 물감 +15</p>
                  </div>
                ) : (
                  <>
                    {priv.lastResult && (
                      <div key={priv.lastResult.at} className={`st-result ${priv.lastResult.correct ? 'is-ok' : 'is-bad'}`} role="status">
                        <span className="st-result-ic" aria-hidden>{priv.lastResult.correct ? <CheckCircleIcon size={30} /> : <XCircleIcon size={30} />}</span>
                        <b>
                          {priv.lastResult.correct
                            ? `${priv.lastResult.secret === 'BRUSH' ? '황금 붓 발견!' : priv.lastResult.answer === '보급 드론 도착' ? '드론 도착!' : '정답!'} +${priv.lastResult.gained}${priv.lastResult.secret === 'LUCKY' ? ' · 행운 문제' : ''}`
                            : '아쉬워요'}
                        </b>
                        {priv.lastResult.answer !== '보급 드론 도착' && priv.lastResult.secret !== 'BRUSH' && <span>정답: {priv.lastResult.answer}</span>}
                        {priv.lastResult.explanation && <small>{priv.lastResult.explanation}</small>}
                      </div>
                    )}
                    {/* 번개 승부가 많으면 점수 장면이 2.5초뿐이라, 첫 문제를 풀 때까지 도구 소식을 한 번 더 보여 준다 */}
                    {!priv.lastResult && receipt?.tools?.length && receipt.round === pub.round - 1 && <div className="st-news-again"><ToolNews receipt={receipt} /></div>}
                    <ToolOfferCard priv={priv} send={send} />
                    <h2 className="st-h">{coolingDown ? '잠깐! 3초 뒤에 다시 골라요' : '다음 문제 난이도를 고르세요'}</h2>
                    <div className="st-diffs">
                      {DIFFS.map((d) => (
                        <button key={d.id} type="button" className={`is-${d.id}`} disabled={coolingDown} onClick={() => send({ type: 'quiz:pick', difficulty: d.id })}>
                          <i aria-hidden>{'★'.repeat(d.stars)}<em>{'★'.repeat(3 - d.stars)}</em></i>
                          <b>{d.label}</b>
                          <span>+{d.reward}</span>
                        </button>
                      ))}
                    </div>
                    <RichShop priv={priv} pub={pub} send={send} />
                    <div className="st-streak" aria-label={`연속 정답 ${priv.me.streak}개`}>
                      <i className={priv.me.streak % 2 === 1 ? 'is-on' : ''} />
                      <span>{priv.me.streak % 2 === 1 ? '한 번 더 맞히면 콤보 +10!' : '2연속 정답마다 +10'}</span>
                    </div>
                    <button
                      type="button"
                      className="st-drone"
                      disabled={priv.drone.usedThisRound >= priv.drone.max}
                      onClick={() => {
                        setLocalDroneUntil(Date.now() + DRONE_MS);
                        send({ type: 'drone:send' });
                      }}
                    >
                      <span className="st-drone-ic" aria-hidden><DroneIcon size={24} color="#0284C7" /></span>
                      <div>
                        <b>보급 드론 보내기</b>
                        <small>퀴즈 대신 20초 기다리면 +15 · {priv.drone.max - priv.drone.usedThisRound}번 남음</small>
                      </div>
                    </button>
                  </>
                )}
              </div>
            )}

            {pub.phase === 'DEPLOY' && (
              <div className="st-deploy">
                {priv.deployment?.gateQuestion ? (
                  <section className="st-gate" aria-label="관문 퀴즈">
                    <header>
                      <LockIcon size={26} />
                      <div>
                        <b>{acceptedTile?.label} 관문 퀴즈</b>
                        <p>{TERRAIN_META[acceptedTile?.terrain as keyof typeof TERRAIN_META]?.label ?? '이 칸'}은 처음 점령할 때 1문제를 맞혀야 해요.</p>
                      </div>
                    </header>
                    <QuestionCard q={priv.deployment.gateQuestion} tag="물감 충전 문제가 아니에요 · 기회는 1번" onAnswer={(a) => send({ type: 'deploy:gate', answer: a })} />
                    <button type="button" className="atlas-btn is-ghost" onClick={() => send({ type: 'deploy:clear' })}>출격 취소하고 다른 칸 고르기</button>
                  </section>
                ) : (
                  <>
                    <div className="st-board">{board(true)}</div>
                    <section className="st-sheet" aria-label="출격 단계">
                      <ol className="st-steps">
                        <li>{targetReadout}</li>
                        <li>
                          <div className="st-acts" role="radiogroup" aria-label="행동">
                            {ACTIONS.map((a) => (
                              <button key={a.id} type="button" role="radio" aria-checked={act === a.id} className={act === a.id ? 'is-on' : ''} onClick={() => { setAct(a.id); setPlacing(null); }}>
                                <img onError={svgFallback} src={atlasAsset(a.asset)} alt="" />
                                <b>{a.label}</b>
                                <small>{a.cost}</small>
                              </button>
                            ))}
                          </div>
                        </li>
                        {act === 'CAPTURE' && (
                          <li>
                            <div className="st-slider">
                              <span>내 물감</span>
                              <input type="range" min={priv.me.paint > 0 ? 1 : 0} max={Math.max(1, maxPaint)} value={effectivePaint} disabled={maxPaint <= 1} onChange={(e) => setPaint(Number(e.target.value))} aria-label="걸 물감" />
                              <b>{effectivePaint}</b>
                            </div>
                            {preview && (
                              <div className={`st-power ${preview.shortfall ? 'is-short' : ''}`} role="status">
                                <i style={{ width: `${Math.min(100, (preview.total / Math.max(minInvest, 1)) * 100)}%` }} />
                                <span>
                                  팀 물감 {preview.total} / 최소 {minInvest}
                                  <strong>{preview.shortfall ? `${preview.shortfall} 더 필요`
                                    : preview.others ? `협동 전투력 +${COOP_BONUS}` : '최소 충족'}</strong>
                                </span>
                              </div>
                            )}
                            {spreadKeys.length > 0 && (
                              <div className="st-spread" role="group" aria-label={`번짐: 물감 ${SPREAD_COST}으로 옆 빈 땅 1칸 더`}>
                                <span><b>번짐 +1칸</b><small>{priv.me.paint >= spreadNeed ? `물감 ${SPREAD_COST}` : `물감 ${spreadNeed}부터`}</small></span>
                                {spreadKeys.map((k) => {
                                  const t = pub.tiles.find((x) => x.key === k);
                                  return (
                                    <button key={k} type="button" aria-pressed={spreadKey === k} className={spreadKey === k ? 'is-on' : ''} disabled={priv.me.paint < spreadNeed}
                                      aria-label={`${t?.label} ${TERRAIN_META[t?.terrain as keyof typeof TERRAIN_META]?.label ?? ''}에 번짐`} onClick={() => setSpread(spreadKey === k ? null : k)}>
                                      {t?.label}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </li>
                        )}
                      </ol>
                      {needsGate && <p className="st-gate-note"><LockIcon size={16} /> 확정하면 관문 퀴즈 1문제가 나와요</p>}
                      {!preview && (act !== 'CAPTURE' || !priv.bag.length) && (
                        <p className="st-hint">{ACTIONS.find((a) => a.id === act)?.help}</p>
                      )}

                      <BagRow priv={priv} card={useCard} placing={placing} labelOf={(k) => pub.tiles.find((t) => t.key === k)?.label ?? k} onPlacing={setPlacing} send={send}
                        onCard={(c) => { setCard(c); if (c) setAct('CAPTURE'); }} />

                      {(priv.diplomacy.open || richOn) && (
                        <details className="st-extra">
                          <summary>
                            {richOn && <span className="st-inline-ic st-rich-chip"><CrownIcon size={16} color="#B45309" /> 부자 상점</span>}
                            {priv.diplomacy.open && <span className="st-inline-ic"><TargetIcon size={16} /> 외교 배지</span>}
                          </summary>
                          {richOn && <RichShop priv={priv} pub={pub} send={send} />}
                          {priv.diplomacy.open && (
                            <div className="st-diplo">
                              {priv.diplomacy.mine ? (
                                <p className="st-dim st-inline-ic">
                                  이번 라운드 우리 팀 배지:{' '}
                                  {priv.diplomacy.mine.kind === 'TARGET' ? (
                                    <><TargetIcon size={14} /> {pub.tiles.find((t) => t.key === (priv.diplomacy.mine as { tileKey: string }).tileKey)?.label} 표적</>
                                  ) : (
                                    <><HandshakeIcon size={14} /> {pub.teams.find((t) => t.id === (priv.diplomacy.mine as { teamId: string }).teamId)?.name} 불가침</>
                                  )}{' '}
                                  ({priv.diplomacy.mine.byName})
                                </p>
                              ) : (
                                <>
                                  <button type="button" className="atlas-btn is-ghost st-inline-ic" disabled={!selKey} onClick={() => selKey && send({ type: 'diplo:set', kind: 'TARGET', tileKey: selKey })}>
                                    <TargetIcon size={15} /> {selTile ? `${selTile.label}을 표적으로` : '칸을 먼저 고르세요'}
                                  </button>
                                  <div className="st-peace">
                                    {otherTeams.map((t) => (
                                      <button key={t.id} type="button" className="st-inline-ic" style={{ ['--team' as string]: t.main }} onClick={() => send({ type: 'diplo:set', kind: 'PEACE', teamId: t.id })}>
                                        <HandshakeIcon size={14} /> {t.name.split(' ')[0]}
                                      </button>
                                    ))}
                                  </div>
                                  <p className="st-dim">약속일 뿐이에요. 같은 칸에 가도 전투력은 팀마다 따로예요.</p>
                                </>
                              )}
                            </div>
                          )}
                        </details>
                      )}

                      <div className="st-confirm">
                        {accepted && !confirmed && (
                          <span className="st-saved" role="status">
                            현재 등록: {acceptedTile?.label} · {ACTION_LABEL[accepted.action]} {accepted.paint}
                            {accepted.card ? ` · ${TOOLS[accepted.card].name}` : ''}
                            {accepted.spread ? ` · ${pub.tiles.find((t) => t.key === accepted.spread)?.label} 번짐` : ''}
                          </span>
                        )}
                        <button
                          type="button"
                          className={`atlas-btn is-primary is-xl ${confirmed ? 'is-saved' : ''}`}
                          disabled={!!blocker || Boolean(confirmed)}
                          onClick={() => selKey && send({ type: 'deploy:set', tileKey: selKey, action: act, paint: cost, card: useCard, spread: spreadKey })}
                        >
                          {confirmed ? `✓ ${selTile?.label}${spreadKey ? `·${pub.tiles.find((t) => t.key === spreadKey)?.label}` : ''} 출격 등록됨` : blocker ?? (needsGate ? '관문 퀴즈 풀고 출격' : accepted ? '수정 확정' : '출격 확정')}
                        </button>
                        {priv.deployment && (
                          <button type="button" className="atlas-btn is-ghost" onClick={() => send({ type: 'deploy:clear' })}>출격 취소</button>
                        )}
                      </div>
                    </section>
                  </>
                )}
              </div>
            )}

            {pub.phase === 'LIGHTNING' && (
              <div className="st-lightning">
                {priv.lightningQuestion ? (
                  <QuestionCard q={priv.lightningQuestion} tag="번개 퀴즈 · 맞히면 전투력 +20" onAnswer={(a) => send({ type: 'lightning:answer', answer: a })} />
                ) : priv.guessOpen ? (
                  <GuessPicker pub={pub} guess={priv.guess} onPick={(teamId) => send({ type: 'lightning:guess', teamId })} />
                ) : (
                  <div className="st-wait">
                    <span className="st-big-emoji" aria-hidden><BoltIcon size={44} color="#F59E0B" /></span>
                    <h2>{priv.lightningAnswered ? '답을 냈어요!' : '충돌한 칸의 친구들이 풀고 있어요'}</h2>
                    <p className="st-dim">곧 동시에 판정합니다.</p>
                  </div>
                )}
              </div>
            )}

            {pub.phase === 'REVEAL' && (
              <div className="st-reveal">
                {!envelope.over && <RevealEnvelope pub={pub} teamId={priv.me.teamId} state={envelope.state} onOpen={envelope.open} />}
                {envelope.over && <RouteResult pub={pub} teamId={priv.me.teamId} />}
                {meteorStage.meteor && meteorStage.landed && <MeteorResult pub={pub} teamId={priv.me.teamId} meteor={meteorStage.meteor} />}
                {guessNote && <GuessNote note={guessNote} />}
                {envelope.state === 'open' && <DuelCard pub={pub} teamId={priv.me.teamId} tileKey={priv.deployment?.tileKey} />}
                {receiptCard}
                {envelope.over && (
                  <>
                  <ToolOfferCard priv={priv} send={send} />
                  <p className="st-next-job">{pub.round >= pub.maxRounds ? '이제 최종 결과를 발표해요!' : '다음 할 일: 퀴즈를 풀어 물감을 모아요'}</p>
                  <div className="st-mini-scores">
                    {(pub.blindRanking ? pub.teams : pub.teams.slice().sort((a, b) => a.rank - b.rank)).map((t) => (
                      <span key={t.id} style={{ ['--team' as string]: t.main }} className={t.id === myTeam?.id ? 'is-me' : ''}>
                        <img onError={svgFallback} src={emblemAsset(t.id)} alt="" />
                        {pub.blindRanking ? '???' : t.score.total}
                      </span>
                    ))}
                  </div>
                  {reveal && (reveal.capturedKeys.length > 0 || reveal.flippedKeys.length > 0) && (
                    <button className="st-view-changes atlas-btn" type="button" onClick={() => {setFocusTile(null);setTab('map')}}>
                      <MapIcon size={20} /> 점령 {reveal.capturedKeys.length}칸 · 포위 {reveal.flippedKeys.length}칸 지도 보기
                    </button>
                  )}
                  <h2 className="st-h">전체 판정</h2>
                  <ul>{reveal?.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
                  </>
                )}
              </div>
            )}

            {pub.phase === 'RESULT' && pub.awards && (
              <div className="st-final">
                <img onError={svgFallback} src={atlasAsset('ui-trophy')} alt="" />
                <h2>{pub.teams.find((t) => t.id === pub.awards!.winnerTeamId)?.name} 우승!</h2>
                <p className="st-final-team">우리 팀 <b>{myTeam?.rank}위</b> · {myTeam?.score.total}점</p>
                {myMvp >= 0 && <p className="st-badge st-inline-ic"><TrophyIcon size={16} color="#D97706" /> 개인 MVP {myMvp + 1}위</p>}
                {myAwards.map((a) => (
                  <p key={a.id} className="st-badge st-inline-ic"><AwardIcon id={a.id} size={15} /> {a.title} · {a.value}</p>
                ))}
                <dl className="st-stats">
                  <div><dt>정답</dt><dd>{priv.me.correct}</dd></div>
                  <div><dt>점령</dt><dd>{priv.stats.captures}</dd></div>
                  <div><dt>협동</dt><dd>{priv.stats.coop}</dd></div>
                  <div><dt>미션</dt><dd>{priv.mission?.done ? '✓' : '–'}</dd></div>
                </dl>
              </div>
            )}
          </>
        )}

        {/* ---------------- 지도 탭 ---------------- */}
        {tab === 'map' && (
          <div className="st-map">
            <div className="st-map-board">{board(mapPicking)}</div>
            {mapPicking ? (
              <div className="st-map-picker">
                {targetReadout}
                <button type="button" className="atlas-btn" onClick={() => setTab('now')}>출격 설정</button>
              </div>
            ) : (
              <p className="st-dim st-map-note st-inline-ic">
                {reveal ? '짙은 좌표는 점령, 금색 좌표는 포위로 바뀐 칸이에요.'
                  : <><TargetIcon size={16} /> 표적 · 두 손가락으로 확대하거나 회전하세요.</>}
              </p>
            )}
          </div>
        )}

        {/* ---------------- 미션 탭 ---------------- */}
        {tab === 'mission' && (
          <div className="st-mission-tab">
            {missionCard}
            {receiptCard}
            {priv.bag.length > 0 && (
              <section className="st-cardinfo">
                <b className="st-inline-ic"><GiftIcon size={16} color="#D97706" /> 우리 팀 가방 {priv.bag.length}/{BAG_SIZE}</b>
                <p>{priv.bag.map((t) => `${TOOLS[t.kind].name}(${TOOLS[t.kind].verb})`).join(' · ')}</p>
                <p>비밀 출격 때 팀에서 1개만 쓸 수 있어요.</p>
              </section>
            )}
            {!priv.mission && <p className="st-dim st-pad">게임이 시작되면 비밀 미션이 나와요.</p>}
          </div>
        )}

        {/* ---------------- 팀 탭 ---------------- */}
        {tab === 'team' && (
          <div className="st-team-tab">
            <h2 className="st-h">우리 팀</h2>
            <ul className="st-mates">
              <li className="is-me">
                <b>{priv.me.name} (나)</b>
                <span>{priv.deployment ? `${pub.tiles.find((t) => t.key === priv.deployment!.tileKey)?.label} · ${ACTION_LABEL[priv.deployment.action]}` : pub.phase === 'DEPLOY' ? '고르는 중' : `물감 ${priv.me.paint}`}</span>
              </li>
              {priv.teammates.map((m) => (
                <li key={m.id}>
                  <b>{m.name}</b>
                  <span>{m.deployment ? `${pub.tiles.find((t) => t.key === m.deployment!.tileKey)?.label} · ${ACTION_LABEL[m.deployment.action]}${m.deployment.action === 'CAPTURE' ? ` ${m.deployment.paint}` : ''}` : pub.phase === 'DEPLOY' ? '고르는 중' : '–'}</span>
                </li>
              ))}
            </ul>
            {inGame && <RouteStrip pub={pub} teamId={priv.me.teamId} />}
            <h2 className="st-h">팀 순위</h2>
            <ul className="st-ranks">
              {(pub.blindRanking ? pub.teams : pub.teams.slice().sort((a, b) => a.rank - b.rank)).map((t) => (
                <li key={t.id} style={{ ['--team' as string]: t.main }} className={t.id === myTeam?.id ? 'is-me' : ''}>
                  <img onError={svgFallback} src={emblemAsset(t.id)} alt="" />
                  <b>{t.name}</b>
                  {pub.bountyTeamId === t.id && (
                    <em>
                      <CoinIcon size={16} />
                      <span className="atlas-sr-only">현상금</span>
                    </em>
                  )}
                  <strong>{pub.blindRanking ? '???' : t.score.total}</strong>
                </li>
              ))}
            </ul>
          </div>
        )}
      </main>

      {inGame && (
        <nav className="st-tabs" aria-label="화면 바꾸기">
          {TABS.map((t) => (
            <button key={t.id} type="button" className={tab === t.id ? 'is-on' : ''} aria-current={tab === t.id ? 'page' : undefined} onClick={() => { setFocusTile(null); setTab(t.id); }}>
              <span aria-hidden>{renderTabIcon(t.id)}</span>
              {t.label}
              {t.id === 'mission' && priv.mission?.done && <i className="st-dot" />}
            </button>
          ))}
        </nav>
      )}


    </div>
  );
};

function renderTabIcon(id: StudentTab) {
  switch (id) {
    case 'now': return <PlayIcon size={17} />;
    case 'map': return <MapIcon size={17} />;
    case 'mission': return <LockIcon size={17} />;
    case 'team': return <UsersIcon size={17} />;
  }
}

const ACTION_LABEL: Record<DeployAction, string> = { CAPTURE: '점령', SHIELD: '방어', INK_TRAP: '함정' };
const TABS: Array<{ id: StudentTab; label: string }> = [
  { id: 'now', label: '지금' },
  { id: 'map', label: '지도' },
  { id: 'mission', label: '미션' },
  { id: 'team', label: '팀' },
];
