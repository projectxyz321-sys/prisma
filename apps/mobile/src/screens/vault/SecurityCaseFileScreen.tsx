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
import { api, type VaultSecurityCaseFile } from "../../services/api";
import { useAuth } from "../../store/AuthContext";

export default function SecurityCaseFileScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { user } = useAuth();
  const [caseFile, setCaseFile] = useState<VaultSecurityCaseFile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const isArchitect = user?.role === "ARCHITECT";

  const load = useCallback(async () => {
    if (!isArchitect) {
      setLoading(false);
      setError("Architect Vault is restricted to ARCHITECT role.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await api.getVaultSecurityFile(route.params.userId);
      setCaseFile(result);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load security case file.",
      );
    } finally {
      setLoading(false);
    }
  }, [route.params.userId, isArchitect]);

  useEffect(() => {
    load();
  }, [load]);

  const handleOpenUserDetail = useCallback(() => {
    navigation.navigate("UserDetail", { userId: route.params.userId });
  }, [navigation, route.params.userId]);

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

  if (!caseFile) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorText}>Case file not found.</Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Case File</Text>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>User ID</Text>
          <Text style={styles.fieldValue}>{caseFile.user.id}</Text>
        </View>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>Role</Text>
          <Text style={[styles.fieldValue, styles.roleValue]}>
            {caseFile.user.role}
          </Text>
        </View>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>Status</Text>
          <Text
            style={[
              styles.fieldValue,
              { color: statusColor(caseFile.user.status) },
            ]}
          >
            {caseFile.user.status}
          </Text>
        </View>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>Active</Text>
          <Text style={styles.fieldValue}>
            {caseFile.user.isActive ? "Yes" : "No"}
          </Text>
        </View>
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>Banned</Text>
          <Text style={styles.fieldValue}>
            {caseFile.user.isBanned ? "Yes" : "No"}
          </Text>
        </View>
        {caseFile.user.bannedReason && (
          <View style={styles.fieldRow}>
            <Text style={styles.fieldLabel}>Ban reason</Text>
            <Text style={styles.fieldValue}>{caseFile.user.bannedReason}</Text>
          </View>
        )}
      </View>

      {caseFile.profile && (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Profile</Text>
          <View style={styles.fieldRow}>
            <Text style={styles.fieldLabel}>Username</Text>
            <Text style={styles.fieldValue}>{caseFile.profile.username}</Text>
          </View>
          {caseFile.profile.displayName && (
            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>Display name</Text>
              <Text style={styles.fieldValue}>
                {caseFile.profile.displayName}
              </Text>
            </View>
          )}
          <View style={styles.fieldRow}>
            <Text style={styles.fieldLabel}>Membership</Text>
            <Text style={styles.fieldValue}>{caseFile.profile.membership}</Text>
          </View>
          {caseFile.profile.membershipExpiresAt && (
            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>Membership expires</Text>
              <Text style={styles.fieldValue}>
                {caseFile.profile.membershipExpiresAt}
              </Text>
            </View>
          )}
        </View>
      )}

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Summary</Text>
        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>Audit Logs</Text>
          <Text style={styles.summaryValue}>{caseFile.summary.auditLogs}</Text>
        </View>
        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>Security Events</Text>
          <Text style={styles.summaryValue}>
            {caseFile.summary.securityEvents}
          </Text>
        </View>
        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>Role Changes</Text>
          <Text style={styles.summaryValue}>
            {caseFile.summary.roleChanges}
          </Text>
        </View>
        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>Restrictions</Text>
          <Text style={styles.summaryValue}>
            {caseFile.summary.restrictions}
          </Text>
        </View>
        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>Active Restrictions</Text>
          <Text style={styles.summaryValue}>
            {caseFile.summary.activeRestrictions}
          </Text>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Recent Audit Logs</Text>
        {caseFile.auditLogs.items.length === 0 ? (
          <Text style={styles.emptyText}>No audit logs.</Text>
        ) : (
          caseFile.auditLogs.items.map((log) => (
            <View key={log.id} style={styles.listItem}>
              <Text style={styles.listItemAction}>{log.action}</Text>
              <Text style={styles.listItemMeta}>{log.actorId}</Text>
              <Text style={styles.listItemTime}>
                {new Date(log.createdAt).toLocaleString()}
              </Text>
            </View>
          ))
        )}
        {caseFile.auditLogs.truncated && (
          <Text style={styles.truncatedText}>Results truncated.</Text>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Recent Security Events</Text>
        {caseFile.securityEvents.items.length === 0 ? (
          <Text style={styles.emptyText}>No security events.</Text>
        ) : (
          caseFile.securityEvents.items.map((evt) => (
            <View key={evt.id} style={styles.listItem}>
              <Text style={styles.listItemAction}>{evt.eventType}</Text>
              <Text style={styles.listItemMeta}>{evt.actorId || "system"}</Text>
              <Text style={styles.listItemTime}>
                {new Date(evt.createdAt).toLocaleString()}
              </Text>
            </View>
          ))
        )}
        {caseFile.securityEvents.truncated && (
          <Text style={styles.truncatedText}>Results truncated.</Text>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Recent Role Changes</Text>
        {caseFile.roleChanges.items.length === 0 ? (
          <Text style={styles.emptyText}>No role changes.</Text>
        ) : (
          caseFile.roleChanges.items.map((rc) => (
            <View key={rc.id} style={styles.listItem}>
              <Text style={styles.listItemAction}>
                {rc.fromRole} &rarr; {rc.toRole}
              </Text>
              <Text style={styles.listItemMeta}>Actor: {rc.actorId}</Text>
              <Text style={styles.listItemMeta}>Reason: {rc.reason}</Text>
              <Text style={styles.listItemTime}>
                {new Date(rc.createdAt).toLocaleString()}
              </Text>
            </View>
          ))
        )}
        {caseFile.roleChanges.truncated && (
          <Text style={styles.truncatedText}>Results truncated.</Text>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Recent Restrictions</Text>
        {caseFile.restrictions.items.length === 0 ? (
          <Text style={styles.emptyText}>No restrictions.</Text>
        ) : (
          caseFile.restrictions.items.map((r) => (
            <View key={r.id} style={styles.listItem}>
              <Text style={styles.listItemAction}>{r.reason}</Text>
              <Text style={styles.listItemMeta}>
                {r.userId ? `User: ${r.userId}` : ""}
                {r.ipAddress ? ` IP: ${r.ipAddress}` : ""}
                {r.deviceId ? ` Device: ${r.deviceId}` : ""}
              </Text>
              <Text
                style={[
                  styles.listItemMeta,
                  { color: r.isActive ? "#B3261E" : "#2E7D32" },
                ]}
              >
                {r.isActive ? "Active" : "Revoked"}
              </Text>
            </View>
          ))
        )}
        {caseFile.restrictions.truncated && (
          <Text style={styles.truncatedText}>Results truncated.</Text>
        )}
      </View>

      <TouchableOpacity style={styles.button} onPress={handleOpenUserDetail}>
        <Text style={styles.buttonText}>Open in Admin Panel</Text>
      </TouchableOpacity>

      {error && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}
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
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#F0F0F0",
  },
  summaryLabel: {
    fontSize: 14,
    color: "#666666",
  },
  summaryValue: {
    fontSize: 14,
    color: "#111111",
    fontWeight: "600",
  },
  listItem: {
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#F0F0F0",
  },
  listItemAction: {
    fontSize: 14,
    fontWeight: "600",
    color: "#111111",
  },
  listItemMeta: {
    fontSize: 12,
    color: "#666666",
    marginTop: 2,
  },
  listItemTime: {
    fontSize: 12,
    color: "#999999",
    marginTop: 2,
  },
  emptyText: {
    fontSize: 14,
    color: "#999999",
    fontStyle: "italic",
  },
  truncatedText: {
    fontSize: 12,
    color: "#999999",
    fontStyle: "italic",
    marginTop: 8,
  },
  button: {
    backgroundColor: "#007AFF",
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: "center",
    marginBottom: 24,
    width: "100%",
  },
  buttonText: {
    color: "#FFFFFF",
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
