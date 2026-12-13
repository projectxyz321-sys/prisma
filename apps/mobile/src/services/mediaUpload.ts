import * as ImagePicker from 'expo-image-picker';
import { api, ApiError, type MediaCategory, type MediaVisibility } from './api';

export class MediaUploadCancelledError extends Error {
  constructor() {
    super('Upload cancelled.');
    this.name = 'MediaUploadCancelledError';
  }
}

export interface PickedMedia {
  uri: string;
  mimeType: string;
  fileName?: string;
}

export interface MediaUploadOptions {
  category: MediaCategory;
  visibility?: MediaVisibility;
  setAsAvatar?: boolean;
  onProgress?: (fraction: number) => void;
}

export interface MediaUploadHandle {
  promise: Promise<{ mediaId: string }>;
  cancel: () => void;
}

const EXTENSION_MIME_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
};

function inferMimeType(asset: ImagePicker.ImagePickerAsset, fallback: string): string {
  if (asset.mimeType) {
    return asset.mimeType.toLowerCase().split(';')[0].trim();
  }
  const extension = asset.uri.split('?')[0].split('.').pop()?.toLowerCase();
  if (extension && EXTENSION_MIME_TYPES[extension]) {
    return EXTENSION_MIME_TYPES[extension];
  }
  return fallback;
}

async function pickMedia(
  mediaTypes: ImagePicker.MediaType[],
  fallbackMimeType: string,
  options: { allowsEditing?: boolean; aspect?: [number, number]; quality?: number } = {},
): Promise<PickedMedia | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes,
    allowsEditing: options.allowsEditing ?? false,
    aspect: options.aspect,
    quality: options.quality ?? 0.85,
  });
  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }
  const asset = result.assets[0];
  return {
    uri: asset.uri,
    mimeType: inferMimeType(asset, fallbackMimeType),
    fileName: asset.fileName ?? undefined,
  };
}

export async function pickImage(): Promise<PickedMedia | null> {
  return pickMedia(['images'], 'image/jpeg');
}

export async function pickProfilePicture(): Promise<PickedMedia | null> {
  return pickMedia(['images'], 'image/jpeg', {
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.8,
  });
}

export async function pickVideo(): Promise<PickedMedia | null> {
  return pickMedia(['videos'], 'video/mp4', { quality: 0.85 });
}

function uploadBlobToStorage(
  uploadUrl: string,
  contentType: string,
  blob: Blob,
  onProgress: ((fraction: number) => void) | undefined,
  registerXhr: (xhr: XMLHttpRequest) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    registerXhr(xhr);
    xhr.open('PUT', uploadUrl);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0 && onProgress) {
        onProgress(event.loaded / event.total);
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new ApiError(xhr.status, `Upload to storage failed (${xhr.status}).`));
      }
    };
    xhr.onerror = () => {
      reject(new ApiError(0, 'Upload to storage failed. Check your connection and try again.'));
    };
    xhr.onabort = () => {
      reject(new MediaUploadCancelledError());
    };
    xhr.send(blob);
  });
}

/**
 * Full upload flow: ask the backend to authorize (initiate), PUT the file
 * directly to private R2 storage with progress + cancellation, then ask the
 * backend to confirm (it verifies the stored object server-side).
 * No R2 credentials ever reach the mobile app.
 */
export function startMediaUpload(picked: PickedMedia, options: MediaUploadOptions): MediaUploadHandle {
  let xhr: XMLHttpRequest | null = null;
  let cancelled = false;

  const throwIfCancelled = () => {
    if (cancelled) {
      throw new MediaUploadCancelledError();
    }
  };

  const promise = (async () => {
    const blobResponse = await fetch(picked.uri);
    const blob = await blobResponse.blob();
    throwIfCancelled();

    const initiated = await api.initiateMediaUpload({
      category: options.category,
      mimeType: picked.mimeType,
      sizeBytes: blob.size,
      fileName: picked.fileName,
      visibility: options.visibility,
      setAsAvatar: options.setAsAvatar,
    });
    throwIfCancelled();

    await uploadBlobToStorage(
      initiated.uploadUrl,
      initiated.requiredHeaders['Content-Type'],
      blob,
      options.onProgress,
      (created) => {
        xhr = created;
      },
    );
    throwIfCancelled();

    const confirmed = await api.confirmMediaUpload(initiated.mediaId);
    return { mediaId: confirmed.media.id };
  })();

  return {
    promise,
    cancel: () => {
      cancelled = true;
      if (xhr) {
        xhr.abort();
      }
    },
  };
}
