/**
 * ============================================================================
 * SPORTLINK - TEAM RANKING & CHALLENGE POINTS ENGINE (WBS 5.3.5 & 5.3.6)
 * Đáp ứng đặc tả:
 * - S4-10 (TC05): Công thức tính điểm xếp hạng ELO có hệ số K theo loại trận,
 *                 hệ số cách biệt tỷ số (Goal Difference Multiplier) và tie-breaker chuẩn.
 * - S4-11: Tính điểm thưởng Thách đấu (Challenge Points) & Upset Bonus khi đội
 *          hạng thấp thắng đội mạnh hơn.
 * ============================================================================
 */

export const RANKING_FORMULA_CONFIG = {
  initialPoints: 1000,
  minFloorPoints: 100,
  minWinnerEloGain: 5,
  kFactors: {
    FRIENDLY: 20,
    RANKED: 32,
    CHALLENGE: 40,
  },
  goalDiffMultipliers: [
    { label: 'Cách biệt 0 – 1 bàn/set', maxDiff: 1, multiplier: 1.0 },
    { label: 'Cách biệt 2 bàn/set', maxDiff: 2, multiplier: 1.15 },
    { label: 'Cách biệt 3 – 4 bàn/set', maxDiff: 4, multiplier: 1.25 },
    { label: 'Cách biệt từ 5 bàn/set trở lên', maxDiff: Infinity, multiplier: 1.35 },
  ],
  challengeBonus: {
    defaultStakePoints: 25,
    minStakePoints: 10,
    maxStakePoints: 100,
    upsetBonusRate: 0.5, // +50% stakePoints nếu đội điểm thấp hơn thắng đội mạnh hơn
    loserPenaltyRate: 0.5, // Đội thua thách đấu chỉ trừ 50% stakePoints (khuyến khích thi đấu)
    drawSpiritRate: 0.2, // Hòa trận thách đấu: mỗi đội nhận +20% stakePoints tinh thần
  },
  tiers: [
    { code: 'LEGEND', name: 'Huyền thoại', minPoints: 1400, color: 'amber' },
    { code: 'DIAMOND', name: 'Kim Cương', minPoints: 1250, color: 'cyan' },
    { code: 'GOLD', name: 'Vàng', minPoints: 1120, color: 'yellow' },
    { code: 'SILVER', name: 'Bạc', minPoints: 1020, color: 'slate' },
    { code: 'BRONZE', name: 'Đồng', minPoints: 0, color: 'orange' },
  ],
};

/**
 * Xác định danh hiệu phân hạng (Tier) theo số điểm hiện tại.
 * @param {number} points
 */
export function getTeamTier(points = 1000) {
  const p = Number(points || 0);
  for (const tier of RANKING_FORMULA_CONFIG.tiers) {
    if (p >= tier.minPoints) return tier;
  }
  return RANKING_FORMULA_CONFIG.tiers[RANKING_FORMULA_CONFIG.tiers.length - 1];
}

/**
 * Hệ số cách biệt bàn thắng / tỷ số (Goal Difference Multiplier).
 * @param {number} scoreDiff - |scoreA - scoreB|
 */
export function getGoalDiffMultiplier(scoreDiff) {
  const absDiff = Math.abs(Number(scoreDiff || 0));
  if (absDiff <= 1) return 1.0;
  if (absDiff === 2) return 1.15;
  if (absDiff <= 4) return 1.25;
  return 1.35;
}

/**
 * Tính toán biến động điểm ELO (TC05) và điểm Thách đấu (S4-11) cho 2 đội sau khi xác nhận tỷ số.
 * Hàm thuần (pure function), dễ kiểm thử tự động & dùng lại ở cả API mô phỏng và giao dịch thật.
 *
 * @param {{
 *   ratingA: number,
 *   ratingB: number,
 *   scoreA: number,
 *   scoreB: number,
 *   matchType?: 'FRIENDLY' | 'RANKED' | 'CHALLENGE',
 *   stakePoints?: number
 * }} params
 */
export function calculateTeamRatingUpdate({
  ratingA = 1000,
  ratingB = 1000,
  scoreA = 0,
  scoreB = 0,
  matchType = 'RANKED',
  stakePoints = 0,
}) {
  const rA = Math.max(RANKING_FORMULA_CONFIG.minFloorPoints, Math.round(Number(ratingA || 1000)));
  const rB = Math.max(RANKING_FORMULA_CONFIG.minFloorPoints, Math.round(Number(ratingB || 1000)));
  const sA = Math.max(0, Math.round(Number(scoreA || 0)));
  const sB = Math.max(0, Math.round(Number(scoreB || 0)));

  const cleanType = ['FRIENDLY', 'RANKED', 'CHALLENGE'].includes(String(matchType || '').toUpperCase())
    ? String(matchType).toUpperCase()
    : 'RANKED';

  const kFactor = RANKING_FORMULA_CONFIG.kFactors[cleanType] || 32;
  const expectedA = 1 / (1 + Math.pow(10, (rB - rA) / 400));
  const expectedB = 1 - expectedA;

  let actualA = 0.5;
  let outcomeA = 'DRAW';
  let outcomeB = 'DRAW';
  if (sA > sB) {
    actualA = 1.0;
    outcomeA = 'WIN';
    outcomeB = 'LOSS';
  } else if (sA < sB) {
    actualA = 0.0;
    outcomeA = 'LOSS';
    outcomeB = 'WIN';
  }

  const scoreDiff = Math.abs(sA - sB);
  const goalDiffMultiplier = getGoalDiffMultiplier(scoreDiff);

  let rawEloDeltaA = Math.round(kFactor * goalDiffMultiplier * (actualA - expectedA));

  // Đảm bảo đội thắng luôn được cộng ít nhất +minWinnerEloGain điểm ELO (không bị +0 khi thắng đội yếu)
  if (outcomeA === 'WIN' && rawEloDeltaA < RANKING_FORMULA_CONFIG.minWinnerEloGain) {
    rawEloDeltaA = RANKING_FORMULA_CONFIG.minWinnerEloGain;
  } else if (outcomeB === 'WIN' && rawEloDeltaA > -RANKING_FORMULA_CONFIG.minWinnerEloGain) {
    rawEloDeltaA = -RANKING_FORMULA_CONFIG.minWinnerEloGain;
  }

  const eloDeltaA = rawEloDeltaA;
  const eloDeltaB = -rawEloDeltaA;

  // Tính điểm thưởng Thách đấu (S4-11) nếu là trận CHALLENGE có stakePoints > 0
  const cleanStake =
    cleanType === 'CHALLENGE'
      ? Math.max(
          0,
          Math.min(
            RANKING_FORMULA_CONFIG.challengeBonus.maxStakePoints,
            Math.round(Number(stakePoints || RANKING_FORMULA_CONFIG.challengeBonus.defaultStakePoints))
          )
        )
      : 0;

  let challengeBonusA = 0;
  let challengeBonusB = 0;
  let isUpsetWin = false;

  if (cleanType === 'CHALLENGE' && cleanStake > 0) {
    if (outcomeA === 'WIN') {
      isUpsetWin = rA < rB;
      const upsetExtra = isUpsetWin
        ? Math.round(cleanStake * RANKING_FORMULA_CONFIG.challengeBonus.upsetBonusRate)
        : 0;
      challengeBonusA = cleanStake + upsetExtra;
      challengeBonusB = -Math.round(cleanStake * RANKING_FORMULA_CONFIG.challengeBonus.loserPenaltyRate);
    } else if (outcomeB === 'WIN') {
      isUpsetWin = rB < rA;
      const upsetExtra = isUpsetWin
        ? Math.round(cleanStake * RANKING_FORMULA_CONFIG.challengeBonus.upsetBonusRate)
        : 0;
      challengeBonusB = cleanStake + upsetExtra;
      challengeBonusA = -Math.round(cleanStake * RANKING_FORMULA_CONFIG.challengeBonus.loserPenaltyRate);
    } else {
      const spiritPts = Math.round(cleanStake * RANKING_FORMULA_CONFIG.challengeBonus.drawSpiritRate);
      challengeBonusA = spiritPts;
      challengeBonusB = spiritPts;
    }
  }

  const totalDeltaA = eloDeltaA + challengeBonusA;
  const totalDeltaB = eloDeltaB + challengeBonusB;

  const pointsAfterA = Math.max(RANKING_FORMULA_CONFIG.minFloorPoints, rA + totalDeltaA);
  const pointsAfterB = Math.max(RANKING_FORMULA_CONFIG.minFloorPoints, rB + totalDeltaB);

  const actualTotalDeltaA = pointsAfterA - rA;
  const actualTotalDeltaB = pointsAfterB - rB;

  const formulaSummary =
    `Loại trận: ${cleanType} (K=${kFactor}), Hệ số cách biệt M=${goalDiffMultiplier.toFixed(2)}, ` +
    `Kỳ vọng E_A=${expectedA.toFixed(3)}, E_B=${expectedB.toFixed(3)}` +
    (cleanStake > 0
      ? `, Điểm thách đấu=${cleanStake}${isUpsetWin ? ' (+50% Upset Bonus)' : ''}`
      : '');

  return {
    matchType: cleanType,
    kFactor,
    goalDiffMultiplier,
    expectedA: Number(expectedA.toFixed(4)),
    expectedB: Number(expectedB.toFixed(4)),
    isUpsetWin,
    stakePoints: cleanStake,
    formulaSummary,
    teamA: {
      outcome: outcomeA,
      pointsBefore: rA,
      eloDelta: eloDeltaA,
      challengeBonus: challengeBonusA,
      totalDelta: actualTotalDeltaA,
      pointsAfter: pointsAfterA,
      tierAfter: getTeamTier(pointsAfterA),
    },
    teamB: {
      outcome: outcomeB,
      pointsBefore: rB,
      eloDelta: eloDeltaB,
      challengeBonus: challengeBonusB,
      totalDelta: actualTotalDeltaB,
      pointsAfter: pointsAfterB,
      tierAfter: getTeamTier(pointsAfterB),
    },
  };
}

/**
 * Bộ so sánh sắp xếp bảng xếp hạng đội bóng chuẩn TC05 (Tie-breaker đầy đủ).
 */
export function compareLeaderboardTeams(a, b) {
  if (Number(b.points || 0) !== Number(a.points || 0)) {
    return Number(b.points || 0) - Number(a.points || 0);
  }
  if (Number(b.challengePoints || 0) !== Number(a.challengePoints || 0)) {
    return Number(b.challengePoints || 0) - Number(a.challengePoints || 0);
  }
  const winRateA = a.matchesPlayed > 0 ? a.wins / a.matchesPlayed : 0;
  const winRateB = b.matchesPlayed > 0 ? b.wins / b.matchesPlayed : 0;
  if (winRateB !== winRateA) {
    return winRateB - winRateA;
  }
  if (Number(b.wins || 0) !== Number(a.wins || 0)) {
    return Number(b.wins || 0) - Number(a.wins || 0);
  }
  return Number(b.matchesPlayed || 0) - Number(a.matchesPlayed || 0);
}
