import React from "react";
import { Pressable, StyleProp, StyleSheet, Text, TextStyle, ViewStyle } from "react-native";
import { colors } from "../../theme/colors";
import { radii } from "../../theme/radii";
import { spacing } from "../../theme/spacing";
import { typography } from "../../theme/typography";

export type PremiumButtonVariant = "primary" | "outline" | "ghost";

interface PremiumButtonProps {
  children: React.ReactNode;
  onPress?: () => void;
  variant?: PremiumButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  fullWidth?: boolean;
  accessibilityLabel?: string;
}

export default function PremiumButton({
  children,
  onPress,
  variant = "primary",
  disabled = false,
  loading = false,
  style,
  textStyle,
  fullWidth = false,
  accessibilityLabel,
}: PremiumButtonProps) {
  const isDisabled = disabled || loading;

  let variantStyle: StyleProp<ViewStyle>;
  let textVariantStyle: StyleProp<TextStyle>;

  if (variant === "primary") {
    variantStyle = isDisabled ? styles.primaryDisabled : styles.primary;
    textVariantStyle = styles.textPrimary;
  } else if (variant === "outline") {
    variantStyle = isDisabled ? styles.outlineDisabled : styles.outline;
    textVariantStyle = styles.textPrimary;
  } else {
    variantStyle = isDisabled ? styles.ghostDisabled : styles.ghost;
    textVariantStyle = styles.textGhost;
  }

  return (
    <Pressable
      onPress={isDisabled ? undefined : onPress}
      disabled={isDisabled}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.base,
        fullWidth ? styles.fullWidth : undefined,
        style,
        variantStyle,
      ]}
      android_ripple={{
        color: "rgba(255, 255, 255, 0.1)",
        borderless: true,
      }}
    >
      <Text
        style={[
          styles.text,
          textVariantStyle,
          textStyle,
        ]}
      >
        {loading ? "•" : children}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radii.lg,
    paddingVertical: spacing[4],
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
  },
  fullWidth: {
    width: "100%",
  },
  text: {
    fontWeight: typography.fontWeight.semibold,
    fontSize: typography.fontSize.base,
    textAlign: "center",
  },
  primary: {
    backgroundColor: colors.primary,
  },
  primaryDisabled: {
    backgroundColor: colors.disabled,
  },
  textPrimary: {
    color: colors.textOnPrimary,
  },
  outline: {
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: "transparent",
  },
  outlineDisabled: {
    borderColor: colors.disabled,
    backgroundColor: "transparent",
  },
  ghost: {
    backgroundColor: "transparent",
  },
  ghostDisabled: {
    opacity: 0.5,
  },
  textGhost: {
    color: colors.primary,
  },
});
