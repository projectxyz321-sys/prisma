import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  Image,
} from 'react-native';
import { useAuth } from '../store/AuthContext';
import { api, Community } from '../services/api';
import SignInPrompt from '../components/SignInPrompt';

export default function CommunityDiscoveryScreen({ navigation }: any) {
  const { user } = useAuth();
  if (!user) {
    return (
      <SignInPrompt
        title="Discover Communities"
        message="Sign in to browse and join communities."
      />
    );
  }

  const [communities, setCommunities] = useState<Community[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const loadCommunities = async (reset = false, query = '') => {
    if (reset) {
      setCommunities([]);
      setCursor(null);
      setHasMore(true);
    }
    try {
      const response = await api.listCommunities({
        q: query || undefined,
        limit: 20,
        cursor: reset ? undefined : cursor ?? undefined,
      });
      setCommunities((prev) => (reset ? response.communities : [...prev, ...response.communities]));
      setCursor(response.nextCursor);
      setHasMore(!!response.nextCursor);
    } catch (error: any) {
      console.error('Failed to load communities:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadCommunities(true);
  }, []);

  const handleRefresh = () => {
    loadCommunities(true, searchQuery);
  };

  const handleSearch = (text: string) => {
    setSearchQuery(text);
    loadCommunities(true, text);
  };

  const handleLoadMore = () => {
    if (!loading && hasMore) {
      loadCommunities(false, searchQuery);
    }
  };

  const renderCommunity = ({ item }: { item: Community }) => (
    <TouchableOpacity
      style={styles.communityCard}
      onPress={() => navigation.navigate('Detail', { communityId: item.id })}
    >
      <View style={styles.communityHeader}>
        {item.iconUrl ? (
          <Image source={{ uri: item.iconUrl }} style={styles.communityIcon} />
        ) : (
          <View style={[styles.communityIcon, styles.defaultIcon]}><Text style={styles.defaultIconText}>{item.name[0]?.toUpperCase()}</Text></View>
        )}
        <View style={styles.communityInfo}>
          <Text style={styles.communityName}>{item.name}</Text>
          <Text style={styles.communityHandle}>r/{item.handle}</Text>
        </View>
        {item.isPrivate && <Text style={styles.privateBadge}>Private</Text>}
      </View>
      {item.description && <Text style={styles.communityDescription} numberOfLines={2}>{item.description}</Text>}
      <View style={styles.communityStats}>
        <Text style={styles.stat}>{item.memberCount.toLocaleString()} members</Text>
        <Text style={styles.stat}>{item.postCount.toLocaleString()} posts</Text>
      </View>
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      <View style={styles.searchContainer}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search communities..."
          value={searchQuery}
          onChangeText={handleSearch}
          placeholderTextColor="#999"
        />
      </View>
      <FlatList
        data={communities}
        renderItem={renderCommunity}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
        }
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.5}
        ListFooterComponent={
          loading && communities.length === 0 ? (
            <ActivityIndicator style={styles.centered} />
          ) : hasMore ? (
            <ActivityIndicator style={styles.loadMore} />
          ) : communities.length === 0 ? (
            <Text style={styles.emptyText}>No communities found</Text>
          ) : undefined
        }
        contentContainerStyle={styles.listContent}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  searchContainer: { padding: 16, borderBottomWidth: 1, borderColor: '#E5E5E5' },
  searchInput: {
    height: 44,
    borderWidth: 1,
    borderColor: '#E5E5E5',
    borderRadius: 22,
    paddingHorizontal: 16,
    fontSize: 16,
    backgroundColor: '#F5F5F5',
  },
  communityCard: {
    padding: 16,
    borderBottomWidth: 1,
    borderColor: '#F0F0F0',
  },
  communityHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  communityIcon: { width: 48, height: 48, borderRadius: 24, marginRight: 12 },
  defaultIcon: { backgroundColor: '#007AFF', justifyContent: 'center', alignItems: 'center' },
  defaultIconText: { color: '#fff', fontSize: 20, fontWeight: 'bold' },
  communityInfo: { flex: 1 },
  communityName: { fontSize: 17, fontWeight: '600', color: '#000' },
  communityHandle: { fontSize: 14, color: '#666' },
  privateBadge: {
    backgroundColor: '#FFF3E0',
    color: '#E65100',
    fontSize: 11,
    fontWeight: '600',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    marginLeft: 8,
  },
  communityDescription: { fontSize: 14, color: '#333', marginBottom: 8, lineHeight: 20 },
  communityStats: { flexDirection: 'row', gap: 16 },
  stat: { fontSize: 13, color: '#999' },
  listContent: { paddingBottom: 20 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadMore: { padding: 16 },
  emptyText: { textAlign: 'center', color: '#999', padding: 32 },
});