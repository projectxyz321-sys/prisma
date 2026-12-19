import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useNavigation, useRoute } from "@react-navigation/native";
import { api, type AdminUserDetail } from "../../services/api";
import { useAuth } from "../../store/AuthContext";

export default function UserDetailScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { user, refreshUser } = useAuth();
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.getAdminUser(route.params.userId);
      setDetail(result);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load user detail.",
      );
    } finally {
      setLoading(false);
    }
  }, [route.params.userId]);

  useEffect(() => {
    load();
  }, [load]);

  const canChangeRoles = useCallback(() => {
    if (!user) return false;
    return user.role === "ADMIN" || user.role === "ARCHITECT";
  }, [user]);

  const handleRoleChangePress = useCallback(() => {
    if (!canChangeRoles()) return;
    navigation.navigate("AdminRoleChange", { userId: route.params.userId });
  }, [navigation, route.params.userId, canChangeRoles]);

  const handleRestrictionPress = useCallback(() => {
    navigation.navigate("Restrictions", { userId: route.params.userId });
  }, [navigation, route.params.userId]);

  const handleRefresh = useCallback(async () => {
    await load();
    if (user && (user.role === "ADMIN" || user.role === "ARCHITECT")) {
      void refreshUser();
    }
  }, [load, user, refreshUser]);

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator />
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorText}>{error}</Text>
      </View>
    );
  }

  if (!detail) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorText}>User not found.</Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Account</Text>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>ID</Text>
          <Text style={styles.fieldValue}>{detail.id}</Text>
        </View>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>Email</Text>
          <Text style={styles.fieldValue}>{detail.email}</Text>
        </View>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>Role</Text>
          <Text style={[styles.fieldValue, styles.roleValue]}>
            {detail.role}
          </Text>
        </View>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>Status</Text>
          <Text
            style={[styles.fieldValue, { color: statusColor(detail.status) }]}
          >
            {detail.status}
          </Text>
        </View>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>Active</Text>
          <Text style={styles.fieldValue}>
            {detail.isActive ? "Yes" : "No"}
          </Text>
        </View>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>Banned</Text>
          <Text style={styles.fieldValue}>
            {detail.isBanned ? "Yes" : "No"}
          </Text>
        </View>
        {detail.bannedReason && (
          <View style={styles.fieldRow}>
            <Text style={styles.fieldLabel}>Ban reason</Text>
            <Text style={styles.fieldValue}>{detail.bannedReason}</Text>
          </View>
        )}
        {detail.suspendedUntil && (
          <View style={styles.fieldRow}>
            <Text style={styles.fieldLabel}>Suspended until</Text>
            <Text style={styles.fieldValue}>{detail.suspendedUntil}</Text>
          </View>
        )}
        {detail.restrictedUntil && (
          <View style={styles.fieldRow}>
            <Text style={styles.fieldLabel}>Restricted until</Text>
            <Text style={styles.fieldValue}>{detail.restrictedUntil}</Text>
          </View>
        )}
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>18+</Text>
          <Text style={styles.fieldValue}>
            {detail.is18Plus ? "Yes" : "No"}
          </Text>
        </View>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>Created</Text>
          <Text style={styles.fieldValue}>{detail.createdAt}</Text>
        </View>
      </View>

      {detail.profile && (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Profile</Text>
          <View style={styles.fieldRow}>
            <Text style={styles.fieldLabel}>Username</Text>
            <Text style={styles.fieldValue}>{detail.profile.username}</Text>
          </View>
          {detail.profile.displayName && (
            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>Display name</Text>
              <Text style={styles.fieldValue}>
                {detail.profile.displayName}
              </Text>
            </View>
          )}
          {detail.profile.bio && (
            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>Bio</Text>
              <Text style={styles.fieldValue}>{detail.profile.bio}</Text>
            </View>
          )}
          <View style={styles.fieldRow}>
            <Text style={styles.fieldLabel}>Membership</Text>
            <Text style={styles.fieldValue}>{detail.profile.membership}</Text>
          </View>
          {detail.profile.membershipExpiresAt && (
            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>Membership expires</Text>
              <Text style={styles.fieldValue}>
                {detail.profile.membershipExpiresAt}
              </Text>
            </View>
          )}
          {detail.profile.interests && detail.profile.interests.length > 0 && (
            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>Interests</Text>
              <Text style={styles.fieldValue}>
                {detail.profile.interests.join(", ")}
              </Text>
            </View>
          )}
          <View style={styles.fieldRow}>
            <Text style={styles.fieldLabel}>Location public</Text>
            <Text style={styles.fieldValue}>
              {detail.profile.isLocationPublic ? "Yes" : "No"}
            </Text>
          </View>
          <View style={styles.fieldRow}>
            <Text style={styles.fieldLabel}>Gender public</Text>
            <Text style={styles.fieldValue}>
              {detail.profile.isGenderPublic ? "Yes" : "No"}
            </Text>
          </View>
          <View style={styles.fieldRow}>
            <Text style={styles.fieldLabel}>Email public</Text>
            <Text style={styles.fieldValue}>
              {detail.profile.isEmailPublic ? "Yes" : "No"}
            </Text>
          </View>
        </View>
      )}

      {detail.memberships && detail.memberships.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Community Memberships</Text>
          {detail.memberships.map((m) => (
            <View key={m.communityId} style={styles.membershipRow}>
              <View style={styles.membershipInfo}>
                <Text style={styles.membershipName}>{m.communityName}</Text>
                <Text style={styles.membershipHandle}>
                  @{m.communityHandle}
                </Text>
              </View>
              <View style={styles.membershipRole}>
                <Text style={styles.membershipRoleText}>{m.role}</Text>
              </View>
              {m.mutedUntil && (
                <Text style={styles.membershipMuted}>
                  Muted until {m.mutedUntil}
                </Text>
              )}
            </View>
          ))}
        </View>
      )}

      {detail.restrictions && detail.restrictions.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>IP / Device Restrictions</Text>
          {detail.restrictions.map((r) => (
            <View key={r.id} style={styles.restrictionRow}>
              <View style={styles.restrictionInfo}>
                <Text style={styles.restrictionReason}>{r.reason}</Text>
                <Text style={styles.restrictionMeta}>
                  {r.ipAddress ? ` IP: ${r.ipAddress}` : ""}
                  {r.deviceId ? ` Device: ${r.deviceId}` : ""}
                </Text>
              </View>
              <Text
                style={[
                  styles.restrictionStatus,
                  { color: r.isActive ? "#B3261E" : "#2E7D32" },
                ]}
              >
                {r.isActive ? "Active" : "Revoked"}
              </Text>
            </View>
          ))}
        </View>
      )}

      {canChangeRoles() && (
        <TouchableOpacity
          style={styles.roleChangeButton}
          onPress={handleRoleChangePress}
        >
          <Text style={styles.roleChangeButtonText}>Change Role</Text>
        </TouchableOpacity>
      )}

      {detail.restrictions && detail.restrictions.length > 0 && (
        <TouchableOpacity
          style={styles.secondaryButton}
          onPress={handleRestrictionPress}
        >
          <Text style={styles.secondaryButtonText}>Manage Restrictions</Text>
        </TouchableOpacity>
      )}

      <TouchableOpacity style={styles.secondaryButton} onPress={handleRefresh}>
        <Text style={styles.secondaryButtonText}>Refresh</Text>
      </TouchableOpacity>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

function statusColor(status: string): string {
  switch (status) {
    case "ACTIVE":
      return "#2E7D32";
    case "BANNED":
      return "#B3261E";
    case "SUSPENDED":
      return "#F57C00";
    case "RESTRICTED":
      return "#1565C0";
    case "INACTIVE":
      return "#757575";
    default:
      return "#666666";
  }
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  container: {
    padding: 16,
    paddingBottom: 24,
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#111111",
    marginBottom: 12,
  },
  fieldRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#F0F0F0",
  },
  fieldLabel: {
    fontSize: 14,
    color: "#666666",
    flex: 1,
  },
  fieldValue: {
    fontSize: 14,
    color: "#111111",
    fontWeight: "600",
  },
  roleValue: {
    textTransform: "uppercase",
  },
  membershipRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F0F0F0",
  },
  membershipInfo: {
    flex: 2,
  },
  membershipName: {
    fontSize: 15,
    fontWeight: "600",
    color: "#111111",
  },
  membershipHandle: {
    fontSize: 13,
    color: "#666666",
  },
  membershipRole: {
    flex: 1,
    alignItems: "flex-end",
  },
  membershipRoleText: {
    fontSize: 13,
    color: "#007AFF",
    fontWeight: "600",
  },
  membershipMuted: {
    fontSize: 12,
    color: "#B3261E",
    fontWeight: "600",
  },
  restrictionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F0F0F0",
  },
  restrictionInfo: {
    flex: 2,
  },
  restrictionReason: {
    fontSize: 14,
    fontWeight: "600",
    color: "#111111",
  },
  restrictionMeta: {
    fontSize: 12,
    color: "#666666",
    marginTop: 4,
  },
  restrictionStatus: {
    fontSize: 13,
    fontWeight: "600",
  },
  roleChangeButton: {
    backgroundColor: "#007AFF",
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: "center",
    marginBottom: 12,
    width: "100%",
  },
  roleChangeButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "600",
  },
  secondaryButton: {
    borderWidth: 1,
    borderColor: "#007AFF",
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: "center",
    marginBottom: 12,
    width: "100%",
  },
  secondaryButtonText: {
    color: "#007AFF",
    fontSize: 16,
    fontWeight: "600",
  },
  errorBox: {
    backgroundColor: "#FDECEC",
    borderRadius: 8,
    padding: 12,
    marginTop: 16,
  },
  errorText: {
    color: "#B3261E",
    fontSize: 14,
    textAlign: "center",
  },
});
