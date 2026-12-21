import React from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import PremiumIcon, {
  type PremiumIconName,
} from "./PremiumIcon";
import { colors } from "../../theme/colors";
import { radii } from "../../theme/radii";
import { spacing } from "../../theme/spacing";
import { typography } from "../../theme/typography";

interface TabConfig {
  routeName: string;
  icon: PremiumIconName;
  label: string;
}

const TABS: TabConfig[] = [
  { routeName: "Home", icon: "home", label: "Home" },
  { routeName: "Discover", icon: "discover", label: "Find People" },
  { routeName: "Chats", icon: "chats", label: "Chats" },
  { routeName: "Communities", icon: "communities", label: "Communities" },
  { routeName: "Bluetooth", icon: "bluetooth", label: "Bluetooth" },
  { routeName: "Profile", icon: "profile", label: "Profile" },
];

export default function PremiumTabBar({
  state,
  navigation,
}: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const focusedRoute = state.routes[state.index];
  const barHeight = 58 + insets.bottom;

  return (
    <View style={[styles.bar, { height: barHeight }]}>
      {TABS.map((tab) => {
        const isFocused = focusedRoute.name === tab.routeName;
        const handlePress = () => {
          navigation.navigate(tab.routeName);
        };
        const active = isFocused;
        return (
          <Pressable
            key={tab.routeName}
            onPress={handlePress}
            style={styles.tab}
            accessibilityRole="button"
            accessibilityState={{ selected: isFocused }}
            accessibilityLabel={tab.label}
          >
            <View style={[styles.iconWrap, active && styles.iconWrapActive]}>
              <PremiumIcon
                name={tab.icon}
                size={22}
                color={isFocused ? colors.primary : colors.textMuted}
              />
            </View>
            <Text
              style={[
                styles.label,
                { color: isFocused ? colors.primary : colors.textMuted },
              ]}
            >
              {tab.label}
            </Text>
            <View
              style={[styles.dot, active && styles.dotActive]}
              pointerEvents="none"
            />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceBorder,
    paddingHorizontal: spacing[2],
  },
  tab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: spacing[2],
    minHeight: 52,
  },
  iconWrap: {
    width: 40,
    height: 26,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.full,
    marginBottom: spacing[1],
  },
  iconWrapActive: {
    backgroundColor: "rgba(139, 92, 246, 0.12)",
  },
  label: {
    fontSize: typography.fontSize.xs,
    fontWeight: typography.fontWeight.semibold,
    letterSpacing: 0.2,
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    marginTop: spacing[1],
    opacity: 0,
  },
  dotActive: {
    opacity: 1,
    backgroundColor: colors.primary,
  },
});
