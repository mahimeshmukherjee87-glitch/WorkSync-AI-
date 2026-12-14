import { describe, expect, it } from 'vitest';
import { prepareUserEmailUpdate } from '../models/User.js';

describe('User email change safeguards', () => {
  it('normalizes an email update and invalidates verification and prior token versions', () => {
    const update = prepareUserEmailUpdate({ $set: { email: ' New.Address@Example.COM ' } });

    expect(update).toMatchObject({
      $set: {
        email: 'new.address@example.com',
        isEmailVerified: false,
        emailVerifiedAt: null,
        otpActiveChallengeIdHash: null,
      },
      $inc: { authVersion: 1 },
    });
  });

  it('safeguards direct and upsert email updates while preserving unrelated fields', () => {
    const update = prepareUserEmailUpdate({
      email: 'Taylor@Example.com',
      name: 'Taylor Morgan',
      $setOnInsert: { email: 'ignored@example.com', createdAt: new Date(0) },
    });

    expect(update).toMatchObject({
      $set: {
        email: 'taylor@example.com',
        name: 'Taylor Morgan',
        isEmailVerified: false,
      },
      $inc: { authVersion: 1 },
    });
    expect(update?.$setOnInsert).not.toHaveProperty('email');
  });

  it('leaves unrelated user updates unchanged', () => {
    expect(prepareUserEmailUpdate({ $set: { name: 'Taylor' } })).toBeUndefined();
  });

  it('keeps upsert-only email values on insert and defaults new accounts to unverified', () => {
    const update = prepareUserEmailUpdate({
      $setOnInsert: { email: 'New.User@Example.com', passwordHash: 'test-hash' },
    });

    expect(update).toMatchObject({
      $setOnInsert: {
        email: 'new.user@example.com',
        isEmailVerified: false,
        emailVerifiedAt: null,
        otpActiveChallengeIdHash: null,
        authVersion: 0,
      },
    });
    expect(update).not.toHaveProperty('$inc');
    expect(update).not.toHaveProperty('$set.email');
  });

  it.each([
    [{ $unset: { email: 1 } }],
    [{ $rename: { email: 'oldEmail' } }],
    [{ $rename: { alias: 'email' } }],
    [[{ $set: { email: 'bypass@example.com' } }]],
  ])('rejects unsafe email updates: %j', (update) => {
    expect(() => prepareUserEmailUpdate(update)).toThrow();
  });
});
