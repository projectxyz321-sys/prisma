import React from "react";
import { StyleSheet, Text, TextStyle } from "react-native";
import { colors } from "../../theme/colors";

export type PremiumIconName =
  | "home"
  | "discover"
  | "chats"
  | "communities"
  | "bluetooth"
  | "profile"
  | "settings"
  | "back"
  | "forward"
  | "search"
  | "send"
  | "message"
  | "user"
  | "lock"
  | "unlock"
  | "shield"
  | "star"
  | "heart"
  | "plus"
  | "check"
  | "close"
  | "edit"
  | "delete"
  | "share"
  | "download"
  | "upload"
  | "clock"
  | "bell"
  | "eye"
  | "eyeOff"
  | "info"
  | "alert"
  | "success"
  | "warning"
  | "chevronRight"
  | "chevronLeft"
  | "more"
  | "menu"
  | "grid"
  | "list"
  | "refresh"
  | "wifi"
  | "signal"
  | "battery"
  | "link"
  | "tag"
  | "people"
  | "volume"
  | "mic"
  | "camera"
  | "image"
  | "video"
  | "file"
  | "folder"
  | "trash"
  | "pin"
  | "award";

const ICON_MAP: Record<PremiumIconName, string> = {
  home: "⌂",
  discover: "🔍",
  chats: "💬",
  communities: "🏘️",
  bluetooth: "📶",
  profile: "👤",
  settings: "⚙️",
  back: "‹",
  forward: "›",
  search: "🔎",
  send: "➤",
  message: "💬",
  user: "👤",
  lock: "🔒",
  unlock: "🔓",
  shield: "🛡️",
  star: "★",
  heart: "♥",
  plus: "+",
  check: "✓",
  close: "✕",
  edit: "✎",
  delete: "🗑",
  share: "↗",
  download: "⇣",
  upload: "⇡",
  clock: "🕐",
  bell: "🔔",
  eye: "👁",
  eyeOff: "🙈",
  info: "ℹ",
  alert: "⚠",
  success: "✓",
  warning: "⚠",
  chevronRight: "›",
  chevronLeft: "‹",
  more: "•••",
  menu: "≡",
  grid: "⌇",
  list: "☰",
  refresh: "⟳",
  wifi: "📶",
  signal: "📡",
  battery: "🔋",
  link: "🔗",
  tag: "🏷",
  people: "👥",
  volume: "🔊",
  mic: "🎤",
  camera: "📷",
  image: "🖼",
  video: "🎬",
  file: "📄",
  folder: "📁",
  trash: "🗑",
  pin: "📌",
  award: "🏆",
};

interface PremiumIconProps {
  name: PremiumIconName;
  size?: number;
  color?: string;
  style?: TextStyle;
}

export default function PremiumIcon({
  name,
  size = 20,
  color,
  style,
}: PremiumIconProps) {
  return (
    <Text
      style={[
        styles.icon,
        { fontSize: size, color },
        style,
      ]}
    >
      {ICON_MAP[name]}
    </Text>
  );
}

const styles = StyleSheet.create({
  icon: {
    fontSize: 20,
    color: colors.textSecondary,
    lineHeight: 24,
    textAlignVertical: "center",
  },
});
