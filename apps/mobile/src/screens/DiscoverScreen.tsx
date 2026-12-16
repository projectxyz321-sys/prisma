import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  api,
  ApiError,
  type FriendSummary,
  type IncomingFriendRequest,
  type PersonCard,
} from '../services/api';
import { useAuth } from '../store/AuthContext';
import Avatar from '../components/Avatar';
import SignInPrompt from '../components/SignInPrompt';

// Phase 7: Find People — explainable recommendations + search.
// Cards carry server-computed reasons (shared interests / mutual
// friends); relationship state drives Add Friend / Pending / Friends.
export default function DiscoverScreen({ navigation }: any) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();

  const [searchText, setSearchText] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [interestFilter, setInterestFilter] = useState<string | null>(null);
  const [myInterests, setMyInterests] = useState<string[]>([]);

  const [people, setPeople] = useState<PersonCard[]>([]);
  const [incoming, setIncoming] = useState<IncomingFriendRequest[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seed, setSeed] = useState(() => Math.random().toString(36).slice(2, 10));
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  // Guards against stale async responses overwriting newer state.
  const requestSeq = useRef(0);
  const isSearchMode = debouncedQuery.trim().length > 0;

  useEffect(() => {
    const handle = setTimeout(() => setDebouncedQuery(searchText.trim()), 400);
    return () => clearTimeout(handle);
  }, [searchText]);

  const loadMyInterests = useCallback(async () => {
    try {
      const me: any = await api.getMyProfile();
      const interests: string[] = Array.isArray(me?.profile?.interests) ? me.profile.interests : [];
      setMyInterests(interests.slice(0, 8));
    } catch {
      setMyInterests([]);
    }
  }, []);

  const loadIncoming = useCallback(async () => {
    try {
      const result = await api.listIncomingFriendRequests();
      setIncoming(result.requests);
    } catch {
      setIncoming([]);
    }
  }, []);

  const fetchPage = useCallback(
    async (cursor: string | undefined) => {
      if (isSearchMode) {
        return api.searchPeople({
          q: debouncedQuery,
          interest: interestFilter ?? undefined,
          limit: 15,
          cursor,
        });
      }
      return api.getRecommendations({
        interest: interestFilter ?? undefined,
        seed,
        limit: 15,
        cursor,
      });
    },
    [isSearchMode, debouncedQuery, interestFilter, seed],
  );

  const loadFirstPage = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const result = await fetchPage(undefined);
      if (seq !== requestSeq.current) return;
      setPeople(result.people);
      setNextCursor(result.nextCursor);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setError(
        err instanceof ApiError ? err.message : 'Could not load people. Please try again.',
      );
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [fetchPage]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore || loading) return;
    const seq = requestSeq.current;
    setLoadingMore(true);
    try {
      const result = await fetchPage(nextCursor);
      if (seq !== requestSeq.current) return;
      setPeople((prev) => {
        const seen = new Set(prev.map((p) => p.userId));
        return [...prev, ...result.people.filter((p) => !seen.has(p.userId))];
      });
      setNextCursor(result.nextCursor);
    } catch {
      // Keep the current list; pull-to-refresh retries from the top.
    } finally {
      setLoadingMore(false);
    }
  }, [nextCursor, loadingMore, loading, fetchPage]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    // A fresh seed reshuffles equal-ranked recommendations server-side.
    setSeed(Math.random().toString(36).slice(2, 10));
    await Promise.all([loadFirstPage(), loadIncoming()]);
    setRefreshing(false);
  }, [loadFirstPage, loadIncoming]);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      void loadMyInterests();
      void loadIncoming();
      void loadFirstPage();
    }, [user, loadMyInterests, loadIncoming, loadFirstPage]),
  );

  // Re-run the first page when mode/filter changes after mount.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (!user) return;
    void loadFirstPage();
  }, [debouncedQuery, interestFilter, seed, user, loadFirstPage]);

  const updatePerson = useCallback((userId: string, patch: Partial<PersonCard>) => {
    setPeople((prev) => prev.map((p) => (p.userId === userId ? { ...p, ...patch } : p)));
  }, []);

  const guardError = (err: unknown, fallback: string) => {
    Alert.alert('Something went wrong', err instanceof ApiError ? err.message : fallback);
  };

  const addFriend = async (person: PersonCard) => {
    setBusyUserId(person.userId);
    try {
      const result = await api.sendFriendRequest({ userId: person.userId });
      if (result.status === 'ACCEPTED') {
        updatePerson(person.userId, { relationship: 'FRIENDS', connectionId: result.connectionId });
      } else {
        updatePerson(person.userId, {
          relationship: 'OUTGOING_PENDING',
          connectionId: result.connectionId,
        });
      }
    } catch (err) {
      guardError(err, 'Could not send the friend request.');
    } finally {
      setBusyUserId(null);
    }
  };

  const cancelRequest = (person: PersonCard) => {
    if (!person.connectionId) return;
    Alert.alert('Cancel request', `Cancel your friend request to ${person.displayName || person.username}?`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Cancel request',
        style: 'destructive',
        onPress: async () => {
          setBusyUserId(person.userId);
          try {
            await api.cancelFriendRequest(person.connectionId as string);
            updatePerson(person.userId, { relationship: 'NONE', connectionId: null });
          } catch (err) {
            guardError(err, 'Could not cancel the friend request.');
          } finally {
            setBusyUserId(null);
          }
        },
      },
    ]);
  };

  const respondToIncoming = async (person: PersonCard, accept: boolean) => {
    if (!person.connectionId) return;
    setBusyUserId(person.userId);
    try {
      if (accept) {
        await api.acceptFriendRequest(person.connectionId);
        updatePerson(person.userId, { relationship: 'FRIENDS' });
      } else {
        await api.rejectFriendRequest(person.connectionId);
        updatePerson(person.userId, { relationship: 'NONE', connectionId: null });
      }
      void loadIncoming();
    } catch (err) {
      guardError(err, accept ? 'Could not accept the request.' : 'Could not reject the request.');
    } finally {
      setBusyUserId(null);
    }
  };

  const respondToIncomingSummary = async (request: IncomingFriendRequest, accept: boolean) => {
    setBusyUserId(request.user.id);
    try {
      if (accept) {
        await api.acceptFriendRequest(request.connectionId);
      } else {
        await api.rejectFriendRequest(request.connectionId);
      }
      setIncoming((prev) => prev.filter((r) => r.connectionId !== request.connectionId));
      updatePerson(request.user.id, {
        relationship: accept ? 'FRIENDS' : 'NONE',
        connectionId: accept ? request.connectionId : null,
      });
    } catch (err) {
      guardError(err, accept ? 'Could not accept the request.' : 'Could not reject the request.');
    } finally {
      setBusyUserId(null);
    }
  };

  const openProfile = (username: string) => {
    navigation.navigate('PublicProfile', { username });
  };

  if (!user) {
    return (
      <SignInPrompt
        title="Find People"
        message="Sign in to discover people who share your interests and send friend requests."
      />
    );
  }

  const renderAction = (person: PersonCard) => {
    const busy = busyUserId === person.userId;
    if (busy) {
      return <ActivityIndicator size="small" color="#007AFF" />;
    }
    switch (person.relationship) {
      case 'FRIENDS':
        return (
          <View style={styles.friendsBadge}>
            <Text style={styles.friendsBadgeText}>Friends</Text>
          </View>
        );
      case 'OUTGOING_PENDING':
        return (
          <TouchableOpacity style={styles.pendingButton} onPress={() => cancelRequest(person)}>
            <Text style={styles.pendingButtonText}>Pending — tap to cancel</Text>
          </TouchableOpacity>
        );
      case 'INCOMING_PENDING':
        return (
          <View style={styles.incomingActions}>
            <TouchableOpacity
              style={styles.acceptButton}
              onPress={() => void respondToIncoming(person, true)}
            >
              <Text style={styles.acceptButtonText}>Accept</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.rejectButton}
              onPress={() => void respondToIncoming(person, false)}
            >
              <Text style={styles.rejectButtonText}>Reject</Text>
            </TouchableOpacity>
          </View>
        );
      default:
        return (
          <TouchableOpacity style={styles.addButton} onPress={() => void addFriend(person)}>
            <Text style={styles.addButtonText}>Add Friend</Text>
          </TouchableOpacity>
        );
    }
  };

  const renderPerson = ({ item }: { item: PersonCard }) => (
    <View style={styles.card}>
      <TouchableOpacity
        style={styles.cardMain}
        onPress={() => openProfile(item.username)}
        accessibilityLabel={`View ${item.displayName || item.username} profile`}
      >
        <Avatar uri={item.avatarUrl} name={item.displayName || item.username} size={52} />
        <View style={styles.cardText}>
          <Text style={styles.cardName} numberOfLines={1}>
            {item.displayName || item.username}
          </Text>
          <Text style={styles.cardUsername} numberOfLines={1}>
            @{item.username}
          </Text>
          {item.reasons.length > 0 ? (
            <Text style={styles.cardReason}>{item.reasons.join(' ')}</Text>
          ) : null}
          {item.sharedInterests.length > 0 ? (
            <View style={styles.chipsRow}>
              {item.sharedInterests.slice(0, 4).map((interest) => (
                <View key={interest} style={styles.chip}>
                  <Text style={styles.chipText}>{interest}</Text>
                </View>
              ))}
              {item.sharedInterests.length > 4 ? (
                <Text style={styles.chipMore}>+{item.sharedInterests.length - 4} more</Text>
              ) : null}
            </View>
          ) : null}
        </View>
      </TouchableOpacity>
      <View style={styles.cardFooter}>{renderAction(item)}</View>
    </View>
  );

  const renderIncomingSummary = (request: IncomingFriendRequest) => {
    const summary: FriendSummary = request.user;
    const busy = busyUserId === summary.id;
    return (
      <View key={request.connectionId} style={styles.requestRow}>
        <TouchableOpacity onPress={() => summary.username && openProfile(summary.username)}>
          <Avatar uri={summary.avatarUrl} name={summary.displayName || summary.username || '?'} size={44} />
        </TouchableOpacity>
        <View style={styles.requestText}>
          <Text style={styles.cardName} numberOfLines={1}>
            {summary.displayName || summary.username || 'Unknown user'}
          </Text>
          {summary.username ? <Text style={styles.cardUsername}>@{summary.username}</Text> : null}
        </View>
        {busy ? (
          <ActivityIndicator size="small" color="#007AFF" />
        ) : (
          <View style={styles.incomingActions}>
            <TouchableOpacity
              style={styles.acceptButton}
              onPress={() => void respondToIncomingSummary(request, true)}
            >
              <Text style={styles.acceptButtonText}>Accept</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.rejectButton}
              onPress={() => void respondToIncomingSummary(request, false)}
            >
              <Text style={styles.rejectButtonText}>Reject</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Text style={styles.headerTitle}>Find People</Text>
      </View>

      <TouchableOpacity
        style={styles.randomChatEntry}
        onPress={() => navigation.navigate('RandomChat')}
        accessibilityLabel="Random Chat"
      >
        <Text style={styles.randomChatEntryEmoji}>🎲</Text>
        <View style={styles.randomChatEntryText}>
          <Text style={styles.randomChatEntryTitle}>Random Chat</Text>
          <Text style={styles.randomChatEntrySub}>Anonymous 1:1 · internal testing</Text>
        </View>
        <Text style={styles.randomChatEntryChevron}>›</Text>
      </TouchableOpacity>

      <View style={styles.searchArea}>
        <TextInput
          style={styles.searchInput}
          value={searchText}
          onChangeText={setSearchText}
          placeholder="Search by username or name"
          placeholderTextColor="#999999"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
        />
        {myInterests.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
            <TouchableOpacity
              style={[styles.filterChip, interestFilter === null && styles.filterChipActive]}
              onPress={() => setInterestFilter(null)}
            >
              <Text
                style={[styles.filterChipText, interestFilter === null && styles.filterChipTextActive]}
              >
                All interests
              </Text>
            </TouchableOpacity>
            {myInterests.map((interest) => (
              <TouchableOpacity
                key={interest}
                style={[styles.filterChip, interestFilter === interest && styles.filterChipActive]}
                onPress={() => setInterestFilter(interestFilter === interest ? null : interest)}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    interestFilter === interest && styles.filterChipTextActive,
                  ]}
                >
                  {interest}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        ) : null}
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#007AFF" />
          <Text style={styles.loadingText}>
            {isSearchMode ? 'Searching…' : 'Finding people for you…'}
          </Text>
        </View>
      ) : error ? (
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>Couldn’t load people</Text>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={() => void loadFirstPage()}>
            <Text style={styles.retryButtonText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={people}
          keyExtractor={(item) => item.userId}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
          }
          onEndReached={() => void loadMore()}
          onEndReachedThreshold={0.4}
          ListHeaderComponent={
            incoming.length > 0 ? (
              <View style={styles.requestsSection}>
                <Text style={styles.requestsTitle}>Friend requests</Text>
                {incoming.map(renderIncomingSummary)}
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyText}>
                {isSearchMode
                  ? 'No people match your search.'
                  : interestFilter
                    ? `No recommendations for “${interestFilter}” yet.`
                    : 'No recommendations yet.'}
              </Text>
              <Text style={styles.emptyHint}>
                {isSearchMode
                  ? 'Try a different username, name, or interest.'
                  : 'Add interests to your profile or pull to refresh to discover more people.'}
              </Text>
            </View>
          }
          ListFooterComponent={
            loadingMore ? (
              <ActivityIndicator size="small" color="#007AFF" style={styles.footerSpacer} />
            ) : undefined
          }
          renderItem={renderPerson}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFFFFF' },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#EDEEF2',
  },
  headerTitle: { fontSize: 17, fontWeight: 'bold', color: '#111111', textAlign: 'center' },
  randomChatEntry: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 12,
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#EEF4FF',
    borderWidth: 1,
    borderColor: '#D6E4FF',
  },
  randomChatEntryEmoji: { fontSize: 24, marginRight: 12 },
  randomChatEntryText: { flex: 1 },
  randomChatEntryTitle: { fontSize: 16, fontWeight: '700', color: '#111111' },
  randomChatEntrySub: { fontSize: 12, color: '#636366', marginTop: 2 },
  randomChatEntryChevron: { fontSize: 22, color: '#007AFF' },
  searchArea: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  searchInput: {
    borderWidth: 1,
    borderColor: '#E5E5E5',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 16,
    color: '#111111',
    backgroundColor: '#F7F8FA',
  },
  filterRow: { marginTop: 10 },
  filterChip: {
    borderWidth: 1,
    borderColor: '#007AFF',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginRight: 8,
  },
  filterChipActive: { backgroundColor: '#007AFF' },
  filterChipText: { color: '#007AFF', fontSize: 13, fontWeight: '600' },
  filterChipTextActive: { color: '#FFFFFF' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  loadingText: { marginTop: 12, color: '#666666', fontSize: 15 },
  errorTitle: { fontSize: 20, fontWeight: 'bold', marginBottom: 8, color: '#111111' },
  errorText: { fontSize: 15, color: '#666666', textAlign: 'center', marginBottom: 20 },
  retryButton: { backgroundColor: '#007AFF', borderRadius: 8, paddingHorizontal: 20, paddingVertical: 11 },
  retryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  listContent: { padding: 16, paddingBottom: 32 },
  requestsSection: {
    borderWidth: 1,
    borderColor: '#EDEEF2',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
    backgroundColor: '#F7F8FA',
  },
  requestsTitle: { fontSize: 15, fontWeight: 'bold', color: '#111111', marginBottom: 10 },
  requestRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  requestText: { flex: 1, marginLeft: 10 },
  empty: { padding: 32, alignItems: 'center' },
  emptyText: { fontSize: 16, fontWeight: '600', color: '#111111', marginBottom: 8, textAlign: 'center' },
  emptyHint: { fontSize: 14, color: '#888888', textAlign: 'center' },
  footerSpacer: { marginVertical: 16 },
  card: {
    borderWidth: 1,
    borderColor: '#EDEEF2',
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    backgroundColor: '#FFFFFF',
  },
  cardMain: { flexDirection: 'row', alignItems: 'flex-start' },
  cardText: { flex: 1, marginLeft: 12 },
  cardName: { fontSize: 16, fontWeight: '600', color: '#111111' },
  cardUsername: { fontSize: 13, color: '#888888', marginTop: 1 },
  cardReason: { fontSize: 14, color: '#007AFF', marginTop: 6, lineHeight: 19 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 8 },
  chip: {
    backgroundColor: '#EAF3FF',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginRight: 6,
    marginBottom: 4,
  },
  chipText: { color: '#007AFF', fontSize: 12, fontWeight: '600' },
  chipMore: { color: '#888888', fontSize: 12, marginBottom: 4 },
  cardFooter: { marginTop: 12, alignItems: 'flex-start' },
  addButton: {
    backgroundColor: '#007AFF',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  addButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  pendingButton: {
    borderWidth: 1,
    borderColor: '#D0D5DD',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  pendingButtonText: { color: '#667085', fontSize: 14, fontWeight: '600' },
  friendsBadge: {
    backgroundColor: '#E6F4EA',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  friendsBadgeText: { color: '#137333', fontSize: 14, fontWeight: '600' },
  incomingActions: { flexDirection: 'row', alignItems: 'center' },
  acceptButton: {
    backgroundColor: '#007AFF',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginRight: 8,
  },
  acceptButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  rejectButton: {
    borderWidth: 1,
    borderColor: '#D0D5DD',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  rejectButtonText: { color: '#B3261E', fontSize: 14, fontWeight: '600' },
});
