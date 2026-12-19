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
import type { MediaCategory } from "../services/api";
import { useAuth } from "../store/AuthContext";
import { initPushNotifications } from "../services/pushNotifications";
import { useNavigation } from "@react-navigation/native";
import SignInPrompt from "../components/SignInPrompt";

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
        // (Re)run push init so permission/token registration happen if the
        // user just turned pushes on. No-op when already initialized.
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
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {avatarDisplayUrl ? (
        <Image source={{ uri: avatarDisplayUrl }} style={styles.avatarImage} />
      ) : profile?.username ? (
        <View style={styles.avatarPlaceholder}>
          <Text style={styles.avatarPlaceholderText}>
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
      <TouchableOpacity
        style={styles.secondaryButton}
        onPress={() => handlePickAndUpload("PROFILE_PICTURE")}
        disabled={!!uploadingCategory}
      >
        <Text style={styles.secondaryButtonText}>Change profile picture</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.secondaryButton}
        onPress={() => handlePickAndUpload("IMAGE")}
        disabled={!!uploadingCategory}
      >
        <Text style={styles.secondaryButtonText}>Upload image</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.secondaryButton}
        onPress={() => handlePickAndUpload("VIDEO")}
        disabled={!!uploadingCategory}
      >
        <Text style={styles.secondaryButtonText}>Upload video</Text>
      </TouchableOpacity>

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
            style={styles.dangerButton}
            onPress={handleCancelUpload}
          >
            <Text style={styles.dangerButtonText}>Cancel upload</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {uploadError ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{uploadError}</Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={handleRetryUpload}
          >
            <Text style={styles.retryButtonText}>Retry upload</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {uploadedImageUrl ? (
        <Image
          source={{ uri: uploadedImageUrl }}
          style={styles.uploadedImage}
        />
      ) : null}

      {privacy ? (
        <>
          <Text style={styles.sectionTitle}>Privacy</Text>
          <OptionGroup
            label="Profile visibility"
            options={PROFILE_VISIBILITY_OPTIONS}
            value={privacy.profileVisibility}
            onSelect={(profileVisibility) =>
              setPrivacy((prev) =>
                prev ? { ...prev, profileVisibility } : prev,
              )
            }
          />
          <OptionGroup
            label="Who can send friend requests"
            options={SCOPE_OPTIONS}
            value={privacy.friendRequestPermission}
            onSelect={(friendRequestPermission) =>
              setPrivacy((prev) =>
                prev ? { ...prev, friendRequestPermission } : prev,
              )
            }
          />
          <OptionGroup
            label="Online status visibility"
            options={SCOPE_OPTIONS}
            value={privacy.onlineStatusVisibility}
            onSelect={(onlineStatusVisibility) =>
              setPrivacy((prev) =>
                prev ? { ...prev, onlineStatusVisibility } : prev,
              )
            }
          />
          <OptionGroup
            label="Last seen visibility"
            options={SCOPE_OPTIONS}
            value={privacy.lastSeenVisibility}
            onSelect={(lastSeenVisibility) =>
              setPrivacy((prev) =>
                prev ? { ...prev, lastSeenVisibility } : prev,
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
                  prev ? { ...prev, pushNotificationsEnabled } : prev,
                )
              }
              disabled={saving}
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
                  prev ? { ...prev, showMessagePreview } : prev,
                )
              }
              disabled={saving || !privacy.pushNotificationsEnabled}
            />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Show me in Find People</Text>
            <Switch
              value={privacy.isDiscoverable}
              onValueChange={(isDiscoverable) =>
                setPrivacy((prev) =>
                  prev ? { ...prev, isDiscoverable } : prev,
                )
              }
              disabled={saving}
            />
          </View>
          <TouchableOpacity
            style={[styles.button, saving && styles.buttonDisabled]}
            onPress={handleSavePrivacy}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.buttonText}>Save privacy</Text>
            )}
          </TouchableOpacity>
        </>
      ) : null}

      <TouchableOpacity
        style={styles.secondaryButton}
        onPress={() => navigation.navigate("BlockedUsers")}
        disabled={loading}
      >
        <Text style={styles.secondaryButtonText}>Blocked users</Text>
      </TouchableOpacity>
      {(user?.role === "ADMIN" || user?.role === "ARCHITECT") && (
        <TouchableOpacity
          style={styles.secondaryButton}
          onPress={() => navigation.navigate("AdminEntry")}
          disabled={loading}
        >
          <Text style={styles.secondaryButtonText}>Admin Panel</Text>
        </TouchableOpacity>
      )}
      {user?.role === "ARCHITECT" && (
        <TouchableOpacity
          style={styles.secondaryButton}
          onPress={() => navigation.navigate("Vault")}
          disabled={loading}
        >
          <Text style={styles.secondaryButtonText}>Architect Vault</Text>
        </TouchableOpacity>
      )}
      <TouchableOpacity
        style={styles.secondaryButton}
        onPress={load}
        disabled={loading}
      >
        <Text style={styles.secondaryButtonText}>Reload profile</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.secondaryButton}
        onPress={() => logout()}
        disabled={loading}
      >
        <Text style={styles.secondaryButtonText}>Log out</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.dangerButton}
        onPress={handleLogoutAll}
        disabled={loading}
      >
        <Text style={styles.dangerButtonText}>Log out of all devices</Text>
      </TouchableOpacity>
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
    padding: 24,
  },
  title: {
    fontSize: 28,
    fontWeight: "bold",
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 15,
    color: "#666666",
    marginBottom: 4,
  },
  bio: {
    fontSize: 16,
    color: "#333333",
    marginTop: 12,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: "bold",
    marginTop: 28,
    marginBottom: 16,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
  },
  switchLabel: {
    fontSize: 16,
    color: "#333333",
    flexShrink: 1,
    paddingRight: 12,
  },
  button: {
    backgroundColor: "#007AFF",
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: "center",
    marginBottom: 12,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "600",
  },
  secondaryButton: {
    borderWidth: 1,
    borderColor: "#007AFF",
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: "center",
    marginBottom: 12,
  },
  secondaryButtonText: {
    color: "#007AFF",
    fontSize: 16,
    fontWeight: "600",
  },
  dangerButton: {
    borderWidth: 1,
    borderColor: "#B3261E",
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: "center",
    marginBottom: 12,
  },
  dangerButtonText: {
    color: "#B3261E",
    fontSize: 16,
    fontWeight: "600",
  },
  errorBox: {
    backgroundColor: "#FDECEC",
    borderRadius: 8,
    padding: 12,
    marginTop: 16,
  },
  errorText: {
    color: "#B3261E",
    fontSize: 14,
  },
  infoBox: {
    backgroundColor: "#EAF4FF",
    borderRadius: 8,
    padding: 12,
    marginTop: 16,
  },
  infoText: {
    color: "#0057B8",
    fontSize: 14,
  },
  avatarImage: {
    width: 96,
    height: 96,
    borderRadius: 48,
    marginBottom: 16,
  },
  avatarPlaceholder: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: "#EAF4FF",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  avatarPlaceholderText: {
    fontSize: 36,
    fontWeight: "bold",
    color: "#007AFF",
  },
  uploadBox: {
    marginTop: 4,
    marginBottom: 12,
  },
  uploadLabel: {
    fontSize: 15,
    color: "#333333",
    marginBottom: 8,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: "#E5E5E5",
    overflow: "hidden",
    marginBottom: 12,
  },
  progressFill: {
    height: 8,
    backgroundColor: "#007AFF",
  },
  retryButton: {
    marginTop: 8,
  },
  retryButtonText: {
    color: "#B3261E",
    fontSize: 15,
    fontWeight: "600",
  },
  uploadedImage: {
    width: "100%",
    height: 200,
    borderRadius: 8,
    marginTop: 12,
    marginBottom: 12,
    resizeMode: "cover",
  },
});
