export const radii = {
  sm: 6,
  base: 10,
  md: 14,
  lg: 18,
  xl: 24,
  full: 9999,
} as const;

export type RadiusKey = keyof typeof radii;
