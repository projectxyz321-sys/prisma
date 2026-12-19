import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useNavigation, useRoute } from "@react-navigation/native";
import { api, type AdminUserRole } from "../../services/api";
import { useAuth } from "../../store/AuthContext";

const ROLES: AdminUserRole[] = [
  "USER",
  "ELITE",
  "ELITE_PRO",
  "GUARDIAN",
  "ADMIN",
  "ARCHITECT",
];

const SENSITIVE_ROLES: AdminUserRole[] = ["ADMIN", "ARCHITECT"];

export default function RoleChangeScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { user, refreshUser } = useAuth();
  const [targetRole, setTargetRole] = useState<AdminUserRole>("USER");
  const [reason, setReason] = useState("");
  const [expiresAt, setExpiresAt] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const isAdminOrArchitect = useCallback(() => {
    if (!user) return false;
    return user.role === "ADMIN" || user.role === "ARCHITECT";
  }, [user]);

  const isSensitiveRole = useCallback((role: AdminUserRole) => {
    return SENSITIVE_ROLES.includes(role);
  }, []);

  const canAssign = useCallback(
    (role: AdminUserRole) => {
      if (!user || !isAdminOrArchitect()) return false;
      if (user.role === "ADMIN" && SENSITIVE_ROLES.includes(role)) return false;
      return true;
    },
    [user, isAdminOrArchitect],
  );

  const handleConfirm = useCallback(async () => {
    if (!reason.trim()) {
      setError("A reason is required before changing roles.");
      return;
    }
    if (targetRole === "ARCHITECT") {
      Alert.alert(
        "Assign ARCHITECT role?",
        "Assigning ARCHITECT is a sensitive operation. All changes are audited.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Confirm",
            style: "destructive",
            onPress: () => submitRoleChange(),
          },
        ],
      );
      return;
    }
    submitRoleChange();
  }, [reason, targetRole]);

  const submitRoleChange = useCallback(async () => {
    setSubmitting(true);
    setError(null);
    try {
      const payload: {
        role: AdminUserRole;
        reason: string;
        expiresAt?: string;
      } = {
        role: targetRole,
        reason: reason.trim(),
      };
      if (expiresAt && (targetRole === "ELITE" || targetRole === "ELITE_PRO")) {
        payload.expiresAt = expiresAt;
      }
      await api.changeAdminUserRole(route.params.userId, payload);
      setSuccess(true);
      setSubmitting(false);
      if (user && (user.role === "ADMIN" || user.role === "ARCHITECT")) {
        void refreshUser();
      }
      setTimeout(() => {
        navigation.goBack();
      }, 1500);
    } catch (err) {
      setSubmitting(false);
      setError(err instanceof Error ? err.message : "Failed to change role.");
    }
  }, [
    targetRole,
    reason,
    expiresAt,
    route.params.userId,
    user,
    refreshUser,
    navigation,
  ]);

  const sensitiveWarning = useCallback(() => {
    if (!isSensitiveRole(targetRole)) return null;
    if (user?.role === "ADMIN") {
      return "ADMIN cannot assign or modify ADMIN/ARCHITECT roles.";
    }
    return `Assigning ${targetRole} is a sensitive operation. All changes are audited.`;
  }, [targetRole, user, isSensitiveRole]);

  if (success) {
    return (
      <View style={styles.centered}>
        <Text style={styles.successText}>Role changed successfully.</Text>
      </View>
    );
  }

  if (!isAdminOrArchitect()) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorText}>Not authorized to change roles.</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Change User Role</Text>
      <Text style={styles.subtitle}>Target user: {route.params.userId}</Text>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>New Role</Text>
        {ROLES.map((role) => (
          <TouchableOpacity
            key={role}
            style={[
              styles.roleChip,
              targetRole === role && styles.roleChipActive,
              !canAssign(role) && styles.roleChipDisabled,
            ]}
            onPress={() => {
              if (canAssign(role)) setTargetRole(role);
            }}
            disabled={!canAssign(role)}
          >
            <Text
              style={[
                styles.roleChipText,
                targetRole === role && styles.roleChipTextActive,
              ]}
            >
              {role}
              {!canAssign(role) ? " (locked)" : ""}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {sensitiveWarning() && (
        <View style={styles.warningBox}>
          <Text style={styles.warningText}>{sensitiveWarning()}</Text>
        </View>
      )}

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Reason (required)</Text>
        <TextInput
          style={styles.reasonInput}
          value={reason}
          onChangeText={setReason}
          placeholder="Enter a reason for this role change..."
          maxLength={500}
          multiline
          numberOfLines={4}
        />
        {!reason.trim() && (
          <Text style={styles.errorText}>A reason is required.</Text>
        )}
      </View>

      {(targetRole === "ELITE" || targetRole === "ELITE_PRO") && (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Membership Expiry (optional)</Text>
          <Text style={styles.hintText}>
            Set an ISO 8601 expiry date (e.g. 2027-01-01T00:00:00Z).
          </Text>
          <TextInput
            style={styles.expiresInput}
            value={expiresAt}
            onChangeText={setExpiresAt}
            placeholder="2027-01-01T00:00:00Z"
          />
        </View>
      )}

      {error && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      <TouchableOpacity
        style={[styles.confirmButton, submitting && styles.buttonDisabled]}
        onPress={handleConfirm}
        disabled={submitting || !reason.trim()}
      >
        {submitting ? (
          <ActivityIndicator color="#FFFFFF" style={{ marginRight: 8 }} />
        ) : null}
        <Text style={styles.confirmButtonText}>Confirm Role Change</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.cancelButton}
        onPress={() => navigation.goBack()}
      >
        <Text style={styles.cancelButtonText}>Cancel</Text>
      </TouchableOpacity>
    </View>
  );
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
  },
  title: {
    fontSize: 24,
    fontWeight: "bold",
    color: "#111111",
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    color: "#666666",
    marginBottom: 20,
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
    fontSize: 16,
    fontWeight: "bold",
    color: "#111111",
    marginBottom: 12,
  },
  roleChip: {
    borderWidth: 1,
    borderColor: "#CCCCCC",
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: "center",
    marginBottom: 8,
  },
  roleChipActive: {
    backgroundColor: "#007AFF",
    borderColor: "#007AFF",
  },
  roleChipDisabled: {
    opacity: 0.5,
    borderColor: "#E5E5E5",
  },
  roleChipText: {
    fontSize: 14,
    color: "#666666",
  },
  roleChipTextActive: {
    color: "#FFFFFF",
    fontWeight: "600",
  },
  warningBox: {
    backgroundColor: "#FFF3E0",
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: "#F57C00",
  },
  warningText: {
    fontSize: 13,
    color: "#E65100",
  },
  reasonInput: {
    height: 120,
    borderWidth: 1,
    borderColor: "#CCCCCC",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 14,
    textAlignVertical: "top",
  },
  expiresInput: {
    height: 40,
    borderWidth: 1,
    borderColor: "#CCCCCC",
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  hintText: {
    fontSize: 12,
    color: "#666666",
    marginBottom: 8,
  },
  errorBox: {
    backgroundColor: "#FDECEC",
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  errorText: {
    color: "#B3261E",
    fontSize: 14,
  },
  confirmButton: {
    backgroundColor: "#007AFF",
    borderRadius: 8,
    paddingVertical: 16,
    alignItems: "center",
    marginBottom: 12,
    width: "100%",
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  confirmButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "600",
  },
  cancelButton: {
    alignItems: "center",
    marginBottom: 24,
  },
  cancelButtonText: {
    color: "#666666",
    fontSize: 16,
  },
  successText: {
    fontSize: 18,
    color: "#2E7D32",
    fontWeight: "600",
  },
});
