import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, ApiError, type PostRecord } from '../services/api';
import { useAuth } from '../store/AuthContext';
import PostCard from '../components/PostCard';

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

  const loadFeed = useCallback(async (mode: 'initial' | 'refresh' | 'more') => {
    if (mode === 'more' && !cursorRef.current) return;
    if (mode === 'initial') setLoading(true);
    if (mode === 'refresh') setRefreshing(true);
    if (mode === 'more') setLoadingMore(true);
    setError(null);
    try {
      const page = await api.getFeed(mode === 'more' ? cursorRef.current ?? undefined : undefined, PAGE_SIZE);
      setNextCursor(page.nextCursor);
      setPosts((prev) => {
        if (mode === 'more') {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...page.posts.filter((p) => !seen.has(p.id))];
        }
        return page.posts;
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load the feed. Please try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    loadFeed('initial');
  }, [loadFeed]);

  // Refresh silently when returning from detail/compose so counts stay accurate.
  useFocusEffect(
    useCallback(() => {
      if (!hasFocusedOnce.current) {
        hasFocusedOnce.current = true;
        return;
      }
      loadFeed('refresh');
    }, [loadFeed]),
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
            ? { ...p, likedByMe: !wasLiked, likeCount: Math.max(p.likeCount + (wasLiked ? -1 : 1), 0) }
            : p,
        ),
      );
      try {
        const result = wasLiked ? await api.unlikePost(post.id) : await api.likePost(post.id);
        setPosts((prev) =>
          prev.map((p) => (p.id === post.id ? { ...p, likedByMe: result.liked, likeCount: result.likeCount } : p)),
        );
      } catch (err) {
        setPosts((prev) =>
          prev.map((p) =>
            p.id === post.id
              ? { ...p, likedByMe: wasLiked, likeCount: Math.max(p.likeCount + (wasLiked ? 1 : -1), 0) }
              : p,
          ),
        );
        Alert.alert(
          'Could not update like',
          err instanceof ApiError ? err.message : 'Please try again.',
        );
      }
    },
    [user, requestLogin],
  );

  const openPost = useCallback(
    (post: PostRecord) => navigation.navigate('PostDetail', { postId: post.id, post }),
    [navigation],
  );

  const openAuthor = useCallback(
    (username: string) => navigation.navigate('PublicProfile', { username }),
    [navigation],
  );

  const openCompose = useCallback(() => {
    if (!user) {
      requestLogin();
      return;
    }
    navigation.navigate('Compose', {});
  }, [user, requestLogin, navigation]);

  if (loading && posts.length === 0) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color="#007AFF" />
        <Text style={styles.loadingText}>Loading your feed…</Text>
      </View>
    );
  }

  if (error && posts.length === 0) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorTitle}>Couldn’t load the feed</Text>
        <Text style={styles.errorText}>{error}</Text>
        <TouchableOpacity style={styles.retryButton} onPress={() => loadFeed('initial')}>
          <Text style={styles.retryButtonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Text style={styles.headerTitle}>Home</Text>
        {user ? (
          <TouchableOpacity onPress={openCompose} accessibilityLabel="Create post">
            <Text style={styles.headerAction}>New post</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity onPress={requestLogin} accessibilityLabel="Sign in">
            <Text style={styles.headerAction}>Sign in</Text>
          </TouchableOpacity>
        )}
      </View>

      <FlatList
        data={posts}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <PostCard post={item} onPress={openPost} onAuthorPress={openAuthor} onLikePress={toggleLike} />
        )}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => loadFeed('refresh')} tintColor="#007AFF" />
        }
        onEndReached={() => {
          if (nextCursor && !loadingMore && !refreshing) loadFeed('more');
        }}
        onEndReachedThreshold={0.4}
        ListFooterComponent={
          loadingMore ? (
            <View style={styles.footer}>
              <ActivityIndicator color="#007AFF" />
            </View>
          ) : (
            <></>
          )
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No posts yet</Text>
            <Text style={styles.emptyText}>
              {user
                ? 'Be the first to share something with the community.'
                : 'Public posts will show up here. Sign in to create the first one.'}
            </Text>
            <TouchableOpacity style={styles.retryButton} onPress={openCompose}>
              <Text style={styles.retryButtonText}>{user ? 'Create a post' : 'Sign in to post'}</Text>
            </TouchableOpacity>
          </View>
        }
      />

      <TouchableOpacity style={styles.fab} onPress={openCompose} accessibilityLabel="Create post">
        <Text style={styles.fabText}>+</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFFFFF' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#FFFFFF' },
  loadingText: { marginTop: 12, color: '#666666', fontSize: 15 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EDEEF2',
  },
  headerTitle: { fontSize: 22, fontWeight: 'bold', color: '#111111' },
  headerAction: { fontSize: 16, fontWeight: '600', color: '#007AFF' },
  footer: { paddingVertical: 16, alignItems: 'center' },
  empty: { alignItems: 'center', padding: 32, paddingTop: 64 },
  emptyTitle: { fontSize: 20, fontWeight: 'bold', marginBottom: 8, color: '#111111' },
  emptyText: { fontSize: 15, color: '#666666', textAlign: 'center', marginBottom: 20 },
  errorTitle: { fontSize: 20, fontWeight: 'bold', marginBottom: 8, color: '#111111' },
  errorText: { fontSize: 15, color: '#666666', textAlign: 'center', marginBottom: 20 },
  retryButton: {
    backgroundColor: '#007AFF',
    borderRadius: 8,
    paddingHorizontal: 20,
    paddingVertical: 11,
  },
  retryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  fab: {
    position: 'absolute',
    right: 18,
    bottom: 22,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#007AFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
  },
  fabText: { color: '#FFFFFF', fontSize: 28, fontWeight: '300', lineHeight: 32 },
});
