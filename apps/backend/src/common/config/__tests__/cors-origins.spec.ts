import { getAllowedCorsOrigins } from '../cors-origins.js';

describe('getAllowedCorsOrigins', () => {
  it('parses comma-separated CORS_ORIGINS and trims whitespace', () => {
    expect(
      getAllowedCorsOrigins({
        NODE_ENV: 'production',
        CORS_ORIGINS: ' https://app.example.com , https://admin.example.com ',
      }),
    ).toEqual(['https://app.example.com', 'https://admin.example.com']);
  });

  it('falls back to the legacy SOCKET_IO_CORS_ORIGIN in production', () => {
    expect(
      getAllowedCorsOrigins({
        NODE_ENV: 'production',
        SOCKET_IO_CORS_ORIGIN: 'https://app.example.com',
      }),
    ).toEqual(['https://app.example.com']);
  });

  it('defaults to localhost in production when nothing is configured', () => {
    expect(getAllowedCorsOrigins({ NODE_ENV: 'production' })).toEqual([
      'http://localhost:8081',
    ]);
  });

  it('allows Expo web loopback origins outside production', () => {
    const origins = getAllowedCorsOrigins({ NODE_ENV: 'development' });
    expect(origins).toContain('http://localhost:8081');
    expect(origins).toContain('http://localhost:19006');
    expect(origins).toContain('http://127.0.0.1:8081');
    expect(origins).toContain('http://127.0.0.1:19006');
  });

  it('keeps configured origins alongside dev defaults outside production', () => {
    const origins = getAllowedCorsOrigins({
      NODE_ENV: 'development',
      CORS_ORIGINS: 'https://app.example.com',
    });
    expect(origins[0]).toBe('https://app.example.com');
    expect(origins).toContain('http://localhost:19006');
  });

  it('deduplicates origins', () => {
    expect(
      getAllowedCorsOrigins({
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://app.example.com,https://app.example.com',
      }),
    ).toEqual(['https://app.example.com']);
  });
});
