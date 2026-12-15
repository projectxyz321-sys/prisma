import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAuth } from '../store/AuthContext';
import SignInPrompt from '../components/SignInPrompt';

export default function CommunitiesScreen() {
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
      <Text style={styles.title}>Communities</Text>
      <Text style={styles.subtitle}>Community system coming soon</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 28, fontWeight: 'bold', marginBottom: 12 },
  subtitle: { fontSize: 16, color: '#666' },
});
