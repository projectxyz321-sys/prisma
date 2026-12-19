import React, { useCallback, useEffect, useState } from "react";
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
import { api, type VaultSecurityEvent } from "../../services/api";
import { useAuth } from "../../store/AuthContext";

export default function SecurityEventsScreen() {
  const { user } = useAuth();
  const [eventType, setEventType] = useState("");
  const [actorId, setActorId] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [items, setItems] = useState<VaultSecurityEvent[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [initialLoaded, setInitialLoaded] = useState(false);

  const isArchitect = user?.role === "ARCHITECT";

  const fetchEvents = useCallback(
    async (append: boolean, cursor?: string) => {
      if (!isArchitect) return;
      setError(null);
      if (!append) setLoading(true);
      try {
        const result = await api.listVaultSecurityEvents({
          eventType: eventType || undefined,
          actorId: actorId || undefined,
          deviceId: deviceId || undefined,
          cursor,
          limit: 20,
        });
        setItems((prev) =>
          append ? [...prev, ...result.items] : result.items,
        );
        setNextCursor(result.nextCursor);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load security events.",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
        setInitialLoaded(true);
      }
    },
    [eventType, actorId, deviceId, isArchitect],
  );

  useEffect(() => {
    fetchEvents(false);
  }, [fetchEvents]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    fetchEvents(false);
  }, [fetchEvents]);

  const handleLoadMore = useCallback(() => {
    if (loading || !nextCursor) return;
    fetchEvents(true, nextCursor);
  }, [loading, nextCursor, fetchEvents]);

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
            placeholder="Event Type"
            value={eventType}
            onChangeText={setEventType}
          />
          <TextInput
            style={styles.filterInput}
            placeholder="Actor ID"
            value={actorId}
            onChangeText={setActorId}
          />
          <TextInput
            style={styles.filterInput}
            placeholder="Device ID"
            value={deviceId}
            onChangeText={setDeviceId}
          />
          <TouchableOpacity
            style={styles.filterButton}
            onPress={() => {
              fetchEvents(false);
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
                <Text style={styles.rowAction}>{item.eventType}</Text>
                <Text style={styles.rowMeta}>
                  Actor: {item.actorId || "system"}
                </Text>
                {item.deviceId && (
                  <Text style={styles.rowMeta}>Device: {item.deviceId}</Text>
                )}
              </View>
              <Text style={styles.rowTime}>
                {new Date(item.createdAt).toLocaleString()}
              </Text>
            </View>
          )}
          keyExtractor={(item) => item.id}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>No security events found.</Text>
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
