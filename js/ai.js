/**
 * 轻量级斗地主 AI（用于单机测试或联机房间人数不足时补位）
 */

import { HAND_TYPES, analyzeHand, findHints } from './rules.js';

export function decideAiBid(hand, currentMaxBid) {
  let score = 0;
  const counts = new Map();
  for (const c of hand) {
    counts.set(c.value, (counts.get(c.value) || 0) + 1);
    if (c.value === 17) score += 4;
    else if (c.value === 16) score += 3;
    else if (c.value === 15) score += 2;
    else if (c.value === 14) score += 0.6;
  }
  for (const [, cnt] of counts.entries()) {
    if (cnt === 4) score += 4;
  }

  let wanted = 0;
  if (score >= 10) wanted = 3;
  else if (score >= 7) wanted = 2;
  else if (score >= 4.5) wanted = 1;

  return wanted > currentMaxBid ? wanted : 0;
}

export function decideAiPlay(hand, lastPlay, isTeammateLast) {
  const hints = findHints(hand, lastPlay);
  if (hints.length === 0) return null; // 不出

  // 首发：优先打出较长且点数偏小的组合
  if (!lastPlay) {
    // 如果手牌本身是一手合法牌，直接出完赢下！
    if (analyzeHand(hand)) return [...hand];
    return hints[0];
  }

  // 如果上一手是队友打的，且牌力较大（>= Q 或炸弹），选择不出让队友控场
  if (isTeammateLast) {
    if (
      lastPlay.type === HAND_TYPES.BOMB ||
      lastPlay.type === HAND_TYPES.ROCKET ||
      lastPlay.mainValue >= 13
    ) {
      return null;
    }
  }

  // 尽量不要轻易用炸弹/王炸压普通小牌（除非手里牌很少）
  const nonBomb = hints.find((cards) => {
    const a = analyzeHand(cards);
    return a && a.type !== HAND_TYPES.BOMB && a.type !== HAND_TYPES.ROCKET;
  });
  if (nonBomb) return nonBomb;

  // 只剩炸弹/王炸时：对手牌少于 8 张或自己快出完时才炸
  if (hand.length <= 7 || !isTeammateLast) {
    return hints[0];
  }

  return null;
}
