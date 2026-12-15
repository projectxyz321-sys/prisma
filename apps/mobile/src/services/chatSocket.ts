import { io, type Socket } from 'socket.io-client';
import { API_BASE_URL, ensureFreshAccessToken, type ChatMessageRecord } from './api';

let socket: Socket | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

const HEARTBEAT_INTERVAL_MS = 30_000;
const SEND_ACK_TIMEOUT_MS = 10_000;

export interface MessageAck {
  clientMessageId: string | null;
  ok: boolean;
  message?: ChatMessageRecord;
  deduped?: boolean;
  error?: string;
}

export interface PresenceUpdate {
  userId: string;
  isOnline: boolean;
  lastSeenAt: string | null;
}

function startHeartbeat(): void {
  stopHeartbeat();
  heartbeatTimer = setInterval(() => {
    socket?.emit('presence:heartbeat');
  }, HEARTBEAT_INTERVAL_MS);
}

function stopHeartbeat(): void {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

/**
 * Connects (or returns the existing) chat socket. The handshake auth function
 * is re-evaluated on every (re)connect, so an access token refreshed by the
 * REST client is picked up automatically without dropping the socket.
 */
export async function getChatSocket(): Promise<Socket | null> {
  const token = await ensureFreshAccessToken();
  if (!token) {
    return null;
  }
  if (socket) {
    if (!socket.connected) {
      socket.connect();
    }
    return socket;
  }

  socket = io(API_BASE_URL, {
    auth: async (cb) => {
      const fresh = await ensureFreshAccessToken();
      cb({ token: fresh ?? '' });
    },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1_000,
    reconnectionDelayMax: 10_000,
  });
  socket.on('connect', startHeartbeat);
  socket.on('disconnect', stopHeartbeat);
  return socket;
}

export function getExistingChatSocket(): Socket | null {
  return socket;
}

export function disconnectChatSocket(): void {
  stopHeartbeat();
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
}

/**
 * Sends a message over the socket and resolves with the server ack event
 * (matched by clientMessageId). If the socket is down, socket.io buffers the
 * emit and the ack arrives after reconnect — the server deduplicates by
 * clientMessageId, so retries are safe. Falls back to a timeout result so the
 * caller can retry via REST.
 */
export async function sendMessageViaSocket(payload: {
  chatId: string;
  content?: string;
  mediaId?: string;
  clientMessageId: string;
}): Promise<MessageAck> {
  const s = await getChatSocket();
  if (!s) {
    return { clientMessageId: payload.clientMessageId, ok: false, error: 'You are not signed in.' };
  }
  return new Promise<MessageAck>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        s.off('message:ack', handler);
        resolve({ clientMessageId: payload.clientMessageId, ok: false, error: 'Send timed out. Tap retry.' });
      }
    }, SEND_ACK_TIMEOUT_MS);
    const handler = (ack: MessageAck) => {
      if (settled || !ack || ack.clientMessageId !== payload.clientMessageId) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      s.off('message:ack', handler);
      resolve(ack);
    };
    s.on('message:ack', handler);
    s.emit('message:send', payload);
  });
}

export function emitMarkDelivered(messageId: string): void {
  socket?.emit('message:delivered', { messageId });
}

export function emitMarkRead(chatId: string, messageId?: string): void {
  socket?.emit('message:read', messageId ? { chatId, messageId } : { chatId });
}
