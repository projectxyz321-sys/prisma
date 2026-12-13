import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  api,
  ApiError,
  type CreateProfilePayload,
  type ProfileVisibility,
  type UpdateProfilePayload,
  type VisibilityScope,
} from '../services/api';
import { OptionGroup } from '../components/OptionGroup';
import { useAuth } from '../store/AuthContext';

const PROFILE_VISIBILITY_OPTIONS: { value: ProfileVisibility; label: string }[] = [
  { value: 'PUBLIC', label: 'Public' },
  { value: 'FRIENDS', label: 'Friends' },
  { value: 'PRIVATE', label: 'Private' },
];

const SCOPE_OPTIONS: { value: VisibilityScope; label: string }[] = [
  { value: 'EVERYONE', label: 'Everyone' },
  { value: 'FRIENDS', label: 'Friends' },
  { value: 'NOBODY', label: 'Nobody' },
];

const USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,30}$/;
const MAX_INTERESTS = 20;

function normalizeInterest(value: string): string {
  return value.trim();
}

export default function OnboardingScreen() {
  const { user, refreshUser } = useAuth();
  const existingProfile = user?.profile ?? null;

  const [step, setStep] = useState(0);
  const [username, setUsername] = useState(existingProfile?.username ?? '');
  const [displayName, setDisplayName] = useState(existingProfile?.displayName ?? '');
  const [bio, setBio] = useState(existingProfile?.bio ?? '');
  const [gender, setGender] = useState(existingProfile?.gender ?? '');
  const [location, setLocation] = useState(existingProfile?.location ?? '');
  const [interestInput, setInterestInput] = useState('');
  const [interests, setInterests] = useState<string[]>(existingProfile?.interests ?? []);
  const [profileVisibility, setProfileVisibility] = useState<ProfileVisibility>(
    existingProfile?.profileVisibility ?? 'PUBLIC',
  );
  const [friendRequestPermission, setFriendRequestPermission] = useState<VisibilityScope>(
    existingProfile?.friendRequestPermission ?? 'EVERYONE',
  );
  const [onlineStatusVisibility, setOnlineStatusVisibility] = useState<VisibilityScope>(
    existingProfile?.onlineStatusVisibility ?? 'EVERYONE',
  );
  const [lastSeenVisibility, setLastSeenVisibility] = useState<VisibilityScope>(
    existingProfile?.lastSeenVisibility ?? 'EVERYONE',
  );

  const [usernameCheck, setUsernameCheck] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalizedUsername = username.trim().toLowerCase();
  const isUnchangedUsername =
    !!existingProfile && normalizedUsername === existingProfile.username.toLowerCase();

  function handleUsernameChange(text: string) {
    setUsername(text);
    setUsernameCheck(null);
    setError(null);
  }

  async function checkUsernameAvailability(): Promise<boolean> {
    if (!USERNAME_PATTERN.test(username.trim())) {
      setUsernameCheck('Username must be 3-30 characters: letters, numbers, or underscores.');
      return false;
    }
    if (isUnchangedUsername) {
      setUsernameCheck('This is your current username.');
      return true;
    }
    try {
      const result = await api.checkUsername(username.trim());
      if (result.available) {
        setUsernameCheck(`@${normalizedUsername} is available.`);
        return true;
      }
      setUsernameCheck('That username is taken or reserved. Try another one.');
      return false;
    } catch (err) {
      setUsernameCheck(err instanceof ApiError ? err.message : 'Could not check username availability.');
      return false;
    }
  }

  async function handleContinueFromBasics() {
    setError(null);
    const available = await checkUsernameAvailability();
    if (available) {
      setStep(1);
    }
  }

  function handleAddInterest() {
    setError(null);
    const value = normalizeInterest(interestInput);
    if (!value) return;
    if (value.length > 30) {
      setError('Interests must be 30 characters or fewer.');
      return;
    }
    if (interests.length >= MAX_INTERESTS) {
      setError(`You can add up to ${MAX_INTERESTS} interests.`);
      return;
    }
    const alreadyAdded = interests.some((item) => item.toLowerCase() === value.toLowerCase());
    if (!alreadyAdded) {
      setInterests((prev) => [...prev, value]);
    }
    setInterestInput('');
  }

  function handleRemoveInterest(interest: string) {
    setInterests((prev) => prev.filter((item) => item !== interest));
  }

  function optionalText(value: string): string | undefined {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }

  async function handleFinish() {
    setError(null);
    setLoading(true);
    try {
      const profilePayload: CreateProfilePayload & UpdateProfilePayload = {
        username: username.trim(),
        displayName: optionalText(displayName),
        bio: optionalText(bio),
        gender: optionalText(gender),
        location: optionalText(location),
      };

      if (existingProfile) {
        await api.updateProfile(profilePayload);
      } else {
        try {
          await api.createProfile(profilePayload);
        } catch (err) {
          // Account may already have a profile from an earlier partial attempt.
          if (err instanceof ApiError && err.status === 409 && /already exists/i.test(err.message)) {
            await api.updateProfile(profilePayload);
          } else {
            throw err;
          }
        }
      }

      await api.completeOnboarding({
        interests,
        profileVisibility,
        friendRequestPermission,
        onlineStatusVisibility,
        lastSeenVisibility,
      });

      await refreshUser();
      // App-level auth gating now switches to the main tabs.
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not finish onboarding. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Text style={styles.stepLabel}>Step {step + 1} of 3</Text>

        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {step === 0 ? (
          <>
            <Text style={styles.title}>Create your profile</Text>
            <Text style={styles.subtitle}>Pick a username and tell people a little about you.</Text>

            <Text style={styles.label}>Username *</Text>
            <TextInput
              style={styles.input}
              value={username}
              onChangeText={handleUsernameChange}
              placeholder="johndoe"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!loading}
            />
            <Text style={styles.hint}>3-30 characters: letters, numbers, or underscores.</Text>
            {usernameCheck ? <Text style={styles.checkText}>{usernameCheck}</Text> : null}
            <TouchableOpacity style={styles.linkButton} onPress={checkUsernameAvailability} disabled={loading}>
              <Text style={styles.linkText}>Check availability</Text>
            </TouchableOpacity>

            <Text style={styles.label}>Display name</Text>
            <TextInput
              style={styles.input}
              value={displayName}
              onChangeText={setDisplayName}
              placeholder="John Doe"
              editable={!loading}
            />

            <Text style={styles.label}>Bio</Text>
            <TextInput
              style={[styles.input, styles.multilineInput]}
              value={bio}
              onChangeText={setBio}
              placeholder="A few words about you"
              multiline
              editable={!loading}
            />

            <Text style={styles.label}>Gender (optional)</Text>
            <TextInput
              style={styles.input}
              value={gender}
              onChangeText={setGender}
              placeholder="Optional"
              editable={!loading}
            />

            <Text style={styles.label}>Location (optional)</Text>
            <TextInput
              style={styles.input}
              value={location}
              onChangeText={setLocation}
              placeholder="Optional"
              editable={!loading}
            />

            <TouchableOpacity style={styles.button} onPress={handleContinueFromBasics} disabled={loading}>
              <Text style={styles.buttonText}>Continue</Text>
            </TouchableOpacity>
          </>
        ) : null}

        {step === 1 ? (
          <>
            <Text style={styles.title}>Your interests</Text>
            <Text style={styles.subtitle}>
              Add up to {MAX_INTERESTS} interests (optional). You can skip this step.
            </Text>

            <Text style={styles.label}>Add an interest</Text>
            <View style={styles.inlineRow}>
              <TextInput
                style={[styles.input, styles.inlineInput]}
                value={interestInput}
                onChangeText={setInterestInput}
                placeholder="e.g. Music"
                editable={!loading}
                onSubmitEditing={handleAddInterest}
              />
              <TouchableOpacity style={styles.inlineButton} onPress={handleAddInterest} disabled={loading}>
                <Text style={styles.inlineButtonText}>Add</Text>
              </TouchableOpacity>
            </View>

            {interests.length > 0 ? (
              <View style={styles.chipsRow}>
                {interests.map((interest) => (
                  <TouchableOpacity
                    key={interest}
                    style={styles.chip}
                    onPress={() => handleRemoveInterest(interest)}
                    disabled={loading}
                  >
                    <Text style={styles.chipText}>
                      {interest} <Text style={styles.chipRemove}>x</Text>
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : (
              <Text style={styles.hint}>No interests added yet.</Text>
            )}

            <View style={styles.navRow}>
              <TouchableOpacity style={styles.secondaryButton} onPress={() => setStep(0)} disabled={loading}>
                <Text style={styles.secondaryButtonText}>Back</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.button} onPress={() => setStep(2)} disabled={loading}>
                <Text style={styles.buttonText}>Continue</Text>
              </TouchableOpacity>
            </View>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <Text style={styles.title}>Privacy preferences</Text>
            <Text style={styles.subtitle}>Choose who can see your profile and presence.</Text>

            <OptionGroup
              label="Profile visibility"
              options={PROFILE_VISIBILITY_OPTIONS}
              value={profileVisibility}
              onSelect={setProfileVisibility}
            />
            <OptionGroup
              label="Who can send friend requests"
              options={SCOPE_OPTIONS}
              value={friendRequestPermission}
              onSelect={setFriendRequestPermission}
            />
            <OptionGroup
              label="Online status visibility"
              options={SCOPE_OPTIONS}
              value={onlineStatusVisibility}
              onSelect={setOnlineStatusVisibility}
            />
            <OptionGroup
              label="Last seen visibility"
              options={SCOPE_OPTIONS}
              value={lastSeenVisibility}
              onSelect={setLastSeenVisibility}
            />

            <View style={styles.navRow}>
              <TouchableOpacity style={styles.secondaryButton} onPress={() => setStep(1)} disabled={loading}>
                <Text style={styles.secondaryButtonText}>Back</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.button, loading && styles.buttonDisabled]}
                onPress={handleFinish}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.buttonText}>Finish</Text>
                )}
              </TouchableOpacity>
            </View>
          </>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  container: {
    flexGrow: 1,
    padding: 24,
  },
  stepLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#007AFF',
    marginBottom: 12,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    color: '#666666',
    marginBottom: 24,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: '#CCCCCC',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
    marginBottom: 8,
    backgroundColor: '#FFFFFF',
  },
  multilineInput: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  hint: {
    fontSize: 13,
    color: '#888888',
    marginBottom: 12,
  },
  checkText: {
    fontSize: 14,
    color: '#333333',
    marginBottom: 4,
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 16,
  },
  inlineInput: {
    flex: 1,
    marginBottom: 0,
  },
  inlineButton: {
    backgroundColor: '#007AFF',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  inlineButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 24,
  },
  chip: {
    backgroundColor: '#EAF4FF',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipText: {
    color: '#0057B8',
    fontSize: 14,
  },
  chipRemove: {
    fontWeight: 'bold',
  },
  navRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },
  button: {
    flex: 1,
    backgroundColor: '#007AFF',
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  secondaryButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#007AFF',
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
  },
  secondaryButtonText: {
    color: '#007AFF',
    fontSize: 16,
    fontWeight: '600',
  },
  linkButton: {
    paddingVertical: 8,
    marginBottom: 12,
  },
  linkText: {
    color: '#007AFF',
    fontSize: 15,
    fontWeight: '600',
  },
  errorBox: {
    backgroundColor: '#FDECEC',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  errorText: {
    color: '#B3261E',
    fontSize: 14,
  },
});
