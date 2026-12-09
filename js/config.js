/**
 * WebRTC ICE / TURN 服务器配置
 *
 * 将你的 TURN 服务器信息填入 DEFAULT_ICE_SERVERS 即可让所有联机玩家默认生效。
 * 示例：
 * {
 *   urls: [
 *     'turn:your-turn-domain.com:3478',
 *     'turns:your-turn-domain.com:5349'
 *   ],
 *   username: 'your-username',
 *   credential: 'your-password'
 * }
 */

export const DEFAULT_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  // TODO: 在此处添加你的 TURN 服务器配置
];

const STORAGE_KEY = 'ddz_custom_turn_config_v1';

export function loadCustomTurnConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveCustomTurnConfig(cfg) {
  if (!cfg || !cfg.urls || cfg.urls.length === 0) {
    localStorage.removeItem(STORAGE_KEY);
    return;
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
}

export function clearCustomTurnConfig() {
  localStorage.removeItem(STORAGE_KEY);
}

/**
 * 返回传给 PeerJS / RTCPeerConnection 的完整 rtcConfiguration
 */
export function getRtcConfig() {
  const custom = loadCustomTurnConfig();
  const iceServers = [...DEFAULT_ICE_SERVERS];
  let iceTransportPolicy = 'all';

  if (custom && Array.isArray(custom.urls) && custom.urls.length > 0) {
    const turnEntry = { urls: custom.urls };
    if (custom.username) turnEntry.username = custom.username;
    if (custom.credential) turnEntry.credential = custom.credential;
    iceServers.push(turnEntry);
    if (custom.forceRelay) {
      iceTransportPolicy = 'relay';
    }
  }

  return {
    iceServers,
    iceTransportPolicy,
  };
}

export function hasTurnConfigured() {
  const cfg = getRtcConfig();
  return cfg.iceServers.some((s) => {
    const list = Array.isArray(s.urls) ? s.urls : [s.urls];
    return list.some((u) => typeof u === 'string' && /^turns?:/i.test(u));
  });
}
