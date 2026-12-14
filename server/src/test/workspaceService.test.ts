import mongoose, { Types } from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorkspaceService } from '../services/workspaceService.js';

const mocks = vi.hoisted(() => ({
  Workspace: {
    collection: { name: 'workspaces' },
    create: vi.fn(),
    aggregate: vi.fn(),
    findOne: vi.fn(),
    findOneAndUpdate: vi.fn(),
  },
  WorkspaceMember: {
    collection: { name: 'workspacemembers' },
    create: vi.fn(),
    aggregate: vi.fn(),
    findOne: vi.fn(),
    findOneAndUpdate: vi.fn(),
  },
}));

vi.mock('../models/Workspace.js', () => ({ Workspace: mocks.Workspace }));
vi.mock('../models/WorkspaceMember.js', () => ({
  WORKSPACE_ROLES: ['OWNER', 'ADMIN', 'MANAGER', 'MEMBER'],
  WorkspaceMember: mocks.WorkspaceMember,
}));

const ownerId = new Types.ObjectId();
const workspaceId = new Types.ObjectId();
const createdAt = new Date('2026-12-01T00:00:00.000Z');
const workspaceRow = {
  _id: workspaceId,
  name: 'Operations',
  slug: 'operations-123456789abc',
  description: '',
  ownerId,
  createdBy: ownerId,
  status: 'ACTIVE',
  createdAt,
  updatedAt: createdAt,
};

function transactionSession() {
  return {
    withTransaction: vi.fn(async (operation: () => Promise<void>) => operation()),
    endSession: vi.fn().mockResolvedValue(undefined),
  };
}

function queryResult<T>(value: T) {
  const query = {
    select: vi.fn(() => query),
    session: vi.fn(() => query),
    lean: vi.fn(() => Promise.resolve(value)),
  };
  return query;
}

beforeEach(() => {
  for (const model of Object.values(mocks)) {
    for (const value of Object.values(model)) {
      if (typeof value === 'function' && 'mockReset' in value)
        (value as ReturnType<typeof vi.fn>).mockReset();
    }
  }
});

afterEach(() => vi.restoreAllMocks());

describe('workspace persistence service', () => {
  it('creates the workspace and OWNER membership in one Mongo transaction', async () => {
    const session = transactionSession();
    vi.spyOn(mongoose, 'startSession').mockResolvedValue(session as never);
    mocks.Workspace.create.mockImplementation(async ([input]) => [
      { ...workspaceRow, ...input, _id: workspaceId },
    ]);
    mocks.WorkspaceMember.create.mockResolvedValue([]);

    const result = await createWorkspaceService().createWorkspace(
      { name: 'Operations' },
      String(ownerId),
    );

    expect(mocks.Workspace.create).toHaveBeenCalledOnce();
    expect(mocks.Workspace.create.mock.calls[0]?.[1]).toEqual({ session });
    expect(mocks.Workspace.create.mock.calls[0]?.[0][0]).toMatchObject({
      name: 'Operations',
      description: '',
      slug: /^operations-[a-f\d]{12}$/,
      ownerId,
      createdBy: ownerId,
      status: 'ACTIVE',
    });
    expect(mocks.WorkspaceMember.create).toHaveBeenCalledWith(
      [
        {
          workspaceId,
          userId: ownerId,
          role: 'OWNER',
          status: 'ACTIVE',
          authorizationVersion: 0,
        },
      ],
      { session },
    );
    expect(session.withTransaction).toHaveBeenCalledOnce();
    expect(session.endSession).toHaveBeenCalledOnce();
    expect(result.role).toBe('OWNER');
    expect(result.id).toBe(String(workspaceId));
  });

  it('fails safely if owner membership creation fails inside the transaction', async () => {
    const session = transactionSession();
    vi.spyOn(mongoose, 'startSession').mockResolvedValue(session as never);
    mocks.Workspace.create.mockResolvedValue([{ ...workspaceRow }]);
    mocks.WorkspaceMember.create.mockRejectedValue(new Error('private database detail'));

    await expect(
      createWorkspaceService().createWorkspace({ name: 'Operations' }, String(ownerId)),
    ).rejects.toMatchObject({ statusCode: 500, code: 'WORKSPACE_CREATE_FAILED' });
    expect(session.withTransaction).toHaveBeenCalledOnce();
    expect(session.endSession).toHaveBeenCalledOnce();
  });

  it('does not fall back to non-transactional writes when transactions are unavailable', async () => {
    const session = transactionSession();
    session.withTransaction.mockRejectedValue({
      code: 20,
      codeName: 'IllegalOperation',
      message: 'Transaction numbers are only allowed on a replica set member',
    });
    vi.spyOn(mongoose, 'startSession').mockResolvedValue(session as never);

    await expect(
      createWorkspaceService().createWorkspace({ name: 'Operations' }, String(ownerId)),
    ).rejects.toMatchObject({ statusCode: 503, code: 'WORKSPACE_TRANSACTIONS_UNAVAILABLE' });
    expect(mocks.Workspace.create).not.toHaveBeenCalled();
    expect(mocks.WorkspaceMember.create).not.toHaveBeenCalled();
    expect(session.endSession).toHaveBeenCalledOnce();
  });

  it('retries a unique slug collision using a fresh transaction', async () => {
    const sessions = [transactionSession(), transactionSession()];
    vi.spyOn(mongoose, 'startSession')
      .mockResolvedValueOnce(sessions[0] as never)
      .mockResolvedValueOnce(sessions[1] as never);
    mocks.Workspace.create
      .mockRejectedValueOnce(
        Object.assign(new Error('duplicate slug'), { code: 11000, keyPattern: { slug: 1 } }),
      )
      .mockResolvedValueOnce([{ ...workspaceRow }]);
    mocks.WorkspaceMember.create.mockResolvedValue([]);

    const result = await createWorkspaceService().createWorkspace(
      { name: 'Operations' },
      String(ownerId),
    );
    expect(result.role).toBe('OWNER');
    expect(mongoose.startSession).toHaveBeenCalledTimes(2);
    expect(sessions[0]?.endSession).toHaveBeenCalledOnce();
    expect(sessions[1]?.endSession).toHaveBeenCalledOnce();
  });

  it('lists only active memberships through one paginated aggregation', async () => {
    mocks.WorkspaceMember.aggregate.mockResolvedValue([
      {
        workspaces: [{ ...workspaceRow, role: 'ADMIN' }],
        count: [{ total: 25 }],
        ownershipInconsistencies: [],
      },
    ]);

    const result = await createWorkspaceService().listWorkspaces(String(ownerId), 2, 10);
    const pipeline = mocks.WorkspaceMember.aggregate.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >[];
    expect(pipeline[0]).toEqual({ $match: { userId: ownerId, status: 'ACTIVE' } });
    expect(pipeline.some((stage) => '$lookup' in stage)).toBe(true);
    expect(pipeline.at(-1)).toHaveProperty('$facet.workspaces');
    expect(result.pagination).toEqual({ page: 2, limit: 10, total: 25, totalPages: 3 });
    expect(result.workspaces[0]).toMatchObject({ id: String(workspaceId), role: 'ADMIN' });
  });

  it('updates only active workspaces and returns the caller workspace role', async () => {
    const session = transactionSession();
    vi.spyOn(mongoose, 'startSession').mockResolvedValue(session as never);
    mocks.Workspace.findOne.mockReturnValue(queryResult(workspaceRow));
    mocks.WorkspaceMember.findOne.mockReturnValue(queryResult({ _id: workspaceId }));
    mocks.WorkspaceMember.findOneAndUpdate.mockReturnValue(queryResult({ role: 'OWNER' }));
    mocks.Workspace.findOneAndUpdate.mockReturnValue({
      lean: () => Promise.resolve(workspaceRow),
    });
    const result = await createWorkspaceService().updateWorkspace(
      String(workspaceId),
      { name: 'Renamed' },
      String(ownerId),
    );
    expect(mocks.Workspace.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: workspaceId, status: 'ACTIVE', ownerId },
      { $set: { name: 'Renamed' } },
      { returnDocument: 'after', runValidators: true, session },
    );
    expect(mocks.WorkspaceMember.findOneAndUpdate).toHaveBeenCalledWith(
      {
        workspaceId,
        userId: ownerId,
        status: 'ACTIVE',
        role: { $in: ['OWNER', 'ADMIN'] },
      },
      { $inc: { authorizationVersion: 1 } },
      { returnDocument: 'after', session },
    );
    expect(result.role).toBe('OWNER');
    expect(result.slug).toBe(workspaceRow.slug);
  });

  it('soft-deletes without deleting the workspace or membership records', async () => {
    const session = transactionSession();
    vi.spyOn(mongoose, 'startSession').mockResolvedValue(session as never);
    mocks.Workspace.findOne.mockReturnValue(queryResult(workspaceRow));
    mocks.WorkspaceMember.findOne.mockReturnValue(queryResult({ _id: workspaceId }));
    mocks.WorkspaceMember.findOneAndUpdate.mockReturnValue(queryResult({ role: 'OWNER' }));
    mocks.Workspace.findOneAndUpdate.mockReturnValue({ lean: () => Promise.resolve(workspaceRow) });
    await createWorkspaceService().softDeleteWorkspace(String(workspaceId), String(ownerId));
    expect(mocks.Workspace.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: workspaceId, status: 'ACTIVE', ownerId },
      {
        $set: expect.objectContaining({
          status: 'DELETED',
          deletedBy: ownerId,
          deletedAt: expect.any(Date),
        }),
      },
      { returnDocument: 'after', session },
    );
    expect(mocks.WorkspaceMember.create).not.toHaveBeenCalled();
  });
});
