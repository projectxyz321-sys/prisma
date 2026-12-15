import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, ApiError, type ChatRecord } from '../services/api';
import { useAuth } from '../store/AuthContext';
import Avatar from '../components/Avatar';
import SignInPrompt from '../components/SignInPrompt';
import { formatRelativeTime } from '../utils/time';
import { getChatSocket, type PresenceUpdate } from '../services/chatSocket';

const PAGE_SIZE = 30;

type PresenceMap = Record<string, { isOnline: boolean; lastSeenAt: string | null }>;

export default function ChatsScreen({ navigation }: any) {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const [chats, setChats] = useState<ChatRecord[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [presence, setPresence] = useState<PresenceMap>({});
  const cursorRef = useRef<string | null>(null);
  cursorRef.current = nextCursor;

  const load = useCallback(async (mode: 'initial' | 'refresh' | 'more' | 'silent') => {
    if (mode === 'more' && !cursorRef.current) return;
    if (mode === 'initial') setLoading(true);
    if (mode === 'refresh') setRefreshing(true);
    if (mode === 'more') setLoadingMore(true);
    try {
      const page = await api.listChats({
        limit: PAGE_SIZE,
        before: mode === 'more' ? cursorRef.current ?? undefined : undefined,
      });
      setNextCursor(page.nextCursor);
      setChats((prev) => {
        if (mode !== 'more') return page.chats;
        const seen = new Set(prev.map((c) => c.id));
        return [...prev, ...page.chats.filter((c) => !seen.has(c.id))];
      });
      setPresence((prev) => {
        const next = { ...prev };
        for (const chat of page.chats) {
          if (chat.otherUser) {
            next[chat.otherUser.id] = {
              isOnline: chat.otherUser.isOnline,
              lastSeenAt: chat.otherUser.lastSeenAt,
            };
          }
        }
        return next;
      });
      setError(null);
    } catch (err) {
      if (mode === 'initial' || mode === 'refresh') {
        setError(err instanceof ApiError ? err.message : 'Could not load your chats. Please try again.');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
    }
  }, []);

  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (user) {
      void load('initial');
    }
  }, [user?.id, load]);

  useFocusEffect(
    useCallback(() => {
      if (user) {
        void loadRef.current('silent');
      }
    }, [user?.id]),
  );

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    let socket: any = null;
    const handlePresence = (update: PresenceUpdate) => {
      setPresence((prev) => ({
        ...prev,
        [update.userId]: { isOnline: update.isOnline, lastSeenAt: update.lastSeenAt },
      }));
    };
    const handleSnapshot = (entries: PresenceUpdate[]) => {
      if (!Array.isArray(entries)) return;
      setPresence((prev) => {
        const next = { ...prev };
        for (const entry of entries) {
          next[entry.userId] = { isOnline: entry.isOnline, lastSeenAt: entry.lastSeenAt };
        }
        return next;
      });
    };
    const handleNewMessage = () => {
      void loadRef.current('silent');
    };
    (async () => {
      socket = await getChatSocket();
      if (cancelled || !socket) return;
      socket.on('presence:update', handlePresence);
      socket.on('presence:snapshot', handleSnapshot);
      socket.on('message:new', handleNewMessage);
    })();
    return () => {
      cancelled = true;
      if (socket) {
        socket.off('presence:update', handlePresence);
        socket.off('presence:snapshot', handleSnapshot);
        socket.off('message:new', handleNewMessage);
      }
    };
  }, [user?.id]);

  if (!user) {
    return (
      <SignInPrompt
        title="Chats"
        message="Sign in to start chatting. You can keep browsing public posts as a guest."
      />
    );
  }

  const previewFor = (chat: ChatRecord): string => {
    const message = chat.lastMessage;
    if (!message) return 'Say hello';
    const prefix = message.senderId === user.id ? 'You: ' : '';
    if (message.content) return `${prefix}${message.content}`;
    if (message.media?.category === 'VIDEO') return `${prefix}Video`;
    if (message.media) return `${prefix}Photo`;
    return `${prefix}Message`;
  };

  const renderItem = ({ item }: { item: ChatRecord }) => {
    const other = item.otherUser;
    const otherPresence = other ? presence[other.id] : undefined;
    const isOnline = otherPresence?.isOnline ?? other?.isOnline ?? false;
    const activityAt = item.lastMessage?.createdAt ?? item.updatedAt;
    return (
      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('ChatDetail', { chatId: item.id, otherUser: other })}
      >
        <Avatar
          uri={other?.avatarUrl}
          name={other?.displayName ?? other?.username}
          size={48}
          showOnlineDot
          isOnline={isOnline}
        />
        <View style={styles.rowMain}>
          <View style={styles.rowTop}>
            <Text style={styles.name} numberOfLines={1}>
              {other?.displayName ?? other?.username ?? 'Chat'}
            </Text>
            <Text style={styles.time}>{formatRelativeTime(activityAt)}</Text>
          </View>
          <View style={styles.rowBottom}>
            <Text
              style={[styles.preview, item.unreadCount > 0 ? styles.previewUnread : null]}
              numberOfLines={1}
            >
              {previewFor(item)}
            </Text>
            {item.unreadCount > 0 ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{item.unreadCount > 99 ? '99+' : item.unreadCount}</Text>
              </View>
            ) : null}
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Text style={styles.title}>Chats</Text>
        <TouchableOpacity style={styles.newButton} onPress={() => navigation.navigate('NewChat')}>
          <Text style={styles.newButtonText}>New chat</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#007AFF" />
          <Text style={styles.muted}>Loading chats…</Text>
        </View>
      ) : error && chats.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={() => void load('initial')}>
            <Text style={styles.retryButtonText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={chats}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void load('refresh')} />
          }
          onEndReached={() => void load('more')}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            loadingMore ? <ActivityIndicator color="#007AFF" style={styles.footerSpinner} /> : undefined
          }
          ListEmptyComponent={
            <View style={styles.center}>
              <Text style={styles.emptyTitle}>No conversations yet</Text>
              <Text style={styles.muted}>Chat with your friends once you connect.</Text>
              <TouchableOpacity style={styles.retryButton} onPress={() => navigation.navigate('NewChat')}>
                <Text style={styles.retryButtonText}>Start a chat</Text>
              </TouchableOpacity>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFFFFF' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5E5',
  },
  title: { fontSize: 24, fontWeight: 'bold' },
  newButton: {
    backgroundColor: '#007AFF',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  newButtonText: { color: '#FFFFFF', fontWeight: '600', fontSize: 14 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  muted: { color: '#666666', marginTop: 8, textAlign: 'center' },
  emptyTitle: { fontSize: 17, fontWeight: '600', marginBottom: 4 },
  errorText: { color: '#D64545', textAlign: 'center', marginBottom: 12 },
  retryButton: {
    backgroundColor: '#007AFF',
    borderRadius: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    marginTop: 14,
  },
  retryButtonText: { color: '#FFFFFF', fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12 },
  rowMain: { flex: 1, marginLeft: 12 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  name: { fontSize: 16, fontWeight: '600', flex: 1, marginRight: 8 },
  time: { fontSize: 12, color: '#999999' },
  rowBottom: { flexDirection: 'row', alignItems: 'center', marginTop: 3 },
  preview: { flex: 1, fontSize: 14, color: '#666666' },
  previewUnread: { color: '#000000', fontWeight: '600' },
  badge: {
    backgroundColor: '#FF3B30',
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    marginLeft: 8,
  },
  badgeText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  footerSpinner: { paddingVertical: 16 },
});
