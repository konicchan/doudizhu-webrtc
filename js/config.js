/**
 * WebRTC ICE / TURN 服务器配置
 *
 * 已默认配置 Metered.ca STUN/TURN 中继服务器，所有联机玩家打开页面即自动生效。
 * 如需临时覆盖，可点击页面右上角「⚙️ TURN」按钮在本地浏览器中修改。
 */

export const DEFAULT_ICE_SERVERS = [
  {
    urls: 'stun:stun.relay.metered.ca:80',
  },
  {
    urls: 'turn:global.relay.metered.ca:80',
    username: 'faa6f5e8169d4cef43769775',
    credential: '4/oqS1BQw8ImIc3G',
  },
  {
    urls: 'turn:global.relay.metered.ca:80?transport=tcp',
    username: 'faa6f5e8169d4cef43769775',
    credential: '4/oqS1BQw8ImIc3G',
  },
  {
    urls: 'turn:global.relay.metered.ca:443',
    username: 'faa6f5e8169d4cef43769775',
    credential: '4/oqS1BQw8ImIc3G',
  },
  {
    urls: 'turns:global.relay.metered.ca:443?transport=tcp',
    username: 'faa6f5e8169d4cef43769775',
    credential: '4/oqS1BQw8ImIc3G',
  },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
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
