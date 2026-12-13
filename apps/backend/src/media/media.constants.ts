export const MEDIA_PUT_URL_TTL_SECONDS = 900;
export const MEDIA_GET_URL_TTL_SECONDS = 900;
export const STALE_PENDING_UPLOAD_HOURS = 24;
export const MAGIC_PREFIX_BYTES = 4128;

export const DEFAULT_MAX_PROFILE_PICTURE_BYTES = 5 * 1024 * 1024;
export const DEFAULT_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const DEFAULT_MAX_VIDEO_BYTES = 100 * 1024 * 1024;

export const ALLOWED_MIME_TYPES_BY_CATEGORY: Record<string, string[]> = {
  PROFILE_PICTURE: ['image/jpeg', 'image/png', 'image/webp'],
  IMAGE: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  VIDEO: ['video/mp4', 'video/quicktime', 'video/webm'],
};

export const EXTENSION_BY_MIME_TYPE: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
};

export const EXPECTED_MAGIC_KINDS_BY_MIME_TYPE: Record<string, string[]> = {
  'image/jpeg': ['jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
  'image/gif': ['gif'],
  'video/mp4': ['mp4'],
  'video/quicktime': ['mov', 'mp4'],
  'video/webm': ['webm'],
};

/**
 * Sniffs the actual content kind from the leading bytes of an object.
 * This never trusts the client-declared MIME type or file extension.
 */
export function sniffMediaKind(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }
  if (bytes.length >= 6) {
    const gifHeader = String.fromCharCode(...bytes.subarray(0, 6));
    if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') {
      return 'gif';
    }
  }
  if (bytes.length >= 12) {
    const riff = String.fromCharCode(...bytes.subarray(0, 4));
    const webp = String.fromCharCode(...bytes.subarray(8, 12));
    if (riff === 'RIFF' && webp === 'WEBP') {
      return 'webp';
    }
  }
  if (bytes.length >= 12) {
    const boxType = String.fromCharCode(...bytes.subarray(4, 8));
    if (boxType === 'ftyp') {
      const brand = String.fromCharCode(...bytes.subarray(8, 12));
      return brand === 'qt  ' ? 'mov' : 'mp4';
    }
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return 'webm';
  }
  return null;
}

export function isPlaceholderValue(value: string | undefined | null): boolean {
  if (!value) return true;
  const normalized = value.trim().toLowerCase();
  if (normalized.length === 0) return true;
  return (
    normalized.includes('your-') ||
    normalized.includes('your_') ||
    normalized.includes('example') ||
    normalized.includes('placeholder') ||
    normalized.includes('changeme') ||
    normalized.includes('xxxx')
  );
}
