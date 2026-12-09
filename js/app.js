/**
 * 前端交互与渲染控制器
 */

import {
  clearCustomTurnConfig,
  hasTurnConfigured,
  loadCustomTurnConfig,
  saveCustomTurnConfig,
} from './config.js';
import { HAND_TYPES, analyzeHand, canBeat, findHints } from './rules.js';
import { GameEngine } from './engine.js';
import { NetworkManager } from './network.js';
import { sound } from './sound.js';

// ==================== 预设聊天话术（自然、无表情包、带适度梗） ====================
const CHAT_PRESETS = {
  talk: [
    '给个面子，让我过一张',
    '队友别慌，我兜底',
    '你先走，我管着呢',
    '真打不动了，你来',
    '这把牌顺得离谱',
    '稍微等我思考两秒',
  ],
  taunt: [
    '卡住了？是不是在憋大招',
    '给阿姨倒一杯卡布奇诺',
    '十七张牌你能秒我？',
    '别藏了，炸弹快烂手里了',
    '就这？我还以为王炸呢',
    '你这牌打得我看不懂了',
  ],
};

// ==================== DOM 引用 ====================
const $ = (id) => document.getElementById(id);

const lobbyView = $('lobby-view');
const tableView = $('table-view');
const inputNickname = $('input-nickname');
const inputRoomCode = $('input-room-code');
const lobbyStatus = $('lobby-status');

const btnRoomBadge = $('btn-room-badge');
const roomCodeDisplay = $('room-code-display');
const tableHud = $('table-hud');
const bottomCardsEl = $('bottom-cards');
const baseScoreEl = $('base-score');
const multiplierEl = $('multiplier');
const iceStatusBadge = $('ice-status-badge');
const btnSound = $('btn-sound');
const btnLeave = $('btn-leave');

const waitingOverlay = $('waiting-overlay');
const waitingRoomCode = $('waiting-room-code');
const seatListEl = $('seat-list');
const hostControls = $('host-controls');
const btnStartGame = $('btn-start-game');
const guestWaitingMsg = $('guest-waiting-msg');

const bidControls = $('bid-controls');
const playControls = $('play-controls');
const btnPass = $('btn-pass');
const selfHandEl = $('self-hand');
const centerBanner = $('center-banner');

const btnOpenChat = $('btn-open-chat');
const chatUnreadDot = $('chat-unread-dot');
const chatPanel = $('chat-panel');
const btnCloseChat = $('btn-close-chat');
const chatTabs = $('chat-tabs');
const chatLogEl = $('chat-log');
const chatPresetsEl = $('chat-presets');
const chatForm = $('chat-form');
const chatInput = $('chat-input');

const gameoverOverlay = $('gameover-overlay');
const gameoverEmblem = $('gameover-emblem');
const gameoverTitle = $('gameover-title');
const gameoverDetail = $('gameover-detail');
const gameoverScores = $('gameover-scores');
const btnNextRound = $('btn-next-round');

const turnModal = $('turn-modal');
const turnUrlsInput = $('turn-urls');
const turnUserInput = $('turn-username');
const turnPassInput = $('turn-credential');
const turnForceRelayInput = $('turn-force-relay');

const toastContainer = $('toast-container');

// ==================== 运行状态 ====================
let mode = 'NONE'; // NONE | SOLO | HOST | GUEST
let mySeat = 0;
let currentState = null;
let selectedCardIds = new Set();
let hintList = [];
let hintCursor = 0;
let lastBannerTs = 0;

let isDraggingCards = false;
let dragSelectTargetState = true;
let lastTouchedCardId = null;

// 聊天状态
let activeChatTab = 'talk';
let chatMessages = [];
let lastChatSendTs = 0;
const bubbleTimers = { left: null, right: null, self: null };

const peerToSeat = new Map();

// ==================== Toast & 特效 ====================
function showToast(msg, duration = 2600) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  toastContainer.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s';
    setTimeout(() => el.remove(), 260);
  }, duration);
}

let bannerTimer = null;
function showBanner(text, isBombFx = false) {
  centerBanner.textContent = text;
  centerBanner.classList.toggle('fx-bomb', isBombFx);
  centerBanner.classList.remove('hidden');

  if (isBombFx) {
    tableView.classList.remove('screen-shake');
    void tableView.offsetWidth;
    tableView.classList.add('screen-shake');
  }

  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => {
    centerBanner.classList.add('hidden');
  }, 1900);
}

// ==================== 聊天系统 ====================
function renderChatPresets() {
  const list = CHAT_PRESETS[activeChatTab] || [];
  chatPresetsEl.innerHTML = '';
  for (const text of list) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-btn';
    btn.textContent = text;
    btn.addEventListener('click', () => {
      sendChatMessage(text);
      closeChatPanel();
    });
    chatPresetsEl.appendChild(btn);
  }
}

function renderChatLog() {
  chatLogEl.innerHTML = '';
  if (chatMessages.length === 0) {
    chatLogEl.innerHTML = '<div class="chat-empty">暂无消息，点下方快捷话术或直接打字</div>';
    return;
  }
  for (const item of chatMessages) {
    const row = document.createElement('div');
    row.className = `chat-log-item ${item.seat === mySeat ? 'mine' : ''}`;
    row.innerHTML = `<span class="chat-sender">${escapeHtml(item.sender)}:</span><span>${escapeHtml(item.text)}</span>`;
    chatLogEl.appendChild(row);
  }
  chatLogEl.scrollTop = chatLogEl.scrollHeight;
}

function showSeatBubble(seatIdx, text) {
  let side = 'self';
  if (seatIdx !== mySeat) {
    const rightIdx = (mySeat + 1) % 3;
    side = seatIdx === rightIdx ? 'right' : 'left';
  }
  const el = $(`bubble-${side}`);
  if (!el) return;
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(bubbleTimers[side]);
  bubbleTimers[side] = setTimeout(() => {
    el.classList.add('hidden');
  }, 3600);
}

function receiveChatMessage(seatIdx, sender, text) {
  chatMessages.push({ seat: seatIdx, sender, text });
  if (chatMessages.length > 30) chatMessages.shift();
  renderChatLog();
  showSeatBubble(seatIdx, text);

  if (chatPanel.classList.contains('hidden') && seatIdx !== mySeat) {
    chatUnreadDot.classList.remove('hidden');
  }
}

function sendChatMessage(rawText) {
  const text = String(rawText || '').trim().slice(0, 60);
  if (!text) return;

  const now = Date.now();
  if (now - lastChatSendTs < 500) return;
  lastChatSendTs = now;

  if (mode === 'GUEST') {
    net.sendToHost({ type: 'CHAT', text });
  } else if (mode === 'HOST') {
    const sender = engine.seats[0]?.name || '房主';
    receiveChatMessage(0, sender, text);
    net.broadcast({ type: 'CHAT_MSG', seat: 0, sender, text });
  } else if (mode === 'SOLO') {
    const sender = engine.seats[0]?.name || '我';
    receiveChatMessage(0, sender, text);
  }
}

function openChatPanel() {
  chatPanel.classList.remove('hidden');
  chatUnreadDot.classList.add('hidden');
  renderChatLog();
}

function closeChatPanel() {
  chatPanel.classList.add('hidden');
}

function clearChatState() {
  chatMessages = [];
  closeChatPanel();
  chatUnreadDot.classList.add('hidden');
  ['left', 'right', 'self'].forEach((side) => {
    clearTimeout(bubbleTimers[side]);
    const el = $(`bubble-${side}`);
    if (el) el.classList.add('hidden');
  });
  renderChatLog();
}

// ==================== 引擎与网络初始化 ====================
const engine = new GameEngine((ev) => {
  if (mode === 'SOLO') {
    applyStateSnapshot(engine.getStateForSeat(0), ev);
  } else if (mode === 'HOST') {
    applyStateSnapshot(engine.getStateForSeat(0), ev);
    for (const [peerId, seatIdx] of peerToSeat.entries()) {
      net.sendToPeer(peerId, {
        type: 'STATE',
        state: engine.getStateForSeat(seatIdx),
        event: ev?.type || null,
      });
    }
  }
});

const net = new NetworkManager({
  onIceState: (label, isRelay) => {
    iceStatusBadge.textContent = `ICE: ${label}`;
    iceStatusBadge.classList.toggle('relay', !!isRelay);
  },
  onPeerConnect: () => {},
  onPeerData: (peerId, msg) => {
    if (mode === 'HOST') {
      handleHostReceive(peerId, msg);
    } else if (mode === 'GUEST') {
      handleGuestReceive(msg);
    }
  },
  onPeerClose: (peerId) => {
    if (mode === 'HOST') {
      peerToSeat.delete(peerId);
      engine.removePlayerByPeer(peerId);
      showToast('有玩家断开了连接');
    } else if (mode === 'GUEST') {
      showToast('与房主断开连接，已返回大厅', 3500);
      leaveRoom();
    }
  },
  onError: (err) => {
    console.error('[WebRTC Error]', err);
    const tip = err?.type === 'peer-unavailable'
      ? '找不到该房间号，请检查是否输入正确'
      : `联机错误: ${err?.message || err?.type || '未知错误'}`;
    lobbyStatus.textContent = tip;
    showToast(tip, 3500);
  },
});

function handleHostReceive(peerId, msg) {
  if (!msg || !msg.type) return;

  if (msg.type === 'JOIN') {
    if (engine.phase !== 'LOBBY') {
      net.sendToPeer(peerId, { type: 'REJECT', reason: '对局已开始，无法中途加入' });
      return;
    }
    const seatIdx = engine.addPlayer({ name: msg.name, peerId, isAI: false });
    if (seatIdx === -1) {
      net.sendToPeer(peerId, { type: 'REJECT', reason: '房间已满（最多3人）' });
      return;
    }
    peerToSeat.set(peerId, seatIdx);
    showToast(`${msg.name} 加入了房间`);
    net.sendToPeer(peerId, {
      type: 'WELCOME',
      seat: seatIdx,
      state: engine.getStateForSeat(seatIdx),
    });
    return;
  }

  const seatIdx = peerToSeat.get(peerId);
  if (seatIdx === undefined) return;

  if (msg.type === 'BID') {
    engine.handleBid(seatIdx, msg.value);
  } else if (msg.type === 'PLAY') {
    const res = engine.handlePlay(seatIdx, msg.cardIds);
    if (!res.ok) net.sendToPeer(peerId, { type: 'TOAST', message: res.reason });
  } else if (msg.type === 'PASS') {
    const res = engine.handlePass(seatIdx);
    if (!res.ok) net.sendToPeer(peerId, { type: 'TOAST', message: res.reason });
  } else if (msg.type === 'CHAT') {
    const text = String(msg.text || '').trim().slice(0, 60);
    if (!text) return;
    const sender = engine.seats[seatIdx]?.name || '玩家';
    receiveChatMessage(seatIdx, sender, text);
    net.broadcast({ type: 'CHAT_MSG', seat: seatIdx, sender, text });
  }
}

function handleGuestReceive(msg) {
  if (!msg || !msg.type) return;
  if (msg.type === 'REJECT') {
    showToast(msg.reason || '无法加入房间', 3500);
    leaveRoom();
  } else if (msg.type === 'WELCOME') {
    mySeat = msg.seat;
    enterTableUI(net.roomCode);
    applyStateSnapshot(msg.state, { type: 'WELCOME' });
  } else if (msg.type === 'STATE') {
    applyStateSnapshot(msg.state, { type: msg.event });
  } else if (msg.type === 'CHAT_MSG') {
    receiveChatMessage(msg.seat, msg.sender, msg.text);
  } else if (msg.type === 'TOAST') {
    showToast(msg.message, 3000);
  }
}

// ==================== 房间流程 ====================
function getNickname() {
  const val = inputNickname.value.trim();
  if (val) {
    localStorage.setItem('ddz_nickname', val);
    return val;
  }
  return `牌友${Math.floor(100 + Math.random() * 900)}`;
}

function enterTableUI(roomCode) {
  clearChatState();
  lobbyView.classList.add('hidden');
  tableView.classList.remove('hidden');
  btnLeave.classList.remove('hidden');
  if (roomCode) {
    btnRoomBadge.classList.remove('hidden');
    roomCodeDisplay.textContent = roomCode;
    waitingRoomCode.textContent = roomCode;
  } else {
    btnRoomBadge.classList.add('hidden');
  }
}

function leaveRoom() {
  net.destroy();
  peerToSeat.clear();
  engine.resetAll();
  clearChatState();
  mode = 'NONE';
  currentState = null;
  selectedCardIds.clear();

  tableView.classList.add('hidden');
  waitingOverlay.classList.add('hidden');
  gameoverOverlay.classList.add('hidden');
  btnRoomBadge.classList.add('hidden');
  btnLeave.classList.add('hidden');
  tableHud.classList.add('hidden');
  lobbyView.classList.remove('hidden');
  lobbyStatus.textContent = '';
}

function copyInviteLink() {
  if (!net.roomCode) return;
  const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(net.roomCode)}`;
  navigator.clipboard?.writeText(url).then(
    () => showToast(`已复制邀请链接（房间号 ${net.roomCode}）`),
    () => showToast(`房间号：${net.roomCode}，请手动分享`)
  );
}

// ==================== 状态渲染 ====================
function applyStateSnapshot(state, ev) {
  currentState = state;
  mySeat = state.mySeat;
  hintList = [];
  hintCursor = 0;

  const myIds = new Set(state.myHand.map((c) => c.id));
  for (const id of Array.from(selectedCardIds)) {
    if (!myIds.has(id)) selectedCardIds.delete(id);
  }

  if (ev?.type === 'BID') sound.bid();
  else if (ev?.type === 'PASS') sound.pass();
  else if (ev?.type === 'PLAY') {
    const t = state.lastPlay?.analysis?.type;
    if (t === HAND_TYPES.BOMB || t === HAND_TYPES.ROCKET) sound.bomb();
    else sound.play();
  } else if (ev?.type === 'GAME_OVER' && state.winnerInfo) {
    const iAmLandlord = mySeat === state.landlordSeat;
    const iWon = iAmLandlord ? state.winnerInfo.landlordWon : !state.winnerInfo.landlordWon;
    if (iWon) sound.win();
    else sound.lose();
  }

  if (state.bannerEvent && state.bannerEvent.ts !== lastBannerTs) {
    lastBannerTs = state.bannerEvent.ts;
    const isBombFx = /炸弹|王炸/.test(state.bannerEvent.text);
    showBanner(state.bannerEvent.text, isBombFx);
  }

  renderAll();
}

function renderAll() {
  if (!currentState) return;
  const st = currentState;

  if (st.phase === 'LOBBY') {
    waitingOverlay.classList.remove('hidden');
    tableHud.classList.add('hidden');
    gameoverOverlay.classList.add('hidden');
    renderWaitingLobby(st);
  } else {
    waitingOverlay.classList.add('hidden');
    tableHud.classList.remove('hidden');
    baseScoreEl.textContent = st.baseScore;
    multiplierEl.textContent = st.multiplier;
    renderBottomCards(st);
  }

  const rightIdx = (mySeat + 1) % 3;
  const leftIdx = (mySeat + 2) % 3;
  renderOpponent('left', st.seats[leftIdx], leftIdx, st);
  renderOpponent('right', st.seats[rightIdx], rightIdx, st);
  renderSelf(st.seats[mySeat], mySeat, st);

  if (st.phase === 'GAME_OVER' && st.winnerInfo) {
    renderGameOver(st);
  } else {
    gameoverOverlay.classList.add('hidden');
  }
}

function renderWaitingLobby(st) {
  seatListEl.innerHTML = '';
  for (let i = 0; i < 3; i++) {
    const seat = st.seats[i];
    const row = document.createElement('div');
    row.className = 'seat-item';
    if (seat) {
      const tag = i === 0
        ? '<span class="badge host">房主</span>'
        : seat.isAI
          ? '<span class="badge">AI 机器人</span>'
          : '<span class="badge">已入座</span>';
      row.innerHTML = `<span>座位 ${i + 1} · <strong>${escapeHtml(seat.name)}</strong></span>${tag}`;
    } else {
      row.innerHTML = `<span>座位 ${i + 1} · 空位</span><span class="badge empty">等待加入</span>`;
    }
    seatListEl.appendChild(row);
  }

  const isHost = mode === 'HOST';
  hostControls.classList.toggle('hidden', !isHost);
  guestWaitingMsg.classList.toggle('hidden', isHost);
  if (isHost) {
    btnStartGame.disabled = !st.seats.every((s) => s !== null);
  }
}

function renderBottomCards(st) {
  bottomCardsEl.innerHTML = '';
  if (st.bottomCards && st.bottomCards.length === 3) {
    for (const c of st.bottomCards) {
      const el = document.createElement('div');
      const isRed = c.color === 'red' || c.color === 'joker-big';
      el.className = `mini-card ${isRed ? 'red' : ''}`;
      el.innerHTML = `<span>${c.label}</span><span>${c.symbol}</span>`;
      bottomCardsEl.appendChild(el);
    }
  } else {
    for (let i = 0; i < 3; i++) {
      const el = document.createElement('div');
      el.className = 'mini-card back';
      bottomCardsEl.appendChild(el);
    }
  }
}

function renderOpponent(side, seat, seatIdx, st) {
  const nameEl = $(`${side}-name`);
  const roleEl = $(`${side}-role`);
  const roleIcoEl = $(`${side}-role-ico`);
  const scoreEl = $(`${side}-score`);
  const countEl = $(`${side}-count`);
  const deckEl = $(`${side}-deck`);
  const avatarEl = $(`${side}-avatar`);
  const turnEl = $(`${side}-turn`);
  const playedEl = $(`${side}-played`);
  const box = $(`seat-${side}`).querySelector('.player-box');

  if (!seat) {
    nameEl.textContent = '等待加入';
    roleEl.classList.add('hidden');
    roleIcoEl.classList.add('hidden');
    scoreEl.textContent = '0分';
    countEl.textContent = '0';
    deckEl.classList.remove('low-cards');
    turnEl.classList.add('hidden');
    playedEl.innerHTML = '';
    box.classList.remove('active-turn');
    return;
  }

  nameEl.textContent = seat.name;
  avatarEl.textContent = seat.isAI ? '🤖' : '👤';
  scoreEl.textContent = `${seat.score}分`;
  countEl.textContent = seat.cardCount;
  deckEl.classList.toggle('low-cards', st.phase === 'PLAYING' && seat.cardCount > 0 && seat.cardCount <= 2);

  updateRoleTag(roleEl, seatIdx, st.landlordSeat, roleIcoEl);
  const isTurn = (st.phase === 'BIDDING' || st.phase === 'PLAYING') && st.currentTurn === seatIdx;
  turnEl.classList.toggle('hidden', !isTurn);
  box.classList.toggle('active-turn', isTurn);

  renderPlayedZone(playedEl, seat.lastAction);
}

function renderSelf(seat, seatIdx, st) {
  const nameEl = $('self-name');
  const roleEl = $('self-role');
  const scoreEl = $('self-score');
  const countEl = $('self-count');
  const turnEl = $('self-turn');
  const playedEl = $('self-played');
  const box = $('seat-bottom').querySelector('.player-box');

  if (seat) {
    nameEl.textContent = seat.name;
    scoreEl.textContent = `${seat.score}分`;
    countEl.textContent = seat.cardCount;
    updateRoleTag(roleEl, seatIdx, st.landlordSeat);
    renderPlayedZone(playedEl, seat.lastAction);
  }

  const isMyTurn = (st.phase === 'BIDDING' || st.phase === 'PLAYING') && st.currentTurn === seatIdx;
  turnEl.classList.toggle('hidden', !isMyTurn);
  turnEl.textContent = st.phase === 'BIDDING' ? '轮到你叫分' : '轮到你出牌';
  box.classList.toggle('active-turn', isMyTurn);

  if (st.phase === 'BIDDING' && isMyTurn) {
    bidControls.classList.remove('hidden');
    bidControls.querySelectorAll('.bid-btn').forEach((btn) => {
      const val = Number(btn.dataset.bid);
      btn.disabled = val > 0 && val <= st.highestBid;
    });
  } else {
    bidControls.classList.add('hidden');
  }

  if (st.phase === 'PLAYING' && isMyTurn) {
    playControls.classList.remove('hidden');
    const isLeading = !st.lastPlay || st.lastPlay.seat === seatIdx;
    btnPass.disabled = isLeading;
  } else {
    playControls.classList.add('hidden');
  }

  renderSelfHand(st.myHand, st.landlordSeat === seatIdx);
}

function renderSelfHand(hand, isLandlord) {
  selfHandEl.innerHTML = '';
  if (!hand || hand.length === 0) return;

  const vw = window.innerWidth;
  const useTwoRows = vw <= 560 && hand.length > 11;
  const rows = useTwoRows
    ? [hand.slice(0, Math.ceil(hand.length / 2)), hand.slice(Math.ceil(hand.length / 2))]
    : [hand];

  rows.forEach((rowCards, rowIdx) => {
    const rowEl = document.createElement('div');
    rowEl.className = `hand-row ${rowIdx === 1 ? 'row-bottom' : 'row-top'}`;

    const overlap = computeRowOverlap(rowCards.length, vw);
    rowEl.style.setProperty('--card-overlap', `${overlap}px`);

    rowCards.forEach((card, idx) => {
      const showRibbon = isLandlord && rowIdx === rows.length - 1 && idx === rowCards.length - 1;
      const cardEl = createCardElement(card, false, showRibbon);
      cardEl.dataset.cardId = String(card.id);
      if (selectedCardIds.has(card.id)) {
        cardEl.classList.add('selected');
      }

      cardEl.addEventListener('mousedown', (e) => {
        e.preventDefault();
        isDraggingCards = true;
        dragSelectTargetState = !selectedCardIds.has(card.id);
        setCardSelected(card.id, cardEl, dragSelectTargetState);
      });
      cardEl.addEventListener('mouseenter', () => {
        if (isDraggingCards) {
          setCardSelected(card.id, cardEl, dragSelectTargetState);
        }
      });

      cardEl.addEventListener('touchstart', (e) => {
        e.preventDefault();
        isDraggingCards = true;
        dragSelectTargetState = !selectedCardIds.has(card.id);
        lastTouchedCardId = card.id;
        setCardSelected(card.id, cardEl, dragSelectTargetState);
      }, { passive: false });

      rowEl.appendChild(cardEl);
    });

    selfHandEl.appendChild(rowEl);
  });
}

function computeRowOverlap(count, vw) {
  if (count <= 1) return 0;
  const isMobile = vw <= 720;
  const cardW = isMobile ? 64 : 78;
  const maxStep = isMobile ? 34 : 44;
  const minStep = isMobile ? 20 : 24;
  const availW = Math.min(vw - 24, 960);
  const idealStep = (availW - cardW) / (count - 1);
  const step = Math.max(minStep, Math.min(maxStep, idealStep));
  return Math.round(step - cardW);
}

selfHandEl.addEventListener('touchmove', (e) => {
  if (!isDraggingCards || !e.touches[0]) return;
  e.preventDefault();
  const touch = e.touches[0];
  const target = document.elementFromPoint(touch.clientX, touch.clientY)?.closest('.card');
  if (!target || !target.dataset.cardId) return;
  const cardId = Number(target.dataset.cardId);
  if (cardId !== lastTouchedCardId) {
    lastTouchedCardId = cardId;
    setCardSelected(cardId, target, dragSelectTargetState);
  }
}, { passive: false });

window.addEventListener('mouseup', () => { isDraggingCards = false; });
window.addEventListener('touchend', () => {
  isDraggingCards = false;
  lastTouchedCardId = null;
});
window.addEventListener('resize', () => {
  if (currentState && currentState.phase !== 'LOBBY') {
    renderSelfHand(currentState.myHand, currentState.landlordSeat === mySeat);
  }
});

function setCardSelected(cardId, el, selected) {
  const had = selectedCardIds.has(cardId);
  if (selected && !had) {
    selectedCardIds.add(cardId);
    el.classList.add('selected');
    sound.select();
  } else if (!selected && had) {
    selectedCardIds.delete(cardId);
    el.classList.remove('selected');
    sound.select();
  }
}

function updateRoleTag(el, seatIdx, landlordSeat, miniIcoEl = null) {
  if (landlordSeat === -1) {
    el.classList.add('hidden');
    if (miniIcoEl) miniIcoEl.classList.add('hidden');
    return;
  }
  el.classList.remove('hidden', 'landlord', 'peasant');
  if (seatIdx === landlordSeat) {
    el.textContent = '地主';
    el.classList.add('landlord');
    if (miniIcoEl) {
      miniIcoEl.textContent = '👑';
      miniIcoEl.classList.remove('hidden');
    }
  } else {
    el.textContent = '农民';
    el.classList.add('peasant');
    if (miniIcoEl) {
      miniIcoEl.classList.add('hidden');
    }
  }
}

function renderPlayedZone(container, lastAction) {
  container.innerHTML = '';
  if (!lastAction) return;

  if (lastAction.type === 'PLAY' && lastAction.cards && lastAction.cards.length > 0) {
    const row = document.createElement('div');
    row.className = 'played-cards-row';
    for (const c of lastAction.cards) {
      row.appendChild(createCardElement(c, true, false));
    }
    container.appendChild(row);

    if (lastAction.label && lastAction.cards.length >= 3) {
      const tag = document.createElement('div');
      tag.className = 'played-type-pill';
      tag.textContent = lastAction.label;
      container.appendChild(tag);
    }
  } else if (lastAction.label) {
    const pill = document.createElement('div');
    pill.className = `pass-label ${lastAction.type === 'BID' ? 'bid-call' : ''}`;
    pill.textContent = lastAction.label;
    container.appendChild(pill);
  }
}

function createCardElement(card, isPlayed, showLandlordRibbon = false) {
  const el = document.createElement('div');
  const cls = ['card'];
  if (isPlayed) cls.push('played');
  if (card.color === 'red') cls.push('red');
  if (card.color === 'joker-small') cls.push('joker-small');
  if (card.color === 'joker-big') cls.push('joker-big');
  el.className = cls.join(' ');

  const isJoker = card.value >= 16;
  el.innerHTML = `
    <div class="card-corner">
      <span class="card-rank">${card.label}</span>
      ${isJoker ? '' : `<span class="card-suit">${card.symbol}</span>`}
    </div>
    ${showLandlordRibbon ? '<span class="card-landlord-ribbon">地主</span>' : ''}
    <div class="card-center-suit">${card.symbol}</div>
  `;
  return el;
}

function renderGameOver(st) {
  const info = st.winnerInfo;
  gameoverOverlay.classList.remove('hidden');
  gameoverEmblem.textContent = info.landlordWon ? '👑' : '🏆';
  gameoverTitle.textContent = info.landlordWon ? '地主获胜！' : '农民获胜！';
  gameoverDetail.textContent = `底分 ${info.baseScore} × 倍数 ${info.multiplier} ${info.springText}`;

  gameoverScores.innerHTML = '';
  st.seats.forEach((s, idx) => {
    const delta = info.deltas[idx];
    const role = idx === st.landlordSeat ? '地主' : '农民';
    const row = document.createElement('div');
    row.className = 'score-row';
    row.innerHTML = `
      <span><strong>${escapeHtml(s.name)}</strong>（${role}） · 累计 ${s.score} 分</span>
      <span class="score-delta ${delta >= 0 ? 'pos' : 'neg'}">${delta >= 0 ? '+' : ''}${delta}</span>
    `;
    gameoverScores.appendChild(row);
  });

  btnNextRound.classList.toggle('hidden', mode === 'GUEST');
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[m]));
}

// ==================== 用户操作事件 ====================
$('btn-create-room').addEventListener('click', async () => {
  const name = getNickname();
  lobbyStatus.textContent = '正在连接信令服务器并创建房间...';
  try {
    mode = 'HOST';
    const { roomCode } = await net.createRoom();
    engine.resetAll();
    engine.addPlayer({ name, peerId: null, isAI: false, seatIndex: 0 });
    mySeat = 0;
    enterTableUI(roomCode);
    showToast(`房间 ${roomCode} 已创建，点击顶部可复制邀请链接`);
  } catch (err) {
    mode = 'NONE';
    lobbyStatus.textContent = err?.message || '创建房间失败';
  }
});

$('btn-join-room').addEventListener('click', async () => {
  const code = inputRoomCode.value.trim().toUpperCase();
  if (!code) {
    showToast('请输入房间号');
    return;
  }
  const name = getNickname();
  lobbyStatus.textContent = `正在通过 WebRTC 连接房间 ${code}...`;
  try {
    mode = 'GUEST';
    await net.joinRoom(code, name);
  } catch (err) {
    mode = 'NONE';
    lobbyStatus.textContent = err?.message || '加入房间失败';
  }
});

$('btn-solo-ai').addEventListener('click', () => {
  const name = getNickname();
  mode = 'SOLO';
  engine.resetAll();
  engine.addPlayer({ name, isAI: false, seatIndex: 0 });
  engine.fillEmptySeatsWithAI();
  mySeat = 0;
  enterTableUI(null);
  engine.startRound();
});

$('btn-fill-ai').addEventListener('click', () => {
  if (mode === 'HOST') {
    engine.fillEmptySeatsWithAI();
  }
});

btnStartGame.addEventListener('click', () => {
  if (mode === 'HOST') {
    engine.startRound();
  }
});

$('btn-copy-invite').addEventListener('click', copyInviteLink);
btnRoomBadge.addEventListener('click', copyInviteLink);
btnLeave.addEventListener('click', leaveRoom);
$('btn-back-lobby').addEventListener('click', leaveRoom);

btnNextRound.addEventListener('click', () => {
  if (mode === 'HOST' || mode === 'SOLO') {
    selectedCardIds.clear();
    engine.startRound();
  }
});

bidControls.querySelectorAll('.bid-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const val = Number(btn.dataset.bid);
    if (mode === 'GUEST') {
      net.sendToHost({ type: 'BID', value: val });
    } else {
      engine.handleBid(mySeat, val);
    }
  });
});

$('btn-play').addEventListener('click', () => {
  if (!currentState) return;
  const ids = Array.from(selectedCardIds);
  if (ids.length === 0) {
    showToast('请先选择要打出的牌');
    return;
  }
  const chosen = currentState.myHand.filter((c) => selectedCardIds.has(c.id));
  const analysis = analyzeHand(chosen);
  if (!analysis) {
    showToast('所选牌不符合斗地主牌型规则');
    return;
  }
  const isLeading = !currentState.lastPlay || currentState.lastPlay.seat === mySeat;
  if (!isLeading && !canBeat(analysis, currentState.lastPlay.analysis)) {
    showToast('所选牌压不过上家');
    return;
  }

  if (mode === 'GUEST') {
    net.sendToHost({ type: 'PLAY', cardIds: ids });
  } else {
    const res = engine.handlePlay(mySeat, ids);
    if (!res.ok) showToast(res.reason);
  }
});

btnPass.addEventListener('click', () => {
  selectedCardIds.clear();
  if (mode === 'GUEST') {
    net.sendToHost({ type: 'PASS' });
  } else {
    const res = engine.handlePass(mySeat);
    if (!res.ok) showToast(res.reason);
  }
});

$('btn-clear').addEventListener('click', () => {
  selectedCardIds.clear();
  renderAll();
});

$('btn-hint').addEventListener('click', () => {
  if (!currentState) return;
  if (hintList.length === 0) {
    const isLeading = !currentState.lastPlay || currentState.lastPlay.seat === mySeat;
    hintList = findHints(currentState.myHand, isLeading ? null : currentState.lastPlay.analysis);
    hintCursor = 0;
  }
  if (hintList.length === 0) {
    showToast('没有能压过上家的牌，建议点击“不出”');
    return;
  }
  const pick = hintList[hintCursor % hintList.length];
  hintCursor += 1;
  selectedCardIds = new Set(pick.map((c) => c.id));
  sound.select();
  renderAll();
});

// 聊天面板事件
btnOpenChat.addEventListener('click', (e) => {
  e.stopPropagation();
  if (chatPanel.classList.contains('hidden')) openChatPanel();
  else closeChatPanel();
});

btnCloseChat.addEventListener('click', closeChatPanel);

chatTabs.querySelectorAll('.chat-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    activeChatTab = tab.dataset.tab;
    chatTabs.querySelectorAll('.chat-tab').forEach((t) => {
      t.classList.toggle('active', t.dataset.tab === activeChatTab);
    });
    renderChatPresets();
  });
});

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const val = chatInput.value.trim();
  if (!val) return;
  sendChatMessage(val);
  chatInput.value = '';
  closeChatPanel();
});

document.addEventListener('click', (e) => {
  if (!chatPanel.classList.contains('hidden')) {
    if (!chatPanel.contains(e.target) && !btnOpenChat.contains(e.target)) {
      closeChatPanel();
    }
  }
});

btnSound.addEventListener('click', () => {
  sound.enabled = !sound.enabled;
  btnSound.textContent = sound.enabled ? '🔊' : '🔇';
});

// ==================== TURN 配置弹窗 ====================
function syncTurnBadge() {
  const ok = hasTurnConfigured();
  iceStatusBadge.textContent = ok ? 'ICE: TURN 已配置' : 'ICE: STUN 默认';
  iceStatusBadge.classList.toggle('relay', ok);
}

$('btn-turn-settings').addEventListener('click', () => {
  const saved = loadCustomTurnConfig();
  turnUrlsInput.value = saved?.urls ? saved.urls.join('\n') : '';
  turnUserInput.value = saved?.username || '';
  turnPassInput.value = saved?.credential || '';
  turnForceRelayInput.checked = !!saved?.forceRelay;
  turnModal.classList.remove('hidden');
});

$('btn-close-turn').addEventListener('click', () => {
  turnModal.classList.add('hidden');
});

$('btn-save-turn').addEventListener('click', () => {
  const urls = turnUrlsInput.value
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  saveCustomTurnConfig({
    urls,
    username: turnUserInput.value.trim(),
    credential: turnPassInput.value.trim(),
    forceRelay: turnForceRelayInput.checked,
  });
  syncTurnBadge();
  turnModal.classList.add('hidden');
  showToast('TURN 配置已保存（下次创建/加入房间时生效）');
});

$('btn-reset-turn').addEventListener('click', () => {
  clearCustomTurnConfig();
  turnUrlsInput.value = '';
  turnUserInput.value = '';
  turnPassInput.value = '';
  turnForceRelayInput.checked = false;
  syncTurnBadge();
  showToast('已恢复默认 ICE 配置');
});

// ==================== 初始化 ====================
(function init() {
  const savedName = localStorage.getItem('ddz_nickname');
  if (savedName) inputNickname.value = savedName;

  const params = new URLSearchParams(window.location.search);
  const roomFromUrl = params.get('room');
  if (roomFromUrl) {
    inputRoomCode.value = roomFromUrl.toUpperCase();
    lobbyStatus.textContent = `已自动填入邀请房间号 ${roomFromUrl.toUpperCase()}，点击“加入房间”即可入座`;
  }

  renderChatPresets();
  syncTurnBadge();
})();
