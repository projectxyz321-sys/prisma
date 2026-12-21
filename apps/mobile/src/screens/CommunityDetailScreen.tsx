import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Image,
  Alert,
} from "react-native";
import { useAuth } from "../store/AuthContext";
import { api, Community } from "../services/api";
import SignInPrompt from "../components/SignInPrompt";
import PremiumButton from "../components/ui/PremiumButton";
import { colors } from "../theme/colors";
import { radii } from "../theme/radii";
import { spacing } from "../theme/spacing";
import { typography } from "../theme/typography";

interface Params {
  communityId: string;
}

export default function CommunityDetailScreen({ route, navigation }: any) {
  const { communityId } = route.params as Params;
  const { user } = useAuth();

  if (!user) {
    return <SignInPrompt title="Community" message="Sign in to view this community." />;
  }

  const [community, setCommunity] = useState<Community | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);

  const loadCommunity = async () => {
    try {
      const data = await api.getCommunity(communityId);
      setCommunity(data);
    } catch (error: any) {
      console.error("Failed to load community:", error);
      Alert.alert("Error", error.message || "Failed to load community");
      navigation.goBack();
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCommunity();
  }, [communityId]);

  const handleJoin = async () => {
    if (!community) return;
    setActionLoading(true);
    try {
      const result = await api.joinCommunity(communityId);
      if (result.status === "PENDING") {
        Alert.alert("Join Request Sent", "Your request to join this private community is pending approval.");
      } else {
        Alert.alert("Joined!", `You are now a member of ${community.name}.`);
      }
      loadCommunity();
    } catch (error: any) {
      Alert.alert("Error", error.message || "Failed to join community");
    } finally {
      setActionLoading(false);
    }
  };

  const handleLeave = async () => {
    if (!community) return;
    Alert.alert("Leave Community", `Are you sure you want to leave ${community.name}?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Leave",
        style: "destructive",
        onPress: async () => {
          setActionLoading(true);
          try {
            await api.leaveCommunity(communityId);
            Alert.alert("Left", `You have left ${community.name}.`);
            loadCommunity();
          } catch (error: any) {
            Alert.alert("Error", error.message || "Failed to leave community");
          } finally {
            setActionLoading(false);
          }
        },
      },
    ]);
  };

  const handleFeed = () => {
    if (community) {
      navigation.navigate("Feed", { community });
    }
  };

  const handleMembers = () => {
    if (community) {
      navigation.navigate("Members", { communityId });
    }
  };

  const handleChat = () => {
    if (community) {
      navigation.navigate("Chat", { communityId });
    }
  };

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (!community) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorText}>Community not found</Text>
      </View>
    );
  }

  const isMember = community.isMember;
  const isPending = community.membershipStatus === "PENDING";
  const isOwner = community.myRole === "OWNER";
  const isGuardian = community.myRole === "GUARDIAN";
  const canModerate = isOwner || isGuardian;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {community.bannerUrl && <Image source={{ uri: community.bannerUrl }} style={styles.banner} />}
      <View style={styles.header}>
        {community.iconUrl ? (
          <Image source={{ uri: community.iconUrl }} style={styles.icon} />
        ) : (
          <View style={[styles.icon, styles.defaultIcon]}>
            <Text style={styles.defaultIconText}>{community.name[0]?.toUpperCase()}</Text>
          </View>
        )}
        <View style={styles.headerInfo}>
          <View style={styles.nameRow}>
            <Text style={styles.name}>{community.name}</Text>
            {community.isPrivate && <Text style={styles.privateBadge}>Private</Text>}
          </View>
          <Text style={styles.handle}>r/{community.handle}</Text>
          {community.category && <Text style={styles.category}>{community.category}</Text>}
        </View>
      </View>

      {community.description && <Text style={styles.description}>{community.description}</Text>}

      <View style={styles.stats}>
        <TouchableOpacity style={styles.stat} onPress={handleFeed} activeOpacity={0.7}>
          <Text style={styles.statValue}>{community.postCount.toLocaleString()}</Text>
          <Text style={styles.statLabel}>Posts</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.stat} onPress={handleMembers} activeOpacity={0.7}>
          <Text style={styles.statValue}>{community.memberCount.toLocaleString()}</Text>
          <Text style={styles.statLabel}>Members</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.stat} onPress={handleChat} activeOpacity={0.7}>
          <Text style={styles.statValue}>Chat</Text>
          <Text style={styles.statLabel}>Chat</Text>
        </TouchableOpacity>
      </View>

      {community.rules && (
        <View style={styles.rules}>
          <Text style={styles.rulesTitle}>Rules</Text>
          <Text style={styles.rulesText}>{community.rules}</Text>
        </View>
      )}

      <View style={styles.actions}>
        {isPending ? (
          <PremiumButton
            variant="outline"
            onPress={() => {}}
            disabled={actionLoading}
            textStyle={styles.buttonTextSecondary}
            style={[styles.button, styles.buttonSecondary]}
            accessibilityLabel="Join request pending"
          >
            Request Pending
          </PremiumButton>
        ) : !isMember ? (
          <PremiumButton
            variant="primary"
            onPress={handleJoin}
            disabled={actionLoading}
            textStyle={styles.buttonText}
            style={styles.button}
            accessibilityLabel="Join community"
          >
            Join Community
          </PremiumButton>
        ) : (
          <>
            <PremiumButton
              variant="primary"
              onPress={handleFeed}
              disabled={actionLoading}
              textStyle={styles.buttonText}
              style={styles.button}
              accessibilityLabel="View feed"
            >
              View Feed
            </PremiumButton>
            <PremiumButton
              variant="outline"
              onPress={handleLeave}
              disabled={actionLoading}
              textStyle={styles.buttonTextSecondary}
              style={[styles.button, styles.buttonSecondary]}
              accessibilityLabel="Leave community"
            >
              Leave Community
            </PremiumButton>
          </>
        )}

        {canModerate && (
          <PremiumButton
            variant="ghost"
            onPress={() => navigation.navigate("Moderation", { communityId })}
            disabled={actionLoading}
            textStyle={styles.buttonOutlineText}
            style={styles.buttonOutline}
            accessibilityLabel="Moderation"
          >
            Moderation
          </PremiumButton>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingBottom: spacing[6],
  },
  banner: {
    width: "100%",
    height: 180,
    resizeMode: "cover",
  },
  header: {
    flexDirection: "row",
    padding: spacing[4],
    marginTop: -60,
    paddingBottom: spacing[3],
  },
  icon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 3,
    borderColor: colors.background,
  },
  defaultIcon: {
    backgroundColor: colors.primary,
    justifyContent: "center",
    alignItems: "center",
  },
  defaultIconText: {
    color: colors.textOnPrimary,
    fontSize: 36,
    fontWeight: typography.fontWeight.bold,
  },
  headerInfo: {
    flex: 1,
    marginLeft: spacing[4],
    justifyContent: "center",
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    marginBottom: spacing[1],
  },
  name: {
    fontSize: typography.fontSize["2xl"],
    fontWeight: typography.fontWeight.bold,
    color: colors.textPrimary,
  },
  privateBadge: {
    backgroundColor: "rgba(139, 92, 246, 0.15)",
    color: colors.primary,
    fontSize: typography.fontSize.xs,
    fontWeight: typography.fontWeight.semibold,
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[0],
    borderRadius: radii.md,
  },
  handle: {
    fontSize: typography.fontSize.base,
    color: colors.textSecondary,
    marginBottom: spacing[1],
  },
  category: {
    fontSize: typography.fontSize.sm,
    color: colors.primary,
    fontWeight: typography.fontWeight.semibold,
  },
  description: {
    paddingHorizontal: spacing[4],
    fontSize: typography.fontSize.base,
    color: colors.textSecondary,
    lineHeight: typography.lineHeight.relaxed * typography.fontSize.base,
    marginBottom: spacing[4],
  },
  stats: {
    flexDirection: "row",
    paddingHorizontal: spacing[4],
    marginBottom: spacing[4],
  },
  stat: {
    flex: 1,
    alignItems: "center",
    paddingVertical: spacing[3],
    borderBottomWidth: 2,
    borderColor: colors.surfaceBorder,
  },
  statValue: {
    fontSize: typography.fontSize.lg,
    fontWeight: typography.fontWeight.bold,
    color: colors.textPrimary,
    marginBottom: spacing[0],
  },
  statLabel: {
    fontSize: typography.fontSize.xs,
    color: colors.textMuted,
  },
  rules: {
    paddingHorizontal: spacing[4],
    marginBottom: spacing[5],
  },
  rulesTitle: {
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
    color: colors.textSecondary,
    marginBottom: spacing[2],
  },
  rulesText: {
    fontSize: typography.fontSize.base,
    color: colors.textSecondary,
    lineHeight: typography.lineHeight.normal * typography.fontSize.base,
  },
  actions: {
    paddingHorizontal: spacing[4],
    gap: spacing[3],
  },
  button: {
    backgroundColor: colors.primary,
    paddingVertical: spacing[3],
    borderRadius: radii.lg,
    alignItems: "center",
  },
  buttonText: {
    color: colors.textOnPrimary,
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
  },
  buttonSecondary: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    paddingVertical: spacing[3],
    borderRadius: radii.lg,
    alignItems: "center",
    marginTop: spacing[2],
  },
  buttonTextSecondary: {
    color: colors.textSecondary,
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
  },
  buttonOutline: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    paddingVertical: spacing[2],
    borderRadius: radii.md,
    alignItems: "center",
    marginTop: spacing[2],
  },
  buttonOutlineText: {
    color: colors.textMuted,
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.medium,
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  errorText: {
    color: colors.textSecondary,
    fontSize: typography.fontSize.base,
    textAlign: "center",
    marginTop: spacing[5],
  },
});
