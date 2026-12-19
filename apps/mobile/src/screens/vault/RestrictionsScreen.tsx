import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import {
  api,
  type CreateRestrictionPayload,
  type RevokeRestrictionPayload,
  type VaultRestriction,
} from "../../services/api";
import { useAuth } from "../../store/AuthContext";

export default function RestrictionsScreen() {
  const { user } = useAuth();
  const [targetType, setTargetType] = useState<"user" | "ip" | "device">(
    "user",
  );
  const [targetValue, setTargetValue] = useState("");
  const [reason, setReason] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [items, setItems] = useState<VaultRestriction[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [initialLoaded, setInitialLoaded] = useState(false);

  const isArchitect = user?.role === "ARCHITECT";

  const fetchRestrictions = useCallback(
    async (append: boolean, cursor?: string) => {
      if (!isArchitect) return;
      setError(null);
      if (!append) setLoading(true);
      try {
        const result = await api.listVaultRestrictions({
          userId: targetType === "user" ? targetValue || undefined : undefined,
          ipAddress: targetType === "ip" ? targetValue || undefined : undefined,
          deviceId:
            targetType === "device" ? targetValue || undefined : undefined,
          cursor,
          limit: 20,
        });
        setItems((prev) =>
          append ? [...prev, ...result.items] : result.items,
        );
        setNextCursor(result.nextCursor);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load restrictions.",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
        setInitialLoaded(true);
      }
    },
    [targetType, targetValue, isArchitect],
  );

  useEffect(() => {
    fetchRestrictions(false);
  }, [fetchRestrictions]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    fetchRestrictions(false);
  }, [fetchRestrictions]);

  const handleLoadMore = useCallback(() => {
    if (loading || !nextCursor) return;
    fetchRestrictions(true, nextCursor);
  }, [loading, nextCursor, fetchRestrictions]);

  const handleCreate = useCallback(async () => {
    if (!reason.trim()) {
      setError("A reason is required.");
      return;
    }
    const payload: CreateRestrictionPayload = { reason: reason.trim() };
    if (targetType === "user") payload.userId = targetValue.trim() || undefined;
    if (targetType === "ip")
      payload.ipAddress = targetValue.trim() || undefined;
    if (targetType === "device")
      payload.deviceId = targetValue.trim() || undefined;
    if (expiresAt) payload.expiresAt = expiresAt;

    setCreating(true);
    setError(null);
    try {
      await api.createVaultRestriction(payload);
      setReason("");
      setExpiresAt("");
      setTargetValue("");
      await fetchRestrictions(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create restriction.",
      );
    } finally {
      setCreating(false);
    }
  }, [targetType, targetValue, reason, expiresAt, fetchRestrictions]);

  const handleRevoke = useCallback(
    async (id: string) => {
      Alert.alert(
        "Revoke restriction?",
        "Are you sure you want to revoke this restriction?",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Revoke",
            style: "destructive",
            onPress: async () => {
              setError(null);
              try {
                const payload: RevokeRestrictionPayload = {
                  reason: "Revoked via mobile app",
                };
                await api.revokeVaultRestriction(id, payload);
                await fetchRestrictions(false);
              } catch (err) {
                setError(
                  err instanceof Error
                    ? err.message
                    : "Failed to revoke restriction.",
                );
              }
            },
          },
        ],
      );
    },
    [fetchRestrictions],
  );

  if (!initialLoaded) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
        }
      >
        <View style={styles.createCard}>
          <Text style={styles.sectionTitle}>Create Restriction</Text>
          <View style={styles.targetSelector}>
            {(["user", "ip", "device"] as const).map((t) => (
              <TouchableOpacity
                key={t}
                style={[
                  styles.targetChip,
                  targetType === t && styles.targetChipActive,
                ]}
                onPress={() => setTargetType(t)}
              >
                <Text
                  style={[
                    styles.targetChipText,
                    targetType === t && styles.targetChipTextActive,
                  ]}
                >
                  {t === "user" ? "User" : t === "ip" ? "IP" : "Device"}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <TextInput
            style={styles.targetInput}
            placeholder={`Enter ${targetType === "user" ? "user ID" : targetType === "ip" ? "IP address" : "device ID"}...`}
            value={targetValue}
            onChangeText={setTargetValue}
          />
          <TextInput
            style={styles.reasonInput}
            placeholder="Reason (required)"
            value={reason}
            onChangeText={setReason}
            maxLength={500}
            multiline
            numberOfLines={3}
          />
          <TextInput
            style={styles.expiresInput}
            placeholder="Expiry (ISO 8601, optional)"
            value={expiresAt}
            onChangeText={setExpiresAt}
          />
          <TouchableOpacity
            style={[styles.createButton, creating && styles.buttonDisabled]}
            onPress={handleCreate}
            disabled={creating || !reason.trim()}
          >
            {creating ? (
              <ActivityIndicator color="#FFFFFF" style={{ marginRight: 8 }} />
            ) : null}
            <Text style={styles.createButtonText}>Create Restriction</Text>
          </TouchableOpacity>
        </View>

        {error && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        <Text style={styles.sectionTitle}>Active Restrictions</Text>
        <FlatList
          data={items}
          renderItem={({ item }) => (
            <View style={styles.restrictionRow}>
              <View style={styles.restrictionInfo}>
                <Text style={styles.restrictionReason}>{item.reason}</Text>
                <Text style={styles.restrictionMeta}>
                  {item.userId ? `User: ${item.userId}` : ""}
                  {item.ipAddress ? ` IP: ${item.ipAddress}` : ""}
                  {item.deviceId ? ` Device: ${item.deviceId}` : ""}
                </Text>
                <Text style={styles.restrictionMeta}>
                  Created by {item.createdBy} &bull;{" "}
                  {new Date(item.createdAt).toLocaleString()}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.revokeButton}
                onPress={() => handleRevoke(item.id)}
              >
                <Text style={styles.revokeButtonText}>Revoke</Text>
              </TouchableOpacity>
            </View>
          )}
          keyExtractor={(item) => item.id}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>No restrictions found.</Text>
            </View>
          }
          ListFooterComponent={
            <View style={styles.footerContainer}>
              {loading ? <ActivityIndicator /> : null}
            </View>
          }
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.5}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  container: {
    flex: 1,
    padding: 16,
  },
  scrollContent: {
    paddingBottom: 24,
  },
  createCard: {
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
  targetSelector: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 12,
  },
  targetChip: {
    borderWidth: 1,
    borderColor: "#CCCCCC",
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  targetChipActive: {
    backgroundColor: "#007AFF",
    borderColor: "#007AFF",
  },
  targetChipText: {
    fontSize: 12,
    color: "#666666",
  },
  targetChipTextActive: {
    color: "#FFFFFF",
    fontWeight: "600",
  },
  targetInput: {
    height: 40,
    borderWidth: 1,
    borderColor: "#CCCCCC",
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 14,
    marginBottom: 12,
  },
  reasonInput: {
    height: 80,
    borderWidth: 1,
    borderColor: "#CCCCCC",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 14,
    textAlignVertical: "top",
    marginBottom: 12,
  },
  expiresInput: {
    height: 40,
    borderWidth: 1,
    borderColor: "#CCCCCC",
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 14,
    marginBottom: 12,
  },
  createButton: {
    backgroundColor: "#007AFF",
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: "center",
    width: "100%",
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  createButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "600",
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
  restrictionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    paddingRight: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E5E5",
  },
  restrictionInfo: {
    flex: 1,
  },
  restrictionReason: {
    fontSize: 14,
    fontWeight: "600",
    color: "#111111",
  },
  restrictionMeta: {
    fontSize: 12,
    color: "#666666",
    marginTop: 2,
  },
  revokeButton: {
    borderWidth: 1,
    borderColor: "#B3261E",
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  revokeButtonText: {
    color: "#B3261E",
    fontSize: 12,
    fontWeight: "600",
  },
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 40,
  },
  emptyText: {
    fontSize: 16,
    color: "#666666",
  },
  footerContainer: {
    paddingVertical: 16,
    alignItems: "center",
  },
});
