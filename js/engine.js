/**
 * 三人斗地主权威状态机（运行于房主端或单机模式）
 */

import {
  HAND_TYPES,
  HAND_TYPE_LABELS,
  analyzeHand,
  canBeat,
  createDeck,
  shuffle,
  sortCards,
} from './rules.js';
import { decideAiBid, decideAiPlay } from './ai.js';

export class GameEngine {
  constructor(onStateChange) {
    this.onStateChange = onStateChange; // (eventInfo) => void
    this.aiTimer = null;
    this.resetAll();
  }

  resetAll() {
    this._clearAiTimer();
    this.phase = 'LOBBY'; // LOBBY | BIDDING | PLAYING | GAME_OVER
    this.seats = [null, null, null]; // { index, name, isAI, peerId, score, hand, lastAction, bid }
    this.bottomCards = [];
    this.playedCards = [];
    this.landlordSeat = -1;
    this.currentTurn = 0;
    this.bidStartSeat = 0;
    this.bidCount = 0;
    this.highestBid = 0;
    this.highestBidder = -1;
    this.baseScore = 0;
    this.multiplier = 1;
    this.lastPlay = null; // { seat, cards, analysis }
    this.passStreak = 0;
    this.landlordPlayCount = 0;
    this.peasantPlayCount = 0;
    this.winnerInfo = null;
    this.bannerEvent = null;
  }

  _clearAiTimer() {
    if (this.aiTimer) {
      clearTimeout(this.aiTimer);
      this.aiTimer = null;
    }
  }

  addPlayer({ name, peerId = null, isAI = false, seatIndex = -1 }) {
    let idx = seatIndex;
    if (idx === -1) {
      idx = this.seats.findIndex((s) => s === null);
    }
    if (idx === -1 || this.seats[idx] !== null) return -1;

    this.seats[idx] = {
      index: idx,
      name: name || `玩家${idx + 1}`,
      isAI,
      peerId,
      score: 0,
      hand: [],
      lastAction: null, // { type: 'BID'|'PLAY'|'PASS', label, cards }
      bid: -1,
    };
    this._emit({ type: 'SEAT_UPDATE' });
    return idx;
  }

  removePlayerByPeer(peerId) {
    const idx = this.seats.findIndex((s) => s && s.peerId === peerId);
    if (idx === -1) return -1;
    const removed = this.seats[idx];
    if (this.phase === 'LOBBY') {
      this.seats[idx] = null;
    } else {
      // 对局中掉线则由 AI 自动托管，防止卡死
      removed.isAI = true;
      removed.peerId = null;
      removed.name = `${removed.name}(托管)`;
      this._scheduleAiIfNeeded();
    }
    this._emit({ type: 'PLAYER_LEFT', name: removed.name });
    return idx;
  }

  fillEmptySeatsWithAI() {
    const botNames = ['机器人·发哥', '机器人·星仔', '机器人·刀仔'];
    for (let i = 0; i < 3; i++) {
      if (!this.seats[i]) {
        this.addPlayer({ name: botNames[i], isAI: true, seatIndex: i });
      }
    }
  }

  isFull() {
    return this.seats.every((s) => s !== null);
  }

  startRound() {
    if (!this.isFull()) return false;
    this._clearAiTimer();

    const deck = shuffle(createDeck());
    this.seats[0].hand = sortCards(deck.slice(0, 17));
    this.seats[1].hand = sortCards(deck.slice(17, 34));
    this.seats[2].hand = sortCards(deck.slice(34, 51));
    this.bottomCards = sortCards(deck.slice(51, 54));
    this.playedCards = [];

    for (const s of this.seats) {
      s.lastAction = null;
      s.bid = -1;
    }

    this.phase = 'BIDDING';
    this.landlordSeat = -1;
    this.bidStartSeat = Math.floor(Math.random() * 3);
    this.currentTurn = this.bidStartSeat;
    this.bidCount = 0;
    this.highestBid = 0;
    this.highestBidder = -1;
    this.baseScore = 0;
    this.multiplier = 1;
    this.lastPlay = null;
    this.passStreak = 0;
    this.landlordPlayCount = 0;
    this.peasantPlayCount = 0;
    this.winnerInfo = null;
    this.bannerEvent = null;

    this._emit({ type: 'ROUND_START' });
    this._scheduleAiIfNeeded();
    return true;
  }

  handleBid(seatIndex, bidValue) {
    if (this.phase !== 'BIDDING' || seatIndex !== this.currentTurn) return false;
    if (![0, 1, 2, 3].includes(bidValue)) return false;
    if (bidValue > 0 && bidValue <= this.highestBid) return false;

    this._clearAiTimer();
    const seat = this.seats[seatIndex];
    seat.bid = bidValue;
    seat.lastAction = {
      type: 'BID',
      label: bidValue === 0 ? '不叫' : `叫 ${bidValue} 分`,
      cards: [],
    };

    if (bidValue > this.highestBid) {
      this.highestBid = bidValue;
      this.highestBidder = seatIndex;
    }
    this.bidCount += 1;

    // 叫 3 分直接成为地主
    if (bidValue === 3) {
      this._finalizeLandlord(seatIndex, 3);
      return true;
    }

    // 三人都叫完
    if (this.bidCount >= 3) {
      if (this.highestBidder === -1) {
        // 无人叫地主，重新发牌
        this.bannerEvent = { text: '无人叫地主，重新发牌！', ts: Date.now() };
        this._emit({ type: 'REDEAL' });
        setTimeout(() => this.startRound(), 1100);
        return true;
      }
      this._finalizeLandlord(this.highestBidder, this.highestBid);
      return true;
    }

    this.currentTurn = (this.currentTurn + 1) % 3;
    this._emit({ type: 'BID', seatIndex, bidValue });
    this._scheduleAiIfNeeded();
    return true;
  }

  _finalizeLandlord(landlordIdx, baseScore) {
    this.landlordSeat = landlordIdx;
    this.baseScore = baseScore;
    this.phase = 'PLAYING';
    this.currentTurn = landlordIdx;

    // 底牌归地主
    this.seats[landlordIdx].hand = sortCards([
      ...this.seats[landlordIdx].hand,
      ...this.bottomCards,
    ]);
    for (const s of this.seats) {
      s.lastAction = null;
    }

    this.bannerEvent = {
      text: `${this.seats[landlordIdx].name} 成为地主！`,
      ts: Date.now(),
    };
    this._emit({ type: 'LANDLORD_SET', landlordIdx, baseScore });
    this._scheduleAiIfNeeded();
  }

  handlePlay(seatIndex, cardIds) {
    if (this.phase !== 'PLAYING' || seatIndex !== this.currentTurn) {
      return { ok: false, reason: '还没轮到你出牌' };
    }
    const seat = this.seats[seatIndex];
    const idSet = new Set(cardIds);
    const chosen = seat.hand.filter((c) => idSet.has(c.id));
    if (chosen.length !== cardIds.length || chosen.length === 0) {
      return { ok: false, reason: '所选牌无效' };
    }

    const analysis = analyzeHand(chosen);
    if (!analysis) {
      return { ok: false, reason: '不符合斗地主牌型规则' };
    }

    const isLeading = !this.lastPlay || this.lastPlay.seat === seatIndex;
    if (!isLeading && !canBeat(analysis, this.lastPlay.analysis)) {
      return { ok: false, reason: '必须大过上家的牌' };
    }

    this._clearAiTimer();

    // 移除手牌并记入已出牌历史（供 AI 记牌判断通天大牌）
    seat.hand = seat.hand.filter((c) => !idSet.has(c.id));
    const sortedPlayed = sortCards(chosen);
    this.playedCards.push(...sortedPlayed);

    seat.lastAction = {
      type: 'PLAY',
      label: HAND_TYPE_LABELS[analysis.type] || '',
      cards: sortedPlayed,
    };

    if (seatIndex === this.landlordSeat) this.landlordPlayCount += 1;
    else this.peasantPlayCount += 1;

    // 炸弹或王炸翻倍
    this.bannerEvent = null;
    if (analysis.type === HAND_TYPES.BOMB) {
      this.multiplier *= 2;
      this.bannerEvent = { text: '💣 炸弹！倍数 ×2', ts: Date.now() };
    } else if (analysis.type === HAND_TYPES.ROCKET) {
      this.multiplier *= 2;
      this.bannerEvent = { text: '🚀 王炸！倍数 ×2', ts: Date.now() };
    }

    this.lastPlay = { seat: seatIndex, cards: sortedPlayed, analysis };
    this.passStreak = 0;

    // 检查是否获胜
    if (seat.hand.length === 0) {
      this._finishRound(seatIndex);
      return { ok: true };
    }

    this.currentTurn = (this.currentTurn + 1) % 3;
    // 清空下一位玩家上一轮桌面展示，便于看清当前轮次
    this.seats[this.currentTurn].lastAction = null;

    this._emit({ type: 'PLAY', seatIndex, analysis });
    this._scheduleAiIfNeeded();
    return { ok: true };
  }

  handlePass(seatIndex) {
    if (this.phase !== 'PLAYING' || seatIndex !== this.currentTurn) {
      return { ok: false, reason: '还没轮到你' };
    }
    const isLeading = !this.lastPlay || this.lastPlay.seat === seatIndex;
    if (isLeading) {
      return { ok: false, reason: '当前由你首发，不能不出' };
    }

    this._clearAiTimer();
    this.seats[seatIndex].lastAction = { type: 'PASS', label: '不出', cards: [] };
    this.passStreak += 1;
    this.bannerEvent = null;

    this.currentTurn = (this.currentTurn + 1) % 3;
    if (this.passStreak >= 2) {
      // 回到上次出牌者，开启新一轮首发
      this.lastPlay = null;
      this.passStreak = 0;
      for (const s of this.seats) {
        s.lastAction = null;
      }
    } else {
      this.seats[this.currentTurn].lastAction = null;
    }

    this._emit({ type: 'PASS', seatIndex });
    this._scheduleAiIfNeeded();
    return { ok: true };
  }

  _finishRound(winnerSeat) {
    this.phase = 'GAME_OVER';
    const landlordWon = winnerSeat === this.landlordSeat;

    // 春天 / 反春天判定
    let springText = '';
    if (landlordWon && this.peasantPlayCount === 0) {
      this.multiplier *= 2;
      springText = '（春天 ×2）';
    } else if (!landlordWon && this.landlordPlayCount <= 1) {
      this.multiplier *= 2;
      springText = '（反春天 ×2）';
    }

    const unitScore = this.baseScore * this.multiplier;
    const deltas = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      if (i === this.landlordSeat) {
        deltas[i] = landlordWon ? unitScore * 2 : -unitScore * 2;
      } else {
        deltas[i] = landlordWon ? -unitScore : unitScore;
      }
      this.seats[i].score += deltas[i];
    }

    this.winnerInfo = {
      winnerSeat,
      landlordWon,
      baseScore: this.baseScore,
      multiplier: this.multiplier,
      springText,
      deltas,
    };

    this._emit({ type: 'GAME_OVER', winnerInfo: this.winnerInfo });
  }

  _scheduleAiIfNeeded() {
    if (this.phase !== 'BIDDING' && this.phase !== 'PLAYING') return;
    const seat = this.seats[this.currentTurn];
    if (!seat || !seat.isAI) return;

    this._clearAiTimer();
    this.aiTimer = setTimeout(() => {
      if (this.phase === 'BIDDING') {
        const bid = decideAiBid(seat.hand, this.highestBid);
        this.handleBid(seat.index, bid);
      } else if (this.phase === 'PLAYING') {
        const isLeading = !this.lastPlay || this.lastPlay.seat === seat.index;
        const isTeammateLast =
          !isLeading &&
          seat.index !== this.landlordSeat &&
          this.lastPlay.seat !== this.landlordSeat;

        const aiContext = {
          seatIndex: seat.index,
          landlordSeat: this.landlordSeat,
          isLandlord: seat.index === this.landlordSeat,
          nextSeat: (seat.index + 1) % 3,
          prevSeat: (seat.index + 2) % 3,
          seatCardCounts: this.seats.map((s) => (s ? s.hand.length : 0)),
          lastPlay: isLeading ? null : this.lastPlay,
          isTeammateLast,
          playedCards: this.playedCards,
        };

        const chosen = decideAiPlay(seat.hand, aiContext);
        if (chosen && chosen.length > 0) {
          const res = this.handlePlay(seat.index, chosen.map((c) => c.id));
          if (!res.ok) {
            // 兜底保护：若异常则尝试过牌或出最小单张
            if (!isLeading) this.handlePass(seat.index);
            else if (seat.hand.length > 0) this.handlePlay(seat.index, [seat.hand[seat.hand.length - 1].id]);
          }
        } else {
          this.handlePass(seat.index);
        }
      }
    }, 780);
  }

  /**
   * 为指定座位生成脱敏快照（仅包含该玩家自己的手牌）
   */
  getStateForSeat(mySeatIndex) {
    return {
      phase: this.phase,
      mySeat: mySeatIndex,
      landlordSeat: this.landlordSeat,
      currentTurn: this.currentTurn,
      highestBid: this.highestBid,
      baseScore: this.baseScore,
      multiplier: this.multiplier,
      bottomCards: this.phase === 'BIDDING' ? [] : this.bottomCards,
      hasBottomCards: this.bottomCards.length === 3,
      lastPlay: this.lastPlay
        ? {
            seat: this.lastPlay.seat,
            cards: this.lastPlay.cards,
            analysis: this.lastPlay.analysis,
          }
        : null,
      winnerInfo: this.winnerInfo,
      bannerEvent: this.bannerEvent,
      myHand: mySeatIndex >= 0 && this.seats[mySeatIndex] ? this.seats[mySeatIndex].hand : [],
      seats: this.seats.map((s) =>
        s
          ? {
              index: s.index,
              name: s.name,
              isAI: s.isAI,
              score: s.score,
              cardCount: s.hand.length,
              lastAction: s.lastAction,
            }
          : null
      ),
    };
  }

  _emit(eventInfo) {
    this.onStateChange?.(eventInfo);
  }
}
