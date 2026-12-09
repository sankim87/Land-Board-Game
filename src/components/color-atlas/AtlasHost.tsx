// ============================================================================
// 컬러 아틀라스 진행자(교사) 화면 = 교실 전광판.
// 로비(QR 입장) → 라운드 진행(보드 + 점수판 + 리빌 요약) → 결산.
// ============================================================================
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { decodeCsvBytes, parseCsvText } from '../../../platform/csv/parser.js';
import { SAMPLE_CSV_PACKS, getSamplePackQuestions } from '../../../platform/csv/samples.js';
import { buildAppUrl } from '../../../platform/shell/joinUrl.js';
import { teamCountFor, type AtlasPhase, type AtlasPublicView } from '../../../games/color-atlas/engine/atlasGame.js';
import { AtlasBoardView } from './AtlasBoardView.js';
import { atlasAsset, emblemAsset, svgFallback } from './atlasAssets.js';
import { useAtlasHost } from './useAtlasHost.js';
import { AtlasGuide } from './AtlasGuide.js';
import './atlas.css';

const PHASE_STEPS: Array<{ id: AtlasPhase; label: string; hint: string }> = [
  { id: 'CHARGE', label: '퀴즈 충전', hint: '문제를 풀어 물감을 모아요' },
  { id: 'DEPLOY', label: '비밀 출격', hint: '타일·행동·물감을 정해요' },
  { id: 'LIGHTNING', label: '번개 퀴즈', hint: '충돌한 칸만 10초 퀴즈' },
  { id: 'REVEAL', label: '리빌', hint: '동시에 판정해요' },
];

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
  const [packId, setPackId] = useState(SAMPLE_CSV_PACKS[0].id);
  const initial = useMemo(() => getSamplePackQuestions(SAMPLE_CSV_PACKS[0].id), []);
  const host = useAtlasHost(initial, resumeRoom);
  const { pub } = host;
  const joinUrl = host.roomCode ? atlasStudentUrl(host.roomCode) : null;
  const qr = useQr(joinUrl);
  const [csvNote, setCsvNote] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const closeGuide = useCallback(() => setGuideOpen(false), []);
  const guideBtn = (
    <button type="button" className="atlas-btn is-ghost atlas-guide-btn" onClick={() => setGuideOpen(true)}>
      <img src={atlasAsset('ui-trophy')} alt="" />
      게임 설명
    </button>
  );
  const guide = <AtlasGuide open={guideOpen} onClose={closeGuide} />;

  if (host.status === 'error') {
    return (
      <div className="atlas-shell atlas-center">
        <div className="atlas-card atlas-error">
          <h2>방을 열지 못했어요</h2>
          <p>{host.error}</p>
          <button type="button" className="atlas-btn" onClick={onExit}>게임 선택으로</button>
        </div>
      </div>
    );
  }
  if (!pub || !host.roomCode) {
    return <div className="atlas-shell atlas-center"><div className="atlas-spinner" aria-label="방 여는 중" /></div>;
  }

  const teamsForBoard = pub.teams.map((t) => ({ id: t.id, name: t.name, main: t.main, border: t.border }));
  const rankedTeams = pub.teams.slice().sort((a, b) => a.rank - b.rank);
  // 블라인드 구간(4~5라운드)에는 순위 순서도 숨기고 고정 팀 순서로 보여 준다.
  const boardTeams = pub.blindRanking ? pub.teams : rankedTeams;

  const onCsvFile = async (file: File) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { text, encoding } = decodeCsvBytes(bytes);
    const res = parseCsvText(text, encoding);
    if (res.questions.length === 0) {
      setCsvNote(`문제를 읽지 못했어요. (오류 ${res.issues.length}건)`);
      return;
    }
    host.setQuestions(res.questions);
    setPackId('custom');
    setCsvNote(`${file.name} · ${res.questions.length}문항 적용`);
  };

  // ------------------------------------------------------------------ 로비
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
              <span>육각 대륙 팀 영토전 · {host.mode === 'FIREBASE' ? '여러 기기 실시간 연결' : '같은 브라우저 체험 모드'}</span>
            </div>
          </div>
          <div className="atlas-row">
            {guideBtn}
            <button type="button" className="atlas-btn is-ghost" onClick={onExit}>← 게임 선택</button>
          </div>
        </header>
        {guide}

        <main className="atlas-lobby-grid">
          <section className="atlas-card atlas-join">
            <h2>휴대폰으로 입장하세요</h2>
            {qr ? <img className="atlas-qr" src={qr} alt="학생 입장 QR 코드" /> : <div className="atlas-qr" />}
            <div className="atlas-room-code" aria-label="방 코드">
              {host.roomCode.split('').map((c, i) => <span key={i}>{c}</span>)}
            </div>
            <a className="atlas-join-url" href={joinUrl ?? '#'} target="_blank" rel="noreferrer">{joinUrl}</a>
            {host.mode === 'LOCAL' && (
              <p className="atlas-note">체험 모드에서는 이 브라우저의 새 탭에서만 입장할 수 있어요. 여러 기기 연결은 Firebase 설정 후 사용할 수 있어요.</p>
            )}
          </section>

          <section className="atlas-card atlas-roster">
            <div className="atlas-roster-head">
              <h2>참가자 {n}명</h2>
              <span className="atlas-chip">시작하면 {teams}팀으로 자동 배정</span>
            </div>
            <ul className="atlas-roster-list">
              {lobby.map((p) => (
                <li key={p.id} className={p.connected ? '' : 'is-off'}>
                  <span>{p.name}</span>
                  <button type="button" aria-label={`${p.name} 내보내기`} onClick={() => host.kick(p.id)}>×</button>
                </li>
              ))}
              {n === 0 && <li className="atlas-empty">QR을 찍으면 이름이 여기에 나타나요.</li>}
            </ul>
            <div className="atlas-row">
              <button type="button" className="atlas-btn is-ghost" onClick={() => host.addBotPlayers(5)}>시연용 봇 5명 추가</button>
            </div>
          </section>

          <section className="atlas-card atlas-setup">
            <h2>문제 팩</h2>
            <select
              value={packId}
              onChange={(e) => {
                const id = e.target.value;
                setPackId(id);
                if (id !== 'custom') {
                  host.setQuestions(getSamplePackQuestions(id));
                  setCsvNote(null);
                }
              }}
            >
              {SAMPLE_CSV_PACKS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              {packId === 'custom' && <option value="custom">직접 올린 CSV</option>}
            </select>
            <label className="atlas-btn is-ghost atlas-file">
              CSV 파일 올리기
              <input type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && onCsvFile(e.target.files[0])} />
            </label>
            {csvNote && <p className="atlas-note">{csvNote}</p>}
            <ol className="atlas-rules">
              <li><b>퀴즈 충전 75초</b> — 난이도를 골라 풀면 물감 +10 / +15 / +25, 2연속 정답 +10</li>
              <li><b>비밀 출격 50초</b> — 타일 → 행동 → 물감 → 확정. 같은 팀이 같은 칸에 모이면 +10</li>
              <li><b>번개 퀴즈 10초</b> — 충돌한 칸의 학생만 풀고, 맞히면 전투력 +20</li>
              <li><b>리빌</b> — 모든 출격을 동시에 판정하고, 둘러싼 1~4칸은 뒤집혀요</li>
            </ol>
            <button type="button" className="atlas-btn is-ghost" onClick={() => setGuideOpen(true)}>그림으로 규칙 보기 (6장)</button>
            <button type="button" className="atlas-btn is-primary is-xl" disabled={n === 0} onClick={host.next}>
              게임 시작 ▶
            </button>
          </section>
        </main>
      </div>
    );
  }

  // ------------------------------------------------------------------ 결산
  if (pub.phase === 'RESULT' && pub.awards) {
    const winner = pub.teams.find((t) => t.id === pub.awards!.winnerTeamId);
    return (
      <div className="atlas-shell atlas-result">
        <header className="atlas-topbar">
          <div className="atlas-brand">
            <img onError={svgFallback} src={atlasAsset('ui-trophy')} alt="" />
            <div><strong>결산</strong><span>{pub.maxRounds}라운드 종료</span></div>
          </div>
          <div className="atlas-row">
            <button type="button" className="atlas-btn is-ghost" onClick={host.restart}>같은 인원으로 다시</button>
            <button type="button" className="atlas-btn is-ghost" onClick={onExit}>← 게임 선택</button>
          </div>
        </header>
        <main className="atlas-result-grid">
          <section className="atlas-card atlas-winner" style={{ ['--team' as string]: winner?.main ?? '#F59E0B' }}>
            {winner && <img onError={svgFallback} src={emblemAsset(winner.id)} alt="" />}
            <h1>{winner?.name ?? '-'} 우승!</h1>
            <p>{winner?.score.total ?? 0}점 · 영토 {winner?.score.tiles ?? 0}칸</p>
          </section>
          <section className="atlas-card">
            <h2>최종 순위</h2>
            <ol className="atlas-final">
              {rankedTeams.map((t) => (
                <li key={t.id} style={{ ['--team' as string]: t.main }}>
                  <span className="atlas-rank">{t.rank}</span>
                  <img onError={svgFallback} src={emblemAsset(t.id)} alt="" />
                  <b>{t.name}</b>
                  <span className="atlas-final-break">영토 {t.score.tilePoints} · 노선 {t.score.routeBonus} · 포위 {t.score.encircleBonus}</span>
                  <strong>{t.score.total}</strong>
                </li>
              ))}
            </ol>
          </section>
          <section className="atlas-card">
            <h2>학급 어워드</h2>
            <ul className="atlas-awards">
              {pub.awards.mvp && <li><span>퀴즈왕</span><b>{pub.awards.mvp.name}</b> 정답 {pub.awards.mvp.correct}개</li>}
              {pub.awards.topEarner && <li><span>물감 부자</span><b>{pub.awards.topEarner.name}</b> 누적 {pub.awards.topEarner.earned}</li>}
            </ul>
            <h2>다시 볼 문제 TOP 3</h2>
            <ol className="atlas-hard">
              {pub.awards.hardestQuestions.map((q, i) => (
                <li key={i}><p>{q.question}</p><span>정답 {q.answer} · 오답률 {q.wrongRate}% ({q.attempts}회)</span></li>
              ))}
              {pub.awards.hardestQuestions.length === 0 && <li className="atlas-empty">오답이 2회 이상 나온 문제가 없어요.</li>}
            </ol>
          </section>
        </main>
      </div>
    );
  }

  // ------------------------------------------------------------------ 진행
  const stepIdx = PHASE_STEPS.findIndex((s) => s.id === pub.phase);
  const reveal = pub.phase === 'REVEAL' ? pub.lastReveal : null;
  const totalPlayers = pub.teams.reduce((a, t) => a + t.members.length, 0);
  const ready = pub.teams.reduce((a, t) => a + t.readyCount, 0);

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
          {guideBtn}
          <Timer pub={pub} big />
          <button type="button" className="atlas-btn is-ghost" onClick={host.pause}>{pub.paused ? '계속' : '멈춤'}</button>
          <button type="button" className="atlas-btn is-ghost" onClick={() => host.addTime(15)}>+15초</button>
          <button type="button" className="atlas-btn is-primary" onClick={host.next}>
            {pub.phase === 'REVEAL' ? (pub.round >= pub.maxRounds ? '결산 ▶' : '다음 라운드 ▶') : '다음 단계 ▶'}
          </button>
        </div>
      </header>
      {guide}

      <main className="atlas-play-grid">
        <section className="atlas-board-panel">
          <div className="atlas-phase-banner">
            <b>{PHASE_STEPS[stepIdx]?.label}</b>
            <span>{PHASE_STEPS[stepIdx]?.hint}</span>
            {(pub.phase === 'DEPLOY' || pub.phase === 'LIGHTNING') && <em>{ready} / {totalPlayers}명 제출</em>}
          </div>
          <AtlasBoardView
            tiles={pub.tiles}
            teams={teamsForBoard}
            capturedKeys={reveal?.capturedKeys}
            flippedKeys={reveal?.flippedKeys}
            anchorKeys={pub.lastReveal?.anchorKeys}
          />
        </section>

        <aside className="atlas-side">
          <ul className="atlas-scoreboard" aria-label="팀 점수">
            {boardTeams.map((t) => (
              <li key={t.id} style={{ ['--team' as string]: t.main, ['--team-head' as string]: t.header, ['--team-ink' as string]: t.headerText }}>
                <div className="atlas-team-head">
                  <img onError={svgFallback} src={emblemAsset(t.id)} alt="" />
                  <b>{t.name}</b>
                  <strong>{pub.blindRanking ? '???' : t.score.total}</strong>
                </div>
                <div className="atlas-team-body">
                  <span>영토 {t.score.tiles}칸</span>
                  <span>노선 +{t.score.routeBonus}</span>
                  <span>포위 +{t.score.encircleBonus}</span>
                </div>
                <div className="atlas-team-members" aria-label="제출 현황">
                  {t.members.map((m, i) => (
                    <i key={m.id} title={m.name} className={`${i < t.readyCount ? 'is-ready' : ''} ${m.connected ? '' : 'is-off'}`} />
                  ))}
                </div>
              </li>
            ))}
          </ul>
          {pub.blindRanking && <p className="atlas-note">4라운드부터 총점을 가려요. 결산에서 공개합니다.</p>}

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
        </aside>
      </main>
    </div>
  );
};
