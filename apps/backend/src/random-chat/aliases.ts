// Phase 8A: temporary anonymous display names for random-chat sessions.
// Aliases are random adjective+noun+number handles with no relationship
// to the underlying account (no username/email/avatar fragments).

const ADJECTIVES = [
  'Amber', 'Brave', 'Calm', 'Clever', 'Cosmic', 'Curious', 'Daring', 'Eager',
  'Frosty', 'Gentle', 'Happy', 'Hidden', 'Jolly', 'Keen', 'Lively', 'Lucky',
  'Merry', 'Noble', 'Patient', 'Playful', 'Quiet', 'Rapid', 'Silver', 'Sunny',
  'Swift', 'Velvet', 'Witty', 'Zealous',
];

const NOUNS = [
  'Fox', 'Owl', 'Panda', 'Tiger', 'Whale', 'Ember', 'Comet', 'Willow',
  'Harbor', 'Meadow', 'Falcon', 'Badger', 'Cedar', 'Dolphin', 'Echo', 'Flint',
  'Garnet', 'Hazel', 'Juniper', 'Kite', 'Lagoon', 'Maple', 'Nectar', 'Onyx',
  'Pebble', 'Quartz', 'Rowan', 'Sable',
];

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)] as T;
}

export function generateAlias(): string {
  const suffix = Math.floor(Math.random() * 90) + 10;
  return `${pick(ADJECTIVES)}${pick(NOUNS)}${suffix}`;
}

/** Two distinct aliases for one session (rerolled until they differ). */
export function generateAliasPair(): { aliasA: string; aliasB: string } {
  const aliasA: string = generateAlias();
  let aliasB = generateAlias();
  while (aliasB === aliasA) {
    aliasB = generateAlias();
  }
  return { aliasA, aliasB };
}
