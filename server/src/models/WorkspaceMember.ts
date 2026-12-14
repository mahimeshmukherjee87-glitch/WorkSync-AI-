import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';

export const WORKSPACE_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'MEMBER'] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];
export const WORKSPACE_MEMBERSHIP_STATUSES = ['ACTIVE', 'REMOVED'] as const;
export type WorkspaceMembershipStatus = (typeof WORKSPACE_MEMBERSHIP_STATUSES)[number];

const workspaceMemberSchema = new Schema(
  {
    workspaceId: { type: Types.ObjectId, ref: 'Workspace', required: true },
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: WORKSPACE_ROLES, required: true },
    status: {
      type: String,
      enum: WORKSPACE_MEMBERSHIP_STATUSES,
      default: 'ACTIVE',
      required: true,
    },
    joinedAt: { type: Date, default: Date.now, required: true },
    authorizationVersion: { type: Number, default: 0, min: 0, required: true },
  },
  { timestamps: true, versionKey: false, strict: 'throw', autoIndex: false },
);

workspaceMemberSchema.index(
  { workspaceId: 1, userId: 1 },
  { unique: true, name: 'workspace_member_unique' },
);
workspaceMemberSchema.index(
  { userId: 1, status: 1, workspaceId: 1 },
  { name: 'workspace_member_user_active' },
);
workspaceMemberSchema.index(
  { workspaceId: 1, status: 1, userId: 1 },
  { name: 'workspace_member_workspace_active' },
);
workspaceMemberSchema.index(
  { workspaceId: 1, status: 1, role: 1 },
  { name: 'workspace_member_role' },
);
workspaceMemberSchema.index(
  { workspaceId: 1 },
  {
    unique: true,
    name: 'workspace_one_active_owner',
    partialFilterExpression: { role: 'OWNER', status: 'ACTIVE' },
  },
);

export type WorkspaceMemberShape = InferSchemaType<typeof workspaceMemberSchema>;
export type WorkspaceMemberDocument = HydratedDocument<WorkspaceMemberShape>;
export const WorkspaceMember = model('WorkspaceMember', workspaceMemberSchema);
