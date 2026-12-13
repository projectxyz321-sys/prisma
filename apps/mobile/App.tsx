import React from 'react';
import { Text } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import HomeScreen from './src/screens/HomeScreen';
import DiscoverScreen from './src/screens/DiscoverScreen';
import ChatsScreen from './src/screens/ChatsScreen';
import CommunitiesScreen from './src/screens/CommunitiesScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import LoginScreen from './src/screens/LoginScreen';
import OnboardingScreen from './src/screens/OnboardingScreen';
import { AuthProvider, useAuth } from './src/store/AuthContext';

const Tab = createBottomTabNavigator();

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={{
        tabBarActiveTintColor: '#007AFF',
        tabBarInactiveTintColor: '#999999',
        tabBarStyle: { borderTopWidth: 1, borderColor: '#E5E5E5' },
        headerShown: false,
      }}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ title: 'Home', tabBarIcon: () => <Text>H</Text> }} />
      <Tab.Screen name="Discover" component={DiscoverScreen} options={{ title: 'Discover', tabBarIcon: () => <Text>D</Text> }} />
      <Tab.Screen name="Chats" component={ChatsScreen} options={{ title: 'Chats', tabBarIcon: () => <Text>C</Text> }} />
      <Tab.Screen name="Communities" component={CommunitiesScreen} options={{ title: 'Communities', tabBarIcon: () => <Text>M</Text> }} />
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: 'Profile', tabBarIcon: () => <Text>P</Text> }} />
    </Tab.Navigator>
  );
}

function RootNavigator() {
  const { isAuthenticated, isOnboardingCompleted } = useAuth();

  if (!isAuthenticated) {
    return <LoginScreen />;
  }

  if (!isOnboardingCompleted) {
    return <OnboardingScreen />;
  }

  return (
    <NavigationContainer>
      <MainTabs />
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <RootNavigator />
    </AuthProvider>
  );
}
