import React from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from "react-native";
import { colors } from "../../theme/colors";
import { radii } from "../../theme/radii";
import { spacing } from "../../theme/spacing";
import { typography } from "../../theme/typography";

export type StateBlockType = "loading" | "empty" | "error";

interface StateBlockProps {
  type: StateBlockType;
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onActionPress?: () => void;
  style?: ViewStyle;
}

export default function StateBlock({
  type,
  title,
  subtitle,
  actionLabel,
  onActionPress,
  style,
}: StateBlockProps) {
  const iconMap: Record<StateBlockType, string> = {
    loading: "",
    empty: "●●●",
    error: "⚠",
  };

  return (
    <View style={[styles.container, style]}>
      {type === "loading" ? (
        <ActivityIndicator size="large" color={colors.primary} />
      ) : (
        <Text style={styles.icon}>{iconMap[type]}</Text>
      )}
      <Text style={styles.title}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      {actionLabel && onActionPress ? (
        <TouchableOpacity onPress={onActionPress} style={styles.action}>
          <Text style={styles.actionText}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing[8],
  },
  icon: {
    fontSize: 48,
    marginBottom: spacing[5],
    color: colors.textMuted,
  },
  title: {
    fontSize: typography.fontSize.xl,
    fontWeight: typography.fontWeight.bold,
    color: colors.textPrimary,
    marginBottom: spacing[2],
    textAlign: "center",
  },
  subtitle: {
    fontSize: typography.fontSize.base,
    color: colors.textSecondary,
    marginBottom: spacing[6],
    textAlign: "center",
  },
  action: {
    backgroundColor: colors.primary,
    borderRadius: radii.lg,
    paddingHorizontal: spacing[6],
    paddingVertical: spacing[4],
  },
  actionText: {
    color: colors.textOnPrimary,
    fontWeight: typography.fontWeight.semibold,
    fontSize: typography.fontSize.base,
  },
});
