/**
 * Shared visual tokens. Colours meet WCAG AA on the surfaces they are used on;
 * status is always also shown as text, never colour alone.
 */
export const colors = {
  background: "#f8fafc",
  surface: "#ffffff",
  border: "#dbe4ee",
  ink: "#0f172a",
  inkMuted: "#475569",
  inkSoft: "#64748b",
  primary: "#0f766e",
  primaryDark: "#115e59",
  primarySoft: "#ccfbf1",
  amber: "#b45309",
  amberInk: "#78350f",
  amberSoft: "#fffbeb",
  danger: "#b91c1c",
  dangerDark: "#991b1b",
  dangerSoft: "#fef2f2",
  success: "#15803d",
  successSoft: "#f0fdf4",
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  pill: 999,
} as const;

export const typography = {
  hero: 32,
  title: 26,
  subtitle: 20,
  body: 17,
  small: 15,
  caption: 13,
} as const;
