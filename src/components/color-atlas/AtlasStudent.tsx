// ============================================================================
// 컬러 아틀라스 학생 휴대폰 화면 (390×844 기준).
// 이슈 #8 U-1: 교사 전환 버튼 없이 내 팀 정보와 내 할 일만 보인다.
// 이슈 #8 U-2: 출격은 "타일 → 행동 → 물감 → 확정" 4단계를 하단 시트 한 곳에 둔다.
// ============================================================================
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DRONE_MS, SECRET_LUCKY_PAINT, WRONG_COOLDOWN_MS, type CardKind } from '../../../games/color-atlas/engine/atlasGame.js';
import type {
  AskedQuestion,
  AtlasAction,
  AtlasPrivateView,
  AtlasPublicView,
  DeployAction,
} from '../../../games/color-atlas/engine/atlasGame.js';
import { joinAtlasRoom, type AtlasStudentClient } from '../../../platform/transport/atlas/atlasTransport.js';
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
  { id: 'SHIELD', label: '방어 코팅', cost: String(SHIELD_COST), asset: 'action-shield', help: '우리 땅 1칸의 공격을 한 번 막아요.' },
  { id: 'INK_TRAP', label: '먹물 함정', cost: String(INK_TRAP_COST), asset: 'action-ink-trap', help: '우리 땅이나 붙은 빈 땅에 숨겨 둬요. 걸린 팀은 실패해요.' },
];
const DIFFS = [
  { id: 'easy', label: '쉬움', reward: 10 },
  { id: 'medium', label: '보통', reward: 15 },
  { id: 'hard', label: '어려움', reward: 25 },
] as const;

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
        <div className="st-choices">
          {q.choices.map((c, i) => (
            <button key={i} type="button" onClick={() => onAnswer(c)}>
              <span>{i + 1}</span>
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
  const [tab, setTab] = useState<StudentTab>('now');
  const [peek, setPeek] = useState(false);
  const [coords, toggleCoords] = useCoordToggle('atlas.coords.student');
  // 드론 남은 시간은 학생 기기 시계로 센다 (교사 기기와 시계가 달라도 20초 그대로)
  const [localDroneUntil, setLocalDroneUntil] = useState(0);
  useEffect(() => {
    if (localDroneUntil <= Date.now()) return undefined;
    const id = window.setInterval(() => setTick((n) => n + 1), 500);
    return () => window.clearInterval(id);
  }, [localDroneUntil]);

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
  const [secretFlash, setSecretFlash] = useState<{ id: number; text: string } | null>(null);
  // 띄우기와 닫기를 따로 둔다. 예전에는 닫기 타이머가 "다음 답"이 오면 지워져서
  // 2.6초 안에 다음 문제를 풀면 "쉿!" 팝업이 영영 남았다.
  useEffect(() => {
    const r = priv?.lastResult;
    if (!r?.secret) return;
    setSecretFlash({ id: r.at, text: r.secret === 'BRUSH' ? `황금 붓을 몰래 찾았어요 · 물감 +${r.gained}` : `방금 문제는 행운 문제였어요 · 물감 +${SECRET_LUCKY_PAINT} 더` });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastResultAt]);
  useEffect(() => {
    if (!secretFlash) return undefined;
    const id = window.setTimeout(() => setSecretFlash(null), SECRET_FLASH_MS);
    return () => window.clearTimeout(id);
  }, [secretFlash]);

  // 단계가 바뀌면 초안 초기화 + "지금" 탭으로
  useEffect(() => {
    setTab('now');
    setCard(null);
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
      if (priv.deployment.action === 'CAPTURE') setPaint(priv.deployment.paint);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priv?.deployment?.updatedAt]);

  const legalFor = useMemo(() => {
    if (!priv) return [];
    if (act === 'CAPTURE' && card === 'EXPRESS') return priv.expressTargets;
    return priv.legal[act];
  }, [priv, act, card]);
  const markers: BoardMarker[] = useMemo(() => {
    if (!priv || !myTeam) return [];
    const m: BoardMarker[] = priv.teammates
      .filter((t) => t.deployment)
      .map((t) => ({ tileKey: t.deployment!.tileKey, teamId: myTeam.id, kind: t.deployment!.action, label: t.name }));
    if (priv.deployment) m.push({ tileKey: priv.deployment.tileKey, teamId: myTeam.id, kind: priv.deployment.action, label: '나' });
    return m;
  }, [priv, myTeam]);
  const pings: BoardPing[] = useMemo(
    () =>
      (pub?.teams ?? [])
        .filter((t) => t.diplomacy?.kind === 'TARGET')
        .map((t) => ({ tileKey: (t.diplomacy as { tileKey: string }).tileKey, color: t.main, text: t.name.split(' ')[0] })),
    [pub],
  );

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
  const effectivePaint = Math.max(0, Math.min(paint ?? priv.me.paint, priv.me.paint));
  const cost = act === 'CAPTURE' ? effectivePaint : act === 'SHIELD' ? SHIELD_COST : INK_TRAP_COST;
  const useCard = act === 'CAPTURE' ? card : null;
  const blocker = deployBlocker(act, legalFor, selKey, priv.me.paint, cost);
  const isTarget = !!selKey && legalFor.includes(selKey);
  const preview = act === 'CAPTURE' && selKey && isTarget
    ? paintPreview(priv.teammates, selKey, effectivePaint, minInvest) : null;
  const terrain = selTile && TERRAIN_META[selTile.terrain as keyof typeof TERRAIN_META];
  const ownerName = selTile?.owner === myTeam?.id ? '우리 땅'
    : pub.teams.find((t) => t.id === selTile?.owner)?.name.split(' ')[0] ?? '중립';
  const accepted = priv.deployment;
  const acceptedTile = pub.tiles.find((t) => t.key === accepted?.tileKey);
  const reveal = pub.phase === 'REVEAL' ? pub.lastReveal : null;
  const mapPicking = pub.phase === 'DEPLOY' && !accepted?.gateQuestion;
  const confirmed =
    accepted &&
    accepted.tileKey === selKey &&
    accepted.action === act &&
    (accepted.card ?? null) === useCard &&
    (act !== 'CAPTURE' || accepted.paint === effectivePaint);
  const coolingDown = Date.now() < localCooldownUntil;
  const droneLeft = Math.max(0, Math.ceil((localDroneUntil - Date.now()) / 1000));
  const inGame = pub.phase !== 'LOBBY' && pub.phase !== 'RESULT';
  const phaseLabel = ({ CHARGE: '퀴즈 충전', DEPLOY: '비밀 출격', LIGHTNING: '번개 퀴즈', REVEAL: '리빌' } as Record<string, string>)[pub.phase];
  const otherTeams = pub.teams.filter((t) => t.id !== myTeam?.id);
  const myAwards = pub.awards?.classAwards.filter((a) => a.name === priv.me.name) ?? [];
  const myMvp = pub.awards?.mvpTop3.findIndex((m) => m.name === priv.me.name) ?? -1;

  const board = (interactive: boolean) => (
    <AtlasBoard
      tiles={pub.tiles}
      lakeKeys={pub.lakes}
      teams={pub.teams.map((t) => ({ id: t.id, name: t.name, main: t.main, border: t.border }))}
      highlightKeys={interactive ? legalFor : []}
      capturedKeys={reveal?.capturedKeys}
      flippedKeys={reveal?.flippedKeys}
      selectedKey={interactive ? selKey : null}
      selectColor={isTarget ? myTeam?.main : '#9F1239'}
      trapKeys={priv.teamTrapKeys}
      markers={markers}
      pings={pings}
      onTileClick={interactive ? (k) => setSelKey(k) : undefined}
      showLabels={coords}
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
  const targetReadout = (
    <div className={`st-target ${selTile && !isTarget ? 'is-invalid' : ''}`} role="status" aria-atomic="true">
      <b key={selKey}>{selTile?.label ?? <TargetIcon size={20} />}</b>
      <div>
        <strong>{targetTitle}</strong>
        <small>{targetHint}</small>
      </div>
    </div>
  );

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

  const receiptCard = priv.receipt && (
    <section className={`st-receipt ${priv.receipt.ok ? 'is-ok' : 'is-bad'}`} aria-label="이번 라운드 영수증">
      <header>
        <span>{priv.receipt.round}라운드 영수증</span>
        {priv.receipt.card && (
          <em className="st-inline-ic">
            {priv.receipt.card === 'EXPRESS' ? <><BoltIcon size={14} /> 급행 점프</> : <><BombIcon size={14} /> 물감 폭탄</>}
          </em>
        )}
      </header>
      <b>{priv.receipt.headline}</b>
      {priv.receipt.detail && <p>{priv.receipt.detail}</p>}
      <dl>
        <div><dt>쓴 물감</dt><dd>{priv.receipt.paintSpent}</dd></div>
        <div><dt>남은 물감</dt><dd>{priv.receipt.paintLeft}</dd></div>
        <div><dt>다음 라운드로</dt><dd>{priv.receipt.carryNext}</dd></div>
      </dl>
    </section>
  );

  return (
    <div className={`st-shell ${mapPicking && tab === 'now' ? 'is-planning' : ''}`} style={teamStyle}>
      {refreshGuard}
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
          <button type="button" className="st-qa" onClick={() => setGuideOpen(true)} aria-label="규칙과 자주 묻는 질문 보기">규칙·Q&amp;A</button>
          <div className="st-paint" aria-label={`보유 물감 ${priv.me.paint}`}>
            <img onError={svgFallback} src={atlasAsset('ui-paint')} alt="" />
            <strong key={priv.me.paint} className="st-paint-num">{priv.me.paint}</strong>
          </div>
        </div>
      </header>
      <AtlasGuide open={guideOpen} onClose={closeGuide} initialTab="faq" />
      {priv.secret.brushSpot !== null && brushPeek && (
        <button
          type="button"
          className={`st-brush is-spot-${priv.secret.brushSpot}`}
          aria-label="반짝이는 무언가"
          onClick={() => send({ type: 'secret:brush' })}
        >
          <SparkIcon size={22} color="#F59E0B" />
        </button>
      )}
      {secretFlash && (
        <div key={secretFlash.id} className="st-secret-flash" role="status">
          <span>쉿!</span>
          <b>{secretFlash.text}</b>
          <small>다른 친구에게는 보이지 않아요</small>
        </div>
      )}

      {inGame && (
        <div className="st-status">
          <span className="st-phase-chip">{pub.round}/{pub.maxRounds}R · {phaseLabel}{pub.feverRound ? ' · 피버' : ''}</span>
          <Timer pub={pub} />
        </div>
      )}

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
                      <div className={`st-result ${priv.lastResult.correct ? 'is-ok' : 'is-bad'}`} role="status">
                        <b>
                          {priv.lastResult.correct
                            ? `${priv.lastResult.secret === 'BRUSH' ? '황금 붓 발견!' : priv.lastResult.answer === '보급 드론 도착' ? '드론 도착!' : '정답!'} +${priv.lastResult.gained}${priv.lastResult.secret === 'LUCKY' ? ' · 행운 문제' : ''}`
                            : '아쉬워요'}
                        </b>
                        {priv.lastResult.answer !== '보급 드론 도착' && priv.lastResult.secret !== 'BRUSH' && <span>정답: {priv.lastResult.answer}</span>}
                        {priv.lastResult.explanation && <small>{priv.lastResult.explanation}</small>}
                      </div>
                    )}
                    <h2 className="st-h">난이도를 고르세요</h2>
                    <div className="st-diffs">
                      {DIFFS.map((d) => (
                        <button key={d.id} type="button" disabled={coolingDown} onClick={() => send({ type: 'quiz:pick', difficulty: d.id })}>
                          <b>{d.label}</b>
                          <span>+{d.reward}</span>
                        </button>
                      ))}
                    </div>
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
                  <QuestionCard q={priv.deployment.gateQuestion} tag="관문 퀴즈 · 첫 점령 조건" onAnswer={(a) => send({ type: 'deploy:gate', answer: a })} />
                ) : (
                  <>
                    <div className="st-board">{board(true)}</div>
                    <section className="st-sheet" aria-label="출격 단계">
                      <ol className="st-steps">
                        <li>{targetReadout}</li>
                        <li>
                          <div className="st-acts" role="radiogroup" aria-label="행동">
                            {ACTIONS.map((a) => (
                              <button key={a.id} type="button" role="radio" aria-checked={act === a.id} className={act === a.id ? 'is-on' : ''} onClick={() => setAct(a.id)}>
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
                              <input type="range" min={priv.me.paint > 0 ? 1 : 0} max={Math.max(1, priv.me.paint)} value={effectivePaint} disabled={priv.me.paint <= 1} onChange={(e) => setPaint(Number(e.target.value))} aria-label="걸 물감" />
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
                          </li>
                        )}
                      </ol>
                      {!preview && (
                        <p className="st-hint">{useCard === 'EXPRESS' ? '급행 점프로 두 칸 떨어진 땅에도 출격해요.' : ACTIONS.find((a) => a.id === act)?.help}</p>
                      )}

                      {(priv.teamCards > 0 || priv.diplomacy.open) && (
                        <details className="st-extra" open={Boolean(card) || undefined}>
                          <summary>
                            {priv.teamCards > 0 && <span className="st-inline-ic"><GiftIcon size={16} /> 역전 카드 {priv.teamCards}</span>}
                            {priv.diplomacy.open && <span className="st-inline-ic"><TargetIcon size={16} /> 외교 배지</span>}
                          </summary>
                          {priv.teamCards > 0 && (
                            <div className="st-cards">
                              {priv.cardReservedBy ? (
                                <p className="st-dim">{priv.cardReservedBy} 님이 이번 라운드 카드를 쓰기로 했어요.</p>
                              ) : (
                                <div className="st-card-pick" role="radiogroup" aria-label="역전 카드">
                                  {([null, 'EXPRESS', 'BOMB'] as const).map((c) => (
                                    <button
                                      key={c ?? 'none'}
                                      type="button"
                                      role="radio"
                                      aria-checked={card === c}
                                      className={card === c ? 'is-on' : ''}
                                      disabled={act !== 'CAPTURE'}
                                      onClick={() => setCard(c)}
                                    >
                                      <b className="st-inline-ic">
                                        {c === null ? '안 씀' : c === 'EXPRESS' ? <><BoltIcon size={14} /> 급행 점프</> : <><BombIcon size={14} /> 물감 폭탄</>}
                                      </b>
                                      <small>{c === null ? '아껴 두기' : c === 'EXPRESS' ? '2칸 떨어진 땅도 출격' : '고른 칸 + 이웃 2칸'}</small>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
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
                            {accepted.card === 'EXPRESS' ? ' · 급행 점프' : accepted.card === 'BOMB' ? ' · 물감 폭탄' : ''}
                          </span>
                        )}
                        <button
                          type="button"
                          className={`atlas-btn is-primary is-xl ${confirmed ? 'is-saved' : ''}`}
                          disabled={!!blocker || Boolean(confirmed)}
                          onClick={() => selKey && send({ type: 'deploy:set', tileKey: selKey, action: act, paint: cost, card: useCard })}
                        >
                          {confirmed ? `✓ ${selTile?.label} 출격 등록됨` : blocker ?? (accepted ? '수정 확정' : '출격 확정')}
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
                {receiptCard}
                <div className="st-mini-scores">
                  {(pub.blindRanking ? pub.teams : pub.teams.slice().sort((a, b) => a.rank - b.rank)).map((t) => (
                    <span key={t.id} style={{ ['--team' as string]: t.main }} className={t.id === myTeam?.id ? 'is-me' : ''}>
                      <img onError={svgFallback} src={emblemAsset(t.id)} alt="" />
                      {pub.blindRanking ? '???' : t.score.total}
                    </span>
                  ))}
                </div>
                {reveal && (reveal.capturedKeys.length > 0 || reveal.flippedKeys.length > 0) && (
                  <button className="st-view-changes atlas-btn" type="button" onClick={() => setTab('map')}>
                    <MapIcon size={20} /> 점령 {reveal.capturedKeys.length}칸 · 포위 {reveal.flippedKeys.length}칸 지도 보기
                  </button>
                )}
                <h2 className="st-h">전체 판정</h2>
                <ul>{pub.lastReveal?.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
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
            {priv.teamCards > 0 && (
              <section className="st-cardinfo">
                <b className="st-inline-ic"><GiftIcon size={16} color="#D97706" /> 우리 팀 역전 카드 {priv.teamCards}장</b>
                <p>비밀 출격에서 점령을 고르면 쓸 수 있어요. 팀에서 1명만 쓸 수 있어요.</p>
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
            <button key={t.id} type="button" className={tab === t.id ? 'is-on' : ''} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
              <span aria-hidden>{renderTabIcon(t.id)}</span>
              {t.label}
              {t.id === 'mission' && priv.mission?.done && <i className="st-dot" />}
            </button>
          ))}
        </nav>
      )}

      {toast && (
        <div key={toast.id} className={`st-toast ${toast.ok ? 'is-ok' : 'is-bad'}`} role="status">
          {toast.msg}
        </div>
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
