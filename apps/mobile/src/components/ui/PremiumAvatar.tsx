import React from "react";
import { Image, StyleSheet, Text, View, ViewStyle } from "react-native";
import { colors } from "../../theme/colors";
import { radii } from "../../theme/radii";

interface PremiumAvatarProps {
  uri?: string | null;
  name?: string | null;
  size?: number;
  isOnline?: boolean;
  showOnlineDot?: boolean;
  style?: ViewStyle;
}

export default function PremiumAvatar({
  uri,
  name,
  size = 44,
  isOnline = false,
  showOnlineDot = false,
  style,
}: PremiumAvatarProps) {
  const initials = (name ?? "?")
    .split(" ")
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <View style={[styles.wrapper, { width: size, height: size }, style]}>
      {uri ? (
        <Image
          source={{ uri }}
          style={[styles.image, { width: size, height: size, borderRadius: size / 2 }]}
        />
      ) : (
        <View
          style={[
            styles.fallback,
            { width: size, height: size, borderRadius: size / 2 },
          ]}
        >
          <Text style={[styles.initials, { fontSize: Math.max(12, size * 0.38) }]}>
            {initials || "?"}
          </Text>
        </View>
      )}
      {showOnlineDot ? (
        <View
          style={[
            styles.dot,
            {
              backgroundColor: isOnline ? colors.success : colors.textMuted,
              width: Math.max(10, size * 0.28),
              height: Math.max(10, size * 0.28),
              borderRadius: Math.max(5, size * 0.14),
              right: 0,
              bottom: 0,
            },
          ]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: "relative",
  },
  image: {
    borderRadius: radii.full,
  },
  fallback: {
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.full,
  },
  initials: {
    color: colors.textOnPrimary,
    fontWeight: "700",
  },
  dot: {
    position: "absolute",
    borderWidth: 2,
    borderColor: colors.surfaceElevated,
  },
});
