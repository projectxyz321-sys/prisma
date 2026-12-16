import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, REPORT_REASON_OPTIONS, type RandomMessageRecord, type RandomSessionView } from '../services/api';
import { getChatSocket } from '../services/chatSocket';
import { useAuth } from '../store/AuthContext';
import Avatar from '../components/Avatar';
import SignInPrompt from '../components/SignInPrompt';

type ScreenState = 'loading' | 'unavailable' | 'idle' | 'searching' | 'chat' | 'ended';

interface RandomMessageAck {
  clientMessageId: string | null;
  ok: boolean;
  message?: RandomMessageRecord & { sessionId?: string };
  error?: string;
}

function formatRemaining(expiresAtIso: string, nowMs: number): string {
  const remainingMs = Math.max(0, new Date(expiresAtIso).getTime() - nowMs);
  const totalSeconds = Math.floor(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function endedMessage(reason: string | null): string {
  switch (reason) {
    case 'EXPIRED':
      return "Time's up — this chat ended after 30 minutes.";
    case 'PARTNER_LEFT':
      return 'The other person left the chat.';
    case 'BLOCKED':
      return 'You blocked this person and ended the chat.';
    case 'LEFT':
      return 'You left the chat.';
    default:
      return 'This chat has ended.';
  }
}

/**
 * Phase 8A: internal-testing random chat. The backend is the source of
 * truth for availability, matching and the 30-minute timer; this screen
 * only renders alias-safe payloads and local countdowns.
 */
export default function RandomChatScreen({ navigation }: any) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [state, setState] = useState<ScreenState>('loading');
  const [session, setSession] = useState<RandomSessionView | null>(null);
  const [messages, setMessages] = useState<RandomMessageRecord[]>([]);
  const [input, setInput] = useState('');
  const [endingReason, setEndingReason] = useState<string | null>(null);
  const [friendRequestSent, setFriendRequestSent] = useState(false);
  const [partnerOnline, setPartnerOnline] = useState(true);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [expiringSoon, setExpiringSoon] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const [showReportPicker, setShowReportPicker] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const sessionRef = useRef<RandomSessionView | null>(null);
  const stateRef = useRef<ScreenState>('loading');
  const skippingRef = useRef(false);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingEmitRef = useRef(0);
  const listRef = useRef<FlatList<RandomMessageRecord>>(null);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const mergeMessages = useCallback((incoming: RandomMessageRecord[]) => {
    setMessages((prev) => {
      const byId = new Map(prev.map((m) => [m.id, m]));
      let changed = false;
      for (const m of incoming) {
        if (!byId.has(m.id)) {
          byId.set(m.id, m);
          changed = true;
        }
      }
      if (!changed) {
        return prev;
      }
      return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    });
  }, []);

  const enterChat = useCallback(
    async (view: RandomSessionView) => {
      if (sessionRef.current?.sessionId === view.sessionId && stateRef.current === 'chat') {
        setSession(view);
        return;
      }
      sessionRef.current = view;
      setSession(view);
      setMessages([]);
      setFriendRequestSent(false);
      setEndingReason(null);
      setExpiringSoon(false);
      setPartnerOnline(view.partnerOnline);
      setPartnerTyping(false);
      setState('chat');
      try {
        const history = await api.getRandomMessages(view.sessionId, { limit: 50 });
        mergeMessages(history.messages);
      } catch {
        // Live socket events will fill the list; history refetches on reconnect.
      }
    },
    [mergeMessages],
  );

  const endLocally = useCallback((reason: string) => {
    if (skippingRef.current) {
      return;
    }
    setEndingReason(reason);
    setState((prev) => (prev === 'chat' ? 'ended' : prev));
  }, []);

  // Initial availability/session probe.
  useEffect(() => {
    if (!user) {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const status = await api.getRandomChatStatus();
        if (cancelled) return;
        if (!status.available) {
          setState('unavailable');
          return;
        }
        const current = await api.getCurrentRandomSession();
        if (cancelled) return;
        if (current.session) {
          void enterChat(current.session);
        } else {
          setState('idle');
        }
      } catch {
        if (!cancelled) {
          setState('unavailable');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, enterChat]);

  // Socket wiring (same authenticated socket as social chat).
  useEffect(() => {
    if (!user) {
      return;
    }
    let disposed = false;
    const handlers: [string, (payload: any) => void][] = [];
    const on = (event: string, handler: (payload: any) => void) => {
      handlers.push([event, handler]);
    };

    on('connect', () => setSocketConnected(true));
    on('disconnect', () => setSocketConnected(false));
    on('random:matched', (view: RandomSessionView) => {
      skippingRef.current = false;
      void enterChat(view);
    });
    on('random:session', (view: RandomSessionView) => {
      if (stateRef.current === 'chat' || stateRef.current === 'searching') {
        void enterChat(view);
      }
    });
    on('random:queue-status', (payload: { status?: string }) => {
      if (payload?.status === 'queued' && stateRef.current !== 'chat') {
        setState('searching');
      }
    });
    on('random:message', (payload: RandomMessageRecord & { sessionId?: string }) => {
      if (payload?.sessionId === sessionRef.current?.sessionId) {
        mergeMessages([payload]);
      }
    });
    on('random:typing', (payload: { sessionId?: string; isTyping?: boolean }) => {
      if (payload?.sessionId !== sessionRef.current?.sessionId) {
        return;
      }
      setPartnerTyping(payload.isTyping === true);
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
      typingTimeoutRef.current = setTimeout(() => setPartnerTyping(false), 2500);
    });
    on('random:partner-disconnected', () => setPartnerOnline(false));
    on('random:partner-reconnected', () => setPartnerOnline(true));
    on('random:expiring', () => setExpiringSoon(true));
    on('random:session-ended', (payload: { sessionId?: string; reason?: string }) => {
      if (payload?.sessionId === sessionRef.current?.sessionId) {
        endLocally(payload.reason ?? 'ENDED');
      }
    });
    on('random:error', (payload: { message?: string }) => {
      if (payload?.message) {
        setActionError(payload.message);
      }
    });

    (async () => {
      const socket = await getChatSocket();
      if (disposed || !socket) {
        return;
      }
      setSocketConnected(socket.connected);
      for (const [event, handler] of handlers) {
        socket.on(event, handler);
      }
    })();

    return () => {
      disposed = true;
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Local countdown display (the backend enforces the real deadline).
  useEffect(() => {
    if (state !== 'chat' || !session) {
      return;
    }
    const timer = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(timer);
  }, [state, session?.sessionId]);

  useEffect(() => {
    if (messages.length > 0) {
      const t = setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 50);
      return () => clearTimeout(t);
    }
  }, [messages.length]);

  const handleStart = useCallback(async () => {
    setActionError(null);
    try {
      const socket = await getChatSocket();
      if (socket && !socket.connected) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 5000);
          socket.once('connect', () => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
      const result = await api.joinRandomQueue();
      if (result.status === 'matched') {
        await enterChat(result.session);
      } else {
        setState('searching');
      }
    } catch (error: any) {
      if (error?.status === 403) {
        setState('unavailable');
      } else {
        setActionError(error?.message ?? 'Could not start Random Chat. Please try again.');
      }
    }
  }, [enterChat]);

  const handleCancelSearch = useCallback(async () => {
    try {
      await api.leaveRandomQueue();
    } catch {
      // Socket leave is the backup path.
    }
    try {
      const socket = await getChatSocket();
      socket?.emit('random:leave-queue');
    } catch {
      // Ignore.
    }
    setState('idle');
  }, []);

  const handleSkip = useCallback(async () => {
    const current = sessionRef.current;
    if (!current) {
      return;
    }
    skippingRef.current = true;
    setActionError(null);
    try {
      const result = await api.skipRandomSession(current.sessionId);
      skippingRef.current = false;
      if (result.status === 'matched') {
        await enterChat(result.session);
      } else {
        sessionRef.current = null;
        setSession(null);
        setMessages([]);
        setState(result.status === 'queued' ? 'searching' : 'idle');
      }
    } catch (error: any) {
      skippingRef.current = false;
      setActionError(error?.message ?? 'Could not skip. Please try again.');
    }
  }, [enterChat]);

  const handleLeave = useCallback(() => {
    const current = sessionRef.current;
    if (!current) {
      return;
    }
    Alert.alert('Leave chat?', 'This conversation will end for both people.', [
      { text: 'Stay', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.leaveRandomSession(current.sessionId);
          } catch {
            // The server-side session-ended event drives the UI.
          }
          setEndingReason('LEFT');
          setState('ended');
        },
      },
    ]);
  }, []);

  const sendMessage = useCallback(async () => {
    const current = sessionRef.current;
    const content = input.trim();
    if (!current || !content) {
      return;
    }
    setInput('');
    setActionError(null);
    const socket = await getChatSocket();
    if (!socket) {
      setActionError('You are not signed in.');
      return;
    }
    const clientMessageId = `r-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    socket.emit('random:typing', { sessionId: current.sessionId, isTyping: false });
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        socket.off('random:message:ack', handler);
        setActionError('Send timed out. Check your connection and try again.');
        resolve();
      }, 10_000);
      const handler = (ack: RandomMessageAck) => {
        if (!ack || ack.clientMessageId !== clientMessageId) {
          return;
        }
        clearTimeout(timer);
        socket.off('random:message:ack', handler);
        if (ack.ok && ack.message) {
          mergeMessages([ack.message]);
        } else if (ack.error) {
          setActionError(ack.error);
        }
        resolve();
      };
      socket.on('random:message:ack', handler);
      socket.emit('random:message:send', {
        sessionId: current.sessionId,
        content,
        clientMessageId,
      });
    });
  }, [input, mergeMessages]);

  const handleTyping = useCallback(
    async (text: string) => {
      setInput(text);
      const current = sessionRef.current;
      if (!current || stateRef.current !== 'chat') {
        return;
      }
      const now = Date.now();
      if (now - lastTypingEmitRef.current < 2000) {
        return;
      }
      lastTypingEmitRef.current = now;
      try {
        const socket = await getChatSocket();
        socket?.emit('random:typing', { sessionId: current.sessionId, isTyping: text.length > 0 });
      } catch {
        // Typing signals are best-effort.
      }
    },
    [],
  );

  const handleReport = useCallback(
    async (reason: (typeof REPORT_REASON_OPTIONS)[number]['value']) => {
      const current = sessionRef.current;
      setShowReportPicker(false);
      if (!current) {
        return;
      }
      try {
        await api.reportRandomSession(current.sessionId, { reason });
        Alert.alert('Reported', 'Thanks — our moderation team will review this conversation.');
      } catch (error: any) {
        Alert.alert('Could not report', error?.message ?? 'Please try again.');
      }
    },
    [],
  );

  const handleBlock = useCallback(() => {
    const current = sessionRef.current;
    if (!current) {
      return;
    }
    Alert.alert('Block this person?', 'They will be blocked and this chat will end. You will never be matched with them again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Block',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.blockRandomSession(current.sessionId);
          } catch (error: any) {
            Alert.alert('Could not block', error?.message ?? 'Please try again.');
            return;
          }
          setEndingReason('BLOCKED');
          setState('ended');
        },
      },
    ]);
  }, []);

  const handleFriendRequest = useCallback(async () => {
    const current = sessionRef.current;
    if (!current || friendRequestSent) {
      return;
    }
    try {
      await api.sendRandomFriendRequest(current.sessionId);
      setFriendRequestSent(true);
      Alert.alert('Friend request sent', 'If they accept, you will be able to chat normally.');
    } catch (error: any) {
      Alert.alert('Could not send friend request', error?.message ?? 'Please try again.');
    }
  }, [friendRequestSent]);

  if (!user) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <SignInPrompt message="Sign in to try Random Chat during internal testing." />
      </View>
    );
  }

  const remaining = session ? formatRemaining(session.expiresAt, nowMs) : '30:00';
  const remainingMs = session ? new Date(session.expiresAt).getTime() - nowMs : 0;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton} accessibilityLabel="Back">
          <Text style={styles.backText}>‹</Text>
        </TouchableOpacity>
        <View style={styles.headerMain}>
          <Text style={styles.title}>Random Chat</Text>
          <Text style={styles.subtitle}>Internal testing · anonymous · 30 minutes</Text>
        </View>
      </View>

      {!socketConnected && (state === 'chat' || state === 'searching') ? (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>Connection lost — reconnecting…</Text>
        </View>
      ) : null}
      {actionError ? (
        <TouchableOpacity style={styles.errorBanner} onPress={() => setActionError(null)}>
          <Text style={styles.errorBannerText}>{actionError}</Text>
        </TouchableOpacity>
      ) : null}

      {state === 'loading' ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#007AFF" />
        </View>
      ) : state === 'unavailable' ? (
        <View style={styles.center}>
          <Text style={styles.emoji}>🎲</Text>
          <Text style={styles.centerTitle}>Random Chat is currently unavailable.</Text>
          <Text style={styles.centerBody}>
            Random Chat is in internal testing only. Please check back later.
          </Text>
        </View>
      ) : state === 'idle' ? (
        <View style={styles.center}>
          <Text style={styles.emoji}>🎲</Text>
          <Text style={styles.centerTitle}>Chat with a stranger, anonymously</Text>
          <Text style={styles.centerBody}>
            You will get a temporary name. Neither of you can see the other&apos;s profile.
            Chats last up to 30 minutes and are then deleted.
          </Text>
          <TouchableOpacity style={styles.primaryButton} onPress={handleStart}>
            <Text style={styles.primaryButtonText}>Start Random Chat</Text>
          </TouchableOpacity>
        </View>
      ) : state === 'searching' ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#007AFF" />
          <Text style={styles.centerTitle}>Finding someone…</Text>
          <Text style={styles.centerBody}>Waiting for another tester to join.</Text>
          <TouchableOpacity style={styles.secondaryButton} onPress={handleCancelSearch}>
            <Text style={styles.secondaryButtonText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      ) : state === 'ended' ? (
        <View style={styles.center}>
          <Text style={styles.emoji}>👋</Text>
          <Text style={styles.centerTitle}>Chat ended</Text>
          <Text style={styles.centerBody}>{endedMessage(endingReason)}</Text>
          {session ? (
            <Text style={styles.centerBody}>You were {session.myAlias} · they were {session.partnerAlias}</Text>
          ) : null}
          {!friendRequestSent ? (
            <TouchableOpacity style={styles.secondaryButton} onPress={handleFriendRequest}>
              <Text style={styles.secondaryButtonText}>Add as friend</Text>
            </TouchableOpacity>
          ) : (
            <Text style={styles.sentText}>Friend request sent ✓</Text>
          )}
          <TouchableOpacity style={styles.primaryButton} onPress={handleStart}>
            <Text style={styles.primaryButtonText}>Find another person</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.textButton} onPress={() => navigation.goBack()}>
            <Text style={styles.textButtonText}>Done</Text>
          </TouchableOpacity>
        </View>
      ) : (
        session && (
          <KeyboardAvoidingView
            style={styles.chatWrap}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={styles.partnerBar}>
              <Avatar name={session.partnerAlias} size={36} />
              <View style={styles.partnerMain}>
                <Text style={styles.partnerAlias}>{session.partnerAlias}</Text>
                <Text style={styles.partnerStatus}>
                  {partnerTyping ? 'typing…' : partnerOnline ? 'online now' : 'disconnected — waiting to reconnect'}
                </Text>
              </View>
              <View style={[styles.timerPill, remainingMs < 60_000 && styles.timerPillDanger]}>
                <Text style={[styles.timerText, remainingMs < 60_000 && styles.timerTextDanger]}>
                  {remaining}
                </Text>
              </View>
            </View>
            <Text style={styles.meAlias}>You are {session.myAlias}</Text>
            {expiringSoon || remainingMs < 60_000 ? (
              <View style={styles.banner}>
                <Text style={styles.bannerText}>This session is about to expire.</Text>
              </View>
            ) : null}

            <FlatList
              ref={listRef}
              data={messages}
              keyExtractor={(item) => item.id}
              style={styles.messages}
              contentContainerStyle={styles.messagesContent}
              renderItem={({ item }) => (
                <View style={[styles.bubbleRow, item.mine ? styles.bubbleRowMe : styles.bubbleRowPartner]}>
                  <View style={[styles.bubble, item.mine ? styles.bubbleMe : styles.bubblePartner]}>
                    <Text style={[styles.bubbleText, item.mine ? styles.bubbleTextMe : styles.bubbleTextPartner]}>
                      {item.content}
                    </Text>
                    <Text style={[styles.bubbleTime, item.mine ? styles.bubbleTimeMe : styles.bubbleTimePartner]}>
                      {new Date(item.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                    </Text>
                  </View>
                </View>
              )}
              ListEmptyComponent={<Text style={styles.emptyChat}>Say hi 👋</Text>}
            />

            <View style={styles.controlsRow}>
              <TouchableOpacity style={styles.controlButton} onPress={handleSkip}>
                <Text style={styles.controlButtonText}>Skip</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.controlButton} onPress={handleLeave}>
                <Text style={styles.controlButtonText}>Leave</Text>
              </TouchableOpacity>
              {!friendRequestSent ? (
                <TouchableOpacity style={styles.controlButton} onPress={handleFriendRequest}>
                  <Text style={styles.controlButtonText}>Add friend</Text>
                </TouchableOpacity>
              ) : (
                <Text style={styles.sentTextInline}>Request sent ✓</Text>
              )}
              <TouchableOpacity style={styles.controlButton} onPress={() => setShowReportPicker(true)}>
                <Text style={styles.controlButtonText}>Report</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.controlButtonDanger} onPress={handleBlock}>
                <Text style={styles.controlButtonDangerText}>Block</Text>
              </TouchableOpacity>
            </View>

            <View style={[styles.inputRow, { paddingBottom: insets.bottom + 8 }]}>
              <TextInput
                style={styles.input}
                value={input}
                onChangeText={handleTyping}
                placeholder="Message…"
                placeholderTextColor="#8E8E93"
                multiline
                maxLength={2000}
                returnKeyType="send"
                onSubmitEditing={sendMessage}
              />
              <TouchableOpacity
                style={[styles.sendButton, !input.trim() && styles.sendButtonDisabled]}
                onPress={sendMessage}
                disabled={!input.trim()}
                accessibilityLabel="Send message"
              >
                <Text style={styles.sendButtonText}>➤</Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        )
      )}

      {showReportPicker ? (
        <View style={styles.modalBackdrop}>
          <View style={styles.reportSheet}>
            <Text style={styles.reportTitle}>Report this person</Text>
            {REPORT_REASON_OPTIONS.map((option) => (
              <TouchableOpacity
                key={option.value}
                style={styles.reportOption}
                onPress={() => handleReport(option.value)}
              >
                <Text style={styles.reportOptionText}>{option.label}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={styles.reportCancel} onPress={() => setShowReportPicker(false)}>
              <Text style={styles.reportCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E5E5EA' },
  backButton: { paddingHorizontal: 8, paddingVertical: 4 },
  backText: { fontSize: 28, color: '#007AFF', lineHeight: 30 },
  headerMain: { flex: 1 },
  title: { fontSize: 20, fontWeight: '700', color: '#111' },
  subtitle: { fontSize: 12, color: '#8E8E93' },
  banner: { backgroundColor: '#FFF4E0', paddingVertical: 6, paddingHorizontal: 14 },
  bannerText: { fontSize: 13, color: '#7A5A00', textAlign: 'center' },
  errorBanner: { backgroundColor: '#FDECEC', paddingVertical: 6, paddingHorizontal: 14 },
  errorBannerText: { fontSize: 13, color: '#B3261E', textAlign: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 12 },
  emoji: { fontSize: 48 },
  centerTitle: { fontSize: 20, fontWeight: '700', color: '#111', textAlign: 'center' },
  centerBody: { fontSize: 15, color: '#636366', textAlign: 'center', lineHeight: 21 },
  primaryButton: { backgroundColor: '#007AFF', borderRadius: 24, paddingVertical: 13, paddingHorizontal: 30, marginTop: 8 },
  primaryButtonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  secondaryButton: { borderWidth: 1, borderColor: '#007AFF', borderRadius: 24, paddingVertical: 11, paddingHorizontal: 26 },
  secondaryButtonText: { color: '#007AFF', fontSize: 15, fontWeight: '600' },
  textButton: { paddingVertical: 10 },
  textButtonText: { color: '#007AFF', fontSize: 15 },
  sentText: { color: '#2E7D32', fontSize: 15, fontWeight: '600' },
  sentTextInline: { color: '#2E7D32', fontSize: 13, fontWeight: '600' },
  chatWrap: { flex: 1 },
  partnerBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E5E5EA' },
  partnerMain: { flex: 1 },
  partnerAlias: { fontSize: 16, fontWeight: '600', color: '#111' },
  partnerStatus: { fontSize: 12, color: '#8E8E93' },
  timerPill: { backgroundColor: '#EAF3FF', borderRadius: 14, paddingVertical: 4, paddingHorizontal: 10 },
  timerPillDanger: { backgroundColor: '#FDECEC' },
  timerText: { fontSize: 14, fontWeight: '700', color: '#007AFF' },
  timerTextDanger: { color: '#B3261E' },
  meAlias: { fontSize: 12, color: '#8E8E93', textAlign: 'center', paddingVertical: 6 },
  messages: { flex: 1 },
  messagesContent: { paddingHorizontal: 12, paddingVertical: 10, gap: 6 },
  emptyChat: { textAlign: 'center', color: '#8E8E93', marginTop: 24 },
  bubbleRow: { flexDirection: 'row' },
  bubbleRowMe: { justifyContent: 'flex-end' },
  bubbleRowPartner: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '78%', borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8 },
  bubbleMe: { backgroundColor: '#007AFF', borderBottomRightRadius: 4 },
  bubblePartner: { backgroundColor: '#E9E9EB', borderBottomLeftRadius: 4 },
  bubbleText: { fontSize: 16 },
  bubbleTextMe: { color: '#fff' },
  bubbleTextPartner: { color: '#111' },
  bubbleTime: { fontSize: 10, marginTop: 2 },
  bubbleTimeMe: { color: 'rgba(255,255,255,0.75)', textAlign: 'right' },
  bubbleTimePartner: { color: '#8E8E93' },
  controlsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E5E5EA', alignItems: 'center' },
  controlButton: { borderWidth: 1, borderColor: '#C7C7CC', borderRadius: 16, paddingVertical: 6, paddingHorizontal: 12 },
  controlButtonText: { fontSize: 13, fontWeight: '600', color: '#111' },
  controlButtonDanger: { borderWidth: 1, borderColor: '#B3261E', borderRadius: 16, paddingVertical: 6, paddingHorizontal: 12 },
  controlButtonDangerText: { fontSize: 13, fontWeight: '600', color: '#B3261E' },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E5E5EA' },
  input: { flex: 1, maxHeight: 120, borderWidth: 1, borderColor: '#C7C7CC', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9, fontSize: 16, color: '#111' },
  sendButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#007AFF', alignItems: 'center', justifyContent: 'center' },
  sendButtonDisabled: { backgroundColor: '#C7C7CC' },
  sendButtonText: { color: '#fff', fontSize: 16 },
  modalBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  reportSheet: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, gap: 4 },
  reportTitle: { fontSize: 18, fontWeight: '700', color: '#111', marginBottom: 8 },
  reportOption: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E5E5EA' },
  reportOptionText: { fontSize: 16, color: '#111' },
  reportCancel: { paddingVertical: 14, alignItems: 'center' },
  reportCancelText: { fontSize: 16, fontWeight: '600', color: '#007AFF' },
});
