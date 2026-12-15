import { randomUUID } from 'node:crypto';
import { StorageService } from '../storage.service.js';
import { isPlaceholderValue, sniffMediaKind } from '../media.constants.js';
import { describe, it, expect } from 'vitest';

const integrationEnabled =
  process.env.TIGRIS_INTEGRATION_TEST === 'true' &&
  !isPlaceholderValue(process.env.TIGRIS_ACCESS_KEY_ID) &&
  !isPlaceholderValue(process.env.TIGRIS_SECRET_ACCESS_KEY) &&
  !isPlaceholderValue(process.env.TIGRIS_BUCKET_NAME);

// Opt-in only: real Tigris round-trip when TIGRIS_INTEGRATION_TEST=true and real
// (non-placeholder) credentials are present in the backend environment.
describe.skipIf(!integrationEnabled)('StorageService Tigris integration (opt-in)', () => {
  it('presigns a PUT, uploads, HEADs, sniffs, then deletes the object', async () => {
    const config = { get: (key: string) => process.env[key] } as any;
    const storage = new StorageService(config);
    expect(storage.isConfigured()).toBe(true);

    const key = `integration-test/${randomUUID()}.png`;
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);

    try {
      const putUrl = await storage.createPresignedPutUrl(key, 'image/png', 900);
      const putResponse = await fetch(putUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'image/png' },
        body: pngBytes,
      });
      expect(putResponse.ok).toBe(true);

      const head = await storage.headObject(key);
      expect(head?.sizeBytes).toBe(pngBytes.length);
      expect((head?.contentType || '').split(';')[0]).toBe('image/png');

      const prefix = await storage.getObjectPrefix(key, 16);
      expect(sniffMediaKind(prefix)).toBe('png');

      const getUrl = await storage.createPresignedGetUrl(key, 900);
      const getResponse = await fetch(getUrl);
      expect(getResponse.ok).toBe(true);
    } finally {
      await storage.deleteObject(key).catch(() => undefined);
    }

    expect(await storage.headObject(key)).toBeNull();
  }, 60000);
});
