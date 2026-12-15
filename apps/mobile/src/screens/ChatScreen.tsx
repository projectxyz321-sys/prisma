import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import {
  api,
  ApiError,
  type ChatMessageRecord,
  type ChatOtherUser,
  type ReportTargetType,
} from '../services/api';
import { useAuth } from '../store/AuthContext';
import Avatar from '../components/Avatar';
import ReportModal from '../components/ReportModal';
import { confirmBlockUser, confirmUnblockUser } from '../utils/blocking';
import { formatClockTime, formatRelativeTime } from '../utils/time';
import {
  emitMarkDelivered,
  emitMarkRead,
  getChatSocket,
  sendMessageViaSocket,
  type PresenceUpdate,
} from '../services/chatSocket';
import { setActivePushChatId } from '../services/pushNotifications';
import {
  pickImage,
  pickVideo,
  startMediaUpload,
  type MediaUploadOptions,
  type PickedMedia,
} from '../services/mediaUpload';

interface UiMessage extends ChatMessageRecord {
  localStatus?: 'sending' | 'failed';
  uploadProgress?: number | null;
  retryMediaId?: string | null;
}

let clientIdCounter = 0;
function genClientMessageId(): string {
  clientIdCounter += 1;
  return `cm-${Date.now().toString(36)}-${clientIdCounter.toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

function VideoBubble({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri);
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={() => {
        if (player.playing) {
          player.pause();
        } else {
          player.play();
        }
      }}
    >
      <VideoView
        player={player}
        style={styles.video}
        contentFit="contain"
        nativeControls={false}
        surfaceType="textureView"
      />
      {!isPlaying ? (
        <View style={styles.videoOverlay}>
          <Text style={styles.videoPlayText}>▶ Play</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

export default function ChatScreen({ route, navigation }: any) {
  const chatId: string = route.params?.chatId;
  const initialOther: ChatOtherUser | null = route.params?.otherUser ?? null;
  const { user } = useAuth();
  const myId = user?.id ?? '';
  const insets = useSafeAreaInsets();

  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [otherUser, setOtherUser] = useState<ChatOtherUser | null>(initialOther);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [attachBusy, setAttachBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  // Phase 6: report target + whether the other participant is blocked by me.
  const [reportTarget, setReportTarget] = useState<{
    targetType: ReportTargetType;
    targetId: string;
    label?: string;
  } | null>(null);
  const [blockedOther, setBlockedOther] = useState(false);

  const messagesRef = useRef<UiMessage[]>(messages);
  messagesRef.current = messages;
  const nextCursorRef = useRef<string | null>(nextCursor);
  nextCursorRef.current = nextCursor;
  const otherRef = useRef<ChatOtherUser | null>(otherUser);
  otherRef.current = otherUser;

  // Foreground pushes for this conversation are suppressed in the push
  // service while it is on screen (socket delivery already happened).
  useEffect(() => {
    setActivePushChatId(chatId);
    return () => setActivePushChatId(null);
  }, [chatId]);

  // Phase 6: reflect whether I have blocked the other participant so the
  // header/menu can offer Unblock instead of Block.
  const otherUserId = otherUser?.id;
  useEffect(() => {
    if (!otherUserId) {
      setBlockedOther(false);
      return;
    }
    let cancelled = false;
    api
      .listBlockedUsers()
      .then((result) => {
        if (!cancelled) {
          setBlockedOther(result.blocked.some((entry) => entry.userId === otherUserId));
        }
      })
      .catch(() => {
        if (!cancelled) setBlockedOther(false);
      });
    return () => {
      cancelled = true;
    };
  }, [otherUserId]);

  const otherLabel =
    otherUser?.displayName ||
    (otherUser?.username ? `@${otherUser.username}` : 'this user');

  const openMessageMenu = (item: UiMessage) => {
    if (item.senderId === myId) return;
    const buttons: { text: string; style?: 'cancel' | 'destructive' | 'default'; onPress?: () => void }[] = [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Report message',
        onPress: () =>
          setReportTarget({ targetType: 'MESSAGE', targetId: item.id, label: 'this message' }),
      },
    ];
    if (otherUser) {
      buttons.push(
        blockedOther
          ? {
              text: 'Unblock user',
              onPress: () =>
                confirmUnblockUser(otherUser.id, otherLabel, () => setBlockedOther(false)),
            }
          : {
              text: 'Block user',
              style: 'destructive' as const,
              onPress: () => confirmBlockUser(otherUser.id, otherLabel, () => setBlockedOther(true)),
            },
      );
    }
    Alert.alert('Message options', undefined, buttons);
  };

  const replaceLocalWithServer = useCallback((clientMessageId: string, serverMessage: ChatMessageRecord) => {
    setMessages((prev) => {
      const index = prev.findIndex((m) => m.clientMessageId === clientMessageId);
      if (index < 0) {
        return prev.some((m) => m.id === serverMessage.id) ? prev : [...prev, serverMessage];
      }
      const next = [...prev];
      next[index] = serverMessage;
      return next;
    });
  }, []);

  const markFailed = useCallback((clientMessageId: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.clientMessageId === clientMessageId ? { ...m, localStatus: 'failed' as const } : m)),
    );
  }, []);

  const deliver = useCallback(
    async (clientMessageId: string, content: string, mediaId?: string) => {
      const ack = await sendMessageViaSocket({
        chatId,
        content: content ? content : undefined,
        mediaId,
        clientMessageId,
      });
      if (ack.ok && ack.message) {
        replaceLocalWithServer(clientMessageId, ack.message);
        return;
      }
      try {
        const message = await api.sendChatMessage(chatId, {
          content: content ? content : undefined,
          mediaId,
          clientMessageId,
        });
        replaceLocalWithServer(clientMessageId, message);
      } catch {
        markFailed(clientMessageId);
      }
    },
    [chatId, markFailed, replaceLocalWithServer],
  );

  const markReadUpToLatest = useCallback(
    (list: UiMessage[]) => {
      const latestIncoming = [...list].reverse().find((m) => m.senderId !== myId);
      if (latestIncoming) {
        emitMarkRead(chatId, latestIncoming.id);
        void api.markChatRead(chatId, latestIncoming.id).catch(() => undefined);
      }
    },
    [chatId, myId],
  );

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [page, chatResult] = await Promise.all([
        api.listChatMessages(chatId, { limit: 30 }),
        api.getChat(chatId).catch(() => null),
      ]);
      setMessages(page.messages);
      setNextCursor(page.nextCursor);
      if (chatResult?.otherUser) {
        setOtherUser(chatResult.otherUser);
      }
      markReadUpToLatest(page.messages);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load this conversation.');
    } finally {
      setLoading(false);
    }
  }, [chatId, markReadUpToLatest]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    if (!myId) return;
    let cancelled = false;
    let socket: any = null;

    const handleNewMessage = (message: ChatMessageRecord) => {
      if (!message || message.chatId !== chatId) return;
      setMessages((prev) => {
        const byId = prev.findIndex((m) => m.id === message.id);
        if (byId >= 0) {
          const next = [...prev];
          next[byId] = message;
          return next;
        }
        if (message.clientMessageId) {
          const localIndex = prev.findIndex(
            (m) => m.clientMessageId === message.clientMessageId && m.senderId === message.senderId,
          );
          if (localIndex >= 0) {
            const next = [...prev];
            next[localIndex] = message;
            return next;
          }
        }
        return [...prev, message];
      });
      if (message.senderId !== myId) {
        emitMarkDelivered(message.id);
        emitMarkRead(chatId, message.id);
        void api.markChatRead(chatId, message.id).catch(() => undefined);
      }
    };

    const handleStatus = (status: any) => {
      if (!status) return;
      if (status.messageId) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === status.messageId
              ? {
                  ...m,
                  status: status.status,
                  deliveredAt: status.deliveredAt ?? m.deliveredAt,
                  readAt: status.readAt ?? m.readAt,
                }
              : m,
          ),
        );
        return;
      }
      if (status.upToMessageId && status.status === 'READ') {
        const target = messagesRef.current.find((m) => m.id === status.upToMessageId);
        if (!target) return;
        const targetTime = new Date(target.createdAt).getTime();
        setMessages((prev) =>
          prev.map((m) =>
            m.senderId === myId && new Date(m.createdAt).getTime() <= targetTime
              ? { ...m, status: 'READ' as const, readAt: status.readAt ?? m.readAt }
              : m,
          ),
        );
      }
    };

    const handlePresence = (update: PresenceUpdate) => {
      const other = otherRef.current;
      if (!other || update.userId !== other.id) return;
      setOtherUser((prev) =>
        prev ? { ...prev, isOnline: update.isOnline, lastSeenAt: update.lastSeenAt } : prev,
      );
    };

    const handleSnapshot = (entries: any) => {
      if (!Array.isArray(entries)) return;
      const other = otherRef.current;
      if (!other) return;
      const hit = entries.find((e) => e.userId === other.id);
      if (hit) {
        setOtherUser((prev) =>
          prev ? { ...prev, isOnline: hit.isOnline, lastSeenAt: hit.lastSeenAt } : prev,
        );
      }
    };

    const handleConnect = () => {
      setConnected(true);
      api
        .listChatMessages(chatId, { limit: 30 })
        .then((page) => {
          setMessages((prev) => {
            const serverIds = new Set(page.messages.map((m) => m.id));
            const merged = [...page.messages];
            for (const local of prev) {
              if (!serverIds.has(local.id)) {
                merged.push(local);
              }
            }
            merged.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
            return merged;
          });
          setNextCursor(page.nextCursor);
          markReadUpToLatest(page.messages);
        })
        .catch(() => undefined);
    };

    const handleDisconnect = () => setConnected(false);

    (async () => {
      socket = await getChatSocket();
      if (cancelled || !socket) return;
      if (socket.connected) {
        setConnected(true);
      }
      socket.on('connect', handleConnect);
      socket.on('disconnect', handleDisconnect);
      socket.on('message:new', handleNewMessage);
      socket.on('message:status', handleStatus);
      socket.on('presence:update', handlePresence);
      socket.on('presence:snapshot', handleSnapshot);
    })();

    return () => {
      cancelled = true;
      if (socket) {
        socket.off('connect', handleConnect);
        socket.off('disconnect', handleDisconnect);
        socket.off('message:new', handleNewMessage);
        socket.off('message:status', handleStatus);
        socket.off('presence:update', handlePresence);
        socket.off('presence:snapshot', handleSnapshot);
      }
    };
  }, [chatId, myId, markReadUpToLatest]);

  const loadOlder = useCallback(async () => {
    if (!nextCursorRef.current || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await api.listChatMessages(chatId, { before: nextCursorRef.current, limit: 30 });
      setNextCursor(page.nextCursor);
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        return [...page.messages.filter((m) => !seen.has(m.id)), ...prev];
      });
    } catch {
      // Keep current messages; scrolling again retries.
    } finally {
      setLoadingOlder(false);
    }
  }, [chatId, loadingOlder]);

  const makeOptimistic = useCallback(
    (clientMessageId: string, patch: Partial<UiMessage>): UiMessage => ({
      id: `local-${clientMessageId}`,
      chatId,
      senderId: myId,
      content: null,
      clientMessageId,
      status: 'SENT',
      deliveredAt: null,
      readAt: null,
      createdAt: new Date().toISOString(),
      media: null,
      localStatus: 'sending',
      uploadProgress: null,
      retryMediaId: null,
      ...patch,
    }),
    [chatId, myId],
  );

  const handleSendText = () => {
    const text = input.trim();
    if (!text) return;
    const clientMessageId = genClientMessageId();
    setMessages((prev) => [...prev, makeOptimistic(clientMessageId, { content: text })]);
    setInput('');
    void deliver(clientMessageId, text);
  };

  const handleAttach = async (kind: 'IMAGE' | 'VIDEO') => {
    if (attachBusy) return;
    let picked: PickedMedia | null;
    try {
      picked = kind === 'IMAGE' ? await pickImage() : await pickVideo();
    } catch {
      setError('Could not open that file. Please try a different one.');
      return;
    }
    if (!picked) return;
    setError(null);

    const clientMessageId = genClientMessageId();
    const caption = input.trim();
    setMessages((prev) => [
      ...prev,
      makeOptimistic(clientMessageId, {
        content: caption || null,
        media: { id: `local-${clientMessageId}`, category: kind, mimeType: picked.mimeType, url: picked.uri },
        uploadProgress: 0,
      }),
    ]);
    setInput('');
    setAttachBusy(true);
    const options: MediaUploadOptions = {
      category: kind,
      visibility: 'PRIVATE',
      onProgress: (fraction) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.clientMessageId === clientMessageId ? { ...m, uploadProgress: fraction } : m,
          ),
        );
      },
    };
    try {
      const { mediaId } = await startMediaUpload(picked, options).promise;
      setAttachBusy(false);
      setMessages((prev) =>
        prev.map((m) =>
          m.clientMessageId === clientMessageId ? { ...m, uploadProgress: 1, retryMediaId: mediaId } : m,
        ),
      );
      await deliver(clientMessageId, caption, mediaId);
    } catch {
      setAttachBusy(false);
      markFailed(clientMessageId);
    }
  };

  const handleRetry = (message: UiMessage) => {
    if (!message.clientMessageId || message.localStatus !== 'failed') return;
    setMessages((prev) =>
      prev.map((m) =>
        m.clientMessageId === message.clientMessageId
          ? { ...m, localStatus: 'sending' as const, uploadProgress: m.retryMediaId ? 1 : m.uploadProgress }
          : m,
      ),
    );
    void deliver(message.clientMessageId, message.content ?? '', message.retryMediaId ?? undefined);
  };

  const presenceLabel = !otherUser
    ? ''
    : !connected
      ? 'Connecting…'
      : otherUser.isOnline
        ? 'Online'
        : otherUser.lastSeenAt
          ? `Last seen ${formatRelativeTime(otherUser.lastSeenAt)}`
          : '';

  const renderReceipt = (message: UiMessage) => {
    if (message.localStatus === 'sending') {
      return <Text style={styles.receipt}>{message.uploadProgress !== null && message.uploadProgress !== undefined && message.uploadProgress < 1 ? 'Uploading…' : 'Sending…'}</Text>;
    }
    if (message.localStatus === 'failed') {
      return (
        <TouchableOpacity onPress={() => handleRetry(message)} disabled={!message.clientMessageId}>
          <Text style={styles.receiptFailed}>
            Failed{message.retryMediaId || !message.media ? ' · Retry' : ''}
          </Text>
        </TouchableOpacity>
      );
    }
    if (message.status === 'READ') return <Text style={[styles.receipt, styles.receiptRead]}>✓✓</Text>;
    if (message.status === 'DELIVERED') return <Text style={styles.receipt}>✓✓</Text>;
    return <Text style={styles.receipt}>✓</Text>;
  };

  const renderItem = ({ item }: { item: UiMessage }) => {
    const isMine = item.senderId === myId;
    return (
      <View style={[styles.bubbleRow, isMine ? styles.bubbleRowMine : styles.bubbleRowTheirs]}>
        <TouchableOpacity
          activeOpacity={1}
          style={[styles.bubble, isMine ? styles.bubbleMine : styles.bubbleTheirs]}
          onLongPress={() => openMessageMenu(item)}
        >
          {item.media?.url && item.media.category === 'IMAGE' ? (
            <Image source={{ uri: item.media.url }} style={styles.image} resizeMode="cover" />
          ) : item.media?.url && item.media.category === 'VIDEO' ? (
            <VideoBubble uri={item.media.url} />
          ) : item.media ? (
            <Text style={styles.attachmentFallback}>
              {item.media.category === 'VIDEO' ? 'Video attachment' : 'Photo attachment'}
            </Text>
          ) : null}
          {item.uploadProgress !== null &&
          item.uploadProgress !== undefined &&
          item.uploadProgress < 1 ? (
            <View style={styles.progressTrack}>
              <View
                style={[styles.progressFill, { width: `${Math.round(item.uploadProgress * 100)}%` }]}
              />
            </View>
          ) : null}
          {item.content ? (
            <Text style={[styles.bubbleText, isMine ? styles.bubbleTextMine : null]}>{item.content}</Text>
          ) : null}
          <View style={styles.bubbleFooter}>
            <Text style={[styles.bubbleTime, isMine ? styles.bubbleTimeMine : null]}>
              {formatClockTime(item.createdAt)}
            </Text>
            {isMine ? renderReceipt(item) : null}
          </View>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
          <Text style={styles.backText}>‹</Text>
        </TouchableOpacity>
        <Avatar
          uri={otherUser?.avatarUrl}
          name={otherUser?.displayName ?? otherUser?.username}
          size={38}
          showOnlineDot
          isOnline={!!otherUser?.isOnline}
        />
        <View style={styles.headerMain}>
          <Text style={styles.headerName} numberOfLines={1}>
            {otherUser?.displayName ?? otherUser?.username ?? 'Chat'}
          </Text>
          {presenceLabel ? <Text style={styles.headerPresence}>{presenceLabel}</Text> : null}
        </View>
        {user && otherUser ? (
          <View style={styles.headerActions}>
            <TouchableOpacity
              onPress={() =>
                setReportTarget({ targetType: 'USER', targetId: otherUser.id, label: otherLabel })
              }
              accessibilityLabel="Report user"
            >
              <Text style={styles.headerAction}>Report</Text>
            </TouchableOpacity>
            {blockedOther ? (
              <TouchableOpacity
                onPress={() => confirmUnblockUser(otherUser.id, otherLabel, () => setBlockedOther(false))}
                accessibilityLabel="Unblock user"
              >
                <Text style={[styles.headerAction, styles.headerActionDanger]}>Unblock</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={() => confirmBlockUser(otherUser.id, otherLabel, () => setBlockedOther(true))}
                accessibilityLabel="Block user"
              >
                <Text style={[styles.headerAction, styles.headerActionDanger]}>Block</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : null}
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#007AFF" />
          <Text style={styles.muted}>Loading messages…</Text>
        </View>
      ) : error && messages.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={() => void loadInitial()}>
            <Text style={styles.retryButtonText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <FlatList
            data={messages}
            keyExtractor={(item) => item.id}
            renderItem={renderItem}
            inverted
            onEndReached={() => void loadOlder()}
            onEndReachedThreshold={0.2}
            ListHeaderComponent={
              loadingOlder ? <ActivityIndicator color="#007AFF" style={styles.olderSpinner} /> : undefined
            }
            ListEmptyComponent={
              <View style={styles.empty}>
                <Text style={styles.emptyText}>No messages yet. Say hello!</Text>
              </View>
            }
            contentContainerStyle={styles.listContent}
          />
          {error ? (
            <View style={styles.errorStrip}>
              <Text style={styles.errorStripText}>{error}</Text>
              <TouchableOpacity onPress={() => void loadInitial()}>
                <Text style={styles.errorStripRetry}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, 8) }]}>
            <TouchableOpacity
              style={styles.attachButton}
              onPress={() => void handleAttach('IMAGE')}
              disabled={attachBusy}
            >
              <Text style={styles.attachText}>Photo</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.attachButton}
              onPress={() => void handleAttach('VIDEO')}
              disabled={attachBusy}
            >
              <Text style={styles.attachText}>Video</Text>
            </TouchableOpacity>
            <TextInput
              style={styles.input}
              value={input}
              onChangeText={setInput}
              placeholder="Message…"
              multiline
              maxLength={4000}
              returnKeyType="send"
              onSubmitEditing={handleSendText}
              blurOnSubmit={false}
            />
            <TouchableOpacity
              style={[styles.sendButton, !input.trim() ? styles.sendButtonDisabled : null]}
              onPress={handleSendText}
              disabled={!input.trim()}
            >
              <Text style={styles.sendButtonText}>Send</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      )}

      <ReportModal
        visible={!!reportTarget}
        onClose={() => setReportTarget(null)}
        targetType={reportTarget?.targetType ?? 'USER'}
        targetId={reportTarget?.targetId ?? ''}
        targetLabel={reportTarget?.label}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFFFFF' },
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  muted: { color: '#666666', marginTop: 8 },
  errorText: { color: '#D64545', textAlign: 'center', marginBottom: 12 },
  retryButton: { backgroundColor: '#007AFF', borderRadius: 8, paddingHorizontal: 18, paddingVertical: 10 },
  retryButtonText: { color: '#FFFFFF', fontWeight: '600' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5E5',
  },
  backButton: { paddingHorizontal: 8, paddingVertical: 6 },
  backText: { color: '#007AFF', fontSize: 28, lineHeight: 30 },
  headerMain: { flex: 1, marginLeft: 10 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 8 },
  headerAction: { fontSize: 14, fontWeight: '600', color: '#007AFF' },
  headerActionDanger: { color: '#D92D20' },
  headerName: { fontSize: 16, fontWeight: '700' },
  headerPresence: { fontSize: 12, color: '#666666', marginTop: 1 },
  listContent: { paddingHorizontal: 12, paddingVertical: 10 },
  olderSpinner: { paddingVertical: 12 },
  empty: { paddingTop: 60, alignItems: 'center' },
  emptyText: { color: '#666666', fontSize: 15 },
  bubbleRow: { marginVertical: 3 },
  bubbleRowMine: { alignItems: 'flex-end' },
  bubbleRowTheirs: { alignItems: 'flex-start' },
  bubble: { maxWidth: '78%', borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8 },
  bubbleMine: { backgroundColor: '#007AFF', borderBottomRightRadius: 4 },
  bubbleTheirs: { backgroundColor: '#EDEDEF', borderBottomLeftRadius: 4 },
  bubbleText: { fontSize: 15, color: '#000000' },
  bubbleTextMine: { color: '#FFFFFF' },
  bubbleFooter: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', marginTop: 3 },
  bubbleTime: { fontSize: 11, color: '#8E8E93', marginRight: 4 },
  bubbleTimeMine: { color: 'rgba(255,255,255,0.8)' },
  receipt: { fontSize: 11, color: 'rgba(255,255,255,0.85)' },
  receiptRead: { color: '#7FDBFF' },
  receiptFailed: { fontSize: 11, color: '#FFD2CC', fontWeight: '600' },
  image: { width: 220, height: 160, borderRadius: 10, marginBottom: 4 },
  video: { width: 220, height: 150, borderRadius: 10, marginBottom: 4, backgroundColor: '#000000' },
  videoOverlay: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  videoPlayText: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
  attachmentFallback: { fontSize: 13, color: '#666666', marginBottom: 4 },
  progressTrack: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.4)', marginBottom: 6, overflow: 'hidden' },
  progressFill: { height: 4, backgroundColor: '#FFFFFF', borderRadius: 2 },
  errorStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFF1F1',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  errorStripText: { color: '#D64545', flex: 1, marginRight: 12 },
  errorStripRetry: { color: '#007AFF', fontWeight: '600' },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#E5E5E5',
    backgroundColor: '#FFFFFF',
  },
  attachButton: { paddingHorizontal: 8, paddingVertical: 10 },
  attachText: { color: '#007AFF', fontSize: 13, fontWeight: '600' },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#D1D1D6',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 9,
    fontSize: 15,
    maxHeight: 110,
    backgroundColor: '#F9F9FB',
  },
  sendButton: { backgroundColor: '#007AFF', borderRadius: 18, paddingHorizontal: 16, paddingVertical: 10, marginLeft: 8 },
  sendButtonDisabled: { opacity: 0.4 },
  sendButtonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
});
