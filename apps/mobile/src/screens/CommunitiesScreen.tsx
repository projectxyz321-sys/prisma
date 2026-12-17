import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useAuth } from '../store/AuthContext';
import SignInPrompt from '../components/SignInPrompt';

export default function CommunitiesScreen({ navigation }: any) {
  const { user } = useAuth();
  if (!user) {
    return (
      <SignInPrompt
        title="Communities"
        message="Sign in to join communities. You can keep browsing public posts as a guest."
      />
    );
  }
  return (
    <View style={styles.container}>
      <TouchableOpacity style={styles.card} onPress={() => navigation.navigate('Discover')} activeOpacity={0.8}>
        <View style={styles.cardIcon}><Text style={styles.cardIconText}>🔍</Text></View>
        <View style={styles.cardContent}>
          <Text style={styles.cardTitle}>Discover Communities</Text>
          <Text style={styles.cardSubtitle}>Search and browse communities</Text>
        </View>
      </TouchableOpacity>
      <TouchableOpacity style={styles.card} onPress={() => navigation.navigate('Create')} activeOpacity={0.8}>
        <View style={styles.cardIcon}><Text style={styles.cardIconText}>➕</Text></View>
        <View style={styles.cardContent}>
          <Text style={styles.cardTitle}>Create Community</Text>
          <Text style={styles.cardSubtitle}>Start your own community</Text>
        </View>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: '#fff' },
  card: { flexDirection: 'row', backgroundColor: '#F5F5F5', borderRadius: 12, padding: 16, marginBottom: 12 },
  cardIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#007AFF', justifyContent: 'center', alignItems: 'center', marginRight: 16 },
  cardIconText: { fontSize: 24 },
  cardContent: { flex: 1 },
  cardTitle: { fontSize: 17, fontWeight: '600', color: '#000', marginBottom: 4 },
  cardSubtitle: { fontSize: 14, color: '#666' },
});
