// ============================================================================
// 팀 가방 (학생 폰): 상자에서 도구 고르기 · 비밀 출격에서 쓰기 · 놓은 장치 소식
// ============================================================================
import React, { useEffect, useState } from 'react';
import type { AtlasAction, AtlasPrivateView, CardKind, DeviceKind, RoundReceipt, ToolKind } from '../../../games/color-atlas/engine/atlasGame.js';
import { BAG_SIZE, TOOLS, isDevice } from '../../../games/color-atlas/engine/toolbag.js';
import { BoltIcon, BombIcon, GiftIcon } from '../icons/GameIcons.js';
import { atlasAsset, svgFallback } from './atlasAssets.js';
import './toolbag.css';

export const ToolIcon: React.FC<{ kind: ToolKind; size?: number }> = ({ kind, size = 34 }) => {
  if (kind === 'EXPRESS') return <BoltIcon size={size} color="#D97706" />;
  if (kind === 'BOMB') return <BombIcon size={size} color="#BE185D" />;
  return <img src={atlasAsset(kind === 'SHIELD' ? 'action-shield' : 'action-ink-trap')} onError={svgFallback} alt="" width={size} height={size} />;
};

/** 상자에서 나온 도구 2개 중 1개를 고른다. 가방이 가득 찼으면 바꿀 도구까지 고른다. */
export const ToolOfferCard: React.FC<{ priv: AtlasPrivateView; send: (a: AtlasAction) => void }> = ({ priv, send }) => {
  const { offer, bag } = priv;
  const [want, setWant] = useState<ToolKind | null>(null);
  useEffect(() => setWant(null), [offer?.id]);
  if (!offer) {
    return priv.offerWaiting ? <p className="st-offer-wait" role="status"><GiftIcon size={18} color="#B45309" /> {priv.offerWaiting} 님이 상자에서 도구를 고르고 있어요</p> : null;
  }
  const full = bag.length >= BAG_SIZE;
  const pick = (tool: ToolKind | null, drop?: number) => send({ type: 'tool:pick', offerId: offer.id, tool, ...(drop === undefined ? {} : { drop, dropKind: bag[drop].kind, dropReturned: Boolean(bag[drop].returned) }) });
  return (
    <section className="st-offer" aria-label="상자에서 도구 고르기">
      <header>
        <GiftIcon size={24} color="#B45309" />
        <div>
          <b>{want ? `${TOOLS[want].name} 대신 버릴 도구는?` : offer.from === 'CRATE' ? '언더독 상자! 1개를 고르세요' : '보물 상자! 1개를 고르세요'}</b>
          <small>{want ? '가방에는 2개까지 들어가요' : offer.from === 'CRATE' ? '팀에서 먼저 고른 사람의 선택으로 정해져요' : '팀 가방에 들어가요'}</small>
        </div>
      </header>
      <div className="st-offer-pick">
        {want
          ? bag.map((t, i) => (
              <button key={i} type="button" onClick={() => pick(want, i)}>
                <ToolIcon kind={t.kind} /><b>{TOOLS[t.kind].name}</b><small>{t.returned ? '마지막 1번 남음 · 이것을 버려요' : '이것을 버려요'}</small>
              </button>
            ))
          : offer.tools.map((k) => (
              <button key={k} type="button" onClick={() => (full ? setWant(k) : pick(k))}>
                <em>{TOOLS[k].verb}</em><ToolIcon kind={k} /><b>{TOOLS[k].name}</b><small>{TOOLS[k].text}</small>
              </button>
            ))}
      </div>
      {want ? <button type="button" className="st-offer-skip" onClick={() => setWant(null)}>다시 고르기</button>
        : full && <button type="button" className="st-offer-skip" onClick={() => pick(null)}>가방을 그대로 둘래요</button>}
    </section>
  );
};

/** 비밀 출격의 가방 줄. 도구는 라운드에 팀에서 1개만 쓴다. */
export const BagRow: React.FC<{
  priv: AtlasPrivateView;
  card: CardKind | null;
  placing: DeviceKind | null;
  labelOf: (tileKey: string) => string;
  onCard: (c: CardKind | null) => void;
  onPlacing: (k: DeviceKind | null) => void;
  send: (a: AtlasAction) => void;
}> = ({ priv, card, placing, labelOf, onCard, onPlacing, send }) => {
  const { bag, bagPlace } = priv;
  if (!bag.length) return null;
  const locked = priv.toolReservedBy;
  // 등록한 출격에 이미 쓴 급행 점프·물감 폭탄. 출격을 고치기 전에는 다른 장치를 놓을 수 없다.
  const sent = priv.deployment?.card ?? null;
  const active = placing ?? bagPlace?.kind ?? card;
  // 같은 도구는 버튼 하나에 개수로 모은다. 쓸 때는 한 번 돌아온 것부터 쓴다.
  const slots = [...new Set(bag.map((t) => t.kind))].map((kind) => {
    const same = bag.filter((t) => t.kind === kind);
    return { tool: same.find((t) => t.returned) ?? same[0], count: same.length };
  });
  const status = locked ? `${locked} 님이 이번 라운드 도구를 쓰기로 했어요`
    : placing ? TOOLS[placing].text
    : bagPlace ? `${labelOf(bagPlace.tileKey)}에 ${TOOLS[bagPlace.kind].name} · 출격도 할 수 있어요`
    : sent && card !== sent ? `등록한 출격에 아직 ${TOOLS[sent].name} 사용 중 · 수정 확정을 눌러야 빠져요`
    : sent ? `등록한 출격에 ${TOOLS[sent].name} 사용 중`
    : card ? TOOLS[card].text
    : '라운드에 팀에서 1개만 써요';
  return (
    <section className={`st-bag ${placing ? 'is-placing' : ''}`} aria-label="팀 가방">
      <p role="status"><b>팀 가방</b> {status}</p>
      <div>
        {slots.map(({ tool: t, count }) => {
          const on = active === t.kind;
          const blocked = Boolean(locked) || (isDevice(t.kind) ? Boolean(sent) || !priv.legal[t.kind].length : Boolean(bagPlace));
          return (
            <button
              key={t.kind}
              type="button"
              aria-pressed={on}
              className={on ? 'is-on' : ''}
              disabled={blocked}
              onClick={() => {
                if (isDevice(t.kind)) {
                  if (!placing && bagPlace?.kind === t.kind) send({ type: 'tool:clear' });
                  onCard(null);
                  onPlacing(on ? null : t.kind);
                } else {
                  onPlacing(null);
                  onCard(on ? null : t.kind);
                }
              }}
            >
              <ToolIcon kind={t.kind} size={26} />
              <span><b>{TOOLS[t.kind].name}{count > 1 && ` ×${count}`}</b><small>{on ? '눌러서 취소' : !isDevice(t.kind) ? TOOLS[t.kind].verb : t.returned && count === 1 ? '물감 0 · 마지막' : `${TOOLS[t.kind].verb} · 물감 0`}</small></span>
            </button>
          );
        })}
      </div>
    </section>
  );
};

/** 내가 놓은 코팅·함정의 소식 */
export const ToolNews: React.FC<{ receipt: RoundReceipt }> = ({ receipt }) =>
  receipt.tools?.length ? (
    <ul className="st-tool-news" aria-label="내 도구 소식">
      {receipt.tools.map((n, i) => (
        <li key={i} className={`is-${n.result.toLowerCase()}`}><ToolIcon kind={n.kind} size={26} /> {n.text}</li>
      ))}
    </ul>
  ) : null;
