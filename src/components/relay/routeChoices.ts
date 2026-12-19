import { bestPath } from '@junction/shared/relayMap';
import type { PublicBoardView } from '@junction/shared/types';

// The map and the fare comparison must describe exactly the same two routes.
export function routeChoices(board: PublicBoardView, id?: string | null) {
  const r = board.relay!;
  const team = r.teams.find((t) => t.id === id);
  const station = board.trains.find((t) => t.id === id)?.stationId;
  const blocked =
    !team || team.passed
      ? []
      : r.red.filter((edge) => r.owners[edge] && !r.owners[edge].includes(team.id));
  const direct = blocked.length && team && station ? bestPath(board.map, station, team.goals) : [];
  const rivalEdge = direct.find((edge) => blocked.includes(edge));
  const detour = rivalEdge && team && station ? bestPath(board.map, station, team.goals, blocked) : [];
  return { blocked, direct, rivalEdge, detour };
}
