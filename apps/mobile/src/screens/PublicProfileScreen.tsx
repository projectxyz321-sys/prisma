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
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = (await api.getProfileByUsername(username)) as PublicProfile;
      setProfile(data);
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
  }, [username]);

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
});
