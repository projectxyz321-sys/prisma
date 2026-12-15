const LOCAL_DEV_ORIGINS = [
  'http://localhost:8081',
  'http://localhost:19006',
  'http://127.0.0.1:8081',
  'http://127.0.0.1:19006',
];

function parseOriginList(value: string | undefined): string[] {
  if (!value) {
    return [];
  }
  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

/**
 * Resolves the browser origins allowed by CORS.
 *
 * `CORS_ORIGINS` (comma-separated) takes precedence; the legacy single-value
 * `SOCKET_IO_CORS_ORIGIN` is the fallback. Outside production the usual Expo
 * web dev-server origins on loopback are always allowed so `expo start --web`
 * works without extra configuration.
 */
export function getAllowedCorsOrigins(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const configured = parseOriginList(env.CORS_ORIGINS);
  const legacy = parseOriginList(env.SOCKET_IO_CORS_ORIGIN);
  const origins = configured.length > 0 ? [...configured] : [...legacy];

  if (env.NODE_ENV !== 'production') {
    origins.push(...LOCAL_DEV_ORIGINS);
  }

  return [...new Set(origins.length > 0 ? origins : ['http://localhost:8081'])];
}
