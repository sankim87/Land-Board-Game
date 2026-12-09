/**
 * Auto-scaling by student count (6~30 students) per Issue #1 + Audit #7 fix.
 */
export function getScalingConfig(studentCount) {
  const n = Math.max(6, Math.min(30, Math.floor(studentCount || 12)));
  if (n <= 11) {
    return {
      studentCount: n,
      teamCount: 3,
      hexRadius: 3,
      targetLandTiles: 37,
      landmarkCount: 3,
      crystalCount: 3,
      underdogRecipientCount: 1, // Audit #7 fix: 1 underdog out of 3 teams
    };
  }
  if (n <= 19) {
    return {
      studentCount: n,
      teamCount: 4,
      hexRadius: 3,
      targetLandTiles: 37,
      landmarkCount: 4,
      crystalCount: 4,
      underdogRecipientCount: 2,
    };
  }
  return {
    studentCount: n,
    teamCount: 5,
    hexRadius: 4,
    targetLandTiles: 61,
    landmarkCount: 6,
    crystalCount: 5,
    underdogRecipientCount: 2,
  };
}
