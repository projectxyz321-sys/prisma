import React, { useEffect } from "react";
import { Text } from "react-native";
import {
  NavigationContainer,
  createNavigationContainerRef,
} from "@react-navigation/native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import HomeScreen from "./src/screens/HomeScreen";
import PostDetailScreen from "./src/screens/PostDetailScreen";
import PublicProfileScreen from "./src/screens/PublicProfileScreen";
import CreatePostScreen from "./src/screens/CreatePostScreen";
import DiscoverScreen from "./src/screens/DiscoverScreen";
import RandomChatScreen from "./src/screens/RandomChatScreen";
import ChatsScreen from "./src/screens/ChatsScreen";
import ChatScreen from "./src/screens/ChatScreen";
import NewChatScreen from "./src/screens/NewChatScreen";
import CommunitiesScreen from "./src/screens/CommunitiesScreen";
import CommunityDiscoveryScreen from "./src/screens/CommunityDiscoveryScreen";
import CommunityDetailScreen from "./src/screens/CommunityDetailScreen";
import CreateCommunityScreen from "./src/screens/CreateCommunityScreen";
import CommunityFeedScreen from "./src/screens/CommunityFeedScreen";
import CommunityPostDetailScreen from "./src/screens/CommunityPostDetailScreen";
import CommunityMembersScreen from "./src/screens/CommunityMembersScreen";
import CommunityChatScreen from "./src/screens/CommunityChatScreen";
import ProfileScreen from "./src/screens/ProfileScreen";
import BlockedUsersScreen from "./src/screens/BlockedUsersScreen";
import LoginScreen from "./src/screens/LoginScreen";
import OnboardingScreen from "./src/screens/OnboardingScreen";
import AdminEntryScreen from "./src/screens/admin/AdminEntryScreen";
import UserListScreen from "./src/screens/admin/UserListScreen";
import UserDetailScreen from "./src/screens/admin/UserDetailScreen";
import RoleChangeScreen from "./src/screens/admin/RoleChangeScreen";
import VaultScreen from "./src/screens/vault/VaultScreen";
import AuditLogsScreen from "./src/screens/vault/AuditLogsScreen";
import SecurityEventsScreen from "./src/screens/vault/SecurityEventsScreen";
import RoleChangesScreen from "./src/screens/vault/RoleChangesScreen";
import RestrictionsScreen from "./src/screens/vault/RestrictionsScreen";
import SecurityCaseFileScreen from "./src/screens/vault/SecurityCaseFileScreen";
import BluetoothDiscoveryScreen from "./src/screens/BluetoothDiscoveryScreen";
import BluetoothChatScreen from "./src/screens/BluetoothChatScreen";
import { AuthProvider, useAuth } from "./src/store/AuthContext";
import {
  flushPendingFriendRequestTap,
  flushPendingPushChatTap,
  registerFriendRequestTapHandler,
  registerPushTapHandler,
} from "./src/services/pushNotifications";

const Tab = createBottomTabNavigator();
const HomeStackNavigator = createNativeStackNavigator();
const DiscoverStackNavigator = createNativeStackNavigator();
const ChatsStackNavigator = createNativeStackNavigator();
const ProfileStackNavigator = createNativeStackNavigator();
const CommunitiesStackNavigator = createNativeStackNavigator();
const BluetoothStackNavigator = createNativeStackNavigator();

// Phase 5A: push-notification taps navigate through this container ref.
const navigationRef = createNavigationContainerRef<any>();

function HomeStack() {
  return (
    <HomeStackNavigator.Navigator screenOptions={{ headerShown: false }}>
      <HomeStackNavigator.Screen name="Feed" component={HomeScreen} />
      <HomeStackNavigator.Screen
        name="PostDetail"
        component={PostDetailScreen}
      />
      <HomeStackNavigator.Screen
        name="PublicProfile"
        component={PublicProfileScreen}
      />
      <HomeStackNavigator.Screen name="Compose" component={CreatePostScreen} />
    </HomeStackNavigator.Navigator>
  );
}

function DiscoverStack() {
  return (
    <DiscoverStackNavigator.Navigator screenOptions={{ headerShown: false }}>
      <DiscoverStackNavigator.Screen
        name="FindPeople"
        component={DiscoverScreen}
      />
      <DiscoverStackNavigator.Screen
        name="RandomChat"
        component={RandomChatScreen}
      />
      <DiscoverStackNavigator.Screen
        name="PublicProfile"
        component={PublicProfileScreen}
      />
    </DiscoverStackNavigator.Navigator>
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

function ProfileStack() {
  const { user } = useAuth();
  const isAdminOrArchitect = user
    ? user.role === "ADMIN" || user.role === "ARCHITECT"
    : false;
  const isArchitect = user ? user.role === "ARCHITECT" : false;

  return (
    <ProfileStackNavigator.Navigator screenOptions={{ headerShown: false }}>
      <ProfileStackNavigator.Screen
        name="ProfileHome"
        component={ProfileScreen}
      />
      <ProfileStackNavigator.Screen
        name="BlockedUsers"
        component={BlockedUsersScreen}
      />
      {isAdminOrArchitect && (
        <>
          <ProfileStackNavigator.Screen
            name="AdminEntry"
            component={AdminEntryScreen}
          />
          <ProfileStackNavigator.Screen
            name="UserList"
            component={UserListScreen}
          />
          <ProfileStackNavigator.Screen
            name="UserDetail"
            component={UserDetailScreen}
          />
          <ProfileStackNavigator.Screen
            name="AdminRoleChange"
            component={RoleChangeScreen}
          />
        </>
      )}
      {isArchitect && (
        <>
          <ProfileStackNavigator.Screen name="Vault" component={VaultScreen} />
          <ProfileStackNavigator.Screen
            name="AuditLogs"
            component={AuditLogsScreen}
          />
          <ProfileStackNavigator.Screen
            name="SecurityEvents"
            component={SecurityEventsScreen}
          />
          <ProfileStackNavigator.Screen
            name="RoleChanges"
            component={RoleChangesScreen}
          />
          <ProfileStackNavigator.Screen
            name="Restrictions"
            component={RestrictionsScreen}
          />
          <ProfileStackNavigator.Screen
            name="SecurityCaseFile"
            component={SecurityCaseFileScreen}
          />
        </>
      )}
    </ProfileStackNavigator.Navigator>
  );
}

function CommunitiesStack() {
  return (
    <CommunitiesStackNavigator.Navigator screenOptions={{ headerShown: false }}>
      <CommunitiesStackNavigator.Screen
        name="CommunitiesList"
        component={CommunitiesScreen}
      />
      <CommunitiesStackNavigator.Screen
        name="Discover"
        component={CommunityDiscoveryScreen}
      />
      <CommunitiesStackNavigator.Screen
        name="Detail"
        component={CommunityDetailScreen}
      />
      <CommunitiesStackNavigator.Screen
        name="Create"
        component={CreateCommunityScreen}
      />
      <CommunitiesStackNavigator.Screen
        name="Feed"
        component={CommunityFeedScreen}
      />
      <CommunitiesStackNavigator.Screen
        name="PostDetail"
        component={CommunityPostDetailScreen}
      />
      <CommunitiesStackNavigator.Screen
        name="Members"
        component={CommunityMembersScreen}
      />
      <CommunitiesStackNavigator.Screen
        name="Chat"
        component={CommunityChatScreen}
      />
    </CommunitiesStackNavigator.Navigator>
  );
}

function BluetoothStack() {
  return (
    <BluetoothStackNavigator.Navigator screenOptions={{ headerShown: false }}>
      <BluetoothStackNavigator.Screen
        name="Discovery"
        component={BluetoothDiscoveryScreen}
      />
      <BluetoothStackNavigator.Screen
        name="Chat"
        component={BluetoothChatScreen}
      />
    </BluetoothStackNavigator.Navigator>
  );
}

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={{
        tabBarActiveTintColor: "#007AFF",
        tabBarInactiveTintColor: "#999999",
        tabBarStyle: { borderTopWidth: 1, borderColor: "#E5E5E5" },
        headerShown: false,
      }}
    >
      <Tab.Screen
        name="Home"
        component={HomeStack}
        options={{ title: "Home", tabBarIcon: () => <Text>H</Text> }}
      />
      <Tab.Screen
        name="Discover"
        component={DiscoverStack}
        options={{ title: "Find People", tabBarIcon: () => <Text>D</Text> }}
      />
      <Tab.Screen
        name="Chats"
        component={ChatsStack}
        options={{ title: "Chats", tabBarIcon: () => <Text>C</Text> }}
      />
      <Tab.Screen
        name="Communities"
        component={CommunitiesStack}
        options={{ title: "Communities", tabBarIcon: () => <Text>M</Text> }}
      />
      <Tab.Screen
        name="Bluetooth"
        component={BluetoothStack}
        options={{ title: "Bluetooth", tabBarIcon: () => <Text>B</Text> }}
      />
      <Tab.Screen
        name="Profile"
        component={ProfileStack}
        options={{ title: "Profile", tabBarIcon: () => <Text>P</Text> }}
      />
    </Tab.Navigator>
  );
}

function RootNavigator() {
  const { user, isOnboardingCompleted, loginRequested, dismissLoginRequest } =
    useAuth();

  // Notification taps (Phase 5A) open the relevant conversation. When the
  // container is not ready yet (cold start, signed-out gate) the push
  // service stashes the chatId and flushes it once navigation/session are up.
  useEffect(() => {
    return registerPushTapHandler((chatId) => {
      if (!navigationRef.isReady()) {
        return false;
      }
      navigationRef.navigate("Chats", {
        screen: "ChatDetail",
        params: { chatId },
      });
      return true;
    });
  }, []);

  // Phase 7: friend-request taps open Find People where incoming
  // requests can be accepted or rejected.
  useEffect(() => {
    return registerFriendRequestTapHandler(() => {
      if (!navigationRef.isReady()) {
        return false;
      }
      navigationRef.navigate("Discover", { screen: "FindPeople" });
      return true;
    });
  }, []);

  useEffect(() => {
    if (user) {
      flushPendingPushChatTap();
      flushPendingFriendRequestTap();
    }
  }, [user]);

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
    <NavigationContainer
      ref={navigationRef}
      onReady={() => {
        flushPendingPushChatTap();
        flushPendingFriendRequestTap();
      }}
    >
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
