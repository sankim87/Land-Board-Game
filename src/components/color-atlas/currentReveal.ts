import type { AtlasPhase } from '../../../games/color-atlas/engine/atlasGame.js';

// Public board and private receipt snapshots can arrive in either order.
export function currentReveal<T extends { round: number }>(
  board: { phase: AtlasPhase; round: number; lastReveal: T | null } | null,
): T | null {
  return board?.phase === 'REVEAL' && board.lastReveal?.round === board.round ? board.lastReveal : null;
}

export function visibleReceipt<T extends { round: number }>(
  board: { phase: AtlasPhase; round: number; lastReveal: { round: number } | null },
  receipt: T | null,
): T | null {
  if (!receipt || receipt.round > board.round) return null;
  if (board.phase === 'REVEAL') return currentReveal(board)?.round === receipt.round ? receipt : null;
  // The mission tab keeps already published receipts between rounds.
  return receipt.round < board.round || board.phase === 'RESULT' ? receipt : null;
}
