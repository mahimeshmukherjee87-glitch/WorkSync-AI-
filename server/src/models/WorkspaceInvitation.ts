import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';

export const WORKSPACE_INVITATION_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'DECLINED',
  'EXPIRED',
  'REVOKED',
] as const;
export type WorkspaceInvitationStatus = (typeof WORKSPACE_INVITATION_STATUSES)[number];

export const INVITATION_DELIVERY_STATUSES = ['PENDING', 'SENT', 'FAILED'] as const;
export type InvitationDeliveryStatus = (typeof INVITATION_DELIVERY_STATUSES)[number];

const workspaceInvitationSchema = new Schema(
  {
    workspaceId: { type: Types.ObjectId, ref: 'Workspace', required: true, immutable: true },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    invitedBy: { type: Types.ObjectId, ref: 'User', required: true, immutable: true },
    role: { type: String, enum: ['ADMIN', 'MANAGER', 'MEMBER'], required: true },
    tokenDigest: { type: String, required: true, select: false },
    status: {
      type: String,
      enum: WORKSPACE_INVITATION_STATUSES,
      default: 'PENDING',
      required: true,
    },
    expiresAt: { type: Date, required: true },
    sentAt: { type: Date, default: null },
    acceptedAt: { type: Date, default: null },
    declinedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    resendCount: { type: Number, default: 0, min: 0, required: true },
    lastResentAt: { type: Date, default: null },
    lastDeliveryAttemptAt: { type: Date, default: null },
    deliveryStatus: {
      type: String,
      enum: INVITATION_DELIVERY_STATUSES,
      default: 'PENDING',
      required: true,
    },
    deliveryErrorCode: { type: String, enum: ['EMAIL_DELIVERY_FAILED', null], default: null },
  },
  { timestamps: true, versionKey: false, strict: 'throw', autoIndex: false },
);

workspaceInvitationSchema.index(
  { tokenDigest: 1 },
  { unique: true, name: 'workspace_invitation_token_digest_unique' },
);
workspaceInvitationSchema.index(
  { workspaceId: 1, status: 1, createdAt: -1, _id: -1 },
  { name: 'workspace_invitation_status_recent' },
);
workspaceInvitationSchema.index(
  { workspaceId: 1, email: 1 },
  {
    unique: true,
    name: 'workspace_invitation_pending_email_unique',
    partialFilterExpression: { status: 'PENDING' },
  },
);

export type WorkspaceInvitationShape = InferSchemaType<typeof workspaceInvitationSchema>;
export type WorkspaceInvitationDocument = HydratedDocument<WorkspaceInvitationShape>;
export const WorkspaceInvitation = model('WorkspaceInvitation', workspaceInvitationSchema);
