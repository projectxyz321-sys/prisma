import { StorageService } from '../storage.service.js';
import { vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  getSignedUrl: vi.fn(),
}));

vi.mock('@aws-sdk/client-s3', () => {
  function commandClass(this: any, input: any) {
    this.input = input;
  }
  return {
    S3Client: vi.fn(function (this: any) {
      this.send = mocks.send;
    }),
    PutObjectCommand: commandClass,
    GetObjectCommand: commandClass,
    HeadObjectCommand: commandClass,
    DeleteObjectCommand: commandClass,
  };
});

vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: mocks.getSignedUrl,
}));

function makeConfig(values: Record<string, string | undefined>) {
  return { get: (key: string) => values[key] } as any;
}

const configuredValues: Record<string, string> = {
  TIGRIS_ENDPOINT: 'https://tigris.dev',
  TIGRIS_REGION: 'auto',
  TIGRIS_ACCESS_KEY_ID: 'test-access-key-id',
  TIGRIS_SECRET_ACCESS_KEY: 'test-secret-access-key',
  TIGRIS_BUCKET_NAME: 'media-bucket',
};

describe('StorageService (Tigris via S3 API)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('is not configured when credentials are placeholders', () => {
    const service = new StorageService(
      makeConfig({
        TIGRIS_ENDPOINT: 'https://tigris.dev',
        TIGRIS_ACCESS_KEY_ID: 'your-tigris-access-key',
        TIGRIS_SECRET_ACCESS_KEY: 'your-tigris-secret-key',
        TIGRIS_BUCKET_NAME: 'chatting-app-media',
      }),
    );

    expect(service.isConfigured()).toBe(false);
  });

  it('is configured with real-looking credentials and endpoint', () => {
    const service = new StorageService(makeConfig(configuredValues));

    expect(service.isConfigured()).toBe(true);
  });

  it('defaults endpoint to https://tigris.dev and region to auto when unset or placeholders', async () => {
    mocks.getSignedUrl.mockResolvedValue('https://signed.example/put');
    const service = new StorageService(
      makeConfig({
        ...configuredValues,
        TIGRIS_ENDPOINT: 'https://your-tigris-endpoint',
        TIGRIS_REGION: 'your-region',
      }),
    );

    await service.createPresignedPutUrl('users/u1/image/a.jpg', 'image/jpeg', 900);

    const clientCtor = (await import('@aws-sdk/client-s3')).S3Client as any;
    const clientConfig = clientCtor.mock.calls.at(-1)[0];
    expect(clientConfig.endpoint).toBe('https://tigris.dev');
    expect(clientConfig.region).toBe('auto');
  });

  it('uses TIGRIS_ENDPOINT and TIGRIS_REGION when configured', async () => {
    mocks.getSignedUrl.mockResolvedValue('https://signed.example/put');
    const service = new StorageService(
      makeConfig({
        ...configuredValues,
        TIGRIS_ENDPOINT: 'https://custom.tigris.dev/',
        TIGRIS_REGION: 'custom-region',
      }),
    );

    await service.createPresignedPutUrl('users/u1/image/a.jpg', 'image/jpeg', 900);

    const clientCtor = (await import('@aws-sdk/client-s3')).S3Client as any;
    const clientConfig = clientCtor.mock.calls.at(-1)[0];
    expect(clientConfig.endpoint).toBe('https://custom.tigris.dev');
    expect(clientConfig.region).toBe('custom-region');
  });

  it('creates a presigned PUT URL bound to bucket, key and content type', async () => {
    mocks.getSignedUrl.mockResolvedValue('https://signed.example/put');
    const service = new StorageService(makeConfig(configuredValues));

    const url = await service.createPresignedPutUrl('users/u1/image/a.jpg', 'image/jpeg', 900);

    expect(url).toBe('https://signed.example/put');
    const command = mocks.getSignedUrl.mock.calls[0][1];
    expect(command.input).toEqual({
      Bucket: 'media-bucket',
      Key: 'users/u1/image/a.jpg',
      ContentType: 'image/jpeg',
    });
    expect(mocks.getSignedUrl.mock.calls[0][2]).toEqual({ expiresIn: 900 });
  });

  it('creates a presigned GET URL', async () => {
    mocks.getSignedUrl.mockResolvedValue('https://signed.example/get');
    const service = new StorageService(makeConfig(configuredValues));

    const url = await service.createPresignedGetUrl('users/u1/image/a.jpg', 900);

    expect(url).toBe('https://signed.example/get');
    const command = mocks.getSignedUrl.mock.calls[0][1];
    expect(command.input).toEqual({ Bucket: 'media-bucket', Key: 'users/u1/image/a.jpg' });
  });

  it('headObject returns size and content type', async () => {
    mocks.send.mockResolvedValueOnce({ ContentLength: 1234, ContentType: 'image/png' });
    const service = new StorageService(makeConfig(configuredValues));

    await expect(service.headObject('k')).resolves.toEqual({ sizeBytes: 1234, contentType: 'image/png' });
  });

  it('headObject returns null for a missing object', async () => {
    const notFound = new Error('NotFound');
    notFound.name = 'NotFound';
    mocks.send.mockRejectedValueOnce(notFound);
    const service = new StorageService(makeConfig(configuredValues));

    await expect(service.headObject('missing')).resolves.toBeNull();
  });

  it('getObjectPrefix requests a byte range and returns the bytes', async () => {
    mocks.send.mockResolvedValueOnce({
      Body: { transformToByteArray: async () => new Uint8Array([0xff, 0xd8, 0xff]) },
    });
    const service = new StorageService(makeConfig(configuredValues));

    const bytes = await service.getObjectPrefix('k', 4128);

    expect(bytes).toEqual(new Uint8Array([0xff, 0xd8, 0xff]));
    const command = mocks.send.mock.calls[0][0];
    expect(command.input.Range).toBe('bytes=0-4127');
  });

  it('deleteObject swallows NoSuchKey errors but propagates others', async () => {
    const noSuchKey = new Error('NoSuchKey');
    noSuchKey.name = 'NoSuchKey';
    mocks.send.mockRejectedValueOnce(noSuchKey);
    const service = new StorageService(makeConfig(configuredValues));

    await expect(service.deleteObject('gone')).resolves.toBeUndefined();

    mocks.send.mockRejectedValueOnce(new Error('boom'));
    await expect(service.deleteObject('k')).rejects.toThrow('boom');
  });
});
