import { Platform } from 'react-native';

export type ProfileVisibility = 'PUBLIC' | 'FRIENDS' | 'PRIVATE';
export type VisibilityScope = 'EVERYONE' | 'FRIENDS' | 'NOBODY';

export interface Profile {
  id: string;
  userId: string;
  username: string;
  displayName: string | null;
  bio: string | null;
  avatarUrl: string | null;
  gender: string | null;
  location: string | null;
  isLocationPublic: boolean;
  isGenderPublic: boolean;
  isEmailPublic: boolean;
  interests: string[];
  avatarMediaId: string | null;
  profileVisibility: ProfileVisibility;
  friendRequestPermission: VisibilityScope;
  onlineStatusVisibility: VisibilityScope;
  lastSeenVisibility: VisibilityScope;
  onboardingCompletedAt: string | null;
  membership: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthUser {
  id: string;
  email: string;
  isEmailVerified: boolean;
  is18Plus: boolean;
  birthYear: number | null;
  role: string;
  isActive: boolean;
  isBanned: boolean;
  lastSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
  profile?: Profile | null;
}

export interface PrivacySettings {
  profileVisibility: ProfileVisibility;
  friendRequestPermission: VisibilityScope;
  onlineStatusVisibility: VisibilityScope;
  lastSeenVisibility: VisibilityScope;
}

export type MediaCategory = 'PROFILE_PICTURE' | 'IMAGE' | 'VIDEO';
export type MediaVisibility = 'PUBLIC' | 'FRIENDS' | 'PRIVATE';

export interface MediaRecord {
  id: string;
  ownerId: string;
  key: string;
  category: MediaCategory;
  visibility: MediaVisibility;
  mimeType: string;
  sizeBytes: number;
  originalFileName: string | null;
  setAsAvatar: boolean;
  status: 'PENDING_UPLOAD' | 'READY' | 'FAILED' | 'DELETED';
  confirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InitiateMediaUploadPayload {
  category: MediaCategory;
  mimeType: string;
  sizeBytes: number;
  fileName?: string;
  visibility?: MediaVisibility;
  setAsAvatar?: boolean;
}

export interface InitiateMediaUploadResponse {
  mediaId: string;
  key: string;
  uploadUrl: string;
  expiresInSeconds: number;
  requiredHeaders: { 'Content-Type': string };
  category: MediaCategory;
  mimeType: string;
  sizeBytes: number;
  status: string;
}

export interface MediaAccessUrlResponse {
  url: string;
  expiresInSeconds: number;
  mediaId: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResponse extends AuthTokens {
  user: AuthUser;
}

export interface CreateProfilePayload {
  username: string;
  displayName?: string;
  bio?: string;
  avatarUrl?: string;
  gender?: string;
  location?: string;
  isLocationPublic?: boolean;
  isGenderPublic?: boolean;
  interests?: string[];
}

export interface UpdateProfilePayload {
  username?: string;
  displayName?: string;
  bio?: string;
  avatarUrl?: string;
  gender?: string;
  location?: string;
  isLocationPublic?: boolean;
  isGenderPublic?: boolean;
  isEmailPublic?: boolean;
  interests?: string[];
}

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function resolveBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL as string | undefined;
  if (fromEnv && fromEnv.trim().length > 0) {
    return fromEnv.replace(/\/+$/, '');
  }
  // Android emulator reaches the host via 10.0.2.2; iOS simulator / web use localhost.
  // On a physical device, set EXPO_PUBLIC_API_URL to the dev machine's LAN IP.
  const host = Platform.OS === 'android' ? '10.0.2.2' : 'localhost';
  return `http://${host}:3000`;
}

export const API_BASE_URL = resolveBaseUrl();

let accessToken: string | null = null;
let refreshToken: string | null = null;
let tokenListener: ((access: string | null, refresh: string | null) => void) | null = null;

export function registerTokenListener(
  listener: ((access: string | null, refresh: string | null) => void) | null,
): void {
  tokenListener = listener;
}

export function setApiTokens(access: string | null, refresh: string | null): void {
  accessToken = access;
  refreshToken = refresh;
}

export function clearApiTokens(): void {
  accessToken = null;
  refreshToken = null;
}

function notifyTokensChanged(): void {
  if (tokenListener) {
    tokenListener(accessToken, refreshToken);
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  auth?: boolean;
}

function extractErrorMessage(data: any, fallback: string): string {
  if (data && typeof data === 'object') {
    const message = (data as { message?: unknown }).message;
    if (typeof message === 'string' && message.length > 0) return message;
    if (Array.isArray(message) && message.length > 0) return message.join(', ');
  }
  return fallback;
}

async function parseBody(response: Response): Promise<any> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function refreshTokensOnce(): Promise<boolean> {
  if (!refreshToken) return false;
  try {
    const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    const data = await parseBody(response);
    if (!response.ok || !data?.accessToken || !data?.refreshToken) {
      clearApiTokens();
      notifyTokensChanged();
      return false;
    }
    accessToken = data.accessToken as string;
    refreshToken = data.refreshToken as string;
    notifyTokensChanged();
    return true;
  } catch {
    clearApiTokens();
    notifyTokensChanged();
    return false;
  }
}

async function request<T>(path: string, options: RequestOptions = {}, isRetry = false): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.auth && accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Could not reach the server. Check that the backend is running and the API URL is correct.');
  }

  const data = await parseBody(response);

  if (response.status === 401 && options.auth && !isRetry && refreshToken) {
    const refreshed = await refreshTokensOnce();
    if (refreshed) {
      return request<T>(path, options, true);
    }
  }

  if (!response.ok) {
    throw new ApiError(response.status, extractErrorMessage(data, `Request failed (${response.status}).`));
  }

  return data as T;
}

export const api = {
  async health(): Promise<{ status: string }> {
    return request<{ status: string }>('/health');
  },

  async sendOtp(email: string): Promise<{ message: string }> {
    return request<{ message: string }>('/auth/send-otp', {
      method: 'POST',
      body: { email },
    });
  },

  async verifyOtp(payload: {
    email: string;
    otp: string;
    is18Plus?: boolean;
    birthYear?: number;
  }): Promise<AuthResponse> {
    return request<AuthResponse>('/auth/verify-otp', {
      method: 'POST',
      body: payload,
    });
  },

  async refreshTokens(token: string): Promise<AuthTokens> {
    return request<AuthTokens>('/auth/refresh', {
      method: 'POST',
      body: { refreshToken: token },
    });
  },

  async logout(): Promise<{ message: string }> {
    return request<{ message: string }>('/auth/logout', {
      method: 'POST',
      auth: true,
      body: { refreshToken: refreshToken ?? undefined },
    });
  },

  async logoutAll(): Promise<{ message: string }> {
    return request<{ message: string }>('/auth/logout-all', {
      method: 'POST',
      auth: true,
    });
  },

  async me(): Promise<AuthUser> {
    return request<AuthUser>('/auth/me', { auth: true });
  },

  async checkUsername(username: string): Promise<{ available: boolean }> {
    return request<{ available: boolean }>('/users/check-username', {
      method: 'POST',
      body: { username },
    });
  },

  async getMyProfile(): Promise<AuthUser> {
    return request<AuthUser>('/users/me', { auth: true });
  },

  async getProfileByUsername(username: string): Promise<any> {
    return request<any>(`/users/profile/${encodeURIComponent(username)}`, { auth: true });
  },

  async createProfile(payload: CreateProfilePayload): Promise<Profile> {
    return request<Profile>('/users/profile', {
      method: 'POST',
      auth: true,
      body: payload,
    });
  },

  async updateProfile(payload: UpdateProfilePayload): Promise<Profile> {
    return request<Profile>('/users/profile', {
      method: 'PATCH',
      auth: true,
      body: payload,
    });
  },

  async getPrivacySettings(): Promise<PrivacySettings> {
    return request<PrivacySettings>('/users/me/privacy', { auth: true });
  },

  async updatePrivacySettings(payload: Partial<PrivacySettings>): Promise<PrivacySettings> {
    return request<PrivacySettings>('/users/me/privacy', {
      method: 'PATCH',
      auth: true,
      body: payload,
    });
  },

  async initiateMediaUpload(payload: InitiateMediaUploadPayload): Promise<InitiateMediaUploadResponse> {
    return request<InitiateMediaUploadResponse>('/media/initiate', {
      method: 'POST',
      auth: true,
      body: payload,
    });
  },

  async confirmMediaUpload(mediaId: string): Promise<{ media: MediaRecord; alreadyConfirmed: boolean }> {
    return request<{ media: MediaRecord; alreadyConfirmed: boolean }>(`/media/${encodeURIComponent(mediaId)}/confirm`, {
      method: 'POST',
      auth: true,
    });
  },

  async listMyMedia(): Promise<MediaRecord[]> {
    return request<MediaRecord[]>('/media', { auth: true });
  },

  async getMyMedia(mediaId: string): Promise<MediaRecord> {
    return request<MediaRecord>(`/media/${encodeURIComponent(mediaId)}`, { auth: true });
  },

  async getMediaAccessUrl(mediaId: string): Promise<MediaAccessUrlResponse> {
    return request<MediaAccessUrlResponse>(`/media/${encodeURIComponent(mediaId)}/access-url`, { auth: true });
  },

  async deleteMedia(mediaId: string): Promise<{ deleted: boolean; mediaId: string }> {
    return request<{ deleted: boolean; mediaId: string }>(`/media/${encodeURIComponent(mediaId)}`, {
      method: 'DELETE',
      auth: true,
    });
  },

  async completeOnboarding(payload: Partial<PrivacySettings> & { interests?: string[] }): Promise<{
    onboardingCompleted: boolean;
    completedAt: string;
    profile: Profile;
    privacy: PrivacySettings;
  }> {
    return request('/users/me/complete-onboarding', {
      method: 'POST',
      auth: true,
      body: payload,
    });
  },
};
