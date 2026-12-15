// Phase 7: transparent, rule-based people matching.
//
// This module is intentionally pure and dependency-free so the rules can
// be unit-tested and evolved without touching persistence. It never
// produces percentages or opaque scores for display: ranking uses an
// internal score only, and users see human explanations built from the
// same signals (shared interests and mutual friends).

export interface MatchSignals {
  /** Interests present on both profiles (viewer's display casing). */
  sharedInterests: string[];
  /** Normalized interest keys shared by both profiles. */
  sharedInterestKeys: string[];
  /** Number of accepted-friend connections both users share. */
  mutualFriends: number;
  viewerHasInterests: boolean;
  candidateHasInterests: boolean;
}

export function normalizeInterestKey(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Case-insensitive interest intersection. Display casing comes from the
 * viewer's own list so explanations read naturally ("programming").
 */
export function computeSharedInterests(
  viewerInterests: readonly string[] | null | undefined,
  candidateInterests: readonly string[] | null | undefined,
): { sharedInterests: string[]; sharedInterestKeys: string[] } {
  const candidateKeys = new Set(
    (candidateInterests ?? []).map((value) => normalizeInterestKey(value)).filter(Boolean),
  );
  const sharedInterests: string[] = [];
  const sharedInterestKeys: string[] = [];
  const seen = new Set<string>();
  for (const raw of viewerInterests ?? []) {
    const key = normalizeInterestKey(raw);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (candidateKeys.has(key)) {
      sharedInterests.push(raw.trim());
      sharedInterestKeys.push(key);
    }
  }
  return { sharedInterests, sharedInterestKeys };
}

export function hasInterest(
  interests: readonly string[] | null | undefined,
  interest: string,
): boolean {
  const key = normalizeInterestKey(interest);
  if (!key) return false;
  return (interests ?? []).some((value) => normalizeInterestKey(value) === key);
}

/**
 * Internal ranking score (never exposed to clients). Shared interests
 * dominate; mutual friends break ties. Deliberately simple so ordering
 * stays explainable from the reasons shown next to each person.
 */
export function matchRankScore(signals: Pick<MatchSignals, 'sharedInterestKeys' | 'mutualFriends'>): number {
  return signals.sharedInterestKeys.length * 10 + signals.mutualFriends * 3;
}

/**
 * Deterministic pseudo-random tie-breaker in [0, 1) derived from a
 * client-supplied refresh seed. Same seed + same user => stable order
 * (pagination stays consistent); a new seed reshuffles equal-ranked
 * candidates so pull-to-refresh feels fresh without randomness in the
 * explainable signals themselves.
 */
export function seededJitter(seed: string | undefined, userId: string): number {
  if (!seed) return 0;
  const input = `${seed}:${userId}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 10000) / 10000;
}

/**
 * Human-readable explanations rendered next to a recommendation. Every
 * sentence is derived from a real, checkable signal — no invented
 * affinity percentages.
 */
export function buildMatchReasons(signals: MatchSignals): string[] {
  const reasons: string[] = [];
  const shared = signals.sharedInterests;

  if (shared.length === 1) {
    reasons.push(`You both like ${shared[0]}.`);
  } else if (shared.length === 2) {
    reasons.push(`You both like ${shared[0]} and ${shared[1]}.`);
  } else if (shared.length >= 3) {
    reasons.push(`You share ${shared.length} interests.`);
  }

  if (signals.mutualFriends === 1) {
    reasons.push('You have 1 friend in common.');
  } else if (signals.mutualFriends > 1) {
    reasons.push(`You have ${signals.mutualFriends} friends in common.`);
  }

  if (reasons.length === 0 && signals.viewerHasInterests && signals.candidateHasInterests) {
    reasons.push('You both listed interests — compare profiles and say hello.');
  }

  return reasons;
}

export function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ offset }), 'utf8').toString('base64url');
}

export function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      offset?: unknown;
    };
    if (typeof parsed?.offset !== 'number' || !Number.isInteger(parsed.offset) || parsed.offset < 0) {
      throw new Error('invalid');
    }
    return parsed.offset;
  } catch {
    throw new Error('Invalid cursor.');
  }
}
