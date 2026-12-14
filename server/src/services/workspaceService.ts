import { randomBytes } from 'node:crypto';
import mongoose, { Types, type ClientSession } from 'mongoose';
import { Workspace } from '../models/Workspace.js';
import { WORKSPACE_ROLES, WorkspaceMember, type WorkspaceRole } from '../models/WorkspaceMember.js';
import { ApiError } from '../utils/ApiError.js';

const MAX_SLUG_ATTEMPTS = 5;

export interface WorkspaceDto {
  id: string;
  name: string;
  slug: string;
  description: string;
  ownerId: string;
  createdAt: Date;
  updatedAt: Date;
  role: WorkspaceRole;
}

export interface WorkspacePagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface WorkspacePage {
  workspaces: WorkspaceDto[];
  pagination: WorkspacePagination;
}

export interface WorkspaceWriteInput {
  name?: string;
  description?: string;
}

interface WorkspaceRow {
  _id: Types.ObjectId | string;
  name: string;
  slug: string;
  description: string;
  ownerId: Types.ObjectId | string;
  createdAt: Date;
  updatedAt: Date;
  role?: WorkspaceRole;
}

interface WorkspaceServiceOptions {
  afterWorkspaceInsertedInTransaction?: () => Promise<void>;
  afterMembershipWriteFence?: () => Promise<void>;
}

function workspaceDto(workspace: WorkspaceRow, role: WorkspaceRole): WorkspaceDto {
  return {
    id: String(workspace._id),
    name: workspace.name,
    slug: workspace.slug,
    description: workspace.description,
    ownerId: String(workspace.ownerId),
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
    role,
  };
}

function slugBase(name: string): string {
  const value = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  return value || 'workspace';
}

function generateSlug(name: string): string {
  return `${slugBase(name)}-${randomBytes(6).toString('hex')}`;
}

function isSlugCollision(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as {
    code?: number;
    keyPattern?: Record<string, number>;
    message?: string;
  };
  return (
    candidate.code === 11000 &&
    (candidate.keyPattern?.slug === 1 ||
      candidate.message?.includes('workspace_slug_unique') === true)
  );
}

function isTransactionUnavailable(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as { code?: number; codeName?: string; message?: string };
  return (
    candidate.code === 20 ||
    candidate.codeName === 'IllegalOperation' ||
    /transactions? (?:are|is) not supported|transaction numbers are only allowed|replica set.*required/i.test(
      candidate.message ?? '',
    )
  );
}

function safeWorkspaceError(error: unknown, message: string, code: string): ApiError {
  if (error instanceof ApiError) return error;
  if (isTransactionUnavailable(error)) {
    return new ApiError(
      503,
      'Workspace creation requires MongoDB transactions, which are unavailable.',
      undefined,
      'WORKSPACE_TRANSACTIONS_UNAVAILABLE',
    );
  }
  return new ApiError(500, message, undefined, code);
}

async function withWorkspaceTransaction<T>(
  operation: (session: ClientSession) => Promise<T>,
  message: string,
  errorCode: string,
): Promise<T> {
  let session: ClientSession;
  try {
    session = await mongoose.startSession();
  } catch (error) {
    if (error instanceof SlugCollisionError) throw error;
    throw safeWorkspaceError(error, message, errorCode);
  }
  try {
    let result: T | undefined;
    await session.withTransaction(async () => {
      result = await operation(session);
    });
    if (result === undefined) {
      throw new ApiError(500, message, undefined, errorCode);
    }
    return result;
  } catch (error) {
    if (error instanceof SlugCollisionError) throw error;
    throw safeWorkspaceError(error, message, errorCode);
  } finally {
    await session.endSession().catch(() => undefined);
  }
}

async function loadActiveWorkspaceAndOwner(
  workspaceId: Types.ObjectId,
  session: ClientSession,
): Promise<WorkspaceRow> {
  const workspace = await Workspace.findOne({ _id: workspaceId, status: 'ACTIVE' })
    .select('name slug description ownerId createdAt updatedAt')
    .session(session)
    .lean();
  if (!workspace) {
    throw new ApiError(404, 'Workspace not found', undefined, 'WORKSPACE_NOT_FOUND');
  }
  const ownerMembership = await WorkspaceMember.findOne({
    workspaceId,
    userId: workspace.ownerId,
    role: 'OWNER',
    status: 'ACTIVE',
  })
    .select('_id')
    .session(session)
    .lean();
  if (!ownerMembership) {
    console.warn('Workspace ownership invariant failed; a protected mutation was denied.');
    throw new ApiError(
      503,
      'Workspace ownership information is inconsistent.',
      undefined,
      'WORKSPACE_OWNERSHIP_INCONSISTENT',
    );
  }
  return workspace as unknown as WorkspaceRow;
}

async function acquireMembershipWriteFence(
  workspaceId: Types.ObjectId,
  userId: Types.ObjectId,
  allowedRoles: readonly WorkspaceRole[],
  session: ClientSession,
): Promise<WorkspaceRole> {
  const membership = await WorkspaceMember.findOneAndUpdate(
    {
      workspaceId,
      userId,
      status: 'ACTIVE',
      role: { $in: [...allowedRoles] },
    },
    { $inc: { authorizationVersion: 1 } },
    { returnDocument: 'after', session },
  )
    .select('role')
    .lean();
  if (!membership) {
    throw new ApiError(404, 'Workspace not found', undefined, 'WORKSPACE_NOT_FOUND');
  }
  return membership.role as WorkspaceRole;
}

export function createWorkspaceService(options: WorkspaceServiceOptions = {}) {
  return {
    async createWorkspace(
      input: { name: string; description?: string },
      userId: string,
    ): Promise<WorkspaceDto> {
      const ownerId = new Types.ObjectId(userId);
      for (let attempt = 1; attempt <= MAX_SLUG_ATTEMPTS; attempt += 1) {
        try {
          return await withWorkspaceTransaction(
            async (session) => {
              const createdWorkspaces = await Workspace.create(
                [
                  {
                    name: input.name,
                    description: input.description ?? '',
                    slug: generateSlug(input.name),
                    ownerId,
                    createdBy: ownerId,
                    status: 'ACTIVE',
                  },
                ],
                { session },
              ).catch((error: unknown) => {
                if (isSlugCollision(error)) throw new SlugCollisionError();
                throw error;
              });
              const workspace = createdWorkspaces[0];
              if (!workspace) {
                throw new ApiError(
                  500,
                  'Unable to create workspace',
                  undefined,
                  'WORKSPACE_CREATE_FAILED',
                );
              }
              await options.afterWorkspaceInsertedInTransaction?.();
              await WorkspaceMember.create(
                [
                  {
                    workspaceId: workspace._id,
                    userId: ownerId,
                    role: 'OWNER',
                    status: 'ACTIVE',
                    authorizationVersion: 0,
                  },
                ],
                { session },
              );
              return workspaceDto(workspace as unknown as WorkspaceRow, 'OWNER');
            },
            'Unable to create workspace',
            'WORKSPACE_CREATE_FAILED',
          );
        } catch (error) {
          if (error instanceof SlugCollisionError && attempt < MAX_SLUG_ATTEMPTS) continue;
          if (error instanceof SlugCollisionError) {
            throw new ApiError(
              503,
              'Unable to reserve a workspace address. Please retry.',
              undefined,
              'WORKSPACE_SLUG_UNAVAILABLE',
            );
          }
          throw error;
        }
      }
      throw new ApiError(
        503,
        'Unable to reserve a workspace address. Please retry.',
        undefined,
        'WORKSPACE_SLUG_UNAVAILABLE',
      );
    },

    async listWorkspaces(userId: string, page: number, limit: number): Promise<WorkspacePage> {
      const userObjectId = new Types.ObjectId(userId);
      const offset = (page - 1) * limit;
      const [result] = await WorkspaceMember.aggregate<{
        workspaces: WorkspaceRow[];
        count: { total: number }[];
        ownershipInconsistencies: { total: number }[];
      }>([
        { $match: { userId: userObjectId, status: 'ACTIVE' } },
        {
          $lookup: {
            from: Workspace.collection.name,
            localField: 'workspaceId',
            foreignField: '_id',
            as: 'workspace',
          },
        },
        { $unwind: '$workspace' },
        { $match: { 'workspace.status': 'ACTIVE' } },
        {
          $lookup: {
            from: WorkspaceMember.collection.name,
            let: { joinedWorkspaceId: '$workspaceId', workspaceOwnerId: '$workspace.ownerId' },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $eq: ['$workspaceId', '$$joinedWorkspaceId'] },
                      { $eq: ['$userId', '$$workspaceOwnerId'] },
                      { $eq: ['$role', 'OWNER'] },
                      { $eq: ['$status', 'ACTIVE'] },
                    ],
                  },
                },
              },
              { $project: { _id: 1 } },
              { $limit: 1 },
            ],
            as: 'activeOwnerMembership',
          },
        },
        {
          $facet: {
            workspaces: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $gt: [{ $size: '$activeOwnerMembership' }, 0] },
                      {
                        $or: [
                          { $ne: ['$role', 'OWNER'] },
                          { $eq: ['$userId', '$workspace.ownerId'] },
                        ],
                      },
                    ],
                  },
                },
              },
              { $sort: { 'workspace.createdAt': -1, 'workspace._id': -1 } },
              { $skip: offset },
              { $limit: limit },
              {
                $project: {
                  _id: '$workspace._id',
                  name: '$workspace.name',
                  slug: '$workspace.slug',
                  description: '$workspace.description',
                  ownerId: '$workspace.ownerId',
                  createdAt: '$workspace.createdAt',
                  updatedAt: '$workspace.updatedAt',
                  role: 1,
                },
              },
            ],
            count: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $gt: [{ $size: '$activeOwnerMembership' }, 0] },
                      {
                        $or: [
                          { $ne: ['$role', 'OWNER'] },
                          { $eq: ['$userId', '$workspace.ownerId'] },
                        ],
                      },
                    ],
                  },
                },
              },
              { $count: 'total' },
            ],
            ownershipInconsistencies: [
              {
                $match: {
                  $expr: {
                    $or: [
                      { $eq: [{ $size: '$activeOwnerMembership' }, 0] },
                      {
                        $and: [
                          { $eq: ['$role', 'OWNER'] },
                          { $ne: ['$userId', '$workspace.ownerId'] },
                        ],
                      },
                    ],
                  },
                },
              },
              { $group: { _id: '$workspaceId' } },
              { $count: 'total' },
            ],
          },
        },
      ]);
      const inconsistentCount = result?.ownershipInconsistencies[0]?.total ?? 0;
      if (inconsistentCount > 0) {
        console.warn(
          `Workspace listing omitted ${inconsistentCount} workspace(s) with inconsistent ownership records.`,
        );
      }
      const workspaces = (result?.workspaces ?? []).map((workspace) => {
        if (!workspace.role || !WORKSPACE_ROLES.includes(workspace.role)) {
          throw new ApiError(500, 'Unable to list workspaces', undefined, 'WORKSPACE_LIST_FAILED');
        }
        return workspaceDto(workspace, workspace.role);
      });
      const total = result?.count[0]?.total ?? 0;
      return {
        workspaces,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      };
    },

    async updateWorkspace(
      workspaceId: string,
      input: WorkspaceWriteInput,
      userId: string,
    ): Promise<WorkspaceDto> {
      const objectId = new Types.ObjectId(workspaceId);
      const actorId = new Types.ObjectId(userId);
      return withWorkspaceTransaction(
        async (session) => {
          const current = await loadActiveWorkspaceAndOwner(objectId, session);
          const role = await acquireMembershipWriteFence(
            objectId,
            actorId,
            ['OWNER', 'ADMIN'],
            session,
          );
          await options.afterMembershipWriteFence?.();
          if (role === 'OWNER' && String(current.ownerId) !== userId) {
            console.warn('Workspace ownership mismatch blocked an owner-level mutation.');
            throw new ApiError(404, 'Workspace not found', undefined, 'WORKSPACE_NOT_FOUND');
          }
          const filter: { _id: Types.ObjectId; status: 'ACTIVE'; ownerId: Types.ObjectId } = {
            _id: objectId,
            status: 'ACTIVE' as const,
            ownerId: new Types.ObjectId(String(current.ownerId)),
          };
          const updated = await Workspace.findOneAndUpdate(
            filter,
            { $set: input },
            { returnDocument: 'after', runValidators: true, session },
          ).lean();
          if (!updated) {
            throw new ApiError(404, 'Workspace not found', undefined, 'WORKSPACE_NOT_FOUND');
          }
          return workspaceDto(updated as unknown as WorkspaceRow, role);
        },
        'Unable to update workspace',
        'WORKSPACE_UPDATE_FAILED',
      );
    },

    async softDeleteWorkspace(workspaceId: string, userId: string): Promise<void> {
      const objectId = new Types.ObjectId(workspaceId);
      const ownerId = new Types.ObjectId(userId);
      await withWorkspaceTransaction(
        async (session) => {
          const current = await loadActiveWorkspaceAndOwner(objectId, session);
          const role = await acquireMembershipWriteFence(objectId, ownerId, ['OWNER'], session);
          await options.afterMembershipWriteFence?.();
          if (role !== 'OWNER' || String(current.ownerId) !== userId) {
            console.warn('Workspace ownership mismatch blocked an owner-only mutation.');
            throw new ApiError(404, 'Workspace not found', undefined, 'WORKSPACE_NOT_FOUND');
          }
          const deleted = await Workspace.findOneAndUpdate(
            { _id: objectId, status: 'ACTIVE', ownerId },
            {
              $set: {
                status: 'DELETED',
                deletedAt: new Date(),
                deletedBy: ownerId,
              },
            },
            { returnDocument: 'after', session },
          ).lean();
          if (!deleted) {
            throw new ApiError(404, 'Workspace not found', undefined, 'WORKSPACE_NOT_FOUND');
          }
          return true;
        },
        'Unable to delete workspace',
        'WORKSPACE_DELETE_FAILED',
      );
    },
  };
}

class SlugCollisionError extends Error {}

export const workspaceService = createWorkspaceService();
export type WorkspaceService = ReturnType<typeof createWorkspaceService>;
