import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { PostRecord, PostVisibility } from '../services/api';
import { formatRelativeTime } from '../utils/time';

const VISIBILITY_LABELS: Record<PostVisibility, string> = {
  PUBLIC: 'Public',
  FRIENDS: 'Friends',
  PRIVATE: 'Only me',
};

function initials(author: PostRecord['author']): string {
  const source = author.displayName || author.username || '?';
  return source
    .split(' ')
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

interface PostCardProps {
  post: PostRecord;
  onPress?: (post: PostRecord) => void;
  onAuthorPress?: (username: string) => void;
  onLikePress?: (post: PostRecord) => void;
  showAllMedia?: boolean;
}

export default function PostCard({ post, onPress, onAuthorPress, onLikePress, showAllMedia = false }: PostCardProps) {
  const imageUrls = post.media.map((item) => item.url).filter((url): url is string => !!url);
  const displayName = post.author.displayName || post.author.username || 'Unknown';

  return (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={0.85}
      onPress={() => onPress?.(post)}
      accessibilityLabel="Post"
    >
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.authorRow}
          onPress={() => post.author.username && onAuthorPress?.(post.author.username)}
          accessibilityLabel={`View profile of ${displayName}`}
        >
          {post.author.avatarUrl ? (
            <Image source={{ uri: post.author.avatarUrl }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.avatarFallback]}>
              <Text style={styles.avatarInitials}>{initials(post.author)}</Text>
            </View>
          )}
          <View>
            <Text style={styles.displayName} numberOfLines={1}>
              {displayName}
            </Text>
            <Text style={styles.meta} numberOfLines={1}>
              {post.author.username ? `@${post.author.username} · ` : ''}
              {formatRelativeTime(post.createdAt)} · {VISIBILITY_LABELS[post.visibility]}
            </Text>
          </View>
        </TouchableOpacity>
        {post.isOwnPost ? <Text style={styles.ownBadge}>You</Text> : null}
      </View>

      {post.content ? <Text style={styles.content}>{post.content}</Text> : null}

      {imageUrls.length > 0 && showAllMedia ? (
        <View style={styles.mediaStack}>
          {imageUrls.map((url) => (
            <Image key={url} source={{ uri: url }} style={styles.mediaImageStacked} resizeMode="cover" />
          ))}
        </View>
      ) : imageUrls.length > 0 ? (
        <View style={styles.mediaWrap}>
          <Image source={{ uri: imageUrls[0] }} style={styles.mediaImage} resizeMode="cover" />
          {imageUrls.length > 1 ? (
            <View style={styles.moreBadge}>
              <Text style={styles.moreBadgeText}>+{imageUrls.length - 1} more</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={styles.actions}>
        <TouchableOpacity
          style={styles.actionButton}
          onPress={() => onLikePress?.(post)}
          accessibilityLabel={post.likedByMe ? 'Unlike post' : 'Like post'}
        >
          <Text style={[styles.actionIcon, post.likedByMe && styles.likedIcon]}>
            {post.likedByMe ? '♥' : '♡'}
          </Text>
          <Text style={[styles.actionCount, post.likedByMe && styles.likedCount]}>
            {post.likeCount}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.actionButton}
          onPress={() => onPress?.(post)}
          accessibilityLabel="View comments"
        >
          <Text style={styles.actionIcon}>💬</Text>
          <Text style={styles.actionCount}>{post.commentCount}</Text>
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EDEEF2',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  authorRow: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
  avatar: { width: 44, height: 44, borderRadius: 22, marginRight: 10 },
  avatarFallback: {
    backgroundColor: '#007AFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: { color: '#FFFFFF', fontSize: 16, fontWeight: 'bold' },
  displayName: { fontSize: 16, fontWeight: '600', color: '#111111' },
  meta: { fontSize: 13, color: '#888888', marginTop: 2 },
  ownBadge: {
    fontSize: 12,
    color: '#007AFF',
    fontWeight: '600',
    backgroundColor: '#EAF4FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    overflow: 'hidden',
  },
  content: { fontSize: 16, lineHeight: 22, color: '#111111', marginTop: 10 },
  mediaWrap: { marginTop: 12, borderRadius: 12, overflow: 'hidden' },
  mediaStack: { marginTop: 12, gap: 10 },
  mediaImage: { width: '100%', aspectRatio: 4 / 3, backgroundColor: '#F0F1F5' },
  mediaImageStacked: { width: '100%', aspectRatio: 4 / 3, backgroundColor: '#F0F1F5', borderRadius: 12 },
  moreBadge: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    backgroundColor: 'rgba(0,0,0,0.65)',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  moreBadgeText: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
  actions: { flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 28 },
  actionButton: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  actionIcon: { fontSize: 18, color: '#666666' },
  actionCount: { fontSize: 14, color: '#666666' },
  likedIcon: { color: '#E0245E' },
  likedCount: { color: '#E0245E', fontWeight: '600' },
});
