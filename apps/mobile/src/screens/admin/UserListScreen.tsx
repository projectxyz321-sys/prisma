import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
import {
  api,
  type AdminListResult,
  type AdminUserSummary,
} from "../../services/api";
import { useAuth } from "../../store/AuthContext";

type RoleFilter =
  "ALL" | "USER" | "ELITE" | "ELITE_PRO" | "GUARDIAN" | "ADMIN" | "ARCHITECT";
type StatusFilter =
  "ALL" | "ACTIVE" | "BANNED" | "SUSPENDED" | "RESTRICTED" | "INACTIVE";

const ROLE_FILTERS: RoleFilter[] = [
  "ALL",
  "USER",
  "ELITE",
  "ELITE_PRO",
  "GUARDIAN",
  "ADMIN",
  "ARCHITECT",
];

const STATUS_FILTERS: StatusFilter[] = [
  "ALL",
  "ACTIVE",
  "BANNED",
  "SUSPENDED",
  "RESTRICTED",
  "INACTIVE",
];

export default function UserListScreen() {
  const { user, refreshUser } = useAuth();
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("ALL");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const firstRenderRef = useRef(true);

  const canManageRoles = useCallback(() => {
    if (!user) return false;
    return user.role === "ADMIN" || user.role === "ARCHITECT";
  }, [user]);

  const fetchUsers = useCallback(
    async (append: boolean, cursor?: string) => {
      if (!canManageRoles()) return;
      setError(null);
      if (!append) setLoading(true);
      try {
        const result: AdminListResult = await api.listAdminUsers({
          q: searchQuery || undefined,
          role: roleFilter === "ALL" ? undefined : roleFilter,
          status: statusFilter === "ALL" ? undefined : statusFilter,
          cursor,
          limit: 20,
        });
        setUsers((prev) =>
          append ? [...prev, ...result.users] : result.users,
        );
        setNextCursor(result.nextCursor);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load users.");
      } finally {
        setLoading(false);
        setRefreshing(false);
        setInitialLoaded(true);
      }
    },
    [searchQuery, roleFilter, statusFilter, canManageRoles],
  );

  useEffect(() => {
    firstRenderRef.current = false;
    fetchUsers(false);
  }, [fetchUsers]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    fetchUsers(false);
  }, [fetchUsers]);

  const handleLoadMore = useCallback(() => {
    if (loading || !nextCursor) return;
    fetchUsers(true, nextCursor);
  }, [loading, nextCursor, fetchUsers]);

  const handleSearch = useCallback(() => {
    setNextCursor(null);
    fetchUsers(false);
  }, [fetchUsers]);

  const handleFilterChange = useCallback(
    (key: "role" | "status", value: string) => {
      setNextCursor(null);
      if (key === "role") setRoleFilter(value as RoleFilter);
      else setStatusFilter(value as StatusFilter);
      fetchUsers(false);
    },
    [fetchUsers],
  );

  useEffect(() => {
    if (user && (user.role === "ADMIN" || user.role === "ARCHITECT")) {
      void refreshUser();
    }
  }, [user, refreshUser]);

  const statusColor = useMemo(() => {
    switch (statusFilter) {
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
  }, [statusFilter]);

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
        <View style={styles.searchBar}>
          <TextInput
            style={styles.searchInput}
            placeholder="Search users..."
            value={searchQuery}
            onChangeText={setSearchQuery}
            onSubmitEditing={handleSearch}
            autoCapitalize="none"
          />
          <TouchableOpacity
            style={styles.searchButton}
            onPress={handleSearch}
            disabled={loading}
          >
            <Text style={styles.searchButtonText}>Search</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.filterSection}>
          <Text style={styles.filterLabel}>Role:</Text>
          <View style={styles.filterChipRow}>
            {ROLE_FILTERS.map((role) => (
              <TouchableOpacity
                key={role}
                style={[
                  styles.filterChip,
                  roleFilter === role && styles.filterChipActive,
                ]}
                onPress={() => handleFilterChange("role", role)}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    roleFilter === role && styles.filterChipTextActive,
                  ]}
                >
                  {role}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.filterSection}>
          <Text style={styles.filterLabel}>Status:</Text>
          <View style={styles.filterChipRow}>
            {STATUS_FILTERS.map((status) => (
              <TouchableOpacity
                key={status}
                style={[
                  styles.filterChip,
                  statusFilter === status && styles.filterChipActive,
                ]}
                onPress={() => handleFilterChange("status", status)}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    statusFilter === status && styles.filterChipTextActive,
                  ]}
                >
                  {status}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {error && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity style={styles.retryButton} onPress={handleSearch}>
              <Text style={styles.retryButtonText}>Retry</Text>
            </TouchableOpacity>
          </View>
        )}

        <FlatList
          data={users}
          renderItem={({ item }) => (
            <TouchableOpacity style={styles.userRow} onPress={() => {}}>
              <View style={styles.userInfo}>
                <Text style={styles.userName}>
                  {item.profile?.username || item.email}
                </Text>
                <Text style={styles.userEmail}>{item.email}</Text>
                <Text style={styles.userRole}>{item.role}</Text>
                <Text style={[styles.userStatus, { color: statusColor }]}>
                  {item.status}
                </Text>
              </View>
              <Text style={styles.userArrow}>›</Text>
            </TouchableOpacity>
          )}
          keyExtractor={(item) => item.id}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>No users found.</Text>
            </View>
          }
          ListFooterComponent={
            <View style={styles.footerContainer}>
              {loading ? <ActivityIndicator /> : null}
              {nextCursor && (
                <TouchableOpacity
                  style={styles.loadMoreButton}
                  onPress={handleLoadMore}
                >
                  <Text style={styles.loadMoreButtonText}>Load more</Text>
                </TouchableOpacity>
              )}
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
  searchBar: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 16,
  },
  searchInput: {
    flex: 1,
    height: 40,
    borderWidth: 1,
    borderColor: "#CCCCCC",
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  searchButton: {
    backgroundColor: "#007AFF",
    borderRadius: 8,
    paddingHorizontal: 16,
    justifyContent: "center",
  },
  searchButtonText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "600",
  },
  filterSection: {
    marginBottom: 16,
  },
  filterLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: "#333333",
    marginBottom: 8,
  },
  filterChipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  filterChip: {
    borderWidth: 1,
    borderColor: "#CCCCCC",
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  filterChipActive: {
    backgroundColor: "#007AFF",
    borderColor: "#007AFF",
  },
  filterChipText: {
    fontSize: 13,
    color: "#666666",
  },
  filterChipTextActive: {
    color: "#FFFFFF",
  },
  errorBox: {
    backgroundColor: "#FDECEC",
    borderRadius: 8,
    padding: 12,
    marginVertical: 16,
  },
  errorText: {
    color: "#B3261E",
    fontSize: 14,
    marginBottom: 8,
  },
  retryButton: {
    alignSelf: "flex-start",
  },
  retryButtonText: {
    color: "#B3261E",
    fontSize: 14,
    fontWeight: "600",
  },
  userRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    paddingRight: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E5E5",
  },
  userInfo: {
    flex: 1,
  },
  userName: {
    fontSize: 16,
    fontWeight: "600",
    color: "#111111",
  },
  userEmail: {
    fontSize: 13,
    color: "#666666",
  },
  userRole: {
    fontSize: 13,
    color: "#007AFF",
    fontWeight: "600",
  },
  userStatus: {
    fontSize: 13,
    fontWeight: "600",
  },
  userArrow: {
    fontSize: 18,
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
  loadMoreButton: {
    borderWidth: 1,
    borderColor: "#007AFF",
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 20,
  },
  loadMoreButtonText: {
    color: "#007AFF",
    fontSize: 14,
    fontWeight: "600",
  },
});
