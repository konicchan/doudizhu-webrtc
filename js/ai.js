/**
 * 进阶斗地主 AI 策略引擎
 * 核心能力：
 * 1. 最少手数拆牌评估器（顺子 / 连对 / 飞机 / 三带 / 炸弹结构保护，绝不乱拆炸弹与顺子）
 * 2. 记牌器感知（结合已出牌推算场外剩余牌，识别“通天绝对大牌”与 2 手绝杀）
 * 3. 身份与上下家配合（农民门板顶大牌、地主已过则不压队友、队友报单/报双精准喂牌）
 * 4. 残局压制与炸弹节制（前期留炸保控制，对手报单/报双强力封堵与果断炸牌）
 */

import { HAND_TYPES, analyzeHand, canBeat } from './rules.js';

const TOTAL_IN_DECK = (v) => (v >= 16 ? 1 : 4);

function countValues(cards) {
  const cnt = new Int8Array(18);
  for (const c of cards) cnt[c.value]++;
  return cnt;
}

function groupByValue(cards) {
  const map = new Map();
  for (const c of cards) {
    if (!map.has(c.value)) map.set(c.value, []);
    map.get(c.value).push(c);
  }
  return map;
}

function buildUnknownCounts(myHand, playedCards = []) {
  const myCnt = countValues(myHand);
  const playedCnt = countValues(playedCards);
  const unknown = new Int8Array(18);
  for (let v = 3; v <= 17; v++) {
    unknown[v] = Math.max(0, TOTAL_IN_DECK(v) - myCnt[v] - playedCnt[v]);
  }
  return unknown;
}

/**
 * 判断某手牌在同牌型下是否为场内最大（不考虑炸弹）
 */
function isHighestSameType(analysis, unknown) {
  if (!analysis) return false;
  const { type, mainValue, length } = analysis;

  if (type === HAND_TYPES.ROCKET) return true;

  if (type === HAND_TYPES.BOMB) {
    if (unknown[16] >= 1 && unknown[17] >= 1) return false;
    for (let v = mainValue + 1; v <= 15; v++) {
      if (unknown[v] >= 4) return false;
    }
    return true;
  }

  if (type === HAND_TYPES.SINGLE) {
    for (let v = mainValue + 1; v <= 17; v++) {
      if (unknown[v] >= 1) return false;
    }
    return true;
  }

  if (type === HAND_TYPES.PAIR) {
    for (let v = mainValue + 1; v <= 15; v++) {
      if (unknown[v] >= 2) return false;
    }
    return true;
  }

  if (
    type === HAND_TYPES.TRIPLE ||
    type === HAND_TYPES.TRIPLE_ONE ||
    type === HAND_TYPES.TRIPLE_PAIR
  ) {
    for (let v = mainValue + 1; v <= 15; v++) {
      if (unknown[v] >= 3) return false;
    }
    return true;
  }

  if (type === HAND_TYPES.STRAIGHT) {
    for (let end = mainValue + 1; end <= 14; end++) {
      let ok = true;
      for (let v = end - length + 1; v <= end; v++) {
        if (unknown[v] < 1) {
          ok = false;
          break;
        }
      }
      if (ok) return false;
    }
    return true;
  }

  if (type === HAND_TYPES.DOUBLE_STRAIGHT) {
    const pairs = length / 2;
    for (let end = mainValue + 1; end <= 14; end++) {
      let ok = true;
      for (let v = end - pairs + 1; v <= end; v++) {
        if (unknown[v] < 2) {
          ok = false;
          break;
        }
      }
      if (ok) return false;
    }
    return true;
  }

  return false;
}

/**
 * 评估不含顺子/连对的剩余手牌代价（越低越好）
 */
function evalRemainder(cnt) {
  let turns = 0;
  let cost = 0;
  let bombs = 0;

  const hasRocket = cnt[16] === 1 && cnt[17] === 1;
  if (hasRocket) {
    bombs += 1;
    turns += 1;
    cost -= 28;
  }

  const triples = [];
  const pairs = [];
  const singles = [];

  for (let v = 3; v <= 17; v++) {
    if (hasRocket && (v === 16 || v === 17)) continue;
    const c = cnt[v];
    if (c === 0) continue;
    if (c === 4) {
      bombs += 1;
      turns += 1;
      cost -= 20 + (v - 3) * 0.4;
    } else if (c === 3) {
      triples.push(v);
    } else if (c === 2) {
      pairs.push(v);
    } else if (c === 1) {
      singles.push(v);
    }
  }

  // 飞机（连续三张）合并出牌减少手数感，额外奖励
  let airplaneMerges = 0;
  for (let i = 1; i < triples.length; i++) {
    if (triples[i] <= 14 && triples[i] === triples[i - 1] + 1) {
      airplaneMerges += 1;
    }
  }
  turns += triples.length - airplaneMerges;
  cost -= airplaneMerges * 3.5;

  // 三张带散单/小对子吸收杂牌
  let tRemain = triples.length;
  const absorbedSingles = new Set();
  const absorbedPairs = new Set();

  // 优先吸收 <= Q 的单张
  for (let i = 0; i < singles.length && tRemain > 0; i++) {
    if (singles[i] <= 12) {
      absorbedSingles.add(i);
      tRemain--;
    }
  }
  // 其次吸收 <= J 的对子
  for (let i = 0; i < pairs.length && tRemain > 0; i++) {
    if (pairs[i] <= 11) {
      absorbedPairs.add(i);
      tRemain--;
    }
  }
  // 还有余量则吸收 <= A 的单张或对子
  for (let i = 0; i < singles.length && tRemain > 0; i++) {
    if (!absorbedSingles.has(i) && singles[i] <= 14) {
      absorbedSingles.add(i);
      tRemain--;
    }
  }
  for (let i = 0; i < pairs.length && tRemain > 0; i++) {
    if (!absorbedPairs.has(i) && pairs[i] <= 13) {
      absorbedPairs.add(i);
      tRemain--;
    }
  }

  // 统计未被吸收的散牌与控制大牌
  let weakSingles = 0;
  for (let i = 0; i < singles.length; i++) {
    const v = singles[i];
    if (!absorbedSingles.has(i)) {
      turns += 1;
      if (v <= 10) {
        weakSingles += 1;
        cost += (11 - v) * 0.85;
      }
    }
    if (v === 17) cost -= 11;
    else if (v === 16) cost -= 8.5;
    else if (v === 15) cost -= 5.5;
    else if (v === 14) cost -= 2.2;
  }

  for (let i = 0; i < pairs.length; i++) {
    const v = pairs[i];
    if (!absorbedPairs.has(i)) {
      turns += 1;
      if (v <= 9) cost += (10 - v) * 0.55;
    }
    if (v === 15) cost -= 11.5;
    else if (v === 14) cost -= 4.5;
    else if (v === 13) cost -= 2.0;
  }

  for (const v of triples) {
    if (v === 15) cost -= 15;
    else if (v === 14) cost -= 6.5;
    else if (v >= 11) cost -= 2.0;
  }

  cost += turns * 14.5;
  return { cost, turns, bombs, weakSingles };
}

/**
 * 最优拆牌评估器（带搜索节点上限，确保每次 < 2ms）
 */
export function evaluateHand(cards) {
  if (!cards || cards.length === 0) {
    return { cost: -999, turns: 0, bombs: 0, weakSingles: 0 };
  }

  const cnt = countValues(cards);
  let best = evalRemainder(cnt);
  let budget = 45;

  function dfs(curCnt, extraTurns, extraCost) {
    if (budget <= 0) return;
    budget--;

    const rem = evalRemainder(curCnt);
    const totalCost = rem.cost + extraTurns * 14.5 + extraCost;
    const totalTurns = rem.turns + extraTurns;
    if (totalCost < best.cost) {
      best = {
        cost: totalCost,
        turns: totalTurns,
        bombs: rem.bombs,
        weakSingles: rem.weakSingles,
      };
    }

    // 1. 尝试提取顺子（长度 >= 5，最大到 A）
    let v = 3;
    while (v <= 10) {
      if (curCnt[v] >= 1) {
        let end = v;
        while (end + 1 <= 14 && curCnt[end + 1] >= 1) end++;
        const runLen = end - v + 1;
        if (runLen >= 5) {
          // 候选区间：完整顺子，以及为了保留端点对子/三张而适当缩进的子顺子
          const ranges = [[v, end]];
          if (runLen >= 6 && curCnt[v] > 1) ranges.push([v + 1, end]);
          if (runLen >= 6 && curCnt[end] > 1) ranges.push([v, end - 1]);
          if (runLen >= 7 && curCnt[v] > 1 && curCnt[end] > 1) {
            ranges.push([v + 1, end - 1]);
          }

          for (const [L, R] of ranges) {
            if (budget <= 0) break;
            const len = R - L + 1;
            for (let k = L; k <= R; k++) curCnt[k]--;
            const straightBonus = -len * 0.55 - (R - 7) * 0.2;
            dfs(curCnt, extraTurns + 1, extraCost + straightBonus);
            for (let k = L; k <= R; k++) curCnt[k]++;
          }
        }
        v = end + 1;
      } else {
        v++;
      }
    }

    // 2. 尝试提取连对（>= 3 对，最大到 A）
    v = 3;
    while (v <= 12) {
      if (curCnt[v] >= 2) {
        let end = v;
        while (end + 1 <= 14 && curCnt[end + 1] >= 2) end++;
        const pairLen = end - v + 1;
        if (pairLen >= 3) {
          const ranges = [[v, end]];
          if (pairLen >= 4 && curCnt[v] > 2) ranges.push([v + 1, end]);
          if (pairLen >= 4 && curCnt[end] > 2) ranges.push([v, end - 1]);

          for (const [L, R] of ranges) {
            if (budget <= 0) break;
            const len = R - L + 1;
            for (let k = L; k <= R; k++) curCnt[k] -= 2;
            const dsBonus = -len * 1.1 - (R - 7) * 0.25;
            dfs(curCnt, extraTurns + 1, extraCost + dsBonus);
            for (let k = L; k <= R; k++) curCnt[k] += 2;
          }
        }
        v = end + 1;
      } else {
        v++;
      }
    }
  }

  dfs(cnt, 0, 0);
  return best;
}

/**
 * 选出对牌型结构破坏最小的带牌（单张或对子）
 */
function pickSmartSingleKickers(byVal, vals, excludeSet, count) {
  const picked = [];
  // 优先选孤立单张（不拆对、不拆三、不拆炸弹，且尽量不用大小王和2）
  const priorityBuckets = [
    vals.filter((v) => !excludeSet.has(v) && byVal.get(v).length === 1 && v <= 14),
    vals.filter((v) => !excludeSet.has(v) && byVal.get(v).length === 2 && v <= 13),
    vals.filter((v) => !excludeSet.has(v) && byVal.get(v).length === 1 && v >= 15),
    vals.filter((v) => !excludeSet.has(v) && byVal.get(v).length === 2 && v >= 14),
    vals.filter((v) => !excludeSet.has(v) && byVal.get(v).length === 3),
  ];

  const usedIds = new Set();
  for (const bucket of priorityBuckets) {
    for (const v of bucket) {
      for (const card of byVal.get(v)) {
        if (usedIds.has(card.id)) continue;
        picked.push(card);
        usedIds.add(card.id);
        if (picked.length === count) return picked;
        // 同一张对子尽量只拆一张，避免多张同值凑出非预期牌型
        if (byVal.get(v).length >= 2) break;
      }
    }
  }
  return picked.length === count ? picked : null;
}

function pickSmartPairKickers(byVal, vals, excludeSet, pairCount) {
  const picked = [];
  const buckets = [
    vals.filter((v) => !excludeSet.has(v) && byVal.get(v).length === 2 && v <= 14),
    vals.filter((v) => !excludeSet.has(v) && byVal.get(v).length === 2 && v === 15),
    vals.filter((v) => !excludeSet.has(v) && byVal.get(v).length === 3 && v <= 13),
  ];

  let found = 0;
  for (const bucket of buckets) {
    for (const v of bucket) {
      picked.push(...byVal.get(v).slice(0, 2));
      found++;
      if (found === pairCount) return picked;
    }
  }
  return null;
}

/**
 * 生成当前手牌所有合理合法的候选出牌（已通过 rules.analyzeHand & canBeat 校验）
 */
function generateCandidates(hand, lastAnalysis) {
  const byVal = groupByValue(hand);
  const vals = Array.from(byVal.keys()).sort((a, b) => a - b);
  const candidates = [];
  const seenKeys = new Set();

  function addCandidate(cards) {
    if (!cards || cards.length === 0) return;
    const analysis = analyzeHand(cards);
    if (!analysis) return;
    if (lastAnalysis && !canBeat(analysis, lastAnalysis)) return;
    const key = cards
      .map((c) => c.id)
      .sort((a, b) => a - b)
      .join(',');
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    candidates.push({ cards, analysis });
  }

  // 一手直接出完的绝杀检查
  addCandidate([...hand]);

  if (!lastAnalysis) {
    // ==================== 首发候选 ====================
    // 1. 单张
    for (const v of vals) {
      addCandidate([byVal.get(v)[0]]);
    }
    // 2. 对子
    for (const v of vals) {
      if (byVal.get(v).length >= 2) addCandidate(byVal.get(v).slice(0, 2));
    }
    // 3. 三张 / 三带一 / 三带二
    for (const v of vals) {
      if (byVal.get(v).length >= 3) {
        const body = byVal.get(v).slice(0, 3);
        const ex = new Set([v]);
        addCandidate(body);
        const sKick = pickSmartSingleKickers(byVal, vals, ex, 1);
        if (sKick) addCandidate([...body, ...sKick]);
        const pKick = pickSmartPairKickers(byVal, vals, ex, 1);
        if (pKick) addCandidate([...body, ...pKick]);
      }
    }
    // 4. 顺子（所有合法连续段）
    for (let start = 3; start <= 10; start++) {
      const seq = [];
      for (let v = start; v <= 14; v++) {
        if (!byVal.has(v)) break;
        seq.push(byVal.get(v)[0]);
        if (seq.length >= 5) addCandidate([...seq]);
      }
    }
    // 5. 连对（>= 3 对）
    for (let start = 3; start <= 12; start++) {
      const seq = [];
      for (let v = start; v <= 14; v++) {
        if (!byVal.has(v) || byVal.get(v).length < 2) break;
        seq.push(...byVal.get(v).slice(0, 2));
        if (seq.length >= 6) addCandidate([...seq]);
      }
    }
    // 6. 飞机（不带 / 带单 / 带对）
    for (let start = 3; start <= 13; start++) {
      const body = [];
      const ex = new Set();
      let k = 0;
      for (let v = start; v <= 14; v++) {
        if (!byVal.has(v) || byVal.get(v).length < 3) break;
        body.push(...byVal.get(v).slice(0, 3));
        ex.add(v);
        k++;
        if (k >= 2) {
          addCandidate([...body]);
          const sKick = pickSmartSingleKickers(byVal, vals, ex, k);
          if (sKick) addCandidate([...body, ...sKick]);
          const pKick = pickSmartPairKickers(byVal, vals, ex, k);
          if (pKick) addCandidate([...body, ...pKick]);
        }
      }
    }
    // 7. 炸弹与王炸
    for (const v of vals) {
      if (byVal.get(v).length === 4) addCandidate([...byVal.get(v)]);
    }
    if (byVal.has(16) && byVal.has(17)) {
      addCandidate([byVal.get(16)[0], byVal.get(17)[0]]);
    }

    return candidates;
  }

  // ==================== 跟牌候选 ====================
  if (lastAnalysis.type === HAND_TYPES.ROCKET) return [];

  const { type, mainValue, length } = lastAnalysis;

  if (type === HAND_TYPES.SINGLE) {
    for (const v of vals) {
      if (v > mainValue) addCandidate([byVal.get(v)[0]]);
    }
  } else if (type === HAND_TYPES.PAIR) {
    for (const v of vals) {
      if (v > mainValue && byVal.get(v).length >= 2) {
        addCandidate(byVal.get(v).slice(0, 2));
      }
    }
  } else if (type === HAND_TYPES.TRIPLE) {
    for (const v of vals) {
      if (v > mainValue && byVal.get(v).length >= 3) {
        addCandidate(byVal.get(v).slice(0, 3));
      }
    }
  } else if (type === HAND_TYPES.TRIPLE_ONE) {
    for (const v of vals) {
      if (v > mainValue && byVal.get(v).length >= 3) {
        const kick = pickSmartSingleKickers(byVal, vals, new Set([v]), 1);
        if (kick) addCandidate([...byVal.get(v).slice(0, 3), ...kick]);
      }
    }
  } else if (type === HAND_TYPES.TRIPLE_PAIR) {
    for (const v of vals) {
      if (v > mainValue && byVal.get(v).length >= 3) {
        const kick = pickSmartPairKickers(byVal, vals, new Set([v]), 1);
        if (kick) addCandidate([...byVal.get(v).slice(0, 3), ...kick]);
      }
    }
  } else if (type === HAND_TYPES.STRAIGHT) {
    const startMin = mainValue - length + 2;
    for (let s = startMin; s + length - 1 <= 14; s++) {
      const seq = [];
      let ok = true;
      for (let v = s; v < s + length; v++) {
        if (!byVal.has(v)) {
          ok = false;
          break;
        }
        seq.push(byVal.get(v)[0]);
      }
      if (ok) addCandidate(seq);
    }
  } else if (type === HAND_TYPES.DOUBLE_STRAIGHT) {
    const pCount = length / 2;
    const startMin = mainValue - pCount + 2;
    for (let s = startMin; s + pCount - 1 <= 14; s++) {
      const seq = [];
      let ok = true;
      for (let v = s; v < s + pCount; v++) {
        if (!byVal.has(v) || byVal.get(v).length < 2) {
          ok = false;
          break;
        }
        seq.push(...byVal.get(v).slice(0, 2));
      }
      if (ok) addCandidate(seq);
    }
  } else if (
    type === HAND_TYPES.AIRPLANE ||
    type === HAND_TYPES.AIRPLANE_SINGLE ||
    type === HAND_TYPES.AIRPLANE_PAIR
  ) {
    const unit = type === HAND_TYPES.AIRPLANE ? 3 : type === HAND_TYPES.AIRPLANE_SINGLE ? 4 : 5;
    const k = length / unit;
    const startMin = mainValue - k + 2;
    for (let s = startMin; s + k - 1 <= 14; s++) {
      const body = [];
      const ex = new Set();
      let ok = true;
      for (let v = s; v < s + k; v++) {
        if (!byVal.has(v) || byVal.get(v).length < 3) {
          ok = false;
          break;
        }
        body.push(...byVal.get(v).slice(0, 3));
        ex.add(v);
      }
      if (!ok) continue;
      if (type === HAND_TYPES.AIRPLANE) {
        addCandidate(body);
      } else if (type === HAND_TYPES.AIRPLANE_SINGLE) {
        const kick = pickSmartSingleKickers(byVal, vals, ex, k);
        if (kick) addCandidate([...body, ...kick]);
      } else {
        const kick = pickSmartPairKickers(byVal, vals, ex, k);
        if (kick) addCandidate([...body, ...kick]);
      }
    }
  } else if (type === HAND_TYPES.FOUR_TWO_SINGLE) {
    for (const v of vals) {
      if (v > mainValue && byVal.get(v).length === 4) {
        const kick = pickSmartSingleKickers(byVal, vals, new Set([v]), 2);
        if (kick) addCandidate([...byVal.get(v), ...kick]);
      }
    }
  } else if (type === HAND_TYPES.FOUR_TWO_PAIR) {
    for (const v of vals) {
      if (v > mainValue && byVal.get(v).length === 4) {
        const kick = pickSmartPairKickers(byVal, vals, new Set([v]), 2);
        if (kick) addCandidate([...byVal.get(v), ...kick]);
      }
    }
  }

  // 炸弹压制
  for (const v of vals) {
    if (byVal.get(v).length === 4) {
      if (type !== HAND_TYPES.BOMB || v > mainValue) {
        addCandidate([...byVal.get(v)]);
      }
    }
  }

  // 王炸压制
  if (byVal.has(16) && byVal.has(17)) {
    addCandidate([byVal.get(16)[0], byVal.get(17)[0]]);
  }

  return candidates;
}

/**
 * 叫分决策：综合大牌控制力与手牌整齐度（最少手数）
 */
export function decideAiBid(hand, currentMaxBid) {
  const evalRes = evaluateHand(hand);
  const cnt = countValues(hand);

  let power = 0;
  if (cnt[17] === 1) power += 4.5;
  if (cnt[16] === 1) power += 3.2;
  if (cnt[16] === 1 && cnt[17] === 1) power += 2.2; // 王炸额外加分
  power += cnt[15] * 2.2;
  power += cnt[14] * 0.65;

  for (let v = 3; v <= 15; v++) {
    if (cnt[v] === 4) power += 4.2;
  }

  // 17 张牌平均约 8.5 手；手数越少说明牌越整齐，越值得叫地主
  power += (8.5 - evalRes.turns) * 0.95;

  let wanted = 0;
  if (power >= 12.2) wanted = 3;
  else if (power >= 8.4) wanted = 2;
  else if (power >= 5.2) wanted = 1;

  return wanted > currentMaxBid ? wanted : 0;
}

/**
 * 核心出牌决策
 * context: {
 *   seatIndex, landlordSeat, isLandlord,
 *   nextSeat, prevSeat, seatCardCounts,
 *   lastPlay, isTeammateLast, playedCards
 * }
 */
export function decideAiPlay(hand, contextOrLastPlay, legacyTeammateFlag = false) {
  // 兼容旧签名与新 context 签名
  const ctx =
    contextOrLastPlay && typeof contextOrLastPlay === 'object' && 'seatIndex' in contextOrLastPlay
      ? contextOrLastPlay
      : {
          seatIndex: 0,
          landlordSeat: -1,
          isLandlord: false,
          nextSeat: 1,
          prevSeat: 2,
          seatCardCounts: [hand.length, 17, 17],
          lastPlay: contextOrLastPlay ? { seat: 1, analysis: contextOrLastPlay, cards: [] } : null,
          isTeammateLast: legacyTeammateFlag,
          playedCards: [],
        };

  const lastAnalysis = ctx.lastPlay ? ctx.lastPlay.analysis : null;
  const candidates = generateCandidates(hand, lastAnalysis);
  if (candidates.length === 0) return null;

  const beforeEval = evaluateHand(hand);
  const unknown = buildUnknownCounts(hand, ctx.playedCards);

  const oppSeats = ctx.isLandlord ? [ctx.nextSeat, ctx.prevSeat] : [ctx.landlordSeat];
  const minOppCards = Math.min(...oppSeats.map((s) => ctx.seatCardCounts[s] ?? 17));
  const oppHasOne = oppSeats.some((s) => ctx.seatCardCounts[s] === 1);
  const oppHasTwo = oppSeats.some((s) => ctx.seatCardCounts[s] === 2);

  const teammateSeat = ctx.isLandlord
    ? -1
    : ctx.nextSeat === ctx.landlordSeat
      ? ctx.prevSeat
      : ctx.nextSeat;
  const teammateCards = teammateSeat >= 0 ? (ctx.seatCardCounts[teammateSeat] ?? 17) : 99;

  const isUpperPeasant = !ctx.isLandlord && ctx.nextSeat === ctx.landlordSeat;
  const isLowerPeasant = !ctx.isLandlord && ctx.prevSeat === ctx.landlordSeat;
  const urgentDefense = minOppCards <= 2;
  const highPressure = minOppCards <= 4;

  // 1. 任何能直接出完获胜的牌立刻打出
  const instantWin = candidates.find((c) => c.cards.length === hand.length);
  if (instantWin) return instantWin.cards;

  // 2. 评估所有候选动作
  let bestMove = null;
  let bestScore = -Infinity;

  // 队友已经管住且地主刚刚“不出”（我是地主下家且上家是地主，lastPlay 是队友），除非能两手绝杀否则让队友走
  const landlordAlreadyPassedTeammate = ctx.isTeammateLast && isLowerPeasant;

  for (const cand of candidates) {
    const { cards, analysis } = cand;
    const usedIds = new Set(cards.map((c) => c.id));
    const remaining = hand.filter((c) => !usedIds.has(c.id));
    const afterEval = evaluateHand(remaining);
    const remDirect = analyzeHand(remaining);
    const highestNow = isHighestSameType(analysis, unknown);
    const isBombOrRocket =
      analysis.type === HAND_TYPES.BOMB || analysis.type === HAND_TYPES.ROCKET;

    // 两手绝杀检测：打完这手最大牌后，剩余手牌本身是一手合法牌！
    if (remDirect && (highestNow || isBombOrRocket)) {
      const killerScore = 5000 + (isBombOrRocket ? 100 : 0) + cards.length * 10;
      if (killerScore > bestScore) {
        bestScore = killerScore;
        bestMove = cards;
      }
      continue;
    }

    // 如果地主已经过牌放行队友，或队友仅剩 1~2 张，绝不抢队友牌权
    if (ctx.isTeammateLast && (landlordAlreadyPassedTeammate || teammateCards <= 2)) {
      continue;
    }

    // 基础结构收益：出掉一手牌后剩余手牌代价降得越多越好（拆炸弹/拆顺子会大幅扣分）
    const structGain = beforeEval.cost - afterEval.cost;
    let score = structGain * 2.1;

    if (!lastAnalysis) {
      // ==================== 首发策略 ====================
      score += cards.length * 1.45;
      score -= (analysis.mainValue - 7) * 1.05;

      // 优先清理组合牌（顺子 / 连对 / 飞机 / 三带），减少手上散牌
      if (
        analysis.type === HAND_TYPES.STRAIGHT ||
        analysis.type === HAND_TYPES.DOUBLE_STRAIGHT ||
        analysis.type === HAND_TYPES.AIRPLANE ||
        analysis.type === HAND_TYPES.AIRPLANE_SINGLE ||
        analysis.type === HAND_TYPES.AIRPLANE_PAIR
      ) {
        score += 7.5;
      } else if (
        analysis.type === HAND_TYPES.TRIPLE_ONE ||
        analysis.type === HAND_TYPES.TRIPLE_PAIR
      ) {
        score += 5.0;
      }

      // 首发尽量不白丢炸弹/王炸（除非只剩 1 手收尾）
      if (isBombOrRocket && afterEval.turns > 1) {
        score -= 48;
      }

      // 前中期首发尽量留住 2 和大小王做牌权控制
      if (
        analysis.type === HAND_TYPES.SINGLE &&
        analysis.mainValue >= 15 &&
        afterEval.turns > 2 &&
        !oppHasOne
      ) {
        score -= 14;
      }
      if (analysis.type === HAND_TYPES.PAIR && analysis.mainValue === 15 && afterEval.turns > 2) {
        score -= 12;
      }

      // 农民精准喂牌：队友报单送最小单张，队友报双送最小对子
      if (!ctx.isLandlord && teammateCards === 1) {
        if (analysis.type === HAND_TYPES.SINGLE) {
          score += 56 - analysis.mainValue * 2.4;
        }
      } else if (!ctx.isLandlord && teammateCards === 2) {
        if (analysis.type === HAND_TYPES.PAIR) {
          score += 46 - analysis.mainValue * 2.1;
        }
      }

      // 防对手报单：有对手仅剩 1 张时，尽量不出单张；实在只能出单张则顶最大单张！
      if (oppHasOne && !(!ctx.isLandlord && teammateCards === 1 && ctx.nextSeat === teammateSeat)) {
        if (analysis.type === HAND_TYPES.SINGLE) {
          score -= 44;
          score += analysis.mainValue * 3.8; // 反转：单张越大越好（顶大）
        } else {
          score += 18;
        }
      }

      // 防对手报双：有对手仅剩 2 张时，避开小对子
      if (oppHasTwo && !(!ctx.isLandlord && teammateCards === 2 && ctx.nextSeat === teammateSeat)) {
        if (analysis.type === HAND_TYPES.PAIR && analysis.mainValue < 13) {
          score -= 24;
          score += analysis.mainValue * 1.6;
        }
      }

      // 地主上家（守门员）首发策略：地主牌少时尽量不给地主送小单张
      if (isUpperPeasant && ctx.seatCardCounts[ctx.landlordSeat] <= 6) {
        if (analysis.type === HAND_TYPES.SINGLE && analysis.mainValue <= 9) {
          score -= 14;
        }
      }

      if (remDirect) score += 28;
    } else {
      // ==================== 跟牌 / 管牌策略 ====================
      const valDiff = analysis.mainValue - lastAnalysis.mainValue;
      score -= valDiff * 0.95;

      // 残局只剩最后一手时积极抢牌权
      if (remDirect) score += 32;
      if (highestNow && afterEval.turns <= 2) score += 18;

      if (ctx.isTeammateLast) {
        // 队友刚刚出牌，我处于地主上家（门板位）
        const lastVal = lastAnalysis.mainValue;
        const lastIsStrong =
          lastAnalysis.type === HAND_TYPES.BOMB ||
          lastAnalysis.type === HAND_TYPES.ROCKET ||
          (lastAnalysis.type === HAND_TYPES.SINGLE && lastVal >= 12) ||
          (lastAnalysis.type === HAND_TYPES.PAIR && lastVal >= 11) ||
          (lastAnalysis.type !== HAND_TYPES.SINGLE &&
            lastAnalysis.type !== HAND_TYPES.PAIR &&
            lastVal >= 10);

        if (lastIsStrong || teammateCards <= 4) {
          // 队友牌已经够大或队友快跑完，绝不压队友
          score -= 55;
        } else if (isUpperPeasant && lastAnalysis.type === HAND_TYPES.SINGLE && lastVal <= 9) {
          // 守门员顶牌：队友出小单张、下家是地主，用 J/Q/K/A 顶住地主！
          if (analysis.type === HAND_TYPES.SINGLE && analysis.mainValue >= 11 && analysis.mainValue <= 14) {
            score += 22;
          } else if (analysis.type === HAND_TYPES.SINGLE && analysis.mainValue <= 10) {
            score -= 18; // 不要拿小牌跟小牌，白送地主过牌
          } else if (analysis.mainValue >= 15 && !urgentDefense) {
            score -= 22;
          }
        } else {
          // 其他队友出牌，默认偏向让队友继续控场
          score -= 20;
        }
      } else {
        // 对手出的牌
        // 若下家是对手且报单，跟单张必须顶大牌！
        if (
          analysis.type === HAND_TYPES.SINGLE &&
          oppSeats.includes(ctx.nextSeat) &&
          ctx.seatCardCounts[ctx.nextSeat] === 1
        ) {
          score += analysis.mainValue * 3.0;
        }

        // 前中期不要随便用大小王压对手小单张
        if (
          analysis.type === HAND_TYPES.SINGLE &&
          analysis.mainValue >= 16 &&
          lastAnalysis.mainValue <= 11 &&
          !urgentDefense &&
          afterEval.turns > 3
        ) {
          score -= 16;
        }
      }

      // 炸弹 / 王炸使用克制与时机判断
      if (isBombOrRocket) {
        const oppPlayedBomb = lastAnalysis.type === HAND_TYPES.BOMB;
        if (ctx.isTeammateLast) {
          score -= 80; // 绝不炸队友
        } else if (afterEval.turns <= 2) {
          score += 24; // 炸完能直接控场赢下
        } else if (urgentDefense) {
          score += 20; // 对手报单/报双，果断炸！
        } else if (oppPlayedBomb && highPressure) {
          score += 8;
        } else if (highPressure && ctx.lastPlay.cards.length >= 4) {
          score -= 4;
        } else {
          // 前中期对手牌还很多，先憋着炸弹
          score -= 34;
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestMove = cards;
    }
  }

  // 首发必须出牌
  if (!lastAnalysis) {
    return bestMove || candidates[0].cards;
  }

  // 跟牌时决定“出牌”还是“不出”
  if (!bestMove) return null;

  let passThreshold;
  if (ctx.isTeammateLast) {
    passThreshold = 12; // 队友牌权时，除非门板顶牌收益高或快赢，否则过牌
  } else if (urgentDefense) {
    passThreshold = -90; // 对手仅剩 1~2 张，拼死也要管
  } else if (highPressure) {
    passThreshold = -34; // 对手 <= 4 张，积极管牌
  } else {
    passThreshold = -8; // 常规对局：不严重拆散牌型就管，否则战略过牌
  }

  return bestScore >= passThreshold ? bestMove : null;
}
