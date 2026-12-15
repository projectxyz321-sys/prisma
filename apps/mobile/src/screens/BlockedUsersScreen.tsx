import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, ApiError, type BlockedUserSummary } from '../services/api';
import { confirmUnblockUser } from '../utils/blocking';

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

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Go back">
          <Text style={styles.backIcon}>‹</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Blocked users</Text>
        <View style={styles.headerSpacer} />
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#007AFF" />
          <Text style={styles.loadingText}>Loading blocked users…</Text>
        </View>
      ) : error ? (
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>Couldn’t load blocked users</Text>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={() => void load()}>
            <Text style={styles.retryButtonText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={blocked}
          keyExtractor={(item) => item.userId}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyText}>You haven’t blocked anyone.</Text>
              <Text style={styles.emptyHint}>
                Blocked people can’t message you, send friend requests, or interact with your posts.
              </Text>
            </View>
          }
          renderItem={({ item }) => (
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
              <TouchableOpacity
                style={styles.unblockButton}
                onPress={() => unblock(item)}
                accessibilityLabel={`Unblock ${item.displayName || item.username || 'user'}`}
              >
                <Text style={styles.unblockButtonText}>Unblock</Text>
              </TouchableOpacity>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFFFFF' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#EDEEF2',
  },
  backIcon: { fontSize: 30, color: '#007AFF', lineHeight: 32, paddingRight: 8 },
  headerTitle: { fontSize: 17, fontWeight: 'bold', color: '#111111' },
  headerSpacer: { width: 40 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  loadingText: { marginTop: 12, color: '#666666', fontSize: 15 },
  errorTitle: { fontSize: 20, fontWeight: 'bold', marginBottom: 8, color: '#111111' },
  errorText: { fontSize: 15, color: '#666666', textAlign: 'center', marginBottom: 20 },
  retryButton: { backgroundColor: '#007AFF', borderRadius: 8, paddingHorizontal: 20, paddingVertical: 11 },
  retryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  empty: { padding: 32, alignItems: 'center' },
  emptyText: { fontSize: 16, fontWeight: '600', color: '#111111', marginBottom: 8 },
  emptyHint: { fontSize: 14, color: '#888888', textAlign: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F2F3F7',
  },
  avatar: { width: 44, height: 44, borderRadius: 22, marginRight: 12 },
  avatarFallback: { backgroundColor: '#007AFF', alignItems: 'center', justifyContent: 'center' },
  avatarInitials: { color: '#FFFFFF', fontSize: 18, fontWeight: 'bold' },
  rowMain: { flex: 1 },
  rowName: { fontSize: 16, fontWeight: '600', color: '#111111' },
  rowUsername: { fontSize: 13, color: '#888888', marginTop: 1 },
  unblockButton: { borderWidth: 1, borderColor: '#D92D20', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 },
  unblockButtonText: { color: '#D92D20', fontSize: 14, fontWeight: '600' },
});
