import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';

export const WORKSPACE_STATUSES = ['ACTIVE', 'DELETED'] as const;
export type WorkspaceStatus = (typeof WORKSPACE_STATUSES)[number];

const workspaceSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    slug: { type: String, required: true, lowercase: true, trim: true },
    description: { type: String, default: '', maxlength: 500 },
    ownerId: { type: Types.ObjectId, ref: 'User', required: true, immutable: true },
    createdBy: { type: Types.ObjectId, ref: 'User', required: true, immutable: true },
    status: { type: String, enum: WORKSPACE_STATUSES, default: 'ACTIVE', required: true },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false, strict: 'throw', autoIndex: false },
);

workspaceSchema.index({ slug: 1 }, { unique: true, name: 'workspace_slug_unique' });
workspaceSchema.index({ status: 1, createdAt: -1, _id: -1 }, { name: 'workspace_status_recent' });
workspaceSchema.index({ ownerId: 1, status: 1 }, { name: 'workspace_owner_status' });

export type WorkspaceShape = InferSchemaType<typeof workspaceSchema>;
export type WorkspaceDocument = HydratedDocument<WorkspaceShape>;
export const Workspace = model('Workspace', workspaceSchema);
