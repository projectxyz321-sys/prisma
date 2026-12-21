import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, ApiError, type PostRecord } from "../services/api";
import { useAuth } from "../store/AuthContext";
import PostCard from "../components/PostCard";
import PremiumCard from "../components/ui/PremiumCard";
import PremiumButton from "../components/ui/PremiumButton";
import StateBlock from "../components/ui/StateBlock";
import { colors } from "../theme/colors";
import { spacing } from "../theme/spacing";
import { typography } from "../theme/typography";

const PAGE_SIZE = 20;

export default function HomeScreen({ navigation }: any) {
  const { user, requestLogin } = useAuth();
  const insets = useSafeAreaInsets();
  const [posts, setPosts] = useState<PostRecord[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasFocusedOnce = useRef(false);
  const cursorRef = useRef<string | null>(null);
  cursorRef.current = nextCursor;

  const loadFeed = useCallback(async (mode: "initial" | "refresh" | "more") => {
    if (mode === "more" && !cursorRef.current) return;
    if (mode === "initial") setLoading(true);
    if (mode === "refresh") setRefreshing(true);
    if (mode === "more") setLoadingMore(true);
    setError(null);
    try {
      const page = await api.getFeed(
        mode === "more" ? cursorRef.current ?? undefined : undefined,
        PAGE_SIZE
      );
      setNextCursor(page.nextCursor);
      setPosts((prev) => {
        if (mode === "more") {
          const seen = new Set(prev.map((p) => p.id));
          return [
            ...prev,
            ...page.posts.filter((p) => !seen.has(p.id)),
          ];
        }
        return page.posts;
      });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not load the feed. Please try again."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    loadFeed("initial");
  }, [loadFeed]);

  // Refresh silently when returning from detail/compose so counts stay accurate.
  useFocusEffect(
    useCallback(() => {
      if (!hasFocusedOnce.current) {
        hasFocusedOnce.current = true;
        return;
      }
      loadFeed("refresh");
    }, [loadFeed])
  );

  const toggleLike = useCallback(
    async (post: PostRecord) => {
      if (!user) {
        requestLogin();
        return;
      }
      const wasLiked = post.likedByMe;
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id
            ? {
              ...p,
              likedByMe: !wasLiked,
              likeCount: Math.max(
                p.likeCount + (wasLiked ? -1 : 1),
                0
              ),
            }
            : p
        )
      );
      try {
        const result = wasLiked
          ? await api.unlikePost(post.id)
          : await api.likePost(post.id);
        setPosts((prev) =>
          prev.map((p) =>
            p.id === post.id
              ? { ...p, likedByMe: result.liked, likeCount: result.likeCount }
              : p
          )
        );
      } catch (err) {
        setPosts((prev) =>
          prev.map((p) =>
            p.id === post.id
              ? {
                ...p,
                likedByMe: wasLiked,
                likeCount: Math.max(
                  p.likeCount + (wasLiked ? 1 : -1),
                  0
                ),
              }
              : p
          )
        );
        Alert.alert(
          "Could not update like",
          err instanceof ApiError ? err.message : "Please try again."
        );
      }
    },
    [user, requestLogin]
  );

  const openPost = useCallback(
    (post: PostRecord) =>
      navigation.navigate("PostDetail", { postId: post.id, post }),
    [navigation]
  );

  const openAuthor = useCallback(
    (username: string) =>
      navigation.navigate("PublicProfile", { username }),
    [navigation]
  );

  const openCompose = useCallback(() => {
    if (!user) {
      requestLogin();
      return;
    }
    navigation.navigate("Compose", {});
  }, [user, requestLogin, navigation]);

  if (loading && posts.length === 0) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <StateBlock type="loading" title="Loading your feed…" />
      </View>
    );
  }

  if (error && posts.length === 0) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <StateBlock
          type="error"
          title="Couldn’t load the feed"
          subtitle={error}
          actionLabel="Retry"
          onActionPress={() => loadFeed("initial")}
        />
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Home</Text>
        {user ? (
          <PremiumButton
            variant="ghost"
            onPress={openCompose}
            accessibilityLabel="Create post"
            fullWidth={false}
          >
            New post
          </PremiumButton>
        ) : (
          <PremiumButton
            variant="outline"
            onPress={requestLogin}
            accessibilityLabel="Sign in"
            fullWidth={false}
          >
            Sign in
          </PremiumButton>
        )}
      </View>

      <FlatList
        data={posts}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <PremiumCard
            style={styles.postCard}
            elevated={true}
            bordered={true}
            padding={spacing[3]}
          >
            <PostCard
              post={item}
              onPress={openPost}
              onAuthorPress={openAuthor}
              onLikePress={toggleLike}
            />
          </PremiumCard>
        )}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadFeed("refresh")}
            tintColor={colors.primary}
          />
        }
        onEndReached={() => {
          if (nextCursor && !loadingMore && !refreshing)
            loadFeed("more");
        }}
        onEndReachedThreshold={0.4}
        ListFooterComponent={
          loadingMore ? (
            <View style={styles.footer}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : (
            <>
              {posts.length === 0 ? (
                <StateBlock
                  type="empty"
                  title="No posts yet"
                  subtitle={
                    user
                      ? "Be the first to share something with the community."
                      : "Public posts will show up here. Sign in to create the first one."
                  }
                  actionLabel={
                    user ? "Create a post" : "Sign in to post"
                  }
                  onActionPress={openCompose}
                />
              ) : null}
            </>
          )
        }
        contentContainerStyle={styles.listContent}
      />

      <PremiumButton
        variant="primary"
        onPress={openCompose}
        accessibilityLabel="Create post"
        style={styles.fab}
      >
        +
      </PremiumButton>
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
    paddingVertical: spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  headerTitle: {
    fontSize: typography.fontSize["2xl"],
    fontWeight: typography.fontWeight.bold,
    color: colors.textPrimary,
  },
  postCard: {
    marginHorizontal: spacing[4],
    marginBottom: spacing[3],
  },
  footer: {
    paddingVertical: spacing[5],
    alignItems: "center",
  },
  listContent: {
    paddingBottom: spacing[8],
  },
  fab: {
    position: "absolute",
    right: spacing[4],
    bottom: spacing[5] + 34, // account for bottom tab bar
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 8,
  },
});
