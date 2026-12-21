import React, { useCallback, useEffect, useRef, useState } from "react";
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
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  api,
  ApiError,
  type FriendSummary,
  type IncomingFriendRequest,
  type PersonCard,
} from "../services/api";
import { useAuth } from "../store/AuthContext";
import Avatar from "../components/Avatar";
import SignInPrompt from "../components/SignInPrompt";
import PremiumCard from "../components/ui/PremiumCard";
import PremiumButton from "../components/ui/PremiumButton";
import StateBlock from "../components/ui/StateBlock";
import { colors } from "../theme/colors";
import { radii } from "../theme/radii";
import { spacing } from "../theme/spacing";
import { typography } from "../theme/typography";

// Phase 7: Find People — explainable recommendations + search.
// Cards carry server-computed reasons (shared interests / mutual
// friends); relationship state drives Add Friend / Pending / Friends.
export default function DiscoverScreen({ navigation }: any) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();

  const [searchText, setSearchText] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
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
      const interests: string[] = Array.isArray(me?.profile?.interests)
        ? me.profile.interests
        : [];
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
    [isSearchMode, debouncedQuery, interestFilter, seed]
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
        err instanceof ApiError
          ? err.message
          : "Could not load people. Please try again."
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
        return [
          ...prev,
          ...result.people.filter((p) => !seen.has(p.userId)),
        ];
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
    }, [user, loadMyInterests, loadIncoming, loadFirstPage])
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

  const updatePerson = useCallback(
    (userId: string, patch: Partial<PersonCard>) => {
      setPeople((prev) =>
        prev.map((p) =>
          p.userId === userId ? { ...p, ...patch } : p
        )
      );
    },
    []
  );

  const guardError = (err: unknown, fallback: string) => {
    Alert.alert(
      "Something went wrong",
      err instanceof ApiError ? err.message : fallback
    );
  };

  const addFriend = async (person: PersonCard) => {
    setBusyUserId(person.userId);
    try {
      const result = await api.sendFriendRequest({ userId: person.userId });
      if (result.status === "ACCEPTED") {
        updatePerson(person.userId, {
          relationship: "FRIENDS",
          connectionId: result.connectionId,
        });
      } else {
        updatePerson(person.userId, {
          relationship: "OUTGOING_PENDING",
          connectionId: result.connectionId,
        });
      }
    } catch (err) {
      guardError(err, "Could not send the friend request.");
    } finally {
      setBusyUserId(null);
    }
  };

  const cancelRequest = (person: PersonCard) => {
    if (!person.connectionId) return;
    Alert.alert(
      "Cancel request",
      `Cancel your friend request to ${
        person.displayName || person.username
      }?`,
      [
        { text: "Keep", style: "cancel" },
        {
          text: "Cancel request",
          style: "destructive",
          onPress: async () => {
            setBusyUserId(person.userId);
            try {
              await api.cancelFriendRequest(
                person.connectionId as string
              );
              updatePerson(person.userId, {
                relationship: "NONE",
                connectionId: null,
              });
            } catch (err) {
              guardError(err, "Could not cancel the friend request.");
            } finally {
              setBusyUserId(null);
            }
          },
        },
      ]
    );
  };

  const respondToIncoming = async (person: PersonCard, accept: boolean) => {
    if (!person.connectionId) return;
    setBusyUserId(person.userId);
    try {
      if (accept) {
        await api.acceptFriendRequest(person.connectionId);
        updatePerson(person.userId, { relationship: "FRIENDS" });
      } else {
        await api.rejectFriendRequest(person.connectionId);
        updatePerson(person.userId, { relationship: "NONE", connectionId: null });
      }
      void loadIncoming();
    } catch (err) {
      guardError(
        err,
        accept ? "Could not accept the request." : "Could not reject the request."
      );
    } finally {
      setBusyUserId(null);
    }
  };

  const respondToIncomingSummary = async (
    request: IncomingFriendRequest,
    accept: boolean
  ) => {
    setBusyUserId(request.user.id);
    try {
      if (accept) {
        await api.acceptFriendRequest(request.connectionId);
      } else {
        await api.rejectFriendRequest(request.connectionId);
      }
      setIncoming((prev) =>
        prev.filter((r) => r.connectionId !== request.connectionId)
      );
      updatePerson(request.user.id, {
        relationship: accept ? "FRIENDS" : "NONE",
        connectionId: accept ? request.connectionId : null,
      });
    } catch (err) {
      guardError(
        err,
        accept ? "Could not accept the request." : "Could not reject the request."
      );
    } finally {
      setBusyUserId(null);
    }
  };

  const openProfile = (username: string) => {
    navigation.navigate("PublicProfile", { username });
  };

  const renderAction = (person: PersonCard) => {
    const busy = busyUserId === person.userId;
    if (busy) {
      return <ActivityIndicator size="small" color={colors.primary} />;
    }
    switch (person.relationship) {
      case "FRIENDS":
        return (
          <View style={styles.friendsBadge}>
            <Text style={styles.friendsBadgeText}>Friends</Text>
          </View>
        );
      case "OUTGOING_PENDING":
        return (
          <PremiumButton
            variant="outline"
            onPress={() => cancelRequest(person)}
            textStyle={styles.pendingButtonText}
            style={styles.pendingButton}
            accessibilityLabel="Cancel friend request"
          >
            Pending — tap to cancel
          </PremiumButton>
        );
      case "INCOMING_PENDING":
        return (
          <View style={styles.incomingActions}>
            <PremiumButton
              variant="primary"
              onPress={() => void respondToIncoming(person, true)}
              textStyle={styles.acceptButtonText}
              style={styles.acceptButton}
              accessibilityLabel="Accept friend request"
            >
              Accept
            </PremiumButton>
            <PremiumButton
              variant="outline"
              onPress={() => void respondToIncoming(person, false)}
              textStyle={styles.rejectButtonText}
              style={styles.rejectButton}
              accessibilityLabel="Reject friend request"
            >
              Reject
            </PremiumButton>
          </View>
        );
      default:
        return (
          <PremiumButton
            variant="primary"
            onPress={() => void addFriend(person)}
            textStyle={styles.addButtonText}
            style={styles.addButton}
            accessibilityLabel="Add friend"
          >
            Add Friend
          </PremiumButton>
        );
    }
  };

  const renderPerson = ({ item }: { item: PersonCard }) => (
    <PremiumCard
      style={styles.personCard}
      elevated={true}
      bordered={true}
      padding={spacing[3]}
    >
      <TouchableOpacity
        style={styles.cardMain}
        onPress={() => openProfile(item.username)}
        accessibilityLabel={`View ${item.displayName || item.username} profile`}
      >
        <Avatar
          uri={item.avatarUrl}
          name={item.displayName || item.username}
          size={52}
        />
        <View style={styles.cardText}>
          <Text style={styles.cardName} numberOfLines={1}>
            {item.displayName || item.username}
          </Text>
          <Text style={styles.cardUsername} numberOfLines={1}>
            @{item.username}
          </Text>
          {item.reasons.length > 0 ? (
            <Text style={styles.cardReason}>{item.reasons.join(" ")}</Text>
          ) : null}
          {item.sharedInterests.length > 0 ? (
            <View style={styles.chipsRow}>
              {item.sharedInterests.slice(0, 4).map((interest) => (
                <View key={interest} style={styles.chip}>
                  <Text style={styles.chipText}>{interest}</Text>
                </View>
              ))}
              {item.sharedInterests.length > 4 ? (
                <Text style={styles.chipMore}>
                  +{item.sharedInterests.length - 4} more
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
      </TouchableOpacity>
      <View style={styles.cardFooter}>{renderAction(item)}</View>
    </PremiumCard>
  );

  const renderIncomingSummary = (request: IncomingFriendRequest) => {
    const summary: FriendSummary = request.user;
    const busy = busyUserId === summary.id;
    return (
      <View key={request.connectionId} style={styles.requestRow}>
        <TouchableOpacity
          onPress={() => summary.username && openProfile(summary.username)}
        >
          <Avatar
            uri={summary.avatarUrl}
            name={summary.displayName || summary.username || "?"}
            size={44}
          />
        </TouchableOpacity>
        <View style={styles.requestText}>
          <Text style={styles.cardName} numberOfLines={1}>
            {summary.displayName || summary.username || "Unknown user"}
          </Text>
          {summary.username ? (
            <Text style={styles.cardUsername}>@{summary.username}</Text>
          ) : null}
        </View>
        {busy ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : (
          <View style={styles.incomingActions}>
            <PremiumButton
              variant="primary"
              onPress={() => void respondToIncomingSummary(request, true)}
              textStyle={styles.acceptButtonText}
              style={styles.acceptButton}
              accessibilityLabel="Accept friend request"
            >
              Accept
            </PremiumButton>
            <PremiumButton
              variant="outline"
              onPress={() => void respondToIncomingSummary(request, false)}
              textStyle={styles.rejectButtonText}
              style={styles.rejectButton}
              accessibilityLabel="Reject friend request"
            >
              Reject
            </PremiumButton>
          </View>
        )}
      </View>
    );
  };

  if (!user) {
    return (
      <SignInPrompt
        title="Find People"
        message="Sign in to discover people who share your interests and send friend requests."
      />
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top + 10 }]}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Find People</Text>
      </View>

      <TouchableOpacity
        style={styles.randomChatEntry}
        onPress={() => navigation.navigate("RandomChat")}
        accessibilityLabel="Random Chat"
      >
        <View style={styles.randomChatEntryIcon}>
          <Text style={styles.randomChatEntryIconText}>🎲</Text>
        </View>
        <View style={styles.randomChatEntryText}>
          <Text style={styles.randomChatEntryTitle}>Random Chat</Text>
          <Text style={styles.randomChatEntrySub}>
            Anonymous 1:1 · internal testing
          </Text>
        </View>
        <Text style={styles.randomChatEntryChevron}>›</Text>
      </TouchableOpacity>

      <View style={styles.searchArea}>
        <TextInput
          style={styles.searchInput}
          value={searchText}
          onChangeText={setSearchText}
          placeholder="Search by username or name"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
        />
        {myInterests.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.filterRow}
          >
            <TouchableOpacity
              style={[
                styles.filterChip,
                interestFilter === null && styles.filterChipActive,
              ]}
              onPress={() => setInterestFilter(null)}
            >
              <Text
                style={[
                  styles.filterChipText,
                  interestFilter === null && styles.filterChipTextActive,
                ]}
              >
                All interests
              </Text>
            </TouchableOpacity>
            {myInterests.map((interest) => (
              <TouchableOpacity
                key={interest}
                style={[
                  styles.filterChip,
                  interestFilter === interest && styles.filterChipActive,
                ]}
                onPress={() =>
                  setInterestFilter(
                    interestFilter === interest ? null : interest
                  )
                }
              >
                <Text
                  style={[
                    styles.filterChipText,
                    interestFilter === interest &&
                      styles.filterChipTextActive,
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
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>
            {isSearchMode ? "Searching…" : "Finding people for you…"}
          </Text>
        </View>
      ) : error ? (
        <View style={styles.centered}>
          <StateBlock
            type="error"
            title="Couldn’t load people"
            subtitle={error}
            actionLabel="Retry"
            onActionPress={() => void loadFirstPage()}
          />
        </View>
      ) : (
        <FlatList
          data={people}
          keyExtractor={(item) => item.userId}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void onRefresh()}
              tintColor={colors.primary}
            />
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
                  ? "No people match your search."
                  : interestFilter
                    ? `No recommendations for “${interestFilter}” yet.`
                    : "No recommendations yet."}
              </Text>
              <Text style={styles.emptyHint}>
                {isSearchMode
                  ? "Try a different username, name, or interest."
                  : "Add interests to your profile or pull to refresh to discover more people."}
              </Text>
            </View>
          }
          ListFooterComponent={
            loadingMore ? (
              <ActivityIndicator
                size="small"
                color={colors.primary}
                style={styles.footerSpacer}
              />
            ) : undefined
          }
          renderItem={renderPerson}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  headerTitle: {
    fontSize: typography.fontSize["2xl"],
    fontWeight: typography.fontWeight.bold,
    color: colors.textPrimary,
  },
  randomChatEntry: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: spacing[4],
    marginTop: spacing[3],
    padding: spacing[4],
    borderRadius: radii.md,
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  randomChatEntryIcon: {
    marginRight: spacing[3],
  },
  randomChatEntryIconText: {
    fontSize: 24,
  },
  randomChatEntryText: {
    flex: 1,
  },
  randomChatEntryTitle: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.bold,
    color: colors.textPrimary,
  },
  randomChatEntrySub: {
    fontSize: typography.fontSize.sm,
    color: colors.textSecondary,
    marginTop: spacing[1],
  },
  randomChatEntryChevron: {
    fontSize: typography.fontSize.base,
    color: colors.primary,
  },
  searchArea: {
    paddingHorizontal: spacing[4],
    paddingTop: spacing[3],
    paddingBottom: spacing[2],
  },
  searchInput: {
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radii.lg,
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    fontSize: typography.fontSize.base,
    color: colors.textPrimary,
    backgroundColor: colors.surface,
  },
  filterRow: {
    marginTop: spacing[3],
  },
  filterChip: {
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radii.full,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1],
    marginRight: spacing[2],
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterChipText: {
    color: colors.textSecondary,
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.medium,
  },
  filterChipTextActive: {
    color: colors.textOnPrimary,
  },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing[8],
  },
  loadingText: {
    marginTop: spacing[4],
    color: colors.textSecondary,
    fontSize: typography.fontSize.base,
  },
  listContent: {
    padding: spacing[4],
    paddingBottom: spacing[8],
  },
  requestsSection: {
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radii.lg,
    padding: spacing[3],
    marginBottom: spacing[4],
    backgroundColor: colors.surfaceElevated,
  },
  requestsTitle: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.bold,
    color: colors.textPrimary,
    marginBottom: spacing[3],
  },
  requestRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: spacing[2],
  },
  requestText: {
    flex: 1,
    marginLeft: spacing[2],
  },
  empty: {
    padding: spacing[8],
    alignItems: "center",
  },
  emptyText: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
    color: colors.textPrimary,
    marginBottom: spacing[2],
    textAlign: "center",
  },
  emptyHint: {
    fontSize: typography.fontSize.sm,
    color: colors.textMuted,
    textAlign: "center",
  },
  footerSpacer: {
    marginVertical: spacing[4],
  },
  personCard: {
    marginBottom: spacing[3],
  },
  cardMain: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  cardText: {
    flex: 1,
    marginLeft: spacing[3],
  },
  cardName: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
    color: colors.textPrimary,
  },
  cardUsername: {
    fontSize: typography.fontSize.sm,
    color: colors.textSecondary,
    marginTop: spacing[1],
  },
  cardReason: {
    fontSize: typography.fontSize.sm,
    color: colors.primary,
    marginTop: spacing[2],
    lineHeight: typography.lineHeight.normal * typography.fontSize.sm,
  },
  chipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    marginTop: spacing[3],
  },
  chip: {
    backgroundColor: colors.primaryLight,
    borderRadius: radii.md,
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[0],
    marginRight: spacing[1],
    marginBottom: spacing[1],
  },
  chipText: {
    color: colors.primary,
    fontSize: typography.fontSize.xs,
    fontWeight: typography.fontWeight.semibold,
  },
  chipMore: {
    color: colors.textMuted,
    fontSize: typography.fontSize.sm,
    marginBottom: spacing[1],
  },
  cardFooter: {
    marginTop: spacing[3],
    alignItems: "flex-start",
  },
  addButton: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
  },
  addButtonText: {
    color: colors.textOnPrimary,
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
  },
  pendingButton: {
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radii.md,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
  },
  pendingButtonText: {
    color: colors.textSecondary,
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
  },
  friendsBadge: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radii.md,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
  },
  friendsBadgeText: {
    color: colors.success,
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
  },
  incomingActions: {
    flexDirection: "row",
    alignItems: "center",
  },
  acceptButton: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1],
    marginRight: spacing[2],
  },
  acceptButtonText: {
    color: colors.textOnPrimary,
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
  },
  rejectButton: {
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radii.md,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1],
  },
  rejectButtonText: {
    color: colors.textSecondary,
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
  },
});
