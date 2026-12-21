export const colors = {
  // Deep charcoal backgrounds
  background: "#0a0a0a",
  surface: "#141414",
  surfaceElevated: "#1c1c1c",
  surfaceBorder: "#27272a",

  // Violet/purple accents
  primary: "#8b5cf6",
  primaryHover: "#7c3aed",
  primaryLight: "rgba(139, 92, 246, 0.16)",
  secondary: "#a855f7",

  // Text
  textPrimary: "#f8fafc",
  textSecondary: "#a1a1aa",
  textMuted: "#71717a",
  textOnPrimary: "#ffffff",

  // Status colors
  success: "#4ade80",
  error: "#f87171",
  warning: "#fbbf24",

  // Interactive
  disabled: "#3f3f46",
  disabledText: "#52525b",

  // Gradients
  gradientStart: "#8b5cf6",
  gradientEnd: "#a855f7",
} as const;

export type ColorKey = keyof typeof colors;
