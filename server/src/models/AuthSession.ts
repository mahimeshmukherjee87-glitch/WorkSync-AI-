import { model, Schema, Types, type InferSchemaType } from 'mongoose';

const authSessionSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true, index: true },
    refreshTokenHash: { type: String, required: true, unique: true, select: false },
    previousRefreshTokenHash: { type: String, default: null, select: false },
    previousRefreshAt: { type: Date, default: null, select: false },
    expiresAt: { type: Date, required: true, expires: 0 },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

export type AuthSessionShape = InferSchemaType<typeof authSessionSchema>;
export const AuthSession = model('AuthSession', authSessionSchema);
