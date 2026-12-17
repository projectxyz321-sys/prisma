import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Image,
  Alert,
  RefreshControl,
} from 'react-native';
import { useAuth } from '../store/AuthContext';
import { api, CommunityMember, MemberRole } from '../services/api';
import SignInPrompt from '../components/SignInPrompt';

interface Params {
  communityId: string;
}

export default function CommunityMembersScreen({ route }: any) {
  const { communityId } = route.params as Params;
  const { user } = useAuth();

  if (!user) {
    return <SignInPrompt title="Members" message="Sign in to view members." />;
  }

  const [members, setMembers] = useState<CommunityMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [filterRole, setFilterRole] = useState<MemberRole | 'ALL'>('ALL');
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const loadMembers = useCallback(async (reset = false) => {
    try {
      const response = await api.listCommunityMembers(communityId, {
        role: filterRole !== 'ALL' ? filterRole : undefined,
        limit: 30,
        cursor: reset ? undefined : cursor ?? undefined,
      });
      setMembers((prev) => (reset ? response.members : [...prev, ...response.members]));
      setCursor(response.nextCursor);
      setHasMore(!!response.nextCursor);
    } catch (error: any) {
      console.error('Failed to load members:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [communityId, cursor, filterRole]);

  useEffect(() => {
    loadMembers(true);
  }, [loadMembers]);

  const handleRefresh = () => {
    loadMembers(true);
  };

  const handleLoadMore = () => {
    if (!loading && hasMore) {
      loadMembers(false);
    }
  };

  const handleRoleChange = async (member: CommunityMember, newRole: 'GUARDIAN' | 'MEMBER') => {
    setActionLoading(member.userId);
    try {
      await api.updateMemberRole(communityId, member.userId, newRole);
      setMembers((prev) =>
        prev.map((m) => (m.userId === member.userId ? { ...m, role: newRole } : m))
      );
      Alert.alert('Success', `Role updated to ${newRole}`);
    } catch (error: any) {
      Alert.alert('Error', error.message);
    } finally {
      setActionLoading(null);
    }
  };

  const handleRemove = async (member: CommunityMember) => {
    Alert.alert('Remove Member', `Remove @${member.username} from the community?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          setActionLoading(member.userId);
          try {
            await api.removeMember(communityId, member.userId);
            setMembers((prev) => prev.filter((m) => m.userId !== member.userId));
            Alert.alert('Removed');
          } catch (error: any) {
            Alert.alert('Error', error.message);
          } finally {
            setActionLoading(null);
          }
        },
      },
    ]);
  };

  const handleMute = async (member: CommunityMember) => {
    Alert.alert(
      'Mute Member',
      `Mute @${member.username}? They won't be able to post or comment.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mute (1 hour)',
          onPress: async () => { setActionLoading(member.userId); try { await api.muteMember(communityId, member.userId, 60); setMembers((prev) => prev.map((m) => m.userId === member.userId ? { ...m, isMuted: true, mutedUntil: new Date(Date.now() + 60 * 60 * 1000).toISOString() } : m)); Alert.alert('Muted'); } catch (e: any) { Alert.alert('Error', e.message); } finally { setActionLoading(null); } },
        },
        {
          text: 'Mute (24 hours)',
          onPress: async () => { setActionLoading(member.userId); try { await api.muteMember(communityId, member.userId, 1440); setMembers((prev) => prev.map((m) => m.userId === member.userId ? { ...m, isMuted: true, mutedUntil: new Date(Date.now() + 1440 * 60 * 1000).toISOString() } : m)); Alert.alert('Muted'); } catch (e: any) { Alert.alert('Error', e.message); } finally { setActionLoading(null); } },
        },
        {
          text: 'Mute (7 days)',
          onPress: async () => { setActionLoading(member.userId); try { await api.muteMember(communityId, member.userId, 10080); setMembers((prev) => prev.map((m) => m.userId === member.userId ? { ...m, isMuted: true, mutedUntil: new Date(Date.now() + 10080 * 60 * 1000).toISOString() } : m)); Alert.alert('Muted'); } catch (e: any) { Alert.alert('Error', e.message); } finally { setActionLoading(null); } },
        },
      ]
    );
  };

  const handleUnmute = async (member: CommunityMember) => {
    setActionLoading(member.userId);
    try {
      await api.unmuteMember(communityId, member.userId);
      setMembers((prev) => prev.map((m) => m.userId === member.userId ? { ...m, isMuted: false, mutedUntil: null } : m));
      Alert.alert('Unmuted');
    } catch (error: any) {
      Alert.alert('Error', error.message);
    } finally {
      setActionLoading(null);
    }
  };

  const renderMember = ({ item }: { item: CommunityMember }) => {
    const isCurrentUser = item.userId === user.id;
    const isOwner = item.role === 'OWNER';
    const isGuardian = item.role === 'GUARDIAN';
    const canModerate = !isCurrentUser && !isOwner;
    const showRoleActions = canModerate && (isGuardian || item.role === 'MEMBER');
    const showMute = canModerate && !item.isMuted;
    const showUnmute = canModerate && item.isMuted;

    return (
      <View style={styles.memberCard}>
        <View style={styles.memberRow}>
          {item.avatarUrl ? (
            <Image source={{ uri: item.avatarUrl }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.defaultAvatar]}><Text style={styles.defaultAvatarText}>{item.displayName?.[0] || item.username?.[0] || '?'}</Text></View>
          )}
           <View style={[styles.memberInfo, { flex: 1 }]}>
            <View style={styles.nameRow}>
              <Text style={styles.memberName}>{item.displayName || item.username}</Text>
              <Text style={styles.memberHandle}>@{item.username}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={[styles.roleBadge, roleStyles[item.role]]}>{item.role}</Text>
              {item.isMuted && <Text style={styles.mutedBadge}>Muted</Text>}
            </View>
          </View>
          {showRoleActions && (
            <TouchableOpacity
              style={[styles.roleButton, actionLoading === item.userId && styles.buttonLoading]}
              onPress={() => handleRoleChange(item, item.role === 'GUARDIAN' ? 'MEMBER' : 'GUARDIAN')}
              disabled={!!actionLoading}
              activeOpacity={0.7}
            >
              <Text style={styles.roleButtonText}>
                {item.role === 'GUARDIAN' ? 'Demote' : 'Promote'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
        {(showMute || showUnmute) && (
          <TouchableOpacity
            style={[styles.modAction, showUnmute && styles.modActionUnmute]}
            onPress={showUnmute ? () => handleUnmute(item) : () => handleMute(item)}
            disabled={!!actionLoading}
            activeOpacity={0.7}
          >
            <Text style={styles.modActionText}>
              {showUnmute ? 'Unmute' : 'Mute'}
            </Text>
          </TouchableOpacity>
        )}
        {canModerate && !isOwner && !isGuardian && (
          <TouchableOpacity
            style={styles.removeButton}
            onPress={() => handleRemove(item)}
            disabled={!!actionLoading}
            activeOpacity={0.7}
          >
            <Text style={styles.removeButtonText}>Remove</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  if (loading && members.length === 0) {
    return <View style={styles.centered}><ActivityIndicator size="large" /></View>;
  }

  return (
    <View style={styles.container}>
      <View style={styles.filterBar}>
        {(['ALL', 'OWNER', 'GUARDIAN', 'MEMBER'] as const).map((role) => (
          <TouchableOpacity
            key={role}
            style={[styles.filterChip, filterRole === role && styles.filterChipActive]}
            onPress={() => {
              setFilterRole(role);
              loadMembers(true);
            }}
          >
            <Text style={[styles.filterChipText, filterRole === role && styles.filterChipTextActive]}>{role}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <FlatList
        data={members}
        renderItem={renderMember}
        keyExtractor={(item) => item.userId}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
        }
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.5}
        ListFooterComponent={
          hasMore ? <ActivityIndicator style={styles.loadMore} /> : members.length === 0 ? <Text style={styles.emptyText}>No members</Text> : undefined
        }
        contentContainerStyle={styles.listContent}
      />
    </View>
  );
}

const roleStyles = {
  OWNER: { backgroundColor: '#FFF3E0', color: '#E65100' },
  GUARDIAN: { backgroundColor: '#E8F5E9', color: '#1B5E20' },
  MEMBER: { backgroundColor: '#E3F2FD', color: '#0D47A1' },
  ALL: { backgroundColor: '#F5F5F5', color: '#666' },
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  filterBar: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderColor: '#F0F0F0' },
  filterChip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: '#E5E5E5' },
  filterChipActive: { backgroundColor: '#007AFF', borderColor: '#007AFF' },
  filterChipText: { fontSize: 13, fontWeight: '500' },
  filterChipTextActive: { color: '#fff' },
  memberCard: { padding: 16, borderBottomWidth: 1, borderColor: '#F0F0F0' },
  memberRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  avatar: { width: 48, height: 48, borderRadius: 24, marginRight: 12 },
  defaultAvatar: { backgroundColor: '#007AFF', justifyContent: 'center', alignItems: 'center' },
  defaultAvatarText: { color: '#fff', fontSize: 18, fontWeight: 'bold' },
  memberInfo: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  memberName: { fontSize: 16, fontWeight: '600', color: '#000' },
  memberHandle: { fontSize: 14, color: '#999' },
  metaRow: { flexDirection: 'row', gap: 8 },
  roleBadge: { fontSize: 11, fontWeight: '600', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  mutedBadge: { backgroundColor: '#FFF0F0', color: '#FF3B30', fontSize: 11, fontWeight: '600', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  roleButton: { backgroundColor: '#007AFF', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  roleButtonText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  buttonLoading: { opacity: 0.6 },
  modAction: { backgroundColor: '#FFF3E0', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, alignSelf: 'flex-start', marginTop: 4 },
  modActionUnmute: { backgroundColor: '#E8F5E9' },
  modActionText: { color: '#E65100', fontSize: 12, fontWeight: '600' },
  removeButton: { backgroundColor: '#FFF0F0', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, alignSelf: 'flex-start', marginTop: 4 },
  removeButtonText: { color: '#FF3B30', fontSize: 12, fontWeight: '600' },
  listContent: { paddingBottom: 20 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadMore: { padding: 16 },
  emptyText: { textAlign: 'center', color: '#999', padding: 32 },
});