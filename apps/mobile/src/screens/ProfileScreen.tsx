import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import {
  api,
  ApiError,
  type AuthUser,
  type PrivacySettings,
  type ProfileVisibility,
  type VisibilityScope,
  type MediaCategory,
} from "../services/api";
import { OptionGroup } from "../components/OptionGroup";
import {
  MediaUploadCancelledError,
  pickImage,
  pickProfilePicture,
  pickVideo,
  startMediaUpload,
  type MediaUploadHandle,
  type PickedMedia,
} from "../services/mediaUpload";
import { useAuth } from "../store/AuthContext";
import { initPushNotifications } from "../services/pushNotifications";
import { useNavigation } from "@react-navigation/native";
import SignInPrompt from "../components/SignInPrompt";
import PremiumCard from "../components/ui/PremiumCard";
import PremiumButton from "../components/ui/PremiumButton";
import { colors } from "../theme/colors";
import { radii } from "../theme/radii";
import { spacing } from "../theme/spacing";
import { typography } from "../theme/typography";

const PROFILE_VISIBILITY_OPTIONS: {
  value: ProfileVisibility;
  label: string;
}[] = [
  { value: "PUBLIC", label: "Public" },
  { value: "FRIENDS", label: "Friends" },
  { value: "PRIVATE", label: "Private" },
];

const SCOPE_OPTIONS: { value: VisibilityScope; label: string }[] = [
  { value: "EVERYONE", label: "Everyone" },
  { value: "FRIENDS", label: "Friends" },
  { value: "NOBODY", label: "Nobody" },
];

export default function ProfileScreen() {
  const { user } = useAuth();
  if (!user) {
    return (
      <SignInPrompt
        title="Your profile"
        message="Sign in to view and manage your profile. You can keep browsing public posts as a guest."
      />
    );
  }
  return <ProfileScreenInner />;
}

function ProfileScreenInner() {
  const { user, logout, logoutAll } = useAuth();
  const navigation = useNavigation<any>();
  const [me, setMe] = useState<AuthUser | null>(null);
  const [privacy, setPrivacy] = useState<PrivacySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [avatarDisplayUrl, setAvatarDisplayUrl] = useState<string | null>(null);
  const [uploadingCategory, setUploadingCategory] =
    useState<MediaCategory | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(null);
  const uploadHandleRef = useRef<MediaUploadHandle | null>(null);
  const lastUploadAttemptRef = useRef<{
    picked: PickedMedia;
    category: MediaCategory;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profileResult, privacyResult] = await Promise.allSettled([
        api.getMyProfile(),
        api.getPrivacySettings(),
      ]);
      if (profileResult.status === "fulfilled") {
        setMe(profileResult.value);
        await resolveAvatarUrl(profileResult.value);
      } else {
        throw profileResult.reason;
      }
      if (privacyResult.status === "fulfilled") {
        setPrivacy(privacyResult.value);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not load your profile.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function resolveAvatarUrl(currentUser: AuthUser) {
    const currentProfile = currentUser.profile;
    if (!currentProfile) {
      setAvatarDisplayUrl(null);
      return;
    }
    if (currentProfile.avatarMediaId) {
      try {
        const access = await api.getMediaAccessUrl(
          currentProfile.avatarMediaId,
        );
        setAvatarDisplayUrl(access.url);
        return;
      } catch {
        // Fall through to the legacy avatarUrl value below.
      }
    }
    if (
      currentProfile.avatarUrl &&
      currentProfile.avatarUrl.startsWith("http")
    ) {
      setAvatarDisplayUrl(currentProfile.avatarUrl);
      return;
    }
    setAvatarDisplayUrl(null);
  }

  async function runUpload(picked: PickedMedia, category: MediaCategory) {
    lastUploadAttemptRef.current = { picked, category };
    setUploadError(null);
    setMessage(null);
    setUploadingCategory(category);
    setUploadProgress(0);
    const handle = startMediaUpload(picked, {
      category,
      visibility: "PRIVATE",
      setAsAvatar: category === "PROFILE_PICTURE",
      onProgress: setUploadProgress,
    });
    uploadHandleRef.current = handle;
    try {
      const { mediaId } = await handle.promise;
      if (category === "PROFILE_PICTURE") {
        setMessage("Profile picture updated.");
        await load();
      } else if (category === "IMAGE") {
        setMessage("Image uploaded.");
        try {
          const access = await api.getMediaAccessUrl(mediaId);
          setUploadedImageUrl(access.url);
        } catch {
          setUploadedImageUrl(null);
        }
      } else {
        setMessage("Video uploaded.");
      }
    } catch (err) {
      if (err instanceof MediaUploadCancelledError) {
        setMessage("Upload cancelled.");
      } else {
        setUploadError(
          err instanceof ApiError
            ? err.message
            : "Upload failed. Please try again.",
        );
      }
    } finally {
      uploadHandleRef.current = null;
      setUploadingCategory(null);
      setUploadProgress(0);
    }
  }

  async function handlePickAndUpload(category: MediaCategory) {
    if (uploadingCategory) return;
    let picked: PickedMedia | null;
    try {
      picked =
        category === "PROFILE_PICTURE"
          ? await pickProfilePicture()
          : category === "VIDEO"
            ? await pickVideo()
            : await pickImage();
    } catch {
      setUploadError("Could not open that file. Please try a different one.");
      return;
    }
    if (!picked) return;
    await runUpload(picked, category);
  }

  function handleRetryUpload() {
    const attempt = lastUploadAttemptRef.current;
    if (attempt && !uploadingCategory) {
      runUpload(attempt.picked, attempt.category);
    }
  }

  function handleCancelUpload() {
    uploadHandleRef.current?.cancel();
  }

  async function handleSavePrivacy() {
    if (!privacy) return;
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      const updated = await api.updatePrivacySettings(privacy);
      setPrivacy(updated);
      setMessage("Privacy settings saved.");
      if (updated.pushNotificationsEnabled) {
        void initPushNotifications();
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not save privacy settings.",
      );
    } finally {
      setSaving(false);
    }
  }

  function handleLogoutAll() {
    Alert.alert(
      "Log out of all devices?",
      "Every session will be signed out, including this one.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Log out everywhere",
          style: "destructive",
          onPress: () => {
            logoutAll();
          },
        },
      ],
    );
  }

  const profile = me?.profile ?? user?.profile ?? null;

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
    >
      <PremiumCard
        style={styles.profileCard}
        elevated={true}
        bordered={true}
        padding={spacing[5]}
      >
        {avatarDisplayUrl ? (
          <Image
            source={{ uri: avatarDisplayUrl }}
            style={styles.avatarImage}
          />
        ) : profile?.username ? (
          <View style={[styles.avatarPlaceholder, { backgroundColor: colors.primary }]}>
            <Text style={[styles.avatarPlaceholderText, { color: colors.textOnPrimary }]}>
              {profile.username.charAt(0).toUpperCase()}
            </Text>
          </View>
        ) : null}
        <Text style={styles.title}>
          {profile?.displayName || profile?.username || "Profile"}
        </Text>
        {profile?.username ? (
          <Text style={styles.subtitle}>@{profile.username}</Text>
        ) : null}
        {me?.email ? <Text style={styles.subtitle}>{me.email}</Text> : null}
        {profile?.bio ? <Text style={styles.bio}>{profile.bio}</Text> : null}
        {profile?.interests && profile.interests.length > 0 ? (
          <Text style={styles.bio}>
            Interests: {profile.interests.join(", ")}
          </Text>
        ) : null}

        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
        {message ? (
          <View style={styles.infoBox}>
            <Text style={styles.infoText}>{message}</Text>
          </View>
        ) : null}

        <Text style={styles.sectionTitle}>Media</Text>
        <PremiumButton
          variant="outline"
          onPress={() => handlePickAndUpload("PROFILE_PICTURE")}
          disabled={!!uploadingCategory}
          textStyle={styles.secondaryButtonText}
          style={styles.secondaryButton}
          accessibilityLabel="Change profile picture"
        >
          Change profile picture
        </PremiumButton>
        <PremiumButton
          variant="outline"
          onPress={() => handlePickAndUpload("IMAGE")}
          disabled={!!uploadingCategory}
          textStyle={styles.secondaryButtonText}
          style={styles.secondaryButton}
          accessibilityLabel="Upload image"
        >
          Upload image
        </PremiumButton>
        <PremiumButton
          variant="outline"
          onPress={() => handlePickAndUpload("VIDEO")}
          disabled={!!uploadingCategory}
          textStyle={styles.secondaryButtonText}
          style={styles.secondaryButton}
          accessibilityLabel="Upload video"
        >
          Upload video
        </PremiumButton>

        {uploadingCategory ? (
          <View style={styles.uploadBox}>
            <Text style={styles.uploadLabel}>
              Uploading{" "}
              {uploadingCategory === "VIDEO"
                ? "video"
                : uploadingCategory === "PROFILE_PICTURE"
                  ? "profile picture"
                  : "image"}
              ... {Math.round(uploadProgress * 100)}%
            </Text>
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${Math.round(uploadProgress * 100)}%` as `${number}%`,
                  },
                ]}
              />
            </View>
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={handleCancelUpload}
            >
              <Text style={styles.cancelButtonText}>Cancel upload</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {uploadError ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{uploadError}</Text>
            <PremiumButton
              variant="outline"
              onPress={handleRetryUpload}
              textStyle={styles.errorButtonText}
              style={styles.errorButton}
              accessibilityLabel="Retry upload"
            >
              Retry upload
            </PremiumButton>
          </View>
        ) : null}

        {uploadedImageUrl ? (
          <Image
            source={{ uri: uploadedImageUrl }}
            style={styles.uploadedImage}
          />
        ) : null}
      </PremiumCard>

      {privacy ? (
        <PremiumCard
          style={styles.privacyCard}
          elevated={true}
          bordered={true}
          padding={spacing[5]}
        >
          <Text style={styles.sectionTitle}>Privacy</Text>
          <OptionGroup
            label="Profile visibility"
            options={PROFILE_VISIBILITY_OPTIONS}
            value={privacy.profileVisibility}
            onSelect={(profileVisibility) =>
              setPrivacy((prev) =>
                prev ? { ...prev, profileVisibility } : prev
              )
            }
          />
          <OptionGroup
            label="Who can send friend requests"
            options={SCOPE_OPTIONS}
            value={privacy.friendRequestPermission}
            onSelect={(friendRequestPermission) =>
              setPrivacy((prev) =>
                prev ? { ...prev, friendRequestPermission } : prev
              )
            }
          />
          <OptionGroup
            label="Online status visibility"
            options={SCOPE_OPTIONS}
            value={privacy.onlineStatusVisibility}
            onSelect={(onlineStatusVisibility) =>
              setPrivacy((prev) =>
                prev ? { ...prev, onlineStatusVisibility } : prev
              )
            }
          />
          <OptionGroup
            label="Last seen visibility"
            options={SCOPE_OPTIONS}
            value={privacy.lastSeenVisibility}
            onSelect={(lastSeenVisibility) =>
              setPrivacy((prev) =>
                prev ? { ...prev, lastSeenVisibility } : prev
              )
            }
          />
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>
              Push notifications for new messages
            </Text>
            <Switch
              value={privacy.pushNotificationsEnabled}
              onValueChange={(pushNotificationsEnabled) =>
                setPrivacy((prev) =>
                  prev ? { ...prev, pushNotificationsEnabled } : prev
                )
              }
              disabled={saving}
              trackColor={{ false: colors.surfaceBorder, true: colors.primary }}
            />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>
              Show message previews in notifications
            </Text>
            <Switch
              value={privacy.showMessagePreview}
              onValueChange={(showMessagePreview) =>
                setPrivacy((prev) =>
                  prev ? { ...prev, showMessagePreview } : prev
                )
              }
              disabled={saving || !privacy.pushNotificationsEnabled}
              trackColor={{ false: colors.surfaceBorder, true: colors.primary }}
            />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Show me in Find People</Text>
            <Switch
              value={privacy.isDiscoverable}
              onValueChange={(isDiscoverable) =>
                setPrivacy((prev) =>
                  prev ? { ...prev, isDiscoverable } : prev
                )
              }
              disabled={saving}
              trackColor={{ false: colors.surfaceBorder, true: colors.primary }}
            />
          </View>
          <PremiumButton
            variant="primary"
            onPress={handleSavePrivacy}
            disabled={saving}
            textStyle={styles.buttonText}
            style={styles.button}
            accessibilityLabel="Save privacy settings"
          >
            {saving ? (
              <ActivityIndicator color={colors.textOnPrimary} style={styles.savingSpinner} />
            ) : (
              <Text style={styles.buttonText}>Save privacy</Text>
            )}
          </PremiumButton>
        </PremiumCard>
      ) : null}

      <PremiumButton
        variant="outline"
        onPress={() => navigation.navigate("BlockedUsers")}
        disabled={loading}
        textStyle={styles.secondaryButtonText}
        style={styles.secondaryButton}
        accessibilityLabel="Blocked users"
      >
        Blocked users
      </PremiumButton>
      {(user?.role === "ADMIN" || user?.role === "ARCHITECT") && (
        <PremiumButton
          variant="outline"
          onPress={() => navigation.navigate("AdminEntry")}
          disabled={loading}
          textStyle={styles.secondaryButtonText}
          style={styles.secondaryButton}
          accessibilityLabel="Admin Panel"
        >
          Admin Panel
        </PremiumButton>
      )}
      {user?.role === "ARCHITECT" && (
        <PremiumButton
          variant="outline"
          onPress={() => navigation.navigate("Vault")}
          disabled={loading}
          textStyle={styles.secondaryButtonText}
          style={styles.secondaryButton}
          accessibilityLabel="Architect Vault"
        >
          Architect Vault
        </PremiumButton>
      )}
      <PremiumButton
        variant="outline"
        onPress={load}
        disabled={loading}
        textStyle={styles.secondaryButtonText}
        style={styles.secondaryButton}
        accessibilityLabel="Reload profile"
      >
        Reload profile
      </PremiumButton>
      <PremiumButton
        variant="outline"
        onPress={() => logout()}
        disabled={loading}
        textStyle={styles.secondaryButtonText}
        style={styles.secondaryButton}
        accessibilityLabel="Log out"
      >
        Log out
      </PremiumButton>
      <TouchableOpacity
        style={styles.dangerButton}
        onPress={handleLogoutAll}
        disabled={loading}
      >
        <Text style={styles.dangerButtonText}>Log out of all devices</Text>
      </TouchableOpacity>

      <View style={styles.spacer} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  container: {
    paddingBottom: spacing[6],
  },
  profileCard: {
    marginBottom: spacing[5],
    alignItems: "center",
  },
  title: {
    fontSize: typography.fontSize["3xl"],
    fontWeight: typography.fontWeight.bold,
    color: colors.textPrimary,
    marginBottom: spacing[1],
  },
  subtitle: {
    fontSize: typography.fontSize.sm,
    color: colors.textSecondary,
    marginBottom: spacing[1],
  },
  bio: {
    fontSize: typography.fontSize.base,
    color: colors.textSecondary,
    marginTop: spacing[3],
    textAlign: "center",
  },
  sectionTitle: {
    fontSize: typography.fontSize.lg,
    fontWeight: typography.fontWeight.bold,
    color: colors.textPrimary,
    marginTop: spacing[5],
    marginBottom: spacing[3],
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: spacing[3],
  },
  switchLabel: {
    fontSize: typography.fontSize.base,
    color: colors.textSecondary,
    flexShrink: 1,
    paddingRight: spacing[3],
  },
  button: {
    backgroundColor: colors.primary,
    borderRadius: radii.lg,
    paddingVertical: spacing[3],
    alignItems: "center",
    marginBottom: spacing[3],
  },
  buttonText: {
    color: colors.textOnPrimary,
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
  },
  secondaryButton: {
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radii.lg,
    paddingVertical: spacing[3],
    alignItems: "center",
    marginBottom: spacing[3],
  },
  secondaryButtonText: {
    color: colors.textSecondary,
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
  },
  dangerButton: {
    borderWidth: 1,
    borderColor: colors.error,
    borderRadius: radii.lg,
    paddingVertical: spacing[3],
    alignItems: "center",
    marginBottom: spacing[3],
  },
  dangerButtonText: {
    color: colors.error,
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
  },
  errorBox: {
    backgroundColor: "rgba(248, 113, 113, 0.1)",
    borderRadius: radii.md,
    padding: spacing[3],
    marginTop: spacing[3],
  },
  errorText: {
    color: colors.error,
    fontSize: typography.fontSize.sm,
  },
  infoBox: {
    backgroundColor: "rgba(139, 92, 246, 0.1)",
    borderRadius: radii.md,
    padding: spacing[3],
    marginTop: spacing[3],
  },
  infoText: {
    color: colors.primary,
    fontSize: typography.fontSize.sm,
  },
  avatarImage: {
    width: 104,
    height: 104,
    borderRadius: 52,
    marginBottom: spacing[3],
  },
  avatarPlaceholder: {
    width: 104,
    height: 104,
    borderRadius: 52,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing[3],
  },
  avatarPlaceholderText: {
    fontSize: 36,
    fontWeight: typography.fontWeight.bold,
  },
  uploadBox: {
    marginTop: spacing[2],
    marginBottom: spacing[3],
  },
  uploadLabel: {
    fontSize: typography.fontSize.base,
    color: colors.textSecondary,
    marginBottom: spacing[2],
  },
  progressTrack: {
    height: 8,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceBorder,
    overflow: "hidden",
    marginBottom: spacing[3],
  },
  progressFill: {
    height: 8,
    backgroundColor: colors.primary,
  },
  cancelButton: {
    paddingVertical: spacing[2],
    alignItems: "center",
  },
  cancelButtonText: {
    color: colors.error,
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
  },
  errorButton: {
    marginTop: spacing[2],
  },
  errorButtonText: {
    color: colors.error,
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
  },
  uploadedImage: {
    width: "100%",
    height: 200,
    borderRadius: radii.lg,
    marginTop: spacing[3],
    marginBottom: spacing[3],
    resizeMode: "cover",
  },
  privacyCard: {
    marginBottom: spacing[5],
  },
  savingSpinner: {
    marginLeft: spacing[2],
  },
  spacer: {
    height: spacing[6],
  },
});
