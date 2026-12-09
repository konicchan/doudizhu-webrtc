/**
 * WebRTC P2P 联机管理模块（基于 PeerJS 信令 + 自定义 STUN/TURN）
 * 采用星型拓扑：房主(Host)作为权威裁判节点，其余两名玩家(Guest)通过 WebRTC DataChannel 连接房主。
 */

import { getRtcConfig, hasTurnConfigured } from './config.js';

const PEER_PREFIX = 'ddz-v1-';

export function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function roomCodeToPeerId(roomCode) {
  return PEER_PREFIX + roomCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export class NetworkManager {
  constructor(handlers) {
    this.handlers = handlers; // { onOpen, onPeerConnect, onPeerData, onPeerClose, onIceState, onError }
    this.peer = null;
    this.isHost = false;
    this.roomCode = null;
    this.connections = new Map(); // peerId -> DataConnection (host uses multiple; guest uses 1)
    this.hostConn = null;
  }

  _buildPeerOptions() {
    const rtcConfig = getRtcConfig();
    return {
      debug: 1,
      config: rtcConfig,
    };
  }

  createRoom(roomCode = generateRoomCode()) {
    this.destroy();
    this.isHost = true;
    this.roomCode = roomCode.trim().toUpperCase();
    const peerId = roomCodeToPeerId(this.roomCode);

    return new Promise((resolve, reject) => {
      if (typeof window.Peer === 'undefined') {
        reject(new Error('PeerJS 脚本未加载，请检查网络连接'));
        return;
      }

      const peer = new window.Peer(peerId, this._buildPeerOptions());
      this.peer = peer;

      const timeout = setTimeout(() => {
        reject(new Error('连接信令服务器超时，请稍后重试'));
      }, 12000);

      peer.on('open', (id) => {
        clearTimeout(timeout);
        this.handlers.onIceState?.(hasTurnConfigured() ? 'TURN 已就绪' : 'STUN 就绪', hasTurnConfigured());
        this.handlers.onOpen?.({ id, roomCode: this.roomCode, isHost: true });
        resolve({ id, roomCode: this.roomCode });
      });

      peer.on('connection', (conn) => {
        this._bindConnection(conn);
      });

      peer.on('error', (err) => {
        clearTimeout(timeout);
        this.handlers.onError?.(err);
        reject(err);
      });
    });
  }

  joinRoom(roomCode, playerName) {
    this.destroy();
    this.isHost = false;
    this.roomCode = roomCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const targetPeerId = roomCodeToPeerId(this.roomCode);

    return new Promise((resolve, reject) => {
      if (typeof window.Peer === 'undefined') {
        reject(new Error('PeerJS 脚本未加载，请检查网络连接'));
        return;
      }

      const peer = new window.Peer(undefined, this._buildPeerOptions());
      this.peer = peer;

      const timeout = setTimeout(() => {
        reject(new Error('连接房主超时：请确认房间号正确，或在右上角配置 TURN 服务器以穿透 NAT'));
      }, 15000);

      peer.on('open', (myId) => {
        const conn = peer.connect(targetPeerId, {
          reliable: true,
          serialization: 'json',
          metadata: { name: playerName },
        });
        this.hostConn = conn;
        this._bindConnection(conn, () => {
          clearTimeout(timeout);
          this.sendToHost({ type: 'JOIN', name: playerName });
          resolve({ id: myId, roomCode: this.roomCode });
        });
      });

      peer.on('error', (err) => {
        clearTimeout(timeout);
        this.handlers.onError?.(err);
        reject(err);
      });
    });
  }

  _bindConnection(conn, onConnectedCallback) {
    conn.on('open', () => {
      this.connections.set(conn.peer, conn);
      this._inspectIceCandidateType(conn);
      this.handlers.onPeerConnect?.(conn.peer, conn.metadata);
      onConnectedCallback?.();
    });

    conn.on('data', (data) => {
      this.handlers.onPeerData?.(conn.peer, data);
    });

    conn.on('close', () => {
      this.connections.delete(conn.peer);
      this.handlers.onPeerClose?.(conn.peer);
    });

    conn.on('error', (err) => {
      this.handlers.onError?.(err);
    });
  }

  /**
   * 检测当前 WebRTC 连接是否走了 TURN (relay) / STUN (srflx) / 局域网直连 (host)
   */
  _inspectIceCandidateType(conn) {
    const pc = conn.peerConnection;
    if (!pc || typeof pc.getStats !== 'function') return;

    const check = async () => {
      try {
        const stats = await pc.getStats();
        let selectedPair = null;
        stats.forEach((report) => {
          if (report.type === 'transport' && report.selectedCandidatePairId) {
            selectedPair = stats.get(report.selectedCandidatePairId);
          }
          if (!selectedPair && report.type === 'candidate-pair' && report.state === 'succeeded' && report.nominated) {
            selectedPair = report;
          }
        });
        if (!selectedPair) return;
        const localCand = stats.get(selectedPair.localCandidateId);
        const remoteCand = stats.get(selectedPair.remoteCandidateId);
        const candType = localCand?.candidateType || remoteCand?.candidateType;
        if (candType === 'relay') {
          this.handlers.onIceState?.('TURN 中继', true);
        } else if (candType === 'srflx' || candType === 'prflx') {
          this.handlers.onIceState?.('P2P (STUN)', false);
        } else if (candType === 'host') {
          this.handlers.onIceState?.('局域网直连', false);
        }
      } catch {
        // ignore stats errors
      }
    };

    setTimeout(check, 1200);
    setTimeout(check, 4000);
  }

  sendToPeer(peerId, payload) {
    const conn = this.connections.get(peerId);
    if (conn && conn.open) {
      conn.send(payload);
    }
  }

  broadcast(payload) {
    for (const conn of this.connections.values()) {
      if (conn.open) conn.send(payload);
    }
  }

  sendToHost(payload) {
    if (this.hostConn && this.hostConn.open) {
      this.hostConn.send(payload);
    }
  }

  destroy() {
    for (const conn of this.connections.values()) {
      try { conn.close(); } catch {}
    }
    this.connections.clear();
    this.hostConn = null;
    if (this.peer) {
      try { this.peer.destroy(); } catch {}
      this.peer = null;
    }
    this.roomCode = null;
  }
}
