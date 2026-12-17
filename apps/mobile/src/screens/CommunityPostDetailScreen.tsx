import React, { useEffect, useState, useCallback } from 'react';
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
import { api, CommunityPost, CommunityPollOption } from '../services/api';
import SignInPrompt from '../components/SignInPrompt';

interface Params {
  post: CommunityPost;
}

export default function CommunityPostDetailScreen({ route, navigation }: any) {
  const { post: initialPost } = route.params as Params;
  const { user } = useAuth();

  if (!user) {
    return <SignInPrompt title="Post" message="Sign in to view this post." />;
  }

  const [post, setPost] = useState<CommunityPost>(initialPost);
  const [comments, setComments] = useState<any[]>([]);
  const [commentLoading, setCommentLoading] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [commentText, setCommentText] = useState('');
  const [replyingTo, setReplyingTo] = useState<string | null>(null);

   const loadComments = useCallback(async (reset = false) => {
    try {
      const response = await api.listComments(
        post.id,
        reset ? undefined : cursor ?? undefined,
        20,
      );
      setComments((prev) => (reset ? response.comments : [...prev, ...response.comments]));
      setCursor(response.nextCursor);
      setHasMore(!!response.nextCursor);
    } catch (error: any) {
      console.error('Failed to load comments:', error);
    }
  }, [post.id, cursor]);

  useEffect(() => {
    loadComments(true);
  }, [loadComments]);

  const handleLike = async () => {
    if (post.likedByMe) {
      try {
        await api.unlikePost(post.id);
        setPost((p) => ({ ...p, likedByMe: false, likeCount: p.likeCount - 1 }));
      } catch (error: any) {
        Alert.alert('Error', error.message);
      }
    } else {
      try {
        await api.likePost(post.id);
        setPost((p) => ({ ...p, likedByMe: true, likeCount: p.likeCount + 1 }));
      } catch (error: any) {
        Alert.alert('Error', error.message);
      }
    }
  };

  const handleSubmitComment = async () => {
    const text = commentText.trim();
    if (!text) return;
    setCommentLoading(true);
    try {
      const comment = await api.createComment(post.id, text);
      setComments([comment, ...comments]);
      setPost((p) => ({ ...p, commentCount: p.commentCount + 1 }));
      setCommentText('');
      setReplyingTo(null);
    } catch (error: any) {
      Alert.alert('Error', error.message);
    } finally {
      setCommentLoading(false);
    }
  };

  const handleVotePoll = async (optionId: string) => {
    if (!post.poll) return;
    try {
      await api.votePoll(post.poll.id, optionId);
      const results = await api.getPollResults(post.poll.id);
      setPost((p) => ({ ...p, poll: results }));
    } catch (error: any) {
      Alert.alert('Error', error.message);
    }
  };

  const handlePin = async () => {
    try {
      if (post.isPinned) {
        await api.unpinCommunityPost(post.id);
        setPost((p) => ({ ...p, isPinned: false }));
      } else {
        await api.pinCommunityPost(post.id);
        setPost((p) => ({ ...p, isPinned: true }));
      }
    } catch (error: any) {
      Alert.alert('Error', error.message);
    }
  };

  const handleDelete = () => {
    Alert.alert('Delete Post', 'Are you sure?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.deleteCommunityPost(post.id);
            Alert.alert('Deleted');
            navigation.goBack();
          } catch (error: any) {
            Alert.alert('Error', error.message);
          }
        },
      },
    ]);
  };

  const renderComment = ({ item }: { item: any }) => (
    <View style={styles.comment}>
      <View style={styles.commentHeader}>
        {item.author.avatarUrl ? (
          <Image source={{ uri: item.author.avatarUrl }} style={styles.commentAvatar} />
        ) : (
          <View style={[styles.commentAvatar, styles.defaultAvatar]}><Text style={styles.defaultAvatarText}>{item.author.displayName?.[0] || item.author.username?.[0] || '?'}</Text></View>
        )}
        <View style={styles.commentAuthorInfo}>
          <Text style={styles.commentAuthorName}>{item.author.displayName || item.author.username}</Text>
          <Text style={styles.commentMeta}>@{item.author.username} • {formatDate(item.createdAt)}</Text>
        </View>
      </View>
      <Text style={styles.commentContent}>{item.content}</Text>
    </View>
  );

  return (
    <View style={styles.container}>
      <FlatList
        data={[post]}
        renderItem={({ item }) => (
          <View style={styles.postCard}>
            <View style={styles.postHeader}>
              {item.author.avatarUrl ? (
                <Image source={{ uri: item.author.avatarUrl! }} style={styles.avatar} />
              ) : (
                <View style={[styles.avatar, styles.defaultAvatar]}><Text style={styles.defaultAvatarText}>{item.author.displayName?.[0] || item.author.username?.[0] || '?'}</Text></View>
              )}
              <View style={styles.authorInfo}>
                <Text style={styles.authorName}>{item.author.displayName || item.author.username}</Text>
                <Text style={styles.authorMeta}>@{item.author.username} • {formatDate(item.createdAt)}</Text>
              </View>
              {item.isPinned && <Text style={styles.pinnedBadge}>Pinned</Text>}
            </View>
            {item.content && <Text style={styles.postContent}>{item.content}</Text>}
            {item.poll && (
              <View style={styles.poll}>
                <Text style={styles.pollQuestion}>{item.poll.question}</Text>
                {item.poll.options.map((opt: CommunityPollOption) => (
                  <TouchableOpacity key={opt.id} style={styles.pollOption} onPress={() => handleVotePoll(opt.id)} activeOpacity={0.8}>
                    <View style={styles.pollOptionLeft}>
                      <View style={[styles.pollRadio, opt.votedByMe && styles.pollRadioSelected]} />
                      <Text style={[styles.pollOptionText, opt.votedByMe && styles.pollOptionTextVoted]}>{opt.text}</Text>
                    </View>
                    <Text style={[styles.pollVoteCount, opt.votedByMe && styles.pollVoteCountVoted]}>{opt.voteCount} vote{opt.voteCount !== 1 ? 's' : ''}</Text>
                  </TouchableOpacity>
                ))}
                {item.poll.expiresAt && new Date(item.poll.expiresAt) < new Date() && (
                  <Text style={styles.pollExpired}>Poll expired</Text>
                )}
              </View>
            )}
            {item.media.length > 0 && (
              <View style={styles.mediaGrid}>
                {item.media.map((m, i) => (
                  <Image key={i} source={{ uri: m.url! }} style={styles.mediaItem} />
                ))}
              </View>
            )}
            <View style={styles.postActions}>
              <TouchableOpacity style={[styles.action, item.likedByMe && styles.actionActive]} onPress={handleLike} activeOpacity={0.7}>
                <Text style={[styles.actionText, item.likedByMe && styles.actionTextActive]}>♡ {item.likeCount}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.action}>
                <Text style={styles.actionText}>💬 {item.commentCount}</Text>
              </TouchableOpacity>
              {item.isOwnPost && (
                <>
                  <TouchableOpacity style={styles.action} onPress={handlePin}>
                    <Text style={styles.actionText}>{item.isPinned ? 'Unpin' : 'Pin'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.action, styles.actionDestructive]} onPress={handleDelete}>
                    <Text style={styles.actionTextDestructive}>Delete</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          </View>
        )}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={<View style={styles.divider} />}
        ListFooterComponent={
          <View style={styles.commentsSection}>
            <Text style={styles.commentsTitle}>Comments ({post.commentCount})</Text>
            <FlatList
              data={comments}
              renderItem={renderComment}
              keyExtractor={(item) => item.id}
              onEndReached={() => hasMore && loadComments(false)}
              onEndReachedThreshold={0.5}
              ListFooterComponent={hasMore ? <ActivityIndicator style={styles.loadMore} /> : undefined}
            />
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.inputContainer} keyboardVerticalOffset={0}>
              <View style={styles.inputRow}>
                {replyingTo && <Text style={styles.replyingTo}>Replying to @{replyingTo}</Text>}
                <TextInput
                  style={styles.commentInput}
                  value={commentText}
                  onChangeText={setCommentText}
                  placeholder="Write a comment..."
                  maxLength={500}
                  multiline
                />
                <TouchableOpacity style={styles.sendButton} onPress={handleSubmitComment} disabled={!commentText.trim() || commentLoading}>
                  <Text style={styles.sendButtonText}>Send</Text>
                </TouchableOpacity>
              </View>
            </KeyboardAvoidingView>
          </View>
        }
      />
    </View>
  );
}

function formatDate(dateString: string): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins}m`;
  if (diffHours < 24) return `${diffHours}h`;
  if (diffDays < 7) return `${diffDays}d`;
  return date.toLocaleDateString();
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  postCard: { backgroundColor: '#fff', paddingBottom: 12 },
  divider: { height: 8, backgroundColor: '#F5F5F5' },
  postHeader: { flexDirection: 'row', alignItems: 'center', padding: 12, paddingBottom: 8 },
  avatar: { width: 40, height: 40, borderRadius: 20, marginRight: 10 },
  defaultAvatar: { backgroundColor: '#007AFF', justifyContent: 'center', alignItems: 'center' },
  defaultAvatarText: { color: '#fff', fontSize: 16, fontWeight: 'bold' },
  authorInfo: { flex: 1, minWidth: 0 },
  authorName: { fontSize: 15, fontWeight: '600', color: '#000' },
  authorMeta: { fontSize: 13, color: '#999' },
  pinnedBadge: { backgroundColor: '#FFF3E0', color: '#E65100', fontSize: 10, fontWeight: '600', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 8, marginLeft: 8 },
  postContent: { paddingHorizontal: 12, fontSize: 15, color: '#333', lineHeight: 22, marginBottom: 12 },
  poll: { marginHorizontal: 12, backgroundColor: '#F5F5F5', borderRadius: 12, padding: 12, marginBottom: 12 },
  pollQuestion: { fontSize: 15, fontWeight: '600', color: '#000', marginBottom: 12 },
  pollOption: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10 },
  pollOptionLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pollRadio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#007AFF' },
  pollRadioSelected: { backgroundColor: '#007AFF' },
  pollOptionText: { fontSize: 15, color: '#000' },
  pollOptionTextVoted: { fontWeight: '600' },
  pollVoteCount: { fontSize: 13, color: '#666' },
  pollVoteCountVoted: { color: '#007AFF', fontWeight: '600' },
  pollExpired: { fontSize: 12, color: '#999', marginTop: 8 },
  mediaGrid: { paddingHorizontal: 12, marginBottom: 12 },
  mediaItem: { width: '100%', aspectRatio: 16/9, borderRadius: 8, marginBottom: 8 },
  postActions: { flexDirection: 'row', paddingHorizontal: 12, paddingTop: 8, borderTopWidth: 1, borderColor: '#F0F0F0' },
  action: { flex: 1, alignItems: 'center', paddingVertical: 8 },
  actionActive: { backgroundColor: '#FFF0F0', borderRadius: 8 },
  actionText: { fontSize: 14, color: '#666' },
  actionTextActive: { color: '#FF3B30', fontWeight: '600' },
  actionDestructive: { backgroundColor: '#FFF0F0', borderRadius: 8 },
  actionTextDestructive: { color: '#FF3B30', fontWeight: '600' },
  commentsSection: { padding: 16, paddingBottom: 30 },
  commentsTitle: { fontSize: 17, fontWeight: '600', color: '#000', marginBottom: 16 },
  comment: { paddingVertical: 10, borderBottomWidth: 1, borderColor: '#F0F0F0' },
  commentHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  commentAvatar: { width: 32, height: 32, borderRadius: 16, marginRight: 8 },
  commentAuthorInfo: { flex: 1 },
  commentAuthorName: { fontSize: 14, fontWeight: '600', color: '#000' },
  commentMeta: { fontSize: 12, color: '#999' },
  commentContent: { fontSize: 14, color: '#333', lineHeight: 20, marginLeft: 40 },
  inputContainer: { paddingTop: 16, borderTopWidth: 1, borderColor: '#F0F0F0', backgroundColor: '#fff' },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  replyingTo: { fontSize: 12, color: '#007AFF', marginBottom: 4 },
  commentInput: { flex: 1, borderWidth: 1, borderColor: '#E5E5E5', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 8, fontSize: 15, maxHeight: 100, backgroundColor: '#F5F5F5' },
  sendButton: { paddingHorizontal: 16, paddingVertical: 8 },
  sendButtonText: { color: '#007AFF', fontSize: 15, fontWeight: '600' },
  loadMore: { padding: 16 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
});