// Marker ownership is per undirected rail, including every train on the first game tick.
export type Crossings = Record<string, { second: number; owners: string[] }>;
export function crossSignal(crossings: Crossings, edge: string, team: string, second: number) {
  const first = (crossings[edge] ??= { second, owners: [] });
  if (first.second === second && !first.owners.includes(team)) first.owners.push(team);
  return !first.owners.includes(team);
}
