// ============================================================================
// 게임 중 QR 입장 독 (두 게임 공통, 교사가 보여 주는 화면용).
// 1. 왼쪽 아래 "QR 입장" 버튼: 누르면 QR·방 코드·끊긴 학생 목록이 열린다. "크게 보기"는 화면 가득 QR.
// 2. 접속 감시: 한 학생이 5초 넘게 끊겨 있거나 3분 안에 3번 이상 끊기면 경고 카드를 띄운다.
// 3. 끊겼던 학생이 돌아오면 "다시 접속" 칩이 잠깐 지나간다.
// 봇은 넘기지 않는다(호출하는 쪽에서 사람만 넘긴다).
// ============================================================================
import React, { useEffect, useMemo, useRef, useState } from 'react';
import './game-shell.css';

export interface LivePerson {
  id: string;
  name: string;
  connected: boolean;
  /** 열차 번호·팀 이름 등 (선택) */
  group?: string;
}

/** 오래 끊김 기준(ms) */
export const OFFLINE_WARN_MS = 5_000;
/** 반복 끊김 기준: 이 시간 안에 */
export const FLAP_WINDOW_MS = 180_000;
/** 반복 끊김 기준: 이 횟수 이상 */
export const FLAP_COUNT = 3;

interface Track {
  offSince: number | null;
  drops: number[];
}

export interface DropAlert {
  id: string;
  name: string;
  group?: string;
  reason: 'long' | 'flap';
  /** long: 끊긴 초 / flap: 끊긴 횟수 */
  value: number;
}

/** 학생별 접속 기록을 들고, 경고할 학생과 방금 돌아온 학생을 돌려준다. */
export function useDropWatch(people: LivePerson[], enabled = true) {
  const tracks = useRef(new Map<string, Track>());
  const [now, setNow] = useState(() => Date.now());
  const [returned, setReturned] = useState<Array<{ key: string; name: string }>>([]);
  const warnedRef = useRef(new Set<string>());

  // 접속 상태가 바뀔 때마다 기록한다.
  useEffect(() => {
    if (!enabled) return;
    const t = Date.now();
    const seen = new Set<string>();
    for (const p of people) {
      seen.add(p.id);
      let tr = tracks.current.get(p.id);
      if (!tr) {
        tr = { offSince: p.connected ? null : t, drops: [] };
        tracks.current.set(p.id, tr);
        continue;
      }
      if (!p.connected && tr.offSince === null) {
        tr.offSince = t;
        tr.drops = [...tr.drops.filter((d) => t - d < FLAP_WINDOW_MS), t];
      } else if (p.connected && tr.offSince !== null) {
        tr.offSince = null;
        if (warnedRef.current.has(p.id)) {
          warnedRef.current.delete(p.id);
          setReturned((r) => [...r.slice(-2), { key: `${p.id}-${t}`, name: p.name }]);
        }
      }
    }
    for (const id of Array.from(tracks.current.keys())) if (!seen.has(id)) tracks.current.delete(id);
  }, [people, enabled]);

  // 끊긴 시간이 흘러가는 걸 보려고 1초마다 다시 계산한다.
  useEffect(() => {
    if (!enabled) return undefined;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [enabled]);

  // 돌아온 학생 칩은 4초 뒤 사라진다.
  useEffect(() => {
    if (returned.length === 0) return undefined;
    const id = window.setTimeout(() => setReturned((r) => r.slice(1)), 4000);
    return () => window.clearTimeout(id);
  }, [returned]);

  const alerts = useMemo<DropAlert[]>(() => {
    if (!enabled) return [];
    const out: DropAlert[] = [];
    for (const p of people) {
      const tr = tracks.current.get(p.id);
      if (!tr) continue;
      const recent = tr.drops.filter((d) => now - d < FLAP_WINDOW_MS).length;
      if (tr.offSince !== null && now - tr.offSince >= OFFLINE_WARN_MS) {
        out.push({ id: p.id, name: p.name, group: p.group, reason: 'long', value: Math.round((now - tr.offSince) / 1000) });
      } else if (recent >= FLAP_COUNT) {
        out.push({ id: p.id, name: p.name, group: p.group, reason: 'flap', value: recent });
      }
    }
    for (const a of out) warnedRef.current.add(a.id);
    return out;
  }, [people, now, enabled]);

  return { alerts, returned };
}

export interface LiveJoinDockProps {
  roomCode: string;
  /** QR 이미지(data URL). 없으면 빈 칸 */
  qrSrc: string | null;
  /** 학생이 직접 칠 주소 (선택) */
  joinHint?: string;
  people: LivePerson[];
  /** 다른 기기로 들어올 때 안내 (예: PIN) */
  rejoinNote?: string;
  /** 경고 카드 숨김 (예: 결산 화면) */
  quiet?: boolean;
}

export const LiveJoinDock: React.FC<LiveJoinDockProps> = ({ roomCode, qrSrc, joinHint, people, rejoinNote, quiet }) => {
  const [open, setOpen] = useState(false);
  const full = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [big, setBig] = useState(false);
  useEffect(() => {
    if (!big) return undefined;
    const el = full.current;
    const trigger = document.activeElement as HTMLElement | null;
    if (el && !el.open) el.showModal();
    return () => {
      if (el?.open) el.close();
      if (trigger?.isConnected) trigger.focus();
      else triggerRef.current?.focus();
    };
  }, [big]);
  const [dismissed, setDismissed] = useState<Record<string, string>>({});
  const { alerts, returned } = useDropWatch(people, !quiet);
  const offline = people.filter((p) => !p.connected);
  const alertSig = (a: DropAlert) => `${a.reason}-${a.reason === 'flap' ? a.value : 'x'}`;
  const visibleAlerts = alerts.filter((a) => dismissed[a.id] !== alertSig(a)).slice(0, 2);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open && !big) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (big) setBig(false);
        else {
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, big]);

  return (
    <>
      <div className="lbg-livejoin" aria-label="게임 중 입장">
        {visibleAlerts.length > 0 && (
          <div className="lbg-drop-alerts" role="alert">
            {visibleAlerts.map((a) => (
              <div key={a.id} className={`lbg-drop-alert is-${a.reason}`}>
                <span className="lbg-drop-ic" aria-hidden>!</span>
                <div>
                  <b>
                    {a.group ? `${a.group} · ` : ''}
                    {a.name}
                  </b>
                  <p>
                    {a.reason === 'long'
                      ? `연결이 ${a.value}초째 끊겨 있어요.`
                      : `3분 안에 연결이 ${a.value}번 끊겼어요.`}
                  </p>
                  <p>QR을 다시 찍고 자기 이름을 누르면 돌아와요.</p>
                </div>
                <div className="lbg-drop-actions">
                  <button type="button" onClick={() => setBig(true)}>QR 크게</button>
                  <button
                    type="button"
                    aria-label={`${a.name} 경고 닫기`}
                    onClick={() => setDismissed((d) => ({ ...d, [a.id]: alertSig(a) }))}
                  >
                    닫기
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {returned.map((r) => (
          <div key={r.key} className="lbg-return-chip" role="status">
            <span aria-hidden>✦</span> {r.name} 다시 접속!
          </div>
        ))}

        {open && (
          <div ref={panelRef} className="lbg-livejoin-panel" role="dialog" aria-label="QR로 다시 들어오기">
            <div className="lbg-livejoin-qr">
              {qrSrc ? <img src={qrSrc} alt="학생 입장 QR 코드" /> : <div className="lbg-qr-blank" />}
            </div>
            <div className="lbg-livejoin-info">
              <small>방 코드</small>
              <strong className="lbg-livejoin-code">{roomCode}</strong>
              {joinHint && <span className="lbg-livejoin-hint">{joinHint}</span>}
              <p>나갔던 학생은 QR을 다시 찍고 자기 이름을 누르면 돌아와요.</p>
              {rejoinNote && <p>{rejoinNote}</p>}
              <div className="lbg-livejoin-off">
                <b>지금 끊긴 학생 {offline.length}명</b>
                {offline.length > 0 ? (
                  <ul>
                    {offline.slice(0, 12).map((p) => (
                      <li key={p.id}>
                        {p.group ? `${p.group} ` : ''}
                        {p.name}
                      </li>
                    ))}
                    {offline.length > 12 && <li>외 {offline.length - 12}명</li>}
                  </ul>
                ) : (
                  <span className="lbg-livejoin-ok">모두 연결돼 있어요</span>
                )}
              </div>
              <div className="lbg-livejoin-row">
                <button type="button" className="lbg-livejoin-btn is-primary" onClick={() => setBig(true)}>
                  QR 크게 보기
                </button>
                <button
                  type="button"
                  className="lbg-livejoin-btn"
                  onClick={() => {
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                >
                  닫기
                </button>
              </div>
            </div>
          </div>
        )}

        <button
          ref={triggerRef}
          type="button"
          className={`lbg-livejoin-trigger ${open ? 'is-on' : ''} ${offline.length > 0 ? 'has-off' : ''}`}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <QrGlyph />
          <span>QR 입장</span>
          {offline.length > 0 && (
            <em className="lbg-livejoin-badge" aria-label={`끊긴 학생 ${offline.length}명`}>
              {offline.length}
            </em>
          )}
        </button>
      </div>

      {big && (
        <dialog
          ref={full}
          onCancel={(e) => {
            e.preventDefault();
            setBig(false);
          }}
          className="lbg-qr-full"
          aria-modal="true"
          aria-label="입장 QR 크게 보기"
          onClick={() => setBig(false)}
        >
          <div className="lbg-qr-full-card" onClick={(e) => e.stopPropagation()}>
            <div className="lbg-qr-full-img">{qrSrc ? <img src={qrSrc} alt="학생 입장 QR 코드" /> : null}</div>
            <div className="lbg-qr-full-side">
              <small>휴대폰 카메라로 찍어요</small>
              <strong>{roomCode}</strong>
              {joinHint && <span>{joinHint}</span>}
              <p>나갔던 학생도 같은 휴대폰으로 찍으면 이어서 해요.</p>
              {offline.length > 0 && (
                <p className="lbg-qr-full-off">
                  기다리는 학생: {offline.slice(0, 8).map((p) => p.name).join(', ')}
                  {offline.length > 8 ? ` 외 ${offline.length - 8}명` : ''}
                </p>
              )}
              <button type="button" className="lbg-livejoin-btn is-primary" onClick={() => setBig(false)}>
                게임으로 돌아가기
              </button>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
};

const QrGlyph: React.FC = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
    <rect x="3" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="3" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" />
    <path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3" />
  </svg>
);
