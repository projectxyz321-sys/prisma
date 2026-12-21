import React, { useCallback, useState } from "react";
import {
  FlatList,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, ApiError, type BlockedUserSummary } from "../services/api";
import { confirmUnblockUser } from "../utils/blocking";
import PremiumCard from "../components/ui/PremiumCard";
import PremiumButton from "../components/ui/PremiumButton";
import StateBlock from "../components/ui/StateBlock";
import { colors } from "../theme/colors";
import { radii } from "../theme/radii";
import { spacing } from "../theme/spacing";
import { typography } from "../theme/typography";

// Phase 6: manage blocked users (list + unblock).
export default function BlockedUsersScreen({ navigation }: any) {
  const insets = useSafeAreaInsets();
  const [blocked, setBlocked] = useState<BlockedUserSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.listBlockedUsers();
      setBlocked(result.blocked);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Could not load your blocked users. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const unblock = (entry: BlockedUserSummary) => {
    const label = entry.displayName || entry.username || 'this user';
    confirmUnblockUser(entry.userId, label, () => void load());
  };

  if (loading) {
    return (
      <StateBlock type="loading" title="Loading blocked users…" />
    );
  }

  if (error) {
    return (
      <StateBlock
        type="error"
        title="Couldn’t load blocked users"
        subtitle={error}
        actionLabel="Retry"
        onActionPress={() => void load()}
      />
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Go back">
          <Text style={styles.backIcon}>‹</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Blocked users</Text>
        <View style={styles.headerSpacer} />
      </View>

      {blocked.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>You haven’t blocked anyone.</Text>
          <Text style={styles.emptyHint}>
            Blocked people can’t message you, send friend requests, or interact with your posts.
          </Text>
        </View>
      ) : (
        <FlatList
          data={blocked}
          keyExtractor={(item) => item.userId}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => (
            <PremiumCard
              style={styles.userCard}
              elevated={false}
              bordered={true}
              padding={spacing[3]}
            >
              <View style={styles.row}>
                {item.avatarUrl ? (
                  <Image source={{ uri: item.avatarUrl }} style={styles.avatar} />
                ) : (
                  <View style={[styles.avatar, styles.avatarFallback]}>
                    <Text style={styles.avatarInitials}>
                      {(item.displayName || item.username || '?').slice(0, 1).toUpperCase()}
                    </Text>
                  </View>
                )}
                <View style={styles.rowMain}>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {item.displayName || item.username || 'Unknown user'}
                  </Text>
                  {item.username ? <Text style={styles.rowUsername}>@{item.username}</Text> : null}
                </View>
                <PremiumButton
                  variant="outline"
                  onPress={() => unblock(item)}
                  textStyle={styles.unblockButtonText}
                  style={styles.unblockButton}
                  accessibilityLabel={`Unblock ${item.displayName || item.username || 'user'}`}
                >
                  Unblock
                </PremiumButton>
              </View>
            </PremiumCard>
          )}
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
    paddingVertical: spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  backIcon: {
    fontSize: 28,
    color: colors.primary,
    lineHeight: 30,
    paddingRight: spacing[2],
  },
  headerTitle: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.bold,
    color: colors.textPrimary,
  },
  headerSpacer: { width: 40 },
  empty: {
    padding: spacing[8],
    alignItems: "center",
  },
  emptyText: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
    color: colors.textPrimary,
    marginBottom: spacing[2],
  },
  emptyHint: {
    fontSize: typography.fontSize.sm,
    color: colors.textMuted,
    textAlign: "center",
  },
  listContent: {
    padding: spacing[4],
    paddingBottom: spacing[6],
  },
  userCard: {
    marginBottom: spacing[3],
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    marginRight: spacing[3],
  },
  avatarFallback: {
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.full,
  },
  avatarInitials: {
    color: colors.textOnPrimary,
    fontSize: 18,
    fontWeight: typography.fontWeight.bold,
  },
  rowMain: {
    flex: 1,
  },
  rowName: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
    color: colors.textPrimary,
  },
  rowUsername: {
    fontSize: typography.fontSize.sm,
    color: colors.textSecondary,
    marginTop: spacing[0],
  },
  unblockButton: {
    borderWidth: 1,
    borderColor: colors.error,
    borderRadius: radii.md,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1],
  },
  unblockButtonText: {
    color: colors.error,
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
  },
});
