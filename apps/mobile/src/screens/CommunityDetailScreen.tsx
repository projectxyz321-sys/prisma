import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Image,
  Alert,
} from 'react-native';
import { useAuth } from '../store/AuthContext';
import { api, Community } from '../services/api';
import SignInPrompt from '../components/SignInPrompt';

interface Params {
  communityId: string;
}

export default function CommunityDetailScreen({ route, navigation }: any) {
  const { communityId } = route.params as Params;
  const { user } = useAuth();

  if (!user) {
    return <SignInPrompt title="Community" message="Sign in to view this community." />;
  }

  const [community, setCommunity] = useState<Community | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);

  const loadCommunity = async () => {
    try {
      const data = await api.getCommunity(communityId);
      setCommunity(data);
    } catch (error: any) {
      console.error('Failed to load community:', error);
      Alert.alert('Error', error.message || 'Failed to load community');
      navigation.goBack();
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCommunity();
  }, [communityId]);

  const handleJoin = async () => {
    if (!community) return;
    setActionLoading(true);
    try {
      const result = await api.joinCommunity(communityId);
      if (result.status === 'PENDING') {
        Alert.alert('Join Request Sent', 'Your request to join this private community is pending approval.');
      } else {
        Alert.alert('Joined!', `You are now a member of ${community.name}.`);
      }
      loadCommunity();
    } catch (error: any) {
      Alert.alert('Error', error.message || 'Failed to join community');
    } finally {
      setActionLoading(false);
    }
  };

  const handleLeave = async () => {
    if (!community) return;
    Alert.alert('Leave Community', `Are you sure you want to leave ${community.name}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: async () => {
          setActionLoading(true);
          try {
            await api.leaveCommunity(communityId);
            Alert.alert('Left', `You have left ${community.name}.`);
            loadCommunity();
          } catch (error: any) {
            Alert.alert('Error', error.message || 'Failed to leave community');
          } finally {
            setActionLoading(false);
          }
        },
      },
    ]);
  };

  const handleFeed = () => {
    if (community) {
      navigation.navigate('Feed', { community });
    }
  };

  const handleMembers = () => {
    if (community) {
      navigation.navigate('Members', { communityId });
    }
  };

  const handleChat = () => {
    if (community) {
      navigation.navigate('Chat', { communityId });
    }
  };

  if (loading) {
    return <View style={styles.centered}><ActivityIndicator size="large" /></View>;
  }

  if (!community) {
    return <View style={styles.centered}><Text>Community not found</Text></View>;
  }

  const isMember = community.isMember;
  const isPending = community.membershipStatus === 'PENDING';
  const isOwner = community.myRole === 'OWNER';
  const isGuardian = community.myRole === 'GUARDIAN';
  const canModerate = isOwner || isGuardian;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {community.bannerUrl && <Image source={{ uri: community.bannerUrl }} style={styles.banner} />}
      <View style={styles.header}>
        {community.iconUrl ? (
          <Image source={{ uri: community.iconUrl }} style={styles.icon} />
        ) : (
          <View style={[styles.icon, styles.defaultIcon]}><Text style={styles.defaultIconText}>{community.name[0]?.toUpperCase()}</Text></View>
        )}
        <View style={styles.headerInfo}>
          <View style={styles.nameRow}>
            <Text style={styles.name}>{community.name}</Text>
            {community.isPrivate && <Text style={styles.privateBadge}>Private</Text>}
          </View>
          <Text style={styles.handle}>r/{community.handle}</Text>
          {community.category && <Text style={styles.category}>{community.category}</Text>}
        </View>
      </View>

      {community.description && <Text style={styles.description}>{community.description}</Text>}

      <View style={styles.stats}>
        <TouchableOpacity style={styles.stat} onPress={handleFeed} activeOpacity={0.7}>
          <Text style={styles.statValue}>{community.postCount.toLocaleString()}</Text>
          <Text style={styles.statLabel}>Posts</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.stat} onPress={handleMembers} activeOpacity={0.7}>
          <Text style={styles.statValue}>{community.memberCount.toLocaleString()}</Text>
          <Text style={styles.statLabel}>Members</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.stat} onPress={handleChat} activeOpacity={0.7}>
          <Text style={styles.statValue}>Chat</Text>
          <Text style={styles.statLabel}>Chat</Text>
        </TouchableOpacity>
      </View>

      {community.rules && (
        <View style={styles.rules}>
          <Text style={styles.rulesTitle}>Rules</Text>
          <Text style={styles.rulesText}>{community.rules}</Text>
        </View>
      )}

      <View style={styles.actions}>
        {isPending ? (
          <TouchableOpacity style={[styles.button, styles.buttonSecondary]} disabled={actionLoading}>
            <Text style={styles.buttonTextSecondary}>Request Pending</Text>
          </TouchableOpacity>
        ) : !isMember ? (
          <TouchableOpacity style={styles.button} onPress={handleJoin} disabled={actionLoading}>
            <Text style={styles.buttonText}>Join Community</Text>
          </TouchableOpacity>
        ) : (
          <>
            <TouchableOpacity style={styles.button} onPress={handleFeed} disabled={actionLoading}>
              <Text style={styles.buttonText}>View Feed</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.buttonSecondary} onPress={handleLeave} disabled={actionLoading}>
              <Text style={styles.buttonTextSecondary}>Leave Community</Text>
            </TouchableOpacity>
          </>
        )}

        {canModerate && (
          <TouchableOpacity style={styles.buttonOutline} onPress={() => navigation.navigate('Moderation', { communityId })} disabled={actionLoading}>
            <Text style={styles.buttonOutlineText}>Moderation</Text>
          </TouchableOpacity>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  content: { paddingBottom: 20 },
  banner: { width: '100%', height: 180, resizeMode: 'cover' },
  header: { flexDirection: 'row', padding: 16, marginTop: -60, paddingBottom: 16 },
  icon: { width: 80, height: 80, borderRadius: 40, borderWidth: 3, borderColor: '#fff' },
  defaultIcon: { backgroundColor: '#007AFF', justifyContent: 'center', alignItems: 'center' },
  defaultIconText: { color: '#fff', fontSize: 36, fontWeight: 'bold' },
  headerInfo: { flex: 1, marginLeft: 16, justifyContent: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  name: { fontSize: 24, fontWeight: 'bold', color: '#000' },
  privateBadge: { backgroundColor: '#FFF3E0', color: '#E65100', fontSize: 11, fontWeight: '600', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  handle: { fontSize: 16, color: '#666', marginBottom: 2 },
  category: { fontSize: 13, color: '#007AFF', fontWeight: '500' },
  description: { paddingHorizontal: 16, fontSize: 15, color: '#333', lineHeight: 22, marginBottom: 16 },
  stats: { flexDirection: 'row', paddingHorizontal: 16, marginBottom: 16 },
  stat: { flex: 1, alignItems: 'center', paddingVertical: 12, borderBottomWidth: 2, borderColor: '#E5E5E5' },
  statValue: { fontSize: 18, fontWeight: 'bold', color: '#000', marginBottom: 2 },
  statLabel: { fontSize: 12, color: '#999' },
  rules: { paddingHorizontal: 16, marginBottom: 20 },
  rulesTitle: { fontSize: 14, fontWeight: '600', color: '#000', marginBottom: 8 },
  rulesText: { fontSize: 14, color: '#333', lineHeight: 20 },
  actions: { paddingHorizontal: 16, gap: 12 },
  button: { backgroundColor: '#007AFF', paddingVertical: 14, borderRadius: 8, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  buttonSecondary: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#007AFF', paddingVertical: 14, borderRadius: 8, alignItems: 'center' },
  buttonTextSecondary: { color: '#007AFF', fontSize: 16, fontWeight: '600' },
  buttonOutline: { backgroundColor: 'transparent', borderWidth: 1, borderColor: '#999', paddingVertical: 12, borderRadius: 8, alignItems: 'center', marginTop: 8 },
  buttonOutlineText: { color: '#666', fontSize: 15, fontWeight: '500' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
});