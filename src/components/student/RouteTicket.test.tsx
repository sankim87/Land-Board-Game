import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { JunctionEngine } from '../../../games/junction/engine/junctionEngine.js';
import { createJunctionMap, edgeIdOf, stationIdOf } from '../../../games/junction/shared/maps.js';
import type { TrainEdgeTraversalPublic } from '../../../games/junction/shared/types.js';
import { routeOptionTag } from '../board/routeOption.js';
import { RoutePlan, TravelledRoute } from './RouteTicket.js';

const map = createJunctionMap('6x6');
const [a, b, c, d, e] = Array.from({ length: 5 }, (_, col) => stationIdOf(0, col));
function step(from: string, to: string, blocked = false): TrainEdgeTraversalPublic {
  return {
    edgeId: edgeIdOf(from, to),
    fromStationId: from,
    toStationId: to,
    ownerTrainId: null,
    outcome: blocked ? 'blocked' : 'public_ok',
  };
}

function replay(steps: TrainEdgeTraversalPublic[], end: string, delivered = false) {
  return renderToStaticMarkup(
    <TravelledRoute
      map={map}
      movement={{ trainId: 't_1', startStationId: a, endStationId: end, steps, delivered }}
      replay
    />,
  );
}

describe('분기점 학생 노선표', () => {
  it('첫 구간부터 막히면 출발역에 대기하고, 막힌 쪽으로 달리지 않는다', () => {
    const result = replay([step(a, b, true)], a);
    expect(result).toContain('대기');
    expect(result).not.toContain('B1');
    expect(result).not.toContain('jx-rail-engine');
  });

  it('막힌 뒤 상자가 열려 역풍으로 돌아오면 실제로 방문한 순서만 그린다', () => {
    const result = replay([step(a, b), step(b, c, true), step(b, a)], a);
    expect(result).toMatch(/A1.*B1.*A1.*현재/);
    expect(result).not.toContain('C1');
  });

  it('순풍으로 이동한 네 번째 구간과 실제 배송 역을 생략하지 않는다', () => {
    const result = replay([step(a, b), step(b, c), step(c, d), step(d, e)], e, true);
    expect(result).toMatch(/A1.*B1.*C1.*D1.*E1.*배송 완료/);
  });

  it('예약과 개통, 이번 라운드에만 적용되는 광장 무료 통행을 구분한다', () => {
    const plaza = { ...map.plazas[0], participantTrainIds: ['mine'], freeActiveRound: 2 };
    const board = { map: { ...map, plazas: [plaza] }, trains: [], round: 2 };
    const edge = { ...map.edges[plaza.edgeIds[0]], kind: 'private' as const, ownerTrainId: 'other' };
    expect(routeOptionTag(board, edge, 'mine').text).toBe('광장 무료');
    expect(routeOptionTag({ ...board, round: 3 }, edge, 'mine').text).not.toBe('광장 무료');
    const candidate = { ...edge, kind: 'candidate' as const, ownerTrainId: null };
    expect(routeOptionTag(board, candidate, 'mine').text).toBe('미개통');
    expect(routeOptionTag(board, candidate, 'mine', candidate.id).text).toBe('건설 예약');
  });

  it('역장도 기관사가 확정한 경로를 읽지만 역 선택 단추는 받지 않는다. 왕복 경고는 한 번만 쓴다', () => {
    const engine = new JunctionEngine('123456', 'test');
    engine.setPairingMode('pair');
    const [driver, partner] = ['A', 'B', 'C', 'D'].map((name) => engine.joinParticipant(name).participant!);
    engine.updateSettings({ mapVariation: 'classic', mysteryBoxes: 'off', secretMissions: false });
    engine.startGame();
    engine.advancePhase();
    engine.advancePhase();
    const edge = Object.values(engine.map.edges).find((edge) => edge.kind === 'candidate')!;
    const train = engine.trains.get(engine.playerToTrainId.get(driver.id)!)!;
    train.stationId = edge.from;
    const ids = [edge.from, edge.to, edge.from];
    const render = (playerId: string) => {
      const view = engine.projectStudentPrivate(playerId)!;
      return renderToStaticMarkup(
        <RoutePlan
          board={view.publicBoard}
          train={view.myTrain!}
          stationIds={ids}
          canBuild={view.me.canEditRouteAndBuild}
          options={[edge]}
          onChoose={() => {}}
        />,
      );
    };
    expect(engine.setRouteDraft(driver.id, [edge.id, edge.id], false).ok).toBe(true);
    expect(render(driver.id)).toContain('역 목록');
    expect(render(partner.id)).not.toContain('역 목록');
    expect(engine.setRouteDraft(driver.id, [edge.id, edge.id], true).ok).toBe(true);
    const result = render(partner.id);
    expect(result).toContain('경로 확정');
    expect(result.match(/<li>/g)).toHaveLength(1);
    expect(result.match(/is-risk/g)).toHaveLength(2);
  });
});
