import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, ApiError } from '../services/api';
import { useAuth } from '../store/AuthContext';
import ReportModal from '../components/ReportModal';
import { confirmBlockUser, confirmUnblockUser } from '../utils/blocking';
import { formatFullDate } from '../utils/time';

interface PublicProfile {
  id: string;
  userId: string;
  username: string;
  displayName: string | null;
  bio?: string | null;
  avatarUrl: string | null;
  interests?: string[];
  location?: string;
  gender?: string;
  createdAt: string;
}

export default function PublicProfileScreen({ route, navigation }: any) {
  const { username } = route.params as { username: string };
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reportVisible, setReportVisible] = useState(false);
  const [blocked, setBlocked] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = (await api.getProfileByUsername(username)) as PublicProfile;
      setProfile(data);
      // Phase 6: reflect an existing block for signed-in viewers.
      if (user && data.userId !== user.id) {
        try {
          const result = await api.listBlockedUsers();
          setBlocked(result.blocked.some((entry) => entry.userId === data.userId));
        } catch {
          setBlocked(false);
        }
      } else {
        setBlocked(false);
      }
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 404
          ? 'This profile does not exist or is not public.'
          : err instanceof ApiError
            ? err.message
            : 'Could not load this profile. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  }, [username, user]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Go back">
          <Text style={styles.backIcon}>‹</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>
          @{username}
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#007AFF" />
          <Text style={styles.loadingText}>Loading profile…</Text>
        </View>
      ) : error || !profile ? (
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>Profile unavailable</Text>
          <Text style={styles.errorText}>{error ?? 'This profile could not be loaded.'}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={load}>
            <Text style={styles.retryButtonText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.body}>
          <View style={styles.profileHeader}>
            {profile.avatarUrl ? (
              <Image source={{ uri: profile.avatarUrl }} style={styles.avatar} />
            ) : (
              <View style={[styles.avatar, styles.avatarFallback]}>
                <Text style={styles.avatarInitials}>
                  {(profile.displayName || profile.username || '?').slice(0, 1).toUpperCase()}
                </Text>
              </View>
            )}
            <View style={styles.nameBlock}>
              <Text style={styles.displayName}>{profile.displayName || profile.username}</Text>
              <Text style={styles.username}>@{profile.username}</Text>
            </View>
          </View>

          {profile.bio ? <Text style={styles.bio}>{profile.bio}</Text> : null}

          {profile.interests && profile.interests.length > 0 ? (
            <View style={styles.interestsWrap}>
              {profile.interests.map((interest) => (
                <Text key={interest} style={styles.interestChip}>
                  {interest}
                </Text>
              ))}
            </View>
          ) : null}

          <View style={styles.metaList}>
            <Text style={styles.metaItem}>Joined {formatFullDate(profile.createdAt)}</Text>
            {profile.location ? <Text style={styles.metaItem}>{profile.location}</Text> : null}
            {profile.gender ? <Text style={styles.metaItem}>{profile.gender}</Text> : null}
          </View>

          {profile.bio === undefined && !profile.interests ? (
            <View style={styles.limitedNote}>
              <Text style={styles.limitedNoteText}>
                Only limited details are visible for this profile.
              </Text>
            </View>
          ) : null}

          {user && profile.userId !== user.id ? (
            <View style={styles.actionsRow}>
              <TouchableOpacity style={styles.reportButton} onPress={() => setReportVisible(true)}>
                <Text style={styles.reportButtonText}>Report user</Text>
              </TouchableOpacity>
              {blocked ? (
                <TouchableOpacity
                  style={styles.unblockButton}
                  onPress={() =>
                    confirmUnblockUser(
                      profile.userId,
                      profile.displayName || `@${profile.username}`,
                      () => setBlocked(false),
                    )
                  }
                >
                  <Text style={styles.unblockButtonText}>Unblock</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={styles.blockButton}
                  onPress={() =>
                    confirmBlockUser(
                      profile.userId,
                      profile.displayName || `@${profile.username}`,
                      () => setBlocked(true),
                    )
                  }
                >
                  <Text style={styles.blockButtonText}>Block</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : null}

          <ReportModal
            visible={reportVisible}
            onClose={() => setReportVisible(false)}
            targetType="USER"
            targetId={profile.userId}
            targetLabel={`@${profile.username}`}
          />
        </ScrollView>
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
  headerTitle: { fontSize: 17, fontWeight: 'bold', color: '#111111', flexShrink: 1 },
  headerSpacer: { width: 40 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  loadingText: { marginTop: 12, color: '#666666', fontSize: 15 },
  errorTitle: { fontSize: 20, fontWeight: 'bold', marginBottom: 8, color: '#111111' },
  errorText: { fontSize: 15, color: '#666666', textAlign: 'center', marginBottom: 20 },
  retryButton: { backgroundColor: '#007AFF', borderRadius: 8, paddingHorizontal: 20, paddingVertical: 11 },
  retryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  body: { padding: 20 },
  profileHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  avatar: { width: 72, height: 72, borderRadius: 36, marginRight: 14 },
  avatarFallback: { backgroundColor: '#007AFF', alignItems: 'center', justifyContent: 'center' },
  avatarInitials: { color: '#FFFFFF', fontSize: 28, fontWeight: 'bold' },
  nameBlock: { flexShrink: 1 },
  displayName: { fontSize: 22, fontWeight: 'bold', color: '#111111' },
  username: { fontSize: 15, color: '#888888', marginTop: 2 },
  bio: { fontSize: 16, lineHeight: 23, color: '#222222', marginBottom: 14 },
  interestsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 },
  interestChip: {
    backgroundColor: '#EAF4FF',
    color: '#0057B8',
    fontSize: 13,
    fontWeight: '600',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 14,
    overflow: 'hidden',
  },
  metaList: { gap: 6 },
  metaItem: { fontSize: 14, color: '#666666' },
  limitedNote: {
    marginTop: 22,
    backgroundColor: '#F7F8FA',
    borderRadius: 10,
    padding: 14,
  },
  limitedNoteText: { color: '#666666', fontSize: 14 },
  actionsRow: { flexDirection: 'row', gap: 12, marginTop: 24 },
  reportButton: { borderWidth: 1, borderColor: '#007AFF', borderRadius: 8, paddingHorizontal: 16, paddingVertical: 10 },
  reportButtonText: { color: '#007AFF', fontSize: 15, fontWeight: '600' },
  blockButton: { borderWidth: 1, borderColor: '#D92D20', borderRadius: 8, paddingHorizontal: 16, paddingVertical: 10 },
  blockButtonText: { color: '#D92D20', fontSize: 15, fontWeight: '600' },
  unblockButton: { borderWidth: 1, borderColor: '#B3261E', borderRadius: 8, paddingHorizontal: 16, paddingVertical: 10 },
  unblockButtonText: { color: '#B3261E', fontSize: 15, fontWeight: '600' },
});
