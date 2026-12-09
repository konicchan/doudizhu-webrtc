/**
 * 三人斗地主牌型判定、大小比较与智能提示引擎
 */

export const SUITS = [
  { key: 'S', symbol: '♠', color: 'black' },
  { key: 'H', symbol: '♥', color: 'red' },
  { key: 'C', symbol: '♣', color: 'black' },
  { key: 'D', symbol: '♦', color: 'red' },
];

export const RANKS = [
  { label: '3', value: 3 },
  { label: '4', value: 4 },
  { label: '5', value: 5 },
  { label: '6', value: 6 },
  { label: '7', value: 7 },
  { label: '8', value: 8 },
  { label: '9', value: 9 },
  { label: '10', value: 10 },
  { label: 'J', value: 11 },
  { label: 'Q', value: 12 },
  { label: 'K', value: 13 },
  { label: 'A', value: 14 },
  { label: '2', value: 15 },
];

export const HAND_TYPES = {
  SINGLE: 'SINGLE',
  PAIR: 'PAIR',
  TRIPLE: 'TRIPLE',
  TRIPLE_ONE: 'TRIPLE_ONE',
  TRIPLE_PAIR: 'TRIPLE_PAIR',
  STRAIGHT: 'STRAIGHT',
  DOUBLE_STRAIGHT: 'DOUBLE_STRAIGHT',
  AIRPLANE: 'AIRPLANE',
  AIRPLANE_SINGLE: 'AIRPLANE_SINGLE',
  AIRPLANE_PAIR: 'AIRPLANE_PAIR',
  FOUR_TWO_SINGLE: 'FOUR_TWO_SINGLE',
  FOUR_TWO_PAIR: 'FOUR_TWO_PAIR',
  BOMB: 'BOMB',
  ROCKET: 'ROCKET',
};

export const HAND_TYPE_LABELS = {
  SINGLE: '单张',
  PAIR: '对子',
  TRIPLE: '三张',
  TRIPLE_ONE: '三带一',
  TRIPLE_PAIR: '三带二',
  STRAIGHT: '顺子',
  DOUBLE_STRAIGHT: '连对',
  AIRPLANE: '飞机',
  AIRPLANE_SINGLE: '飞机带单',
  AIRPLANE_PAIR: '飞机带对',
  FOUR_TWO_SINGLE: '四带二',
  FOUR_TWO_PAIR: '四带两对',
  BOMB: '炸弹',
  ROCKET: '王炸',
};

export function createDeck() {
  const deck = [];
  let id = 1;
  for (const r of RANKS) {
    for (const s of SUITS) {
      deck.push({
        id: id++,
        suit: s.key,
        symbol: s.symbol,
        color: s.color,
        label: r.label,
        value: r.value,
      });
    }
  }
  deck.push({ id: id++, suit: 'J1', symbol: '🃏', color: 'joker-small', label: '小王', value: 16 });
  deck.push({ id: id++, suit: 'J2', symbol: '👑', color: 'joker-big', label: '大王', value: 17 });
  return deck;
}

export function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function sortCards(cards) {
  const suitOrder = { J2: 5, J1: 4, S: 3, H: 2, C: 1, D: 0 };
  return [...cards].sort((a, b) => {
    if (b.value !== a.value) return b.value - a.value;
    return (suitOrder[b.suit] || 0) - (suitOrder[a.suit] || 0);
  });
}

function countByValue(cards) {
  const map = new Map();
  for (const c of cards) {
    map.set(c.value, (map.get(c.value) || 0) + 1);
  }
  return map;
}

function isConsecutive(vals) {
  for (let i = 1; i < vals.length; i++) {
    if (vals[i] !== vals[i - 1] + 1) return false;
  }
  return true;
}

/**
 * 找到长度为 k、最大牌 <= 14 (A) 的最大连续三张序列，返回其最大点数（未找到返回 null）
 */
function findMaxConsecutiveRun(sortedVals, k) {
  const valid = sortedVals.filter((v) => v <= 14);
  if (valid.length < k) return null;
  let bestMax = null;
  for (let i = 0; i <= valid.length - k; i++) {
    const slice = valid.slice(i, i + k);
    if (isConsecutive(slice)) {
      bestMax = slice[slice.length - 1];
    }
  }
  return bestMax;
}

/**
 * 识别牌型，不合法返回 null
 * 返回 { type, mainValue, length, cards }
 */
export function analyzeHand(cards) {
  if (!cards || cards.length === 0) return null;
  const n = cards.length;
  const counts = countByValue(cards);
  const values = Array.from(counts.keys()).sort((a, b) => a - b);
  const freqEntries = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0] - b[0]);

  // 1. 单张
  if (n === 1) {
    return { type: HAND_TYPES.SINGLE, mainValue: values[0], length: 1 };
  }

  // 2. 王炸 / 对子
  if (n === 2) {
    if (values.length === 2 && values[0] === 16 && values[1] === 17) {
      return { type: HAND_TYPES.ROCKET, mainValue: 17, length: 2 };
    }
    if (values.length === 1) {
      return { type: HAND_TYPES.PAIR, mainValue: values[0], length: 2 };
    }
    return null;
  }

  // 3. 三张
  if (n === 3) {
    if (values.length === 1) {
      return { type: HAND_TYPES.TRIPLE, mainValue: values[0], length: 3 };
    }
    return null;
  }

  // 4. 炸弹 / 三带一
  if (n === 4) {
    if (values.length === 1) {
      return { type: HAND_TYPES.BOMB, mainValue: values[0], length: 4 };
    }
    if (freqEntries[0][1] === 3) {
      return { type: HAND_TYPES.TRIPLE_ONE, mainValue: freqEntries[0][0], length: 4 };
    }
    return null;
  }

  // 5. 三带二
  if (n === 5 && freqEntries.length === 2 && freqEntries[0][1] === 3 && freqEntries[1][1] === 2) {
    return { type: HAND_TYPES.TRIPLE_PAIR, mainValue: freqEntries[0][0], length: 5 };
  }

  // 6. 顺子 (n >= 5, 全部单张, 连续, 最大 <= A)
  if (n >= 5 && values.length === n && values[n - 1] <= 14 && isConsecutive(values)) {
    return { type: HAND_TYPES.STRAIGHT, mainValue: values[n - 1], length: n };
  }

  // 7. 连对 (n >= 6 且偶数, 全部为对子, 连续, 最大 <= A)
  if (
    n >= 6 &&
    n % 2 === 0 &&
    values.length === n / 2 &&
    values[values.length - 1] <= 14 &&
    freqEntries.every(([, c]) => c === 2) &&
    isConsecutive(values)
  ) {
    return { type: HAND_TYPES.DOUBLE_STRAIGHT, mainValue: values[values.length - 1], length: n };
  }

  // 8. 飞机不带 (n >= 6 且 3 的倍数, 全部三张, 连续, 最大 <= A)
  if (
    n >= 6 &&
    n % 3 === 0 &&
    values.length === n / 3 &&
    values[values.length - 1] <= 14 &&
    freqEntries.every(([, c]) => c === 3) &&
    isConsecutive(values)
  ) {
    return { type: HAND_TYPES.AIRPLANE, mainValue: values[values.length - 1], length: n };
  }

  // 9. 四带二单 (6张)
  if (n === 6 && freqEntries[0][1] === 4) {
    return { type: HAND_TYPES.FOUR_TWO_SINGLE, mainValue: freqEntries[0][0], length: 6 };
  }

  // 10. 四带两对 (8张)
  if (n === 8 && freqEntries[0][1] === 4) {
    const rest = freqEntries.slice(1);
    if (rest.every(([, c]) => c === 2 || c === 4)) {
      return { type: HAND_TYPES.FOUR_TWO_PAIR, mainValue: freqEntries[0][0], length: 8 };
    }
  }

  // 11. 飞机带单 (4*k 张, k >= 2)
  if (n >= 8 && n % 4 === 0) {
    const k = n / 4;
    const tripleVals = values.filter((v) => counts.get(v) >= 3);
    const bestMax = findMaxConsecutiveRun(tripleVals, k);
    if (bestMax !== null) {
      return { type: HAND_TYPES.AIRPLANE_SINGLE, mainValue: bestMax, length: n };
    }
  }

  // 12. 飞机带对 (5*k 张, k >= 2)
  if (n >= 10 && n % 5 === 0) {
    const k = n / 5;
    const tripleVals = values.filter((v) => counts.get(v) >= 3 && v <= 14);
    for (let i = tripleVals.length - k; i >= 0; i--) {
      const slice = tripleVals.slice(i, i + k);
      if (isConsecutive(slice)) {
        const rem = new Map(counts);
        for (const v of slice) {
          rem.set(v, rem.get(v) - 3);
        }
        let allPairs = true;
        for (const [, c] of rem.entries()) {
          if (c % 2 !== 0) {
            allPairs = false;
            break;
          }
        }
        if (allPairs) {
          return { type: HAND_TYPES.AIRPLANE_PAIR, mainValue: slice[slice.length - 1], length: n };
        }
      }
    }
  }

  return null;
}

/**
 * 判断 playAnalysis 是否能压过 lastAnalysis
 */
export function canBeat(playAnalysis, lastAnalysis) {
  if (!playAnalysis) return false;
  if (!lastAnalysis) return true;
  if (lastAnalysis.type === HAND_TYPES.ROCKET) return false;
  if (playAnalysis.type === HAND_TYPES.ROCKET) return true;
  if (playAnalysis.type === HAND_TYPES.BOMB && lastAnalysis.type !== HAND_TYPES.BOMB) {
    return true;
  }
  if (playAnalysis.type !== lastAnalysis.type) return false;
  if (playAnalysis.length !== lastAnalysis.length) return false;
  return playAnalysis.mainValue > lastAnalysis.mainValue;
}

/**
 * 智能提示：找出手牌中所有可以压过 lastPlay 的合法组合（按从小到大排序）
 * 如果 lastPlay 为空，则返回推荐的首发组合
 */
export function findHints(hand, lastPlay) {
  const byVal = new Map();
  for (const c of hand) {
    if (!byVal.has(c.value)) byVal.set(c.value, []);
    byVal.get(c.value).push(c);
  }
  const vals = Array.from(byVal.keys()).sort((a, b) => a - b);
  const results = [];

  // 首发：优先按最小牌给出常见出牌建议
  if (!lastPlay) {
    // 顺子优先检测（长度 >= 5）
    const straightRun = findLongestStraight(vals, byVal);
    if (straightRun) results.push(straightRun);

    // 三带一 / 三带二 / 三张
    for (const v of vals) {
      if (byVal.get(v).length === 3) {
        const singleKicker = vals.find((k) => k !== v && byVal.get(k).length === 1);
        const pairKicker = vals.find((k) => k !== v && byVal.get(k).length === 2);
        if (singleKicker !== undefined) {
          results.push([...byVal.get(v), byVal.get(singleKicker)[0]]);
        } else if (pairKicker !== undefined) {
          results.push([...byVal.get(v), ...byVal.get(pairKicker)]);
        } else {
          results.push([...byVal.get(v)]);
        }
      }
    }
    // 对子
    for (const v of vals) {
      if (byVal.get(v).length === 2) results.push([...byVal.get(v)]);
    }
    // 单张
    for (const v of vals) {
      if (byVal.get(v).length === 1) results.push([byVal.get(v)[0]]);
    }
    // 兜底任意最小牌
    if (results.length === 0 && vals.length > 0) {
      results.push([byVal.get(vals[0])[0]]);
    }
    return results;
  }

  if (lastPlay.type === HAND_TYPES.ROCKET) return [];

  const targetType = lastPlay.type;
  const targetVal = lastPlay.mainValue;
  const targetLen = lastPlay.length;

  // 同牌型压制
  if (targetType === HAND_TYPES.SINGLE) {
    for (const v of vals) {
      if (v > targetVal) results.push([byVal.get(v)[0]]);
    }
  } else if (targetType === HAND_TYPES.PAIR) {
    for (const v of vals) {
      if (v > targetVal && byVal.get(v).length >= 2) {
        results.push(byVal.get(v).slice(0, 2));
      }
    }
  } else if (targetType === HAND_TYPES.TRIPLE) {
    for (const v of vals) {
      if (v > targetVal && byVal.get(v).length >= 3) {
        results.push(byVal.get(v).slice(0, 3));
      }
    }
  } else if (targetType === HAND_TYPES.TRIPLE_ONE) {
    for (const v of vals) {
      if (v > targetVal && byVal.get(v).length >= 3) {
        const kickerVal = vals.find((k) => k !== v && byVal.get(k).length === 1) ?? vals.find((k) => k !== v);
        if (kickerVal !== undefined) {
          results.push([...byVal.get(v).slice(0, 3), byVal.get(kickerVal)[0]]);
        }
      }
    }
  } else if (targetType === HAND_TYPES.TRIPLE_PAIR) {
    for (const v of vals) {
      if (v > targetVal && byVal.get(v).length >= 3) {
        const kickerVal = vals.find((k) => k !== v && byVal.get(k).length >= 2);
        if (kickerVal !== undefined) {
          results.push([...byVal.get(v).slice(0, 3), ...byVal.get(kickerVal).slice(0, 2)]);
        }
      }
    }
  } else if (targetType === HAND_TYPES.STRAIGHT) {
    const startMin = targetVal - targetLen + 2;
    for (let start = startMin; start + targetLen - 1 <= 14; start++) {
      const seq = [];
      let ok = true;
      for (let v = start; v < start + targetLen; v++) {
        if (!byVal.has(v)) { ok = false; break; }
        seq.push(byVal.get(v)[0]);
      }
      if (ok) results.push(seq);
    }
  } else if (targetType === HAND_TYPES.DOUBLE_STRAIGHT) {
    const pairsCount = targetLen / 2;
    const startMin = targetVal - pairsCount + 2;
    for (let start = startMin; start + pairsCount - 1 <= 14; start++) {
      const seq = [];
      let ok = true;
      for (let v = start; v < start + pairsCount; v++) {
        if (!byVal.has(v) || byVal.get(v).length < 2) { ok = false; break; }
        seq.push(...byVal.get(v).slice(0, 2));
      }
      if (ok) results.push(seq);
    }
  } else if (
    targetType === HAND_TYPES.AIRPLANE ||
    targetType === HAND_TYPES.AIRPLANE_SINGLE ||
    targetType === HAND_TYPES.AIRPLANE_PAIR
  ) {
    const unit = targetType === HAND_TYPES.AIRPLANE ? 3 : targetType === HAND_TYPES.AIRPLANE_SINGLE ? 4 : 5;
    const k = targetLen / unit;
    const startMin = targetVal - k + 2;
    for (let start = startMin; start + k - 1 <= 14; start++) {
      const body = [];
      const usedSet = new Set();
      let ok = true;
      for (let v = start; v < start + k; v++) {
        if (!byVal.has(v) || byVal.get(v).length < 3) { ok = false; break; }
        body.push(...byVal.get(v).slice(0, 3));
        usedSet.add(v);
      }
      if (!ok) continue;
      if (targetType === HAND_TYPES.AIRPLANE) {
        results.push(body);
      } else if (targetType === HAND_TYPES.AIRPLANE_SINGLE) {
        const kickers = hand.filter((c) => !usedSet.has(c.value)).slice(0, k);
        if (kickers.length === k) results.push([...body, ...kickers]);
      } else {
        const pairKickers = [];
        for (const v of vals) {
          if (!usedSet.has(v) && byVal.get(v).length >= 2) {
            pairKickers.push(...byVal.get(v).slice(0, 2));
            if (pairKickers.length === k * 2) break;
          }
        }
        if (pairKickers.length === k * 2) results.push([...body, ...pairKickers]);
      }
    }
  }

  // 炸弹压制
  for (const v of vals) {
    if (byVal.get(v).length === 4) {
      if (targetType !== HAND_TYPES.BOMB || v > targetVal) {
        results.push([...byVal.get(v)]);
      }
    }
  }

  // 王炸压制
  if (byVal.has(16) && byVal.has(17)) {
    results.push([byVal.get(16)[0], byVal.get(17)[0]]);
  }

  return results;
}

function findLongestStraight(vals, byVal) {
  const valid = vals.filter((v) => v <= 14);
  let best = [];
  let cur = [];
  for (const v of valid) {
    if (cur.length === 0 || v === cur[cur.length - 1] + 1) {
      cur.push(v);
    } else {
      if (cur.length > best.length) best = [...cur];
      cur = [v];
    }
  }
  if (cur.length > best.length) best = [...cur];
  if (best.length >= 5) {
    return best.map((v) => byVal.get(v)[0]);
  }
  return null;
}
