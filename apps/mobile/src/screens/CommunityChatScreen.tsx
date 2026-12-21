import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Image,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { useAuth } from '../store/AuthContext';
import { api, CommunityChatMessage, CommunityChat } from '../services/api';
import { onCommunityMessage } from '../services/chatSocket';
import SignInPrompt from '../components/SignInPrompt';

interface Params {
  communityId: string;
}

export default function CommunityChatScreen({ route }: any) {
  const { communityId } = route.params as Params;
  const { user } = useAuth();

  if (!user) {
    return <SignInPrompt title="Community Chat" message="Sign in to join the chat." />;
  }

  const [chat, setChat] = useState<CommunityChat | null>(null);
  const [messages, setMessages] = useState<CommunityChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const flatListRef = useRef<FlatList<CommunityChatMessage>>(null);
  const clientMessageIdRef = useRef(0);

  const loadChat = async () => {
    try {
      const chats = await api.listCommunityChats(communityId);
      if (chats.chats.length > 0) {
        setChat(chats.chats[0]);
        await loadMessages(true);
      } else {
        setLoading(false);
      }
    } catch (error: any) {
      console.error('Failed to load community chat:', error);
      setLoading(false);
    }
  };

  const loadMessages = useCallback(async (reset = false) => {
    if (!chat) return;
    try {
      const response = await api.listCommunityChatMessages(chat.id, {
        limit: 50,
        before: reset ? undefined : cursor ?? undefined,
      });
      setMessages((prev) => (reset ? response.messages.reverse() : [...response.messages.reverse(), ...prev]));
      setCursor(response.nextCursor);
      setHasMore(!!response.nextCursor);
    } catch (error: any) {
      console.error('Failed to load messages:', error);
    } finally {
      setLoading(false);
    }
  }, [chat, cursor]);

  useEffect(() => {
    loadChat();
  }, [communityId]);

  useEffect(() => {
    if (!chat) return;
    const unsubscribe = onCommunityMessage((msg: CommunityChatMessage) => {
      if (msg.chatId === chat.id) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.id || m.clientMessageId === msg.clientMessageId)) {
            return prev;
          }
          return [...prev, msg];
        });
        scrollToBottom();
      }
    });
    return unsubscribe;
  }, [chat]);

  useEffect(() => {
    if (chat && messages.length > 0) {
      api.markCommunityChatRead(chat.id);
    }
  }, [chat, messages.length]);

  const scrollToBottom = () => {
    flatListRef.current?.scrollToEnd({ animated: true });
  };

  const handleSend = async () => {
    const text = messageText.trim();
    if (!text || !chat || sending) return;
    const clientMessageId = `cm-${Date.now()}-${clientMessageIdRef.current++}`;
    const optimisticMessage: CommunityChatMessage = {
      id: `optimistic-${clientMessageId}`,
      chatId: chat.id,
      senderId: user.id,
      content: text,
      clientMessageId,
      status: 'SENT',
      deliveredAt: null,
      readAt: null,
      createdAt: new Date().toISOString(),
      media: null,
    };
    setMessages((prev) => [...prev, optimisticMessage]);
    setMessageText('');
    scrollToBottom();
    setSending(true);
    try {
      await api.sendCommunityChatMessage(chat.id, { content: text, clientMessageId });
    } catch (error: any) {
      Alert.alert('Error', error.message);
      setMessages((prev) => prev.filter((m) => m.clientMessageId !== clientMessageId));
    } finally {
      setSending(false);
    }
  };

  const handleLoadMore = () => {
    if (!loading && hasMore) {
      loadMessages(false);
    }
  };

  const renderMessage = ({ item }: { item: CommunityChatMessage }) => {
    const isOwn = item.senderId === user.id;
    const isOptimistic = item.id?.startsWith("optimistic-") ?? false;

    return (
      <View style={[styles.messageContainer, isOwn && styles.messageOwn]}>
        {!isOwn && (
          <View style={styles.avatarWrapper}>
            {item.senderId && (
              <Image
                source={{ uri: `https://api.dicebear.com/7.x/avataaars/svg?seed=${item.senderId}` }}
                style={styles.avatar}
              />
            )}
          </View>
        )}
        <View style={[styles.messageBubble, isOwn && styles.messageBubbleOwn, isOptimistic && styles.messageOptimistic]}>
          <Text style={[styles.messageText, isOwn && styles.messageTextOwn]}>{item.content}</Text>
          <Text style={[styles.messageTime, isOwn && styles.messageTimeOwn]}>
            {formatTime(item.createdAt)}
            {isOwn && item.status !== 'SENT' && <Text style={styles.status}>{item.status}</Text>}
          </Text>
        </View>
      </View>
    );
  };

  if (loading && messages.length === 0) {
    return <View style={styles.centered}><ActivityIndicator size="large" /></View>;
  }

  if (!chat) {
    return (
      <View style={styles.centered}>
        <Text style={styles.emptyText}>No community chat found</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <FlatList
        ref={flatListRef}
        data={messages}
        renderItem={renderMessage}
        keyExtractor={(item) =>
          item.id ??
          item.clientMessageId ??
          `${item.chatId}-${item.senderId}-${item.createdAt}`
        }
        inverted
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.3}
        ListHeaderComponent={
          hasMore ? (
            <TouchableOpacity style={styles.loadMore} onPress={handleLoadMore} disabled={loading}>
              <Text style={styles.loadMoreText}>Load earlier messages</Text>
            </TouchableOpacity>
          ) : undefined
        }
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
      />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.inputContainer} keyboardVerticalOffset={0}>
        <View style={styles.inputRow}>
          <TextInput
            style={styles.messageInput}
            value={messageText}
            onChangeText={setMessageText}
            placeholder="Message..."
            maxLength={4000}
            multiline
            editable={!sending}
          />
          <TouchableOpacity style={[styles.sendButton, sending && styles.sendButtonDisabled]} onPress={handleSend} disabled={!messageText.trim() || sending} activeOpacity={0.7}>
            <Text style={styles.sendButtonText}>Send</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

function formatTime(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  listContent: { padding: 12, paddingBottom: 8 },
  messageContainer: { flexDirection: 'row', marginBottom: 8, maxWidth: '85%' },
  messageOwn: { alignSelf: 'flex-end', flexDirection: 'row-reverse' },
  avatarWrapper: { width: 32, height: 32, marginRight: 8, marginBottom: 4 },
  messageBubble: {
    backgroundColor: '#F0F0F0',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomLeftRadius: 4,
  },
  messageBubbleOwn: { backgroundColor: '#007AFF', borderBottomRightRadius: 4, borderBottomLeftRadius: 18 },
  messageOptimistic: { opacity: 0.7 },
  messageText: { fontSize: 15, color: '#000', lineHeight: 21 },
  messageTextOwn: { color: '#fff' },
  messageTime: { fontSize: 11, color: '#999', marginTop: 4, textAlign: 'right' },
  messageTimeOwn: { color: 'rgba(255,255,255,0.7)' },
  status: { marginLeft: 6 },
  avatar: { width: 32, height: 32, borderRadius: 16 },
  loadMore: { padding: 12, alignItems: 'center' },
  loadMoreText: { color: '#007AFF', fontSize: 14 },
  inputContainer: { backgroundColor: '#fff', borderTopWidth: 1, borderColor: '#E5E5E5', paddingHorizontal: 12, paddingVertical: 8 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  messageInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#E5E5E5',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 8,
    fontSize: 15,
    maxHeight: 100,
    backgroundColor: '#F5F5F5',
  },
  sendButton: { backgroundColor: '#007AFF', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20 },
  sendButtonDisabled: { opacity: 0.5 },
  sendButtonText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  emptyText: { color: '#999', fontSize: 16 },
});