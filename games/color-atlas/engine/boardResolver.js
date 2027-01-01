import { getNeighbors, hexDistance } from '../shared/hexGrid.js';
import { TERRAIN_META } from '../shared/themeTokens.js';

export const PAINT_CARRYOVER_CAP = 30;
export const SHIELD_COST = 15;
export const INK_TRAP_COST = 15;
export const COOP_BONUS = 10;
export const LIGHTNING_QUIZ_BONUS = 20;
export const ENCIRCLE_BONUS_PER_TILE = 10;
/** 이슈 #8 R-3: 지형별 최소 투자 물감 (#1 3.2 퀴즈 보상과 같은 값). 이미 소유한 팀의 수비 출격에는 적용하지 않는다. */
export const MIN_INVEST_BY_TERRAIN = Object.freeze({
  MEADOW: 10,
  HARBOR: 15,
  FOG_RUINS: 15,
  LANDMARK: 15,
  CRYSTAL: 25,
  CAPITAL: 25,
});
export const minInvestFor = (terrain) => MIN_INVEST_BY_TERRAIN[terrain] ?? 10;

/**
 * 이슈 #8 R-1: 출격 입력 검증. 물감은 0 이상 정수여야 하고 maxPaint(보유량)를 넘지 못한다.
 * 잘못된 출격은 버리고 사유를 돌려준다.
 */
export function sanitizeDeployments(deployments, { maxPaintByTeam } = {}) {
  const valid = [];
  const rejected = [];
  for (const d of Array.isArray(deployments) ? deployments : []) {
    if (!d || typeof d.tileKey !== 'string' || typeof d.teamId !== 'string') {
      rejected.push({ deployment: d, reason: 'MALFORMED' });
      continue;
    }
    const paint = d.investedPaint;
    if (typeof paint !== 'number' || !Number.isFinite(paint) || !Number.isInteger(paint) || paint < 0) {
      rejected.push({ deployment: d, reason: 'INVALID_PAINT' });
      continue;
    }
    const cap = maxPaintByTeam?.get?.(d.teamId);
    if (typeof cap === 'number' && paint > cap) {
      rejected.push({ deployment: d, reason: 'PAINT_OVER_BALANCE' });
      continue;
    }
    const members = Number.isInteger(d.memberCount) && d.memberCount > 0 ? d.memberCount : 1;
    valid.push({ ...d, memberCount: members });
  }
  return { valid, rejected };
}

/**
 * 이슈 #8 R-5: 같은 타일·같은 팀 출격을 1건으로 합친다.
 * 물감 합계, 인원 합계, 번개·관문 퀴즈는 1명 이상 정답이면 정답.
 */
export function aggregateTeamDeployments(deployments) {
  const map = new Map();
  for (const d of deployments) {
    const k = `${d.tileKey}|${d.teamId}`;
    const prev = map.get(k);
    if (!prev) {
      map.set(k, {
        tileKey: d.tileKey,
        teamId: d.teamId,
        investedPaint: d.investedPaint,
        memberCount: d.memberCount ?? 1,
        lightningQuizCorrect: Boolean(d.lightningQuizCorrect),
        gateQuizCorrect: Boolean(d.gateQuizCorrect),
        playerIds: d.playerId ? [d.playerId] : [],
      });
    } else {
      prev.investedPaint += d.investedPaint;
      prev.memberCount += d.memberCount ?? 1;
      prev.lightningQuizCorrect ||= Boolean(d.lightningQuizCorrect);
      prev.gateQuizCorrect ||= Boolean(d.gateQuizCorrect);
      if (d.playerId) prev.playerIds.push(d.playerId);
    }
  }
  return [...map.values()];
}

/**
 * Audit #5: Apply 30-paint carryover cap FIRST, then distribute Crystal +30 bonus
 * via cyclic round-robin integer split so zero bonus paint is ever lost.
 */
export function distributeCrystalBonus(playerPaints, crystalTileCount, roundRobinOffset = 0) {
  const k = playerPaints.length;
  if (k === 0) return { paints: [], nextOffset: roundRobinOffset };

  // Step 1: Carryover cap applied before adding next-round Crystal bonus
  const capped = playerPaints.map((p) => Math.min(Math.max(0, Math.floor(p)), PAINT_CARRYOVER_CAP));
  if (crystalTileCount <= 0) {
    return { paints: capped, nextOffset: roundRobinOffset };
  }

  const totalBonus = crystalTileCount * 30;
  const baseShare = Math.floor(totalBonus / k);
  const remainder = totalBonus % k;

  const updated = capped.map((p) => p + baseShare);
  for (let i = 0; i < remainder; i++) {
    const idx = (roundRobinOffset + i) % k;
    updated[idx] += 1;
  }

  return {
    paints: updated,
    nextOffset: (roundRobinOffset + remainder) % k,
  };
}

/**
 * Returns legal target tile keys for a team's capture deployment.
 * Audit #4: Base tiles are strictly immune; if 0 adjacent non-friendly targets exist
 * (soft-lock), automatically allows 2-hex jump fallback.
 */
export function getLegalCaptureTargets(tiles, teamId, hasExpressJump = false) {
  const owned = [...tiles.values()].filter((t) => t.ownerTeamId === teamId);
  const maxDist = hasExpressJump ? 2 : 1;

  const findTargets = (distLimit) => {
    const set = new Set();
    for (const src of owned) {
      for (const cand of tiles.values()) {
        if (cand.ownerTeamId === teamId) continue;
        if (cand.isBase) continue; // Opponent Base is strictly uncapturable
        const d = hexDistance(src, cand);
        if (d >= 1 && d <= distLimit) set.add(cand.key);
      }
    }
    return set;
  };

  let targets = findTargets(maxDist);
  if (targets.size === 0 && maxDist === 1) {
    // Soft-lock safety fallback: 2-hex jump
    targets = findTargets(2);
  }
  return targets;
}

/**
 * Audit #4: Validate and apply Shield Prism / Ink Trap placement.
 * - Shield: friendly non-base tile only, mutually exclusive with Ink Trap, deduplicated.
 * - Ink Trap: friendly non-base or adjacent neutral tile, mutually exclusive with Shield.
 */
export function placeTacticalDefense(tile, actionType, teamId, currentRound, isAdjacentToTeam = true) {
  if (tile.isBase) return { ok: false, reason: 'BASE_IMMUNE' };
  if (actionType === 'SHIELD') {
    if (tile.ownerTeamId !== teamId) return { ok: false, reason: 'MUST_OWN_TILE' };
    if (tile.shield || tile.inkTrap) return { ok: false, reason: 'SLOT_OCCUPIED' };
    tile.shield = { teamId, expiresAfterRound: currentRound + 1 };
    return { ok: true, cost: SHIELD_COST };
  }
  if (actionType === 'INK_TRAP') {
    const allowed = tile.ownerTeamId === teamId || (tile.ownerTeamId === null && isAdjacentToTeam);
    if (!allowed) return { ok: false, reason: 'INVALID_TRAP_TILE' };
    if (tile.shield || tile.inkTrap) return { ok: false, reason: 'SLOT_OCCUPIED' };
    tile.inkTrap = { teamId, expiresAfterRound: currentRound + 1 };
    return { ok: true, cost: INK_TRAP_COST };
  }
  return { ok: false, reason: 'UNKNOWN_ACTION' };
}

/**
 * Audit #1, #2, #3: Simultaneous Encirclement Detection.
 * - Connected components of 1..4 non-friendly tiles surrounded by friendly tiles + ocean.
 * - Strictly excludes any component containing a Base tile (Base supplies connected tiles).
 * - Requires at least 2 distinct friendly neighbor tiles (prevents 1-tile coastline exploit).
 */
export function findEncirclements(tiles, teamIds) {
  const candidateMap = new Map(); // tileKey -> Set(encirclingTeamIds)
  const teamComponents = new Map(); // teamId -> Array<{ tileKeys: string[] }>

  for (const teamId of teamIds) {
    const visited = new Set();
    const found = [];

    for (const start of tiles.values()) {
      if (start.ownerTeamId === teamId || visited.has(start.key)) continue;

      // BFS over connected non-friendly tiles
      const queue = [start];
      const component = [];
      let touchesBase = false;
      const friendlyContacts = new Set();

      visited.add(start.key);

      while (queue.length > 0) {
        const curr = queue.shift();
        component.push(curr);
        if (curr.isBase) touchesBase = true;

        for (const n of getNeighbors(curr.q, curr.r)) {
          const neighbor = tiles.get(n.key);
          if (!neighbor) continue; // Ocean boundary is valid encirclement wall
          if (neighbor.ownerTeamId === teamId) {
            friendlyContacts.add(neighbor.key);
          } else if (!visited.has(neighbor.key)) {
            visited.add(neighbor.key);
            queue.push(neighbor);
          }
        }
      }

      if (
        !touchesBase &&
        component.length >= 1 &&
        component.length <= 4 &&
        friendlyContacts.size >= 2
      ) {
        const keys = component.map((t) => t.key);
        found.push({ tileKeys: keys, friendlyContactCount: friendlyContacts.size });
        for (const k of keys) {
          if (!candidateMap.has(k)) candidateMap.set(k, new Set());
          candidateMap.get(k).add(teamId);
        }
      }
    }
    teamComponents.set(teamId, found);
  }

  // Audit #3: Exclude any tile simultaneously claimed by 2+ teams' encirclement snapshot
  const resolved = [];
  for (const [teamId, comps] of teamComponents.entries()) {
    for (const comp of comps) {
      // 이슈 #8 R-8: 묶음 중 1칸이라도 다른 팀과 겹치면 묶음 전체를 뒤집지 않는다.
      const contested = comp.tileKeys.some((k) => (candidateMap.get(k)?.size ?? 0) > 1);
      if (!contested) {
        resolved.push({
          teamId,
          flippedTileKeys: comp.tileKeys,
          bonusPoints: comp.tileKeys.length * ENCIRCLE_BONUS_PER_TILE,
        });
      }
    }
  }
  return resolved;
}

/**
 * Audit #6: Connected-component Landmark Route Bonus.
 * Calculates bonus per connected friendly territory cluster: 2 -> +15, 3 -> +30, 4+ -> +50.
 */
export function calculateLandmarkRouteBonus(tiles, teamId, isFeverDouble = false) {
  const visited = new Set();
  const routes = [];
  let totalBonus = 0;

  for (const start of tiles.values()) {
    if (start.ownerTeamId !== teamId || visited.has(start.key)) continue;

    const queue = [start];
    visited.add(start.key);
    const landmarkKeys = [];
    const tileKeys = [];

    while (queue.length > 0) {
      const curr = queue.shift();
      tileKeys.push(curr.key);
      if (curr.terrain === 'LANDMARK') landmarkKeys.push(curr.key);
      for (const n of getNeighbors(curr.q, curr.r)) {
        const neighbor = tiles.get(n.key);
        if (neighbor && neighbor.ownerTeamId === teamId && !visited.has(neighbor.key)) {
          visited.add(neighbor.key);
          queue.push(neighbor);
        }
      }
    }

    let base = 0;
    if (landmarkKeys.length === 2) base = 15;
    else if (landmarkKeys.length === 3) base = 30;
    else if (landmarkKeys.length >= 4) base = 50;

    if (base > 0) {
      const pts = isFeverDouble ? base * 2 : base;
      totalBonus += pts;
      routes.push({ landmarkKeys, count: landmarkKeys.length, points: pts, tileKeys });
    }
  }

  return { totalBonus, routes };
}

/**
 * Phase 3 Conflict & Reveal Resolver (supports single capture, multi-team clash,
 * Shield Prism, Ink Trap, Capital/Crystal first-capture gate, and Encirclement anchor).
 *
 * deployments: Array<{
 *   tileKey: string,
 *   teamId: string,
 *   investedPaint: number,
 *   memberCount: number,
 *   lightningQuizCorrect: boolean,
 *   gateQuizCorrect?: boolean
 * }>
 */
export function resolvePhase3Round({
  tiles,
  deployments,
  prevRoundRanks, // Map<teamId, rankNumber> (1 = first place, larger = lower rank)
  currentRound,
  teamIds,
  maxPaintByTeam, // optional Map<teamId, number>: team-level paint cap for validation
}) {
  const events = [];
  const { valid, rejected } = sanitizeDeployments(deployments, { maxPaintByTeam });
  for (const r of rejected) {
    events.push({ type: 'DEPLOYMENT_REJECTED', reason: r.reason, tileKey: r.deployment?.tileKey ?? null, teamId: r.deployment?.teamId ?? null });
  }
  const byTile = new Map();
  for (const d of aggregateTeamDeployments(valid)) {
    if (!byTile.has(d.tileKey)) byTile.set(d.tileKey, []);
    byTile.get(d.tileKey).push(d);
  }

  const lastDecisionTiles = new Map(); // teamId -> tileKey

  for (const [tileKey, allEntries] of byTile.entries()) {
    const tile = tiles.get(tileKey);
    if (!tile || tile.isBase) continue;

    // 0. 이슈 #8 R-3: 최소 투자량 미달 공격 출격은 무효 (소유 팀 수비 출격은 예외)
    const minInvest = minInvestFor(tile.terrain);
    let entries = allEntries.filter((e) => {
      if (e.teamId === tile.ownerTeamId || e.investedPaint >= minInvest) return true;
      events.push({ type: 'BELOW_MIN_INVEST', tileKey, tileLabel: tile.label, teamId: e.teamId, investedPaint: e.investedPaint, minInvest });
      return false;
    });
    if (entries.length === 0) continue;

    // 1. Check Shield Prism (blocks ALL enemy attacks once, then expires)
    const enemyEntries = entries.filter((e) => e.teamId !== tile.ownerTeamId);
    if (tile.shield && enemyEntries.length > 0) {
      const blocker = tile.shield.teamId;
      tile.shield = null;
      events.push({
        type: 'SHIELD_BLOCKED',
        tileKey,
        tileLabel: tile.label,
        defenderTeamId: blocker,
        blockedTeams: enemyEntries.map((e) => e.teamId),
      });
      continue;
    }

    // 2. Ink Trap: 설치 팀이 아닌 출격은 실패하고 투자 물감의 50%를 추가로 잃는다.
    //    이슈 #8 R-6: 피해 팀을 뺀 나머지 출격(설치 팀 포함)으로 판정을 이어 간다.
    if (tile.inkTrap && entries.some((e) => e.teamId !== tile.inkTrap.teamId && e.teamId !== tile.ownerTeamId)) {
      const trapper = tile.inkTrap.teamId;
      const victimsEntries = entries.filter((e) => e.teamId !== trapper && e.teamId !== tile.ownerTeamId);
      const victims = victimsEntries.map((e) => ({ teamId: e.teamId, lostPaint: Math.ceil(e.investedPaint * 0.5), playerIds: e.playerIds }));
      tile.inkTrap = null;
      events.push({
        type: 'INK_TRAP_TRIGGERED',
        tileKey,
        tileLabel: tile.label,
        trapperTeamId: trapper,
        victims,
      });
      entries = entries.filter((e) => !victimsEntries.includes(e));
      if (entries.length === 0) continue;
    }

    // 3. Capital / Crystal first-capture gate (v1.4: only teams with >=1 correct answer compete)
    const needsGate = (tile.terrain === 'CAPITAL' || tile.terrain === 'CRYSTAL') && !tile.firstCaptured;
    const eligible = needsGate ? entries.filter((e) => e.gateQuizCorrect === true) : entries;

    if (eligible.length === 0) {
      events.push({
        type: 'GATE_FAILED_NEUTRAL',
        tileKey,
        tileLabel: tile.label,
      });
      continue;
    }

    // 4. Compute combat power
    const scored = eligible.map((e) => {
      const coop = e.memberCount >= 2 ? COOP_BONUS : 0;
      const lightning = eligible.length > 1 && e.lightningQuizCorrect ? LIGHTNING_QUIZ_BONUS : 0;
      return {
        ...e,
        coop,
        lightning,
        power: e.investedPaint + coop + lightning,
      };
    });

    const maxPower = Math.max(...scored.map((s) => s.power));
    const tied = scored.filter((s) => s.power === maxPower);

    let winnerTeamId = null;
    let tieReason = null;

    if (tied.length === 1) {
      winnerTeamId = tied[0].teamId;
    } else {
      // Tie-breaker 1: Existing owner holds
      const ownerTie = tied.find((t) => t.teamId === tile.ownerTeamId);
      if (ownerTie) {
        winnerTeamId = ownerTie.teamId;
        tieReason = 'OWNER_HOLDS';
      } else {
        // Tie-breaker 2: Lower previous-round rank (higher rank number) wins
        const sortedByRank = [...tied].sort(
          (a, b) => (prevRoundRanks?.get(b.teamId) ?? 0) - (prevRoundRanks?.get(a.teamId) ?? 0)
        );
        const topRank = prevRoundRanks?.get(sortedByRank[0].teamId) ?? 0;
        const secondRank = sortedByRank[1] ? prevRoundRanks?.get(sortedByRank[1].teamId) ?? 0 : -1;
        if (topRank > secondRank) {
          winnerTeamId = sortedByRank[0].teamId;
          tieReason = 'UNDERDOG_TIEBREAK';
        } else {
          // Tie-breaker 3: Equal rank -> stays neutral / unchanged
          winnerTeamId = tile.ownerTeamId;
          tieReason = 'TIE_UNCHANGED';
        }
      }
    }

    if (winnerTeamId && winnerTeamId !== tile.ownerTeamId) {
      tile.ownerTeamId = winnerTeamId;
      tile.shield = null;
      // 내가 숨긴 함정은 우리 팀이 그 칸을 칠해도 남는다. 다른 팀 함정은 위에서 이미 터졌다.
      if (tile.inkTrap?.teamId !== winnerTeamId) tile.inkTrap = null;
      tile.firstCaptured = true;
      lastDecisionTiles.set(winnerTeamId, tileKey);
    }

    events.push({
      type: eligible.length > 1 ? 'CONFLICT_RESOLVED' : 'SOLO_CAPTURE',
      tileKey,
      tileLabel: tile.label,
      winnerTeamId,
      tieReason,
      contenders: scored.map((s) => ({ teamId: s.teamId, power: s.power, paint: s.investedPaint, coop: s.coop, lightning: s.lightning })),
    });
  }

  // 5. Simultaneous Encirclement Pass
  const encirclements = findEncirclements(tiles, teamIds);
  for (const enc of encirclements) {
    for (const k of enc.flippedTileKeys) {
      const t = tiles.get(k);
      if (t && !t.isBase) {
        t.ownerTeamId = enc.teamId;
        t.firstCaptured = true;
        // 이슈 #8 R-4: 포위로 주인이 바뀐 타일의 방어 코팅·먹물 함정은 사라진다. 놓은 학생에게 알린다.
        for (const [slot, kind] of [['shield', 'SHIELD'], ['inkTrap', 'INK_TRAP']]) {
          const d = t[slot];
          // 우리 팀이 숨긴 함정은 직접 칠할 때처럼 남는다
          if (!d || (slot === 'inkTrap' && d.teamId === enc.teamId)) continue;
          t[slot] = null;
          events.push({ type: 'DEVICE_LOST', kind, tileKey: t.key, tileLabel: t.label, teamId: d.teamId, placedBy: d.placedBy });
        }
      }
    }
    const anchorKey = lastDecisionTiles.get(enc.teamId) ?? enc.flippedTileKeys[0];
    const anchorLabel = tiles.get(anchorKey)?.label ?? anchorKey;
    events.push({
      type: 'ENCIRCLEMENT',
      teamId: enc.teamId,
      anchorTileKey: anchorKey,
      flippedTileKeys: enc.flippedTileKeys,
      bonusPoints: enc.bonusPoints,
      hudSummary: `${anchorLabel} 점령 -> ${enc.flippedTileKeys.length}칸 포위 -> 포위 +${enc.bonusPoints}점`,
    });
  }

  // 6. Expire old shields & traps (Audit #4: expire after 1 round)
  for (const tile of tiles.values()) {
    for (const [slot, kind] of [['shield', 'SHIELD'], ['inkTrap', 'INK_TRAP']]) {
      const d = tile[slot];
      if (!d || d.expiresAfterRound > currentRound) continue;
      tile[slot] = null;
      events.push({ type: 'DEVICE_EXPIRED', kind, tileKey: tile.key, tileLabel: tile.label, teamId: d.teamId, placedBy: d.placedBy, returned: Boolean(d.returned) });
    }
  }

  return { events, encirclements };
}

/**
 * Total team score calculation per Issue #1.
 */
export function calculateTeamScore({
  tiles,
  teamId,
  cumulativeRouteBonus = 0,
  cumulativeEncircleBonus = 0,
  bountyBonus = 0,
  capitalFeverDouble = false,
}) {
  let tilePoints = 0;
  for (const tile of tiles.values()) {
    if (tile.ownerTeamId !== teamId) continue;
    const meta = TERRAIN_META[tile.terrain];
    if (!meta) continue;
    if (tile.terrain === 'CAPITAL' && capitalFeverDouble) {
      tilePoints += meta.feverPoints;
    } else {
      tilePoints += meta.points;
    }
  }
  return {
    tilePoints,
    cumulativeRouteBonus,
    cumulativeEncircleBonus,
    bountyBonus,
    total: tilePoints + cumulativeRouteBonus + cumulativeEncircleBonus + bountyBonus,
  };
}
