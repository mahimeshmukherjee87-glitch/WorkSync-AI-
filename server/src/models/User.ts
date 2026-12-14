import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    passwordHash: { type: String, required: true, select: false },
    avatar: { type: String, default: null },
    isEmailVerified: { type: Boolean, default: false, required: true },
    emailVerifiedAt: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    authVersion: { type: Number, default: 0, required: true },
    otpActiveChallengeIdHash: { type: String, default: null, select: false },
    otpWindowStartedAt: { type: Date, default: null, select: false },
    otpSendCount: { type: Number, default: 0, select: false },
    otpLastSentAt: { type: Date, default: null, select: false },
    otpFailedAttempts: { type: Number, default: 0, select: false },
  },
  { timestamps: true, versionKey: false },
);

userSchema.pre('save', function resetVerificationWhenEmailChanges() {
  if (!this.isNew && this.isModified('email')) {
    this.email = this.email.trim().toLowerCase();
    this.isEmailVerified = false;
    this.emailVerifiedAt = null;
    this.otpActiveChallengeIdHash = null;
    this.authVersion += 1;
  }
});

export function prepareUserEmailUpdate(update: unknown): Record<string, unknown> | undefined {
  if (Array.isArray(update)) {
    throw new Error('Pipeline updates are not supported for User records.');
  }
  if (typeof update !== 'object' || update === null) return undefined;

  const source = update as Record<string, unknown>;
  const setOnInsert = (source.$setOnInsert ?? {}) as Record<string, unknown>;
  const set = (source.$set ?? {}) as Record<string, unknown>;
  const directEmail = Object.hasOwn(source, 'email') ? source.email : undefined;
  const email = set.email ?? directEmail;
  const rename = (source.$rename ?? {}) as Record<string, unknown>;
  const renamesEmail = Object.hasOwn(rename, 'email') || Object.values(rename).includes('email');
  const removesEmail = Object.hasOwn((source.$unset ?? {}) as object, 'email');

  if (renamesEmail || removesEmail) {
    throw new Error('Email must be changed through an explicit account email-change workflow.');
  }
  if (email === undefined) {
    if (setOnInsert.email === undefined) return undefined;
    if (typeof setOnInsert.email !== 'string' || setOnInsert.email.trim().length === 0) {
      throw new Error('Email must remain a non-empty string.');
    }
    const operators = Object.fromEntries(
      Object.entries(source).filter(([key]) => key.startsWith('$') && key !== '$set'),
    );
    return {
      ...operators,
      $setOnInsert: {
        ...setOnInsert,
        email: setOnInsert.email.trim().toLowerCase(),
        isEmailVerified: false,
        emailVerifiedAt: null,
        otpActiveChallengeIdHash: null,
        authVersion: 0,
      },
    };
  }
  if (typeof email !== 'string' || email.trim().length === 0) {
    throw new Error('Email must remain a non-empty string.');
  }

  const operators = Object.fromEntries(
    Object.entries(source).filter(([key]) => key.startsWith('$') && key !== '$set'),
  );
  const directUpdates = Object.fromEntries(
    Object.entries(source).filter(([key]) => !key.startsWith('$') && key !== 'email'),
  );
  const nextSet: Record<string, unknown> = {
    ...directUpdates,
    ...set,
    email: email.trim().toLowerCase(),
    isEmailVerified: false,
    emailVerifiedAt: null,
    otpActiveChallengeIdHash: null,
  };
  const insert = operators.$setOnInsert as Record<string, unknown> | undefined;
  delete insert?.email;
  delete insert?.authVersion;
  delete (operators.$unset as Record<string, unknown> | undefined)?.authVersion;
  delete nextSet.authVersion;
  return {
    ...operators,
    $set: nextSet,
    $inc: { ...((operators.$inc ?? {}) as Record<string, number>), authVersion: 1 },
  };
}

function invalidateAuthAfterEmailUpdate(query: {
  getUpdate(): unknown;
  setUpdate(update: Record<string, unknown>): void;
}): void {
  const update = prepareUserEmailUpdate(query.getUpdate());
  if (update) query.setUpdate(update);
}

userSchema.pre('updateOne', function invalidateUpdateOneEmail() {
  invalidateAuthAfterEmailUpdate(this);
});
userSchema.pre('updateMany', function invalidateUpdateManyEmail() {
  invalidateAuthAfterEmailUpdate(this);
});
userSchema.pre('findOneAndUpdate', function invalidateFindOneAndUpdateEmail() {
  invalidateAuthAfterEmailUpdate(this);
});

function rejectUnsafeUserReplacement(query: { getUpdate(): unknown }): void {
  const replacement = query.getUpdate();
  if (Array.isArray(replacement) || (typeof replacement === 'object' && replacement !== null)) {
    throw new Error('User replacement operations are unsupported; use guarded field updates.');
  }
}

userSchema.pre('replaceOne', function rejectReplaceOneEmail() {
  rejectUnsafeUserReplacement(this);
});
userSchema.pre('findOneAndReplace', function rejectFindOneAndReplaceEmail() {
  rejectUnsafeUserReplacement(this);
});

export type UserShape = InferSchemaType<typeof userSchema>;
export type UserDocument = HydratedDocument<UserShape>;
export const User = model('User', userSchema);
