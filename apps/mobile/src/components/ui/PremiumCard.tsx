import React from "react";
import { StyleSheet, View, ViewStyle } from "react-native";
import { colors } from "../../theme/colors";
import { radii } from "../../theme/radii";
import { spacing } from "../../theme/spacing";

interface PremiumCardProps {
  children: React.ReactNode;
  style?: ViewStyle;
  elevated?: boolean;
  bordered?: boolean;
  padding?: number;
}

export default function PremiumCard({
  children,
  style,
  elevated = true,
  bordered = true,
  padding = spacing[4],
}: PremiumCardProps) {
  const cardPadding = padding > 0 ? { padding } : undefined;

  return (
    <View
      style={[
        styles.container,
        elevated && styles.elevated,
        bordered && styles.bordered,
        cardPadding,
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radii.lg,
  },
  elevated: {
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 4,
  },
  bordered: {
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
});
