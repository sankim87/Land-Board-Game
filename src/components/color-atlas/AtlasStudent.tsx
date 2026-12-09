// ============================================================================
// 컬러 아틀라스 학생 휴대폰 화면 (390×844 기준).
// 이슈 #8 U-1: 교사 전환 버튼 없이 내 팀 정보와 내 할 일만 보인다.
// 이슈 #8 U-2: 출격은 "타일 → 행동 → 물감 → 확정" 4단계를 하단 시트 한 곳에 둔다.
// ============================================================================
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WRONG_COOLDOWN_MS } from '../../../games/color-atlas/engine/atlasGame.js';
import type {
  AskedQuestion,
  AtlasAction,
  AtlasPrivateView,
  AtlasPublicView,
  DeployAction,
} from '../../../games/color-atlas/engine/atlasGame.js';
import { joinAtlasRoom, type AtlasStudentClient } from '../../../platform/transport/atlas/atlasTransport.js';
import { AtlasBoard, type BoardMarker } from './AtlasBoard.js';
import { atlasAsset, emblemAsset, svgFallback } from './atlasAssets.js';
import { AtlasGuide } from './AtlasGuide.js';
import { Timer } from './AtlasHost.js';
import './atlas.css';

const NAME_KEY = 'lbg_atlas_student_name';
const ACTIONS: Array<{ id: DeployAction; label: string; cost: string; asset: 'action-capture' | 'action-shield' | 'action-ink-trap'; help: string }> = [
  { id: 'CAPTURE', label: '점령', cost: '물감 걸기', asset: 'action-capture', help: '인접한 빈 땅·상대 땅에 물감을 걸어 차지해요.' },
  { id: 'SHIELD', label: '방어 코팅', cost: '15', asset: 'action-shield', help: '우리 땅 1칸의 공격을 한 번 막아요.' },
  { id: 'INK_TRAP', label: '먹물 함정', cost: '15', asset: 'action-ink-trap', help: '우리 땅이나 붙은 빈 땅에 숨겨 둬요. 걸린 팀은 실패해요.' },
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
  const [toast, setToast] = useState<{ ok: boolean; msg: string; id: number } | null>(null);
  const [online, setOnline] = useState(true);
  const [guideOpen, setGuideOpen] = useState(false);
  const closeGuide = useCallback(() => setGuideOpen(false), []);
  const clientRef = useRef<AtlasStudentClient | null>(null);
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
  const [paint, setPaint] = useState(10);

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
    }).catch((e: Error) => ({ ok: false as const, error: e.message }));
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
    void clientRef.current?.send(a).catch((e: Error) => setToast({ ok: false, msg: e.message, id: Date.now() }));
  };

  const myTeam = pub?.teams.find((t) => t.id === priv?.me.teamId) ?? null;

  // 단계가 바뀌면 초안 초기화
  useEffect(() => {
    if (pub?.phase !== 'DEPLOY') {
      setSelKey(null);
      setAct('CAPTURE');
    } else {
      // 출격 단계가 시작되면 기본값을 보유 물감 전부로 맞춘다.
      setPaint(Math.max(1, privRef.current?.me.paint ?? 1));
    }
  }, [pub?.phase, pub?.round]);
  useEffect(() => {
    if (priv?.deployment && pub?.phase === 'DEPLOY') {
      setSelKey(priv.deployment.tileKey);
      setAct(priv.deployment.action);
      if (priv.deployment.action === 'CAPTURE') setPaint(priv.deployment.paint);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priv?.deployment?.updatedAt]);

  const legalFor = useMemo(() => (priv ? priv.legal[act] : []), [priv, act]);
  const markers: BoardMarker[] = useMemo(() => {
    if (!priv || !myTeam) return [];
    const m: BoardMarker[] = priv.teammates
      .filter((t) => t.deployment)
      .map((t) => ({ tileKey: t.deployment!.tileKey, teamId: myTeam.id, kind: t.deployment!.action, label: t.name }));
    if (priv.deployment) m.push({ tileKey: priv.deployment.tileKey, teamId: myTeam.id, kind: priv.deployment.action, label: '나' });
    return m;
  }, [priv, myTeam]);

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
  const teamPaintOnSel = priv.teammates.filter((t) => t.deployment?.tileKey === selKey && t.deployment.action === 'CAPTURE').reduce((a, t) => a + (t.deployment?.paint ?? 0), 0);
  // 슬라이더 값은 보유 물감을 넘을 수 없다. 표시·검사·전송 모두 같은 값을 쓴다.
  const effectivePaint = Math.max(0, Math.min(paint, priv.me.paint));
  const cost = act === 'CAPTURE' ? effectivePaint : 15;
  const canConfirm = Boolean(selKey && legalFor.includes(selKey) && cost <= priv.me.paint && (act !== 'CAPTURE' || effectivePaint >= 1));
  const confirmed = priv.deployment && priv.deployment.tileKey === selKey && priv.deployment.action === act && (act !== 'CAPTURE' || priv.deployment.paint === effectivePaint);
  const coolingDown = Date.now() < localCooldownUntil;

  return (
    <div className="st-shell" style={teamStyle}>
      <header className="st-head">
        <div className="st-team">
          {myTeam ? <img onError={svgFallback} src={emblemAsset(myTeam.id)} alt="" /> : null}
          <div>
            <b>{myTeam?.name ?? '팀 배정 대기'}</b>
            <span>{priv.me.name}{online ? '' : ' · 연결 끊김'}</span>
          </div>
        </div>
        <div className="st-head-right">
          <button type="button" className="st-help" onClick={() => setGuideOpen(true)} aria-label="게임 설명 보기">?</button>
          <div className="st-paint" aria-label={`보유 물감 ${priv.me.paint}`}>
            <img onError={svgFallback} src={atlasAsset('ui-paint')} alt="" />
            <strong>{priv.me.paint}</strong>
          </div>
        </div>
      </header>
      <AtlasGuide open={guideOpen} onClose={closeGuide} />

      {pub.phase !== 'LOBBY' && pub.phase !== 'RESULT' && (
        <div className="st-status">
          <span>{pub.round}/{pub.maxRounds}R · {({ CHARGE: '퀴즈 충전', DEPLOY: '비밀 출격', LIGHTNING: '번개 퀴즈', REVEAL: '리빌' } as Record<string, string>)[pub.phase]}</span>
          <Timer pub={pub} />
        </div>
      )}

      <main className="st-main">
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
            {priv.question ? (
              <QuestionCard q={priv.question} tag={`${DIFFS.find((d) => d.id === priv.question!.difficulty)?.label ?? ''} 문제`} onAnswer={(a) => send({ type: 'quiz:answer', questionId: priv.question!.id, answer: a })} />
            ) : (
              <>
                {priv.lastResult && (
                  <div className={`st-result ${priv.lastResult.correct ? 'is-ok' : 'is-bad'}`} role="status">
                    <b>{priv.lastResult.correct ? `정답! +${priv.lastResult.gained}` : '아쉬워요'}</b>
                    <span>정답: {priv.lastResult.answer}</span>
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
                <p className="st-dim">연속 {priv.me.streak}개 정답 · 2연속마다 +10 · 오답은 3초 대기</p>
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
                <div className="st-board">
                  <AtlasBoard
                    tiles={pub.tiles}
                    teams={pub.teams.map((t) => ({ id: t.id, name: t.name, main: t.main, border: t.border }))}
                    highlightKeys={legalFor}
                    selectedKey={selKey}
                    trapKeys={priv.teamTrapKeys}
                    markers={markers}
                    onTileClick={(k) => setSelKey(k)}
                    compact
                  />
                </div>
                <section className="st-sheet" aria-label="출격 단계">
                  <ol className="st-steps">
                    <li className={selKey ? 'is-done' : 'is-now'}>
                      <span>1</span>
                      <div>{selTile ? <b>{selTile.label} 선택</b> : <em>보드에서 점선 칸을 누르세요</em>}</div>
                    </li>
                    <li className={selKey ? 'is-now' : ''}>
                      <span>2</span>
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
                      <li className={selKey ? 'is-now' : ''}>
                        <span>3</span>
                        <div className="st-slider">
                          <input type="range" min={priv.me.paint > 0 ? 1 : 0} max={Math.max(1, priv.me.paint)} value={effectivePaint} disabled={priv.me.paint <= 1} onChange={(e) => setPaint(Number(e.target.value))} aria-label="걸 물감" />
                          <b>{effectivePaint}</b>
                        </div>
                        {selKey && (
                          <small className="st-dim">
                            이 칸 팀 합계 {teamPaintOnSel + effectivePaint} / 최소 {minInvest}
                            {priv.teammates.some((t) => t.deployment?.tileKey === selKey) ? ' · 팀원 합류 +10' : ''}
                          </small>
                        )}
                      </li>
                    )}
                  </ol>
                  <p className="st-help">{ACTIONS.find((a) => a.id === act)?.help}</p>
                  <div className="st-confirm">
                    <button
                      type="button"
                      className="atlas-btn is-primary is-xl"
                      disabled={!canConfirm || Boolean(confirmed)}
                      onClick={() => selKey && send({ type: 'deploy:set', tileKey: selKey, action: act, paint: act === 'CAPTURE' ? effectivePaint : 15 })}
                    >
                      {confirmed ? '출격 확정됨 ✓' : priv.deployment ? '출격 수정' : '출격 확정'}
                    </button>
                    {priv.deployment && (
                      <button type="button" className="atlas-btn is-ghost" onClick={() => send({ type: 'deploy:clear' })}>취소</button>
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
              <QuestionCard q={priv.lightningQuestion} tag="⚡ 번개 퀴즈 · 맞히면 전투력 +20" onAnswer={(a) => send({ type: 'lightning:answer', answer: a })} />
            ) : (
              <div className="st-wait">
                <h2>{priv.lightningAnswered ? '답을 냈어요!' : '충돌한 칸의 친구들이 풀고 있어요'}</h2>
                <p className="st-dim">곧 동시에 판정합니다.</p>
              </div>
            )}
          </div>
        )}

        {pub.phase === 'REVEAL' && (
          <div className="st-reveal">
            <h2 className="st-h">{pub.round}라운드 판정</h2>
            <ul>{pub.lastReveal?.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
            <div className="st-mini-scores">
              {(pub.blindRanking ? pub.teams : pub.teams.slice().sort((a, b) => a.rank - b.rank)).map((t) => (
                <span key={t.id} style={{ ['--team' as string]: t.main }} className={t.id === myTeam?.id ? 'is-me' : ''}>
                  <img onError={svgFallback} src={emblemAsset(t.id)} alt="" />
                  {pub.blindRanking ? '???' : t.score.total}
                </span>
              ))}
            </div>
          </div>
        )}

        {pub.phase === 'RESULT' && pub.awards && (
          <div className="st-wait">
            <img onError={svgFallback} src={atlasAsset('ui-trophy')} alt="" />
            <h2>{pub.teams.find((t) => t.id === pub.awards!.winnerTeamId)?.name} 우승!</h2>
            <p>우리 팀 {myTeam?.rank}위 · {myTeam?.score.total}점</p>
            <p className="st-dim">나의 정답 {priv.me.correct}개 · 오답 {priv.me.wrong}개</p>
          </div>
        )}
      </main>

      {toast && (
        <div key={toast.id} className={`st-toast ${toast.ok ? 'is-ok' : 'is-bad'}`} role="status">
          {toast.msg}
        </div>
      )}
    </div>
  );
};
