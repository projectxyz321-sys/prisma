import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useAuth } from "../store/AuthContext";
import SignInPrompt from "../components/SignInPrompt";
import PremiumCard from "../components/ui/PremiumCard";
import SectionHeader from "../components/ui/SectionHeader";
import { colors } from "../theme/colors";
import { radii } from "../theme/radii";
import { spacing } from "../theme/spacing";
import { typography } from "../theme/typography";

export default function CommunitiesScreen({ navigation }: any) {
  const { user } = useAuth();
  if (!user) {
    return (
      <SignInPrompt
        title="Communities"
        message="Sign in to join communities. You can keep browsing public posts as a guest."
      />
    );
  }
  return (
    <View style={styles.container}>
      <SectionHeader
        title="Communities"
        subtitle="Discover, join, and create communities"
      />
      <PremiumCard
        style={styles.actionCard}
        elevated={true}
        bordered={true}
        padding={spacing[4]}
      >
        <TouchableOpacity
          style={styles.cardRow}
          onPress={() => navigation.navigate("Discover")}
          activeOpacity={0.8}
        >
          <View style={styles.cardIcon}>
            <Text style={styles.cardIconText}>🔍</Text>
          </View>
          <View style={styles.cardContent}>
            <Text style={styles.cardTitle}>Discover Communities</Text>
            <Text style={styles.cardSubtitle}>Search and browse communities</Text>
          </View>
        </TouchableOpacity>
      </PremiumCard>
      <PremiumCard
        style={styles.actionCard}
        elevated={true}
        bordered={true}
        padding={spacing[4]}
      >
        <TouchableOpacity
          style={styles.cardRow}
          onPress={() => navigation.navigate("Create")}
          activeOpacity={0.8}
        >
          <View style={styles.cardIcon}>
            <Text style={styles.cardIconText}>➕</Text>
          </View>
          <View style={styles.cardContent}>
            <Text style={styles.cardTitle}>Create Community</Text>
            <Text style={styles.cardSubtitle}>Start your own community</Text>
          </View>
        </TouchableOpacity>
      </PremiumCard>
      <View style={styles.spacer} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    padding: spacing[4],
  },
  actionCard: {
    marginBottom: spacing[3],
  },
  cardRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  cardIcon: {
    width: 52,
    height: 52,
    borderRadius: radii.xl,
    backgroundColor: colors.primaryLight,
    justifyContent: "center",
    alignItems: "center",
    marginRight: spacing[4],
  },
  cardIconText: {
    fontSize: 26,
  },
  cardContent: {
    flex: 1,
  },
  cardTitle: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
    color: colors.textPrimary,
    marginBottom: spacing[1],
  },
  cardSubtitle: {
    fontSize: typography.fontSize.sm,
    color: colors.textSecondary,
  },
  spacer: {
    height: spacing[6],
  },
});
