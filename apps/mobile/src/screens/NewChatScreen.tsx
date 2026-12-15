import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  api,
  ApiError,
  type FriendSummary,
  type IncomingFriendRequest,
} from '../services/api';
import Avatar from '../components/Avatar';
import { formatRelativeTime } from '../utils/time';

export default function NewChatScreen({ navigation }: any) {
  const insets = useSafeAreaInsets();
  const [friends, setFriends] = useState<FriendSummary[]>([]);
  const [requests, setRequests] = useState<IncomingFriendRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [username, setUsername] = useState('');
  const [sendingRequest, setSendingRequest] = useState(false);
  const [requestNotice, setRequestNotice] = useState<string | null>(null);
  const [busyConnectionId, setBusyConnectionId] = useState<string | null>(null);
  const [openingFriendId, setOpeningFriendId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [friendsResult, requestsResult] = await Promise.all([
        api.listFriends(),
        api.listIncomingFriendRequests(),
      ]);
      setFriends(friendsResult.friends);
      setRequests(requestsResult.requests);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load your friends. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openChat = async (friend: FriendSummary) => {
    if (openingFriendId) return;
    setOpeningFriendId(friend.id);
    try {
      const chat = await api.createChat(friend.id);
      navigation.navigate('ChatDetail', {
        chatId: chat.id,
        otherUser: chat.otherUser ?? friend,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not open this chat. Please try again.');
    } finally {
      setOpeningFriendId(null);
    }
  };

  const handleAccept = async (request: IncomingFriendRequest) => {
    setBusyConnectionId(request.connectionId);
    try {
      await api.acceptFriendRequest(request.connectionId);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not accept this request.');
    } finally {
      setBusyConnectionId(null);
    }
  };

  const handleReject = async (request: IncomingFriendRequest) => {
    setBusyConnectionId(request.connectionId);
    try {
      await api.rejectFriendRequest(request.connectionId);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reject this request.');
    } finally {
      setBusyConnectionId(null);
    }
  };

  const handleSendRequest = async () => {
    const value = username.trim();
    if (!value || sendingRequest) return;
    setSendingRequest(true);
    setRequestNotice(null);
    setError(null);
    try {
      const result = await api.sendFriendRequest({ username: value });
      setUsername('');
      setRequestNotice(
        result.status === 'ACCEPTED'
          ? 'You are now friends. Tap them below to start chatting.'
          : 'Friend request sent.',
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send that friend request.');
    } finally {
      setSendingRequest(false);
    }
  };

  const renderFriend = (friend: FriendSummary) => (
    <TouchableOpacity
      key={friend.id}
      style={styles.friendRow}
      onPress={() => void openChat(friend)}
      disabled={openingFriendId === friend.id}
    >
      <Avatar
        uri={friend.avatarUrl}
        name={friend.displayName ?? friend.username}
        size={44}
        showOnlineDot
        isOnline={friend.isOnline}
      />
      <View style={styles.friendMain}>
        <Text style={styles.friendName}>{friend.displayName ?? friend.username ?? 'Friend'}</Text>
        <Text style={styles.friendSub}>
          {friend.isOnline
            ? 'Online'
            : friend.lastSeenAt
              ? `Last seen ${formatRelativeTime(friend.lastSeenAt)}`
              : `@${friend.username ?? ''}`}
        </Text>
      </View>
      {openingFriendId === friend.id ? (
        <ActivityIndicator color="#007AFF" />
      ) : (
        <Text style={styles.chatLink}>Chat</Text>
      )}
    </TouchableOpacity>
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
          <Text style={styles.backText}>‹ Chats</Text>
        </TouchableOpacity>
        <Text style={styles.title}>New chat</Text>
        <View style={styles.headerSpacer} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#007AFF" />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
              <TouchableOpacity onPress={() => void loadAll()}>
                <Text style={styles.retryText}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          <Text style={styles.sectionTitle}>Add a friend</Text>
          <View style={styles.addRow}>
            <TextInput
              style={styles.usernameInput}
              value={username}
              onChangeText={setUsername}
              placeholder="Username"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="send"
              onSubmitEditing={() => void handleSendRequest()}
            />
            <TouchableOpacity
              style={[styles.sendRequestButton, !username.trim() ? styles.disabledButton : null]}
              onPress={() => void handleSendRequest()}
              disabled={!username.trim() || sendingRequest}
            >
              <Text style={styles.sendRequestText}>{sendingRequest ? 'Sending…' : 'Send request'}</Text>
            </TouchableOpacity>
          </View>
          {requestNotice ? <Text style={styles.notice}>{requestNotice}</Text> : null}
          <Text style={styles.hint}>You can only chat with people who accept your friend request.</Text>

          {requests.length > 0 ? (
            <>
              <Text style={styles.sectionTitle}>Friend requests</Text>
              {requests.map((request) => (
                <View key={request.connectionId} style={styles.requestRow}>
                  <Avatar
                    uri={request.user.avatarUrl}
                    name={request.user.displayName ?? request.user.username}
                    size={44}
                  />
                  <View style={styles.friendMain}>
                    <Text style={styles.friendName}>
                      {request.user.displayName ?? request.user.username ?? 'Request'}
                    </Text>
                    <Text style={styles.friendSub}>
                      @{request.user.username ?? ''} · {formatRelativeTime(request.requestedAt)} ago
                    </Text>
                  </View>
                  {busyConnectionId === request.connectionId ? (
                    <ActivityIndicator color="#007AFF" />
                  ) : (
                    <View style={styles.requestActions}>
                      <TouchableOpacity
                        style={styles.acceptButton}
                        onPress={() => void handleAccept(request)}
                      >
                        <Text style={styles.acceptText}>Accept</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.rejectButton}
                        onPress={() => void handleReject(request)}
                      >
                        <Text style={styles.rejectText}>Reject</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              ))}
            </>
          ) : null}

          <Text style={styles.sectionTitle}>Friends</Text>
          {friends.length === 0 ? (
            <Text style={styles.hint}>
              No friends yet. Send a friend request by username above — once they accept, they will
              appear here.
            </Text>
          ) : (
            friends.map(renderFriend)
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFFFFF' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5E5',
  },
  backButton: { paddingVertical: 6, paddingRight: 12, minWidth: 72 },
  backText: { color: '#007AFF', fontSize: 16 },
  title: { fontSize: 18, fontWeight: 'bold', flex: 1, textAlign: 'center' },
  headerSpacer: { minWidth: 72 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, paddingBottom: 32 },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginTop: 18, marginBottom: 10 },
  addRow: { flexDirection: 'row', alignItems: 'center' },
  usernameInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#D1D1D6',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    marginRight: 10,
    backgroundColor: '#F9F9FB',
  },
  sendRequestButton: { backgroundColor: '#007AFF', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11 },
  disabledButton: { opacity: 0.45 },
  sendRequestText: { color: '#FFFFFF', fontWeight: '600', fontSize: 14 },
  notice: { color: '#1E7A34', marginTop: 8 },
  hint: { color: '#666666', marginTop: 8, lineHeight: 20 },
  errorBox: {
    backgroundColor: '#FFF1F1',
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  errorText: { color: '#D64545', flex: 1, marginRight: 12 },
  retryText: { color: '#007AFF', fontWeight: '600' },
  friendRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  requestRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  friendMain: { flex: 1, marginLeft: 12 },
  friendName: { fontSize: 16, fontWeight: '600' },
  friendSub: { fontSize: 13, color: '#666666', marginTop: 2 },
  chatLink: { color: '#007AFF', fontWeight: '600', fontSize: 15 },
  requestActions: { flexDirection: 'row' },
  acceptButton: { backgroundColor: '#007AFF', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, marginRight: 8 },
  acceptText: { color: '#FFFFFF', fontWeight: '600', fontSize: 13 },
  rejectButton: { borderWidth: 1, borderColor: '#D64545', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  rejectText: { color: '#D64545', fontWeight: '600', fontSize: 13 },
});
