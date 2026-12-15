import React from 'react';
import { Text } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import HomeScreen from './src/screens/HomeScreen';
import PostDetailScreen from './src/screens/PostDetailScreen';
import PublicProfileScreen from './src/screens/PublicProfileScreen';
import CreatePostScreen from './src/screens/CreatePostScreen';
import DiscoverScreen from './src/screens/DiscoverScreen';
import ChatsScreen from './src/screens/ChatsScreen';
import ChatScreen from './src/screens/ChatScreen';
import NewChatScreen from './src/screens/NewChatScreen';
import CommunitiesScreen from './src/screens/CommunitiesScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import LoginScreen from './src/screens/LoginScreen';
import OnboardingScreen from './src/screens/OnboardingScreen';
import { AuthProvider, useAuth } from './src/store/AuthContext';

const Tab = createBottomTabNavigator();
const HomeStackNavigator = createNativeStackNavigator();
const ChatsStackNavigator = createNativeStackNavigator();

function HomeStack() {
  return (
    <HomeStackNavigator.Navigator screenOptions={{ headerShown: false }}>
      <HomeStackNavigator.Screen name="Feed" component={HomeScreen} />
      <HomeStackNavigator.Screen name="PostDetail" component={PostDetailScreen} />
      <HomeStackNavigator.Screen name="PublicProfile" component={PublicProfileScreen} />
      <HomeStackNavigator.Screen name="Compose" component={CreatePostScreen} />
    </HomeStackNavigator.Navigator>
  );
}

function ChatsStack() {
  return (
    <ChatsStackNavigator.Navigator screenOptions={{ headerShown: false }}>
      <ChatsStackNavigator.Screen name="ChatList" component={ChatsScreen} />
      <ChatsStackNavigator.Screen name="ChatDetail" component={ChatScreen} />
      <ChatsStackNavigator.Screen name="NewChat" component={NewChatScreen} />
    </ChatsStackNavigator.Navigator>
  );
}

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
      <Tab.Screen name="Home" component={HomeStack} options={{ title: 'Home', tabBarIcon: () => <Text>H</Text> }} />
      <Tab.Screen name="Discover" component={DiscoverScreen} options={{ title: 'Discover', tabBarIcon: () => <Text>D</Text> }} />
      <Tab.Screen name="Chats" component={ChatsStack} options={{ title: 'Chats', tabBarIcon: () => <Text>C</Text> }} />
      <Tab.Screen name="Communities" component={CommunitiesScreen} options={{ title: 'Communities', tabBarIcon: () => <Text>M</Text> }} />
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: 'Profile', tabBarIcon: () => <Text>P</Text> }} />
    </Tab.Navigator>
  );
}

function RootNavigator() {
  const { user, isOnboardingCompleted, loginRequested, dismissLoginRequest } = useAuth();

  // Signed-in users who have not finished onboarding keep the Phase 2 gate.
  if (user && !isOnboardingCompleted) {
    return <OnboardingScreen />;
  }

  // Guests land directly in the main tabs (public feed). Screens that need
  // an account (compose, like, comment, private tabs) request login here.
  if (!user && loginRequested) {
    return <LoginScreen onCancel={dismissLoginRequest} />;
  }

  return (
    <NavigationContainer>
      <MainTabs />
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <RootNavigator />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
