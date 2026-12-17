import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Image,
} from 'react-native';
import { useAuth } from '../store/AuthContext';
import { api, Community, CommunityPost } from '../services/api';
import SignInPrompt from '../components/SignInPrompt';

interface Params {
  community: Community;
}

export default function CommunityFeedScreen({ route, navigation }: any) {
  const { community } = route.params as Params;
  const { user } = useAuth();

  if (!user) {
    return <SignInPrompt title="Community Feed" message="Sign in to view posts." />;
  }

  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);

  const loadPosts = useCallback(async (reset = false) => {
    try {
      const response = await api.listCommunityPosts(community.id, {
        limit: 20,
        cursor: reset ? undefined : cursor ?? undefined,
        includePinned: reset,
      });
      setPosts((prev) => (reset ? response.posts : [...prev, ...response.posts]));
      setCursor(response.nextCursor);
      setHasMore(!!response.nextCursor);
    } catch (error: any) {
      console.error('Failed to load posts:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [community.id, cursor]);

  useEffect(() => {
    loadPosts(true);
  }, [loadPosts]);

  const handleRefresh = () => {
    loadPosts(true);
  };

  const handleLoadMore = () => {
    if (!loading && hasMore) {
      loadPosts(false);
    }
  };

  const renderPost = ({ item }: { item: CommunityPost }) => (
    <TouchableOpacity
      style={styles.postCard}
      onPress={() => navigation.navigate('PostDetail', { post: item })}
      activeOpacity={0.8}
    >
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
      {item.content && <Text style={styles.postContent} numberOfLines={4}>{item.content}</Text>}
      {item.poll && (
        <View style={styles.pollPreview}>
          <Text style={styles.pollQuestion}>{item.poll.question}</Text>
          <Text style={styles.pollOptions}>{item.poll.options.length} options • {item.poll.options.reduce((sum, o) => sum + o.voteCount, 0)} votes</Text>
        </View>
      )}
      {item.media.length > 0 && (
        <View style={styles.mediaPreview}>
          {item.media.slice(0, 3).map((m, i) => (
            <Image key={i} source={{ uri: m.url! }} style={styles.mediaThumb} />
          ))}
          {item.media.length > 3 && <View style={styles.moreMedia}><Text>+{item.media.length - 3}</Text></View>}
        </View>
      )}
      <View style={styles.postActions}>
        <TouchableOpacity style={styles.action} onPress={() => {}}>
          <Text style={[styles.actionText, item.likedByMe && styles.actionActive]}>♡ {item.likeCount}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.action}>
          <Text style={styles.actionText}>💬 {item.commentCount}</Text>
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  );

  const handleCreatePost = () => {
    navigation.navigate('CreatePost', { communityId: community.id });
  };

  if (loading && posts.length === 0) {
    return <View style={styles.centered}><ActivityIndicator size="large" /></View>;
  }

  return (
    <View style={styles.container}>
      <FlatList
        data={posts}
        renderItem={renderPost}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
        }
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.5}
        ListFooterComponent={
          hasMore ? <ActivityIndicator style={styles.loadMore} /> : posts.length === 0 ? <View style={styles.emptyContainer}><Text style={styles.emptyText}>No posts yet</Text><TouchableOpacity style={styles.emptyButton} onPress={handleCreatePost}><Text style={styles.emptyButtonText}>Create the first post</Text></TouchableOpacity></View> : undefined
        }
        contentContainerStyle={styles.listContent}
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
  postCard: { backgroundColor: '#fff', borderBottomWidth: 1, borderColor: '#F0F0F0' },
  postHeader: { flexDirection: 'row', alignItems: 'center', padding: 12, paddingBottom: 8 },
  avatar: { width: 40, height: 40, borderRadius: 20, marginRight: 10 },
  defaultAvatar: { backgroundColor: '#007AFF', justifyContent: 'center', alignItems: 'center' },
  defaultAvatarText: { color: '#fff', fontSize: 16, fontWeight: 'bold' },
  authorInfo: { flex: 1, minWidth: 0 },
  authorName: { fontSize: 15, fontWeight: '600', color: '#000' },
  authorMeta: { fontSize: 13, color: '#999' },
  pinnedBadge: { backgroundColor: '#FFF3E0', color: '#E65100', fontSize: 10, fontWeight: '600', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 8, marginLeft: 8 },
  postContent: { paddingHorizontal: 12, fontSize: 15, color: '#333', lineHeight: 22, marginBottom: 8 },
  pollPreview: { backgroundColor: '#F5F5F5', marginHorizontal: 12, borderRadius: 8, padding: 10, marginBottom: 8 },
  pollQuestion: { fontSize: 14, fontWeight: '500', color: '#000', marginBottom: 4 },
  pollOptions: { fontSize: 12, color: '#666' },
  mediaPreview: { flexDirection: 'row', gap: 4, paddingHorizontal: 12, marginBottom: 8 },
  mediaThumb: { width: 80, height: 80, borderRadius: 8 },
  moreMedia: { width: 80, height: 80, borderRadius: 8, backgroundColor: '#000', justifyContent: 'center', alignItems: 'center', opacity: 0.6 },
  postActions: { flexDirection: 'row', padding: 12, borderTopWidth: 1, borderColor: '#F0F0F0' },
  action: { flex: 1, alignItems: 'center' },
  actionText: { fontSize: 14, color: '#666' },
  actionActive: { color: '#FF3B30', fontWeight: '600' },
  listContent: { paddingBottom: 20 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadMore: { padding: 16 },
  emptyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32 },
  emptyText: { fontSize: 16, color: '#999', marginBottom: 16, textAlign: 'center' },
  emptyButton: { backgroundColor: '#007AFF', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 8 },
  emptyButtonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});