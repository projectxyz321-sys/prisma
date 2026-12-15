import { describe, expect, it } from 'vitest';
import {
  buildMatchReasons,
  computeSharedInterests,
  decodeCursor,
  encodeCursor,
  hasInterest,
  matchRankScore,
  seededJitter,
} from '../matching.js';

describe('computeSharedInterests', () => {
  it('matches case-insensitively and keeps viewer casing', () => {
    const result = computeSharedInterests(['Programming', 'Music'], ['programming', 'Gaming']);
    expect(result.sharedInterests).toEqual(['Programming']);
    expect(result.sharedInterestKeys).toEqual(['programming']);
  });

  it('dedupes viewer interests by normalized key', () => {
    const result = computeSharedInterests(['Music', 'music', ' MUSIC '], ['Music']);
    expect(result.sharedInterests).toEqual(['Music']);
  });

  it('handles nullish inputs', () => {
    expect(computeSharedInterests(undefined, ['x']).sharedInterests).toEqual([]);
    expect(computeSharedInterests(['x'], null).sharedInterests).toEqual([]);
  });
});

describe('hasInterest', () => {
  it('is case-insensitive and trims', () => {
    expect(hasInterest(['Travel'], ' travel ')).toBe(true);
    expect(hasInterest(['Travel'], 'music')).toBe(false);
    expect(hasInterest(null, 'music')).toBe(false);
  });
});

describe('buildMatchReasons', () => {
  const base = {
    mutualFriends: 0,
    viewerHasInterests: true,
    candidateHasInterests: true,
    sharedInterestKeys: [] as string[],
  };

  it('explains one shared interest', () => {
    expect(buildMatchReasons({ ...base, sharedInterests: ['Programming'] })).toEqual([
      'You both like Programming.',
    ]);
  });

  it('explains two shared interests', () => {
    expect(buildMatchReasons({ ...base, sharedInterests: ['Music', 'Travel'] })).toEqual([
      'You both like Music and Travel.',
    ]);
  });

  it('explains three or more shared interests by count', () => {
    expect(
      buildMatchReasons({ ...base, sharedInterests: ['A', 'B', 'C', 'D'] }),
    ).toEqual(['You share 4 interests.']);
  });

  it('explains mutual friends with correct pluralization', () => {
    expect(buildMatchReasons({ ...base, sharedInterests: [], mutualFriends: 1 })).toEqual([
      'You have 1 friend in common.',
    ]);
    expect(buildMatchReasons({ ...base, sharedInterests: [], mutualFriends: 3 })).toEqual([
      'You have 3 friends in common.',
    ]);
  });

  it('falls back honestly when both listed interests but none shared', () => {
    expect(buildMatchReasons({ ...base, sharedInterests: [] })).toEqual([
      'You both listed interests — compare profiles and say hello.',
    ]);
  });

  it('returns nothing without any signal', () => {
    expect(
      buildMatchReasons({
        sharedInterests: [],
        sharedInterestKeys: [],
        mutualFriends: 0,
        viewerHasInterests: false,
        candidateHasInterests: true,
      }),
    ).toEqual([]);
  });

  it('combines interest and mutual-friend reasons', () => {
    const reasons = buildMatchReasons({
      ...base,
      sharedInterests: ['Music'],
      mutualFriends: 2,
    });
    expect(reasons).toEqual(['You both like Music.', 'You have 2 friends in common.']);
  });
});

describe('matchRankScore', () => {
  it('weights shared interests above mutual friends', () => {
    const oneShared = matchRankScore({ sharedInterestKeys: ['music'], mutualFriends: 0 });
    const threeMutual = matchRankScore({ sharedInterestKeys: [], mutualFriends: 3 });
    expect(oneShared).toBeGreaterThan(threeMutual);
  });
});

describe('seededJitter', () => {
  it('is deterministic for the same seed and user', () => {
    expect(seededJitter('seed-1', 'u1')).toBe(seededJitter('seed-1', 'u1'));
  });

  it('differs across seeds/users and stays in [0,1)', () => {
    const a = seededJitter('seed-1', 'u1');
    const b = seededJitter('seed-2', 'u1');
    const c = seededJitter('seed-1', 'u2');
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
    for (const v of [a, b, c]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('is zero without a seed', () => {
    expect(seededJitter(undefined, 'u1')).toBe(0);
  });
});

describe('cursor codec', () => {
  it('round-trips offsets', () => {
    expect(decodeCursor(encodeCursor(25))).toBe(25);
    expect(decodeCursor(undefined)).toBe(0);
  });

  it('rejects malformed cursors', () => {
    expect(() => decodeCursor('not-a-cursor')).toThrow('Invalid cursor.');
    expect(() => decodeCursor(Buffer.from('{"offset":-1}').toString('base64url'))).toThrow(
      'Invalid cursor.',
    );
  });
});
