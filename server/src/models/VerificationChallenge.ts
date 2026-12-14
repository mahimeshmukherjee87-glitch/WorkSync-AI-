import { model, Schema, Types, type InferSchemaType } from 'mongoose';

const verificationChallengeSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true, index: true },
    challengeIdHash: { type: String, required: true, unique: true, select: false },
    challengeNonce: { type: String, required: true, select: false },
    otpHash: { type: String, required: true, select: false },
    emailSnapshot: { type: String, required: true, lowercase: true, trim: true },
    expiresAt: { type: Date, required: true },
    challengeExpiresAt: { type: Date, required: true, expires: 0 },
    failedAttempts: { type: Number, default: 0, required: true },
    resendCount: { type: Number, default: 0, required: true },
    lastSentAt: { type: Date, required: true },
    deliveryStatus: {
      type: String,
      enum: ['pending', 'accepted', 'rejected', 'unknown', 'failed'],
      default: 'unknown',
      required: true,
    },
    consumedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

verificationChallengeSchema.index({ userId: 1, challengeExpiresAt: 1, consumedAt: 1 });

export type VerificationChallengeShape = InferSchemaType<typeof verificationChallengeSchema>;
export const VerificationChallenge = model('VerificationChallenge', verificationChallengeSchema);
