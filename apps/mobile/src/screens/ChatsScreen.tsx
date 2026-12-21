import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, ApiError, type ChatRecord } from "../services/api";
import { useAuth } from "../store/AuthContext";
import Avatar from "../components/Avatar";
import PremiumCard from "../components/ui/PremiumCard";
import PremiumButton from "../components/ui/PremiumButton";
import StateBlock from "../components/ui/StateBlock";
import { colors } from "../theme/colors";
import { radii } from "../theme/radii";
import { spacing } from "../theme/spacing";
import { typography } from "../theme/typography";
import { formatRelativeTime } from "../utils/time";
import { getChatSocket, type PresenceUpdate } from "../services/chatSocket";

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

  const load = useCallback(async (mode: "initial" | "refresh" | "more" | "silent") => {
    if (mode === "more" && !cursorRef.current) return;
    if (mode === "initial") setLoading(true);
    if (mode === "refresh") setRefreshing(true);
    if (mode === "more") setLoadingMore(true);
    try {
      const page = await api.listChats({
        limit: PAGE_SIZE,
        before: mode === "more" ? cursorRef.current ?? undefined : undefined,
      });
      setNextCursor(page.nextCursor);
      setChats((prev) => {
        if (mode !== "more") return page.chats;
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
      if (mode === "initial" || mode === "refresh") {
        setError(
          err instanceof ApiError
            ? err.message
            : "Could not load your chats. Please try again."
        );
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
      void load("initial");
    }
  }, [user?.id, load]);

  useFocusEffect(
    useCallback(() => {
      if (user) {
        void loadRef.current("silent");
      }
    }, [user?.id])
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
      void loadRef.current("silent");
    };
    (async () => {
      socket = await getChatSocket();
      if (cancelled || !socket) return;
      socket.on("presence:update", handlePresence);
      socket.on("presence:snapshot", handleSnapshot);
      socket.on("message:new", handleNewMessage);
    })();
    return () => {
      cancelled = true;
      if (socket) {
        socket.off("presence:update", handlePresence);
        socket.off("presence:snapshot", handleSnapshot);
        socket.off("message:new", handleNewMessage);
      }
    };
  }, [user?.id]);

  if (!user) {
    return (
      <StateBlock
        type="empty"
        title="Chats"
        subtitle="Sign in to start chatting. You can keep browsing public posts as a guest."
        actionLabel="Sign in"
        onActionPress={() => navigation.navigate("Login")}
      />
    );
  }

  const previewFor = (chat: ChatRecord): string => {
    const message = chat.lastMessage;
    if (!message) return "Say hello";
    const prefix = message.senderId === user.id ? "You: " : "";
    if (message.content) return `${prefix}${message.content}`;
    if (message.media?.category === "VIDEO") return `${prefix}Video`;
    if (message.media) return `${prefix}Photo`;
    return `${prefix}Message`;
  };

  const renderItem = ({ item }: { item: ChatRecord }) => {
    const other = item.otherUser;
    const otherPresence = other ? presence[other.id] : undefined;
    const isOnline = otherPresence?.isOnline ?? other?.isOnline ?? false;
    const activityAt = item.lastMessage?.createdAt ?? item.updatedAt;
    return (
      <PremiumCard
        style={styles.chatCard}
        elevated={false}
        bordered={true}
        padding={spacing[3]}
      >
        <TouchableOpacity
          style={styles.row}
          onPress={() =>
            navigation.navigate("ChatDetail", {
              chatId: item.id,
              otherUser: other,
            })
          }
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
                {other?.displayName ?? other?.username ?? "Chat"}
              </Text>
              <Text style={styles.time}>{formatRelativeTime(activityAt)}</Text>
            </View>
            <View style={styles.rowBottom}>
              <Text
                style={[
                  styles.preview,
                  item.unreadCount > 0 ? styles.previewUnread : null,
                ]}
                numberOfLines={1}
              >
                {previewFor(item)}
              </Text>
              {item.unreadCount > 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>
                    {item.unreadCount > 99 ? "99+" : item.unreadCount}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        </TouchableOpacity>
      </PremiumCard>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Text style={styles.title}>Chats</Text>
        <PremiumButton
          variant="outline"
          onPress={() => navigation.navigate("NewChat")}
          textStyle={styles.newButtonText}
          style={styles.newButton}
          accessibilityLabel="New chat"
        >
          New chat
        </PremiumButton>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.muted}>Loading chats…</Text>
        </View>
      ) : error && chats.length === 0 ? (
        <View style={styles.center}>
          <StateBlock
            type="error"
            title="Couldn’t load chats"
            subtitle={error}
            actionLabel="Retry"
            onActionPress={() => void load("initial")}
          />
        </View>
      ) : (
        <FlatList
          data={chats}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void load("refresh")}
              tintColor={colors.primary}
            />
          }
          onEndReached={() => void load("more")}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footerSpinner}>
                <ActivityIndicator color={colors.primary} />
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <StateBlock
                type="empty"
                title="No conversations yet"
                subtitle="Chat with your friends once you connect."
                actionLabel="Start a chat"
                onActionPress={() => navigation.navigate("NewChat")}
              />
            </View>
          }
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
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing[4],
    paddingTop: spacing[3],
    paddingBottom: spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  title: {
    fontSize: typography.fontSize["2xl"],
    fontWeight: typography.fontWeight.bold,
    color: colors.textPrimary,
  },
  newButton: {
    borderRadius: radii.md,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
  },
  newButtonText: {
    color: colors.primary,
    fontWeight: typography.fontWeight.semibold,
    fontSize: typography.fontSize.sm,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing[8],
  },
  muted: {
    color: colors.textMuted,
    marginTop: spacing[3],
    textAlign: "center",
  },
  chatCard: {
    marginHorizontal: spacing[4],
    marginBottom: spacing[3],
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
  rowMain: {
    flex: 1,
    marginLeft: spacing[3],
  },
  rowTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  name: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
    color: colors.textPrimary,
    flex: 1,
    marginRight: spacing[2],
  },
  time: {
    fontSize: typography.fontSize.xs,
    color: colors.textMuted,
  },
  rowBottom: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: spacing[1],
  },
  preview: {
    flex: 1,
    fontSize: typography.fontSize.sm,
    color: colors.textSecondary,
  },
  previewUnread: {
    color: colors.textPrimary,
    fontWeight: typography.fontWeight.semibold,
  },
  badge: {
    backgroundColor: colors.primary,
    borderRadius: radii.full,
    minWidth: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing[1],
    marginLeft: spacing[2],
  },
  badgeText: {
    color: colors.textOnPrimary,
    fontSize: typography.fontSize.xs,
    fontWeight: typography.fontWeight.bold,
  },
  footerSpinner: {
    paddingVertical: spacing[4],
  },
  empty: {
    padding: spacing[8],
    alignItems: "center",
  },
});
