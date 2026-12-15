import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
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
  type CommentRecord,
  type PostRecord,
  type ReportTargetType,
} from '../services/api';
import { useAuth } from '../store/AuthContext';
import PostCard from '../components/PostCard';
import ReportModal from '../components/ReportModal';
import { formatRelativeTime } from '../utils/time';

const PAGE_SIZE = 20;

export default function PostDetailScreen({ route, navigation }: any) {
  const { postId, post: initialPost } = route.params as { postId: string; post?: PostRecord };
  const { user, requestLogin } = useAuth();
  const insets = useSafeAreaInsets();
  const [post, setPost] = useState<PostRecord | null>(initialPost ?? null);
  const [comments, setComments] = useState<CommentRecord[]>([]);
  const [commentsCursor, setCommentsCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(!initialPost);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');
  const [sending, setSending] = useState(false);
  // Phase 6: active report target (post or comment) for the shared modal.
  const [reportTarget, setReportTarget] = useState<{
    targetType: ReportTargetType;
    targetId: string;
    label?: string;
  } | null>(null);
  const cursorRef = useRef<string | null>(null);
  cursorRef.current = commentsCursor;
  const hasFocusedOnce = useRef(false);

  const loadAll = useCallback(async (mode: 'initial' | 'refresh') => {
    if (mode === 'initial') setLoading(true);
    if (mode === 'refresh') setRefreshing(true);
    setError(null);
    try {
      const [postResult, commentsResult] = await Promise.all([
        api.getPost(postId),
        api.listComments(postId, undefined, PAGE_SIZE),
      ]);
      setPost(postResult);
      setComments(commentsResult.comments);
      setCommentsCursor(commentsResult.nextCursor);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load this post. Please try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [postId]);

  useEffect(() => {
    loadAll('initial');
  }, [loadAll]);

  // Refetch when returning from edit so content and counts stay current.
  useFocusEffect(
    useCallback(() => {
      if (!hasFocusedOnce.current) {
        hasFocusedOnce.current = true;
        return;
      }
      loadAll('refresh');
    }, [loadAll]),
  );

  const loadMoreComments = useCallback(async () => {
    if (!cursorRef.current || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await api.listComments(postId, cursorRef.current, PAGE_SIZE);
      setCommentsCursor(page.nextCursor);
      setComments((prev) => {
        const seen = new Set(prev.map((c) => c.id));
        return [...prev, ...page.comments.filter((c) => !seen.has(c.id))];
      });
    } catch {
      // Keep existing comments; pull-to-refresh can retry pagination.
    } finally {
      setLoadingMore(false);
    }
  }, [postId, loadingMore]);

  const toggleLike = useCallback(async () => {
    if (!user) {
      requestLogin();
      return;
    }
    if (!post) return;
    const wasLiked = post.likedByMe;
    setPost({
      ...post,
      likedByMe: !wasLiked,
      likeCount: Math.max(post.likeCount + (wasLiked ? -1 : 1), 0),
    });
    try {
      const result = wasLiked ? await api.unlikePost(post.id) : await api.likePost(post.id);
      setPost((prev) => (prev ? { ...prev, likedByMe: result.liked, likeCount: result.likeCount } : prev));
    } catch (err) {
      setPost((prev) =>
        prev
          ? {
              ...prev,
              likedByMe: wasLiked,
              likeCount: Math.max(prev.likeCount + (wasLiked ? 1 : -1), 0),
            }
          : prev,
      );
      Alert.alert('Could not update like', err instanceof ApiError ? err.message : 'Please try again.');
    }
  }, [user, requestLogin, post]);

  const submitComment = useCallback(async () => {
    const content = commentText.trim();
    if (!content || sending) return;
    if (!user) {
      requestLogin();
      return;
    }
    setSending(true);
    try {
      const created = await api.createComment(postId, content);
      setComments((prev) => [...prev, created]);
      setPost((prev) => (prev ? { ...prev, commentCount: prev.commentCount + 1 } : prev));
      setCommentText('');
    } catch (err) {
      Alert.alert('Could not post comment', err instanceof ApiError ? err.message : 'Please try again.');
    } finally {
      setSending(false);
    }
  }, [commentText, sending, user, requestLogin, postId]);

  const deleteComment = useCallback(
    (comment: CommentRecord) => {
      Alert.alert('Delete comment?', 'This comment will be removed.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const previous = comments;
            setComments((prev) => prev.filter((c) => c.id !== comment.id));
            setPost((prev) => (prev ? { ...prev, commentCount: Math.max(prev.commentCount - 1, 0) } : prev));
            try {
              await api.deleteComment(postId, comment.id);
            } catch (err) {
              setComments(previous);
              setPost((prev) => (prev ? { ...prev, commentCount: prev.commentCount + 1 } : prev));
              Alert.alert('Could not delete comment', err instanceof ApiError ? err.message : 'Please try again.');
            }
          },
        },
      ]);
    },
    [comments, postId],
  );

  const confirmDeletePost = useCallback(() => {
    Alert.alert('Delete post?', 'This post will be permanently removed from the feed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.deletePost(postId);
            navigation.goBack();
          } catch (err) {
            Alert.alert('Could not delete post', err instanceof ApiError ? err.message : 'Please try again.');
          }
        },
      },
    ]);
  }, [postId, navigation]);

  const openAuthor = useCallback(
    (username: string) => navigation.navigate('PublicProfile', { username }),
    [navigation],
  );

  if (loading && !post) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color="#007AFF" />
        <Text style={styles.loadingText}>Loading post…</Text>
      </View>
    );
  }

  if (!post) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorTitle}>Post unavailable</Text>
        <Text style={styles.errorText}>{error ?? 'This post may have been deleted or is private.'}</Text>
        <View style={styles.errorActions}>
          <TouchableOpacity style={styles.retryButton} onPress={() => loadAll('initial')}>
            <Text style={styles.retryButtonText}>Retry</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.backButtonAlt} onPress={() => navigation.goBack()}>
            <Text style={styles.backButtonAltText}>Go back</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const canCommentAs = !!user;

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Go back">
          <Text style={styles.backIcon}>‹</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Post</Text>
        {post.isOwnPost ? (
          <View style={styles.headerActions}>
            <TouchableOpacity onPress={() => navigation.navigate('Compose', { post })} accessibilityLabel="Edit post">
              <Text style={styles.headerAction}>Edit</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={confirmDeletePost} accessibilityLabel="Delete post">
              <Text style={[styles.headerAction, styles.deleteAction]}>Delete</Text>
            </TouchableOpacity>
          </View>
        ) : user ? (
          <TouchableOpacity
            onPress={() => setReportTarget({ targetType: 'POST', targetId: post.id, label: 'this post' })}
            accessibilityLabel="Report post"
          >
            <Text style={styles.headerAction}>Report</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.headerSpacer} />
        )}
      </View>

      {error ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorBannerText}>{error}</Text>
          <TouchableOpacity onPress={() => loadAll('refresh')}>
            <Text style={styles.errorBannerRetry}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <FlatList
        data={comments}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <View style={styles.commentRow}>
            {item.author.avatarUrl ? (
              <Image source={{ uri: item.author.avatarUrl }} style={styles.commentAvatar} />
            ) : (
              <View style={[styles.commentAvatar, styles.commentAvatarFallback]}>
                <Text style={styles.commentAvatarText}>
                  {(item.author.displayName || item.author.username || '?').slice(0, 1).toUpperCase()}
                </Text>
              </View>
            )}
            <View style={styles.commentBody}>
              <Text style={styles.commentMeta}>
                <Text style={styles.commentAuthor}>
                  {item.author.displayName || item.author.username || 'Unknown'}
                </Text>
                {item.author.username ? ` @${item.author.username}` : ''} ·{' '}
                {formatRelativeTime(item.createdAt)}
              </Text>
              <Text style={styles.commentContent}>{item.content}</Text>
            </View>
            {(item.isOwnComment || post.isOwnPost) && user ? (
              <TouchableOpacity onPress={() => deleteComment(item)} accessibilityLabel="Delete comment">
                <Text style={styles.commentDelete}>Delete</Text>
              </TouchableOpacity>
            ) : null}
            {user && !item.isOwnComment ? (
              <TouchableOpacity
                onPress={() =>
                  setReportTarget({
                    targetType: 'COMMENT',
                    targetId: item.id,
                    label: `comment by ${item.author.displayName || item.author.username || 'this user'}`,
                  })
                }
                accessibilityLabel="Report comment"
              >
                <Text style={styles.commentReport}>Report</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}
        ListHeaderComponent={
          <PostCard
            post={post}
            onAuthorPress={openAuthor}
            onLikePress={toggleLike}
            showAllMedia
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyComments}>
            <Text style={styles.emptyCommentsText}>No comments yet. Be the first to reply.</Text>
          </View>
        }
        ListFooterComponent={
          loadingMore ? (
            <View style={styles.footer}>
              <ActivityIndicator color="#007AFF" />
            </View>
          ) : (
            <></>
          )
        }
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => loadAll('refresh')} tintColor="#007AFF" />
        }
        onEndReached={loadMoreComments}
        onEndReachedThreshold={0.4}
        contentContainerStyle={styles.listContent}
      />

      {canCommentAs ? (
        <View style={styles.commentInputBar}>
          <TextInput
            style={styles.commentInput}
            value={commentText}
            onChangeText={setCommentText}
            placeholder="Write a comment…"
            multiline
            maxLength={500}
            editable={!sending}
          />
          <TouchableOpacity
            style={[styles.sendButton, (!commentText.trim() || sending) && styles.sendButtonDisabled]}
            onPress={submitComment}
            disabled={!commentText.trim() || sending}
            accessibilityLabel="Send comment"
          >
            {sending ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <Text style={styles.sendButtonText}>Send</Text>
            )}
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.guestBar}>
          <Text style={styles.guestBarText}>Sign in to like and comment</Text>
          <TouchableOpacity style={styles.guestBarButton} onPress={requestLogin}>
            <Text style={styles.guestBarButtonText}>Sign in</Text>
          </TouchableOpacity>
        </View>
      )}

      <ReportModal
        visible={!!reportTarget}
        onClose={() => setReportTarget(null)}
        targetType={reportTarget?.targetType ?? 'POST'}
        targetId={reportTarget?.targetId ?? ''}
        targetLabel={reportTarget?.label}
      />
    </KeyboardAvoidingView>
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
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#EDEEF2',
  },
  backIcon: { fontSize: 30, color: '#007AFF', lineHeight: 32, paddingRight: 8 },
  headerTitle: { fontSize: 18, fontWeight: 'bold', color: '#111111' },
  headerActions: { flexDirection: 'row', gap: 18 },
  headerSpacer: { width: 64 },
  headerAction: { fontSize: 15, fontWeight: '600', color: '#007AFF' },
  deleteAction: { color: '#D92D20' },
  errorBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FDECEC',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  errorBannerText: { color: '#B3261E', fontSize: 14, flexShrink: 1, marginRight: 12 },
  errorBannerRetry: { color: '#B3261E', fontWeight: '700', fontSize: 14 },
  listContent: { paddingBottom: 16 },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F2F3F7',
  },
  commentAvatar: { width: 36, height: 36, borderRadius: 18, marginRight: 10 },
  commentAvatarFallback: { backgroundColor: '#007AFF', alignItems: 'center', justifyContent: 'center' },
  commentAvatarText: { color: '#FFFFFF', fontWeight: 'bold', fontSize: 14 },
  commentBody: { flex: 1 },
  commentMeta: { fontSize: 13, color: '#888888' },
  commentAuthor: { fontWeight: '600', color: '#111111', fontSize: 14 },
  commentContent: { fontSize: 15, color: '#111111', marginTop: 3, lineHeight: 20 },
  commentDelete: { color: '#D92D20', fontSize: 13, fontWeight: '600', paddingLeft: 10, paddingTop: 2 },
  commentReport: { color: '#007AFF', fontSize: 13, fontWeight: '600', paddingLeft: 10, paddingTop: 2 },
  emptyComments: { padding: 28, alignItems: 'center' },
  emptyCommentsText: { color: '#888888', fontSize: 15 },
  footer: { paddingVertical: 16, alignItems: 'center' },
  errorTitle: { fontSize: 20, fontWeight: 'bold', marginBottom: 8, color: '#111111' },
  errorText: { fontSize: 15, color: '#666666', textAlign: 'center', marginBottom: 20 },
  errorActions: { flexDirection: 'row', gap: 12 },
  retryButton: { backgroundColor: '#007AFF', borderRadius: 8, paddingHorizontal: 20, paddingVertical: 11 },
  retryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  backButtonAlt: { borderWidth: 1, borderColor: '#007AFF', borderRadius: 8, paddingHorizontal: 20, paddingVertical: 11 },
  backButtonAltText: { color: '#007AFF', fontSize: 15, fontWeight: '600' },
  commentInputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#EDEEF2',
    backgroundColor: '#FFFFFF',
  },
  commentInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#CCCCCC',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 9,
    fontSize: 15,
    maxHeight: 110,
  },
  sendButton: { backgroundColor: '#007AFF', borderRadius: 20, paddingHorizontal: 18, paddingVertical: 10 },
  sendButtonDisabled: { backgroundColor: '#A9D1FF' },
  sendButtonText: { color: '#FFFFFF', fontWeight: '600', fontSize: 15 },
  guestBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#EDEEF2',
    backgroundColor: '#F7F8FA',
  },
  guestBarText: { color: '#444444', fontSize: 14 },
  guestBarButton: { backgroundColor: '#007AFF', borderRadius: 8, paddingHorizontal: 16, paddingVertical: 9 },
  guestBarButtonText: { color: '#FFFFFF', fontWeight: '600', fontSize: 14 },
});
