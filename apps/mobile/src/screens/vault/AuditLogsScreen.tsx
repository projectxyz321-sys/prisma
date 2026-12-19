import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { api, type VaultAuditLogEntry } from "../../services/api";
import { useAuth } from "../../store/AuthContext";

export default function AuditLogsScreen() {
  const { user } = useAuth();
  const [actorId, setActorId] = useState("");
  const [action, setAction] = useState("");
  const [targetId, setTargetId] = useState("");
  const [items, setItems] = useState<VaultAuditLogEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const firstRenderRef = useRef(true);

  const isArchitect = user?.role === "ARCHITECT";

  const fetchLogs = useCallback(
    async (append: boolean, cursor?: string) => {
      if (!isArchitect) return;
      setError(null);
      if (!append) setLoading(true);
      try {
        const result = await api.listVaultAuditLogs({
          actorId: actorId || undefined,
          action: action || undefined,
          targetType: undefined,
          targetId: targetId || undefined,
          cursor,
          limit: 20,
        });
        setItems((prev) =>
          append ? [...prev, ...result.items] : result.items,
        );
        setNextCursor(result.nextCursor);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load audit logs.",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
        setInitialLoaded(true);
      }
    },
    [actorId, action, targetId, isArchitect],
  );

  useEffect(() => {
    firstRenderRef.current = false;
    fetchLogs(false);
  }, [fetchLogs]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    fetchLogs(false);
  }, [fetchLogs]);

  const handleLoadMore = useCallback(() => {
    if (loading || !nextCursor) return;
    fetchLogs(true, nextCursor);
  }, [loading, nextCursor, fetchLogs]);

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
        <View style={styles.filterBar}>
          <TextInput
            style={styles.filterInput}
            placeholder="Actor ID"
            value={actorId}
            onChangeText={setActorId}
          />
          <TextInput
            style={styles.filterInput}
            placeholder="Action (e.g. ROLE_CHANGED)"
            value={action}
            onChangeText={setAction}
          />
          <TextInput
            style={styles.filterInput}
            placeholder="Target ID"
            value={targetId}
            onChangeText={setTargetId}
          />
          <TouchableOpacity
            style={styles.filterButton}
            onPress={() => {
              fetchLogs(false);
            }}
          >
            <Text style={styles.filterButtonText}>Filter</Text>
          </TouchableOpacity>
        </View>

        {error && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        <FlatList
          data={items}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <View style={styles.rowInfo}>
                <Text style={styles.rowAction}>{item.action}</Text>
                <Text style={styles.rowMeta}>{item.actorId}</Text>
                <Text style={styles.rowMeta}>
                  {item.targetType} / {item.targetId}
                </Text>
              </View>
              <Text style={styles.rowTime}>
                {new Date(item.createdAt).toLocaleString()}
              </Text>
            </View>
          )}
          keyExtractor={(item) => item.id}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>No audit logs found.</Text>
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
  filterBar: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 16,
  },
  filterInput: {
    flex: 1,
    minWidth: 100,
    height: 36,
    borderWidth: 1,
    borderColor: "#CCCCCC",
    borderRadius: 6,
    paddingHorizontal: 8,
    fontSize: 12,
  },
  filterButton: {
    backgroundColor: "#007AFF",
    borderRadius: 6,
    paddingHorizontal: 12,
    justifyContent: "center",
    minWidth: 70,
  },
  filterButtonText: {
    color: "#FFFFFF",
    fontSize: 12,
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
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    paddingRight: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E5E5",
  },
  rowInfo: {
    flex: 1,
  },
  rowAction: {
    fontSize: 14,
    fontWeight: "600",
    color: "#111111",
  },
  rowMeta: {
    fontSize: 12,
    color: "#666666",
    marginTop: 2,
  },
  rowTime: {
    fontSize: 12,
    color: "#999999",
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
