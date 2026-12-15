import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAuth } from '../store/AuthContext';
import SignInPrompt from '../components/SignInPrompt';

export default function ChatsScreen() {
  const { user } = useAuth();
  if (!user) {
    return (
      <SignInPrompt
        title="Chats"
        message="Sign in to start chatting. You can keep browsing public posts as a guest."
      />
    );
  }
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Chats</Text>
      <Text style={styles.subtitle}>Social Chats and Anonymous Chats coming soon</Text>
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
