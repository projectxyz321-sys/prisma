import React, { useEffect, useState } from "react";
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
} from "react-native";
import { useAuth } from "../store/AuthContext";
import { api, Community } from "../services/api";
import SignInPrompt from "../components/SignInPrompt";
import PremiumCard from "../components/ui/PremiumCard";
import { colors } from "../theme/colors";
import { radii } from "../theme/radii";
import { spacing } from "../theme/spacing";
import { typography } from "../theme/typography";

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
  const [searchQuery, setSearchQuery] = useState("");

  const loadCommunities = async (reset = false, query = "") => {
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
      console.error("Failed to load communities:", error);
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
    <PremiumCard
      style={styles.communityCard}
      elevated={true}
      bordered={true}
      padding={spacing[3]}
    >
      <TouchableOpacity
        style={styles.communityCardTouch}
        onPress={() => navigation.navigate("Detail", { communityId: item.id })}
        activeOpacity={0.8}
      >
        <View style={styles.communityHeader}>
          {item.iconUrl ? (
            <Image source={{ uri: item.iconUrl }} style={styles.communityIcon} />
          ) : (
            <View style={[styles.communityIcon, styles.defaultIcon]}>
              <Text style={styles.defaultIconText}>{item.name[0]?.toUpperCase()}</Text>
            </View>
          )}
          <View style={styles.communityInfo}>
            <Text style={styles.communityName}>{item.name}</Text>
            <Text style={styles.communityHandle}>r/{item.handle}</Text>
            {item.isPrivate && <Text style={styles.privateBadge}>Private</Text>}
          </View>
        </View>
        {item.description && (
          <Text style={styles.communityDescription} numberOfLines={2}>
            {item.description}
          </Text>
        )}
        <View style={styles.communityStats}>
          <Text style={styles.stat}>{item.memberCount.toLocaleString()} members</Text>
          <Text style={styles.stat}>{item.postCount.toLocaleString()} posts</Text>
        </View>
      </TouchableOpacity>
    </PremiumCard>
  );

  return (
    <View style={styles.container}>
      <View style={styles.searchContainer}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search communities..."
          value={searchQuery}
          onChangeText={handleSearch}
          placeholderTextColor={colors.textMuted}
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
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  searchContainer: {
    padding: spacing[4],
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  searchInput: {
    height: 48,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radii.xl,
    paddingHorizontal: spacing[4],
    fontSize: typography.fontSize.base,
    backgroundColor: colors.surface,
    color: colors.textPrimary,
  },
  communityCard: {
    marginBottom: spacing[3],
  },
  communityCardTouch: {
    flex: 1,
  },
  communityHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: spacing[2],
  },
  communityIcon: {
    width: 52,
    height: 52,
    borderRadius: radii.xl,
    marginRight: spacing[3],
  },
  defaultIcon: {
    backgroundColor: colors.primary,
    justifyContent: "center",
    alignItems: "center",
  },
  defaultIconText: {
    color: colors.textOnPrimary,
    fontSize: 22,
    fontWeight: typography.fontWeight.bold,
  },
  communityInfo: {
    flex: 1,
  },
  communityName: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
    color: colors.textPrimary,
  },
  communityHandle: {
    fontSize: typography.fontSize.sm,
    color: colors.textSecondary,
  },
  privateBadge: {
    backgroundColor: "rgba(139, 92, 246, 0.15)",
    color: colors.primary,
    fontSize: typography.fontSize.xs,
    fontWeight: typography.fontWeight.semibold,
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[0],
    borderRadius: radii.md,
    marginLeft: spacing[2],
  },
  communityDescription: {
    fontSize: typography.fontSize.sm,
    color: colors.textSecondary,
    marginBottom: spacing[2],
    lineHeight: typography.lineHeight.normal * typography.fontSize.sm,
  },
  communityStats: {
    flexDirection: "row",
    gap: spacing[4],
  },
  stat: {
    fontSize: typography.fontSize.sm,
    color: colors.textMuted,
  },
  listContent: {
    paddingBottom: spacing[8],
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  loadMore: {
    padding: spacing[4],
  },
  emptyText: {
    textAlign: "center",
    color: colors.textMuted,
    padding: spacing[8],
  },
});
