import assert from 'node:assert/strict';
import cookieParser from 'cookie-parser';
import express from 'express';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { User } from '../models/User.js';
import { Workspace } from '../models/Workspace.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { createWorkspaceRouter } from '../routes/workspaceRoutes.js';
import { createWorkspaceService } from '../services/workspaceService.js';
import {
  inspectWorkspaceIndexes,
  verifyWorkspaceIndexes,
} from '../services/workspaceIndexReadiness.js';
import { errorHandler } from '../middlewares/errorHandler.js';
import { ApiError } from '../utils/ApiError.js';

const TEST_DATABASE = 'worksync_ai_phase_2_1_1_test';
const TEST_PASSWORD_HASH = '$2a$10$test-only-placeholder-hash-not-a-usable-credential';
let replicaSet: MongoMemoryReplSet;

type Identity = { id: string; name: string; email: string };
type TenantFixture = {
  identities: Record<'A' | 'B' | 'C' | 'D' | 'E', Identity>;
  tokens: Map<string, Identity & { avatar: null; isEmailVerified: true; emailVerifiedAt: Date }>;
  app: express.Express;
  alphaId: Types.ObjectId;
  betaId: Types.ObjectId;
  gammaId: Types.ObjectId;
};

async function assertIsolatedDatabase(): Promise<void> {
  assert.ok(replicaSet, 'integration replica set must be initialized');
  const uri = new URL(replicaSet.getUri(TEST_DATABASE));
  assert.equal(uri.protocol, 'mongodb:');
  assert.equal(uri.pathname, `/${TEST_DATABASE}`);
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(uri.hostname));
  assert.equal(mongoose.connection.readyState, 1);
  assert.equal(mongoose.connection.name, TEST_DATABASE);
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(mongoose.connection.host));
}

async function clearOnlyIsolatedCollections(): Promise<void> {
  await assertIsolatedDatabase();
  await Promise.all([
    User.deleteMany({}),
    WorkspaceMember.deleteMany({}),
    Workspace.deleteMany({}),
  ]);
}

async function seedIdentities(): Promise<TenantFixture> {
  const identities = {
    A: {
      id: new Types.ObjectId().toString(),
      name: 'Identity A',
      email: 'identity-a@test.invalid',
    },
    B: {
      id: new Types.ObjectId().toString(),
      name: 'Identity B',
      email: 'identity-b@test.invalid',
    },
    C: {
      id: new Types.ObjectId().toString(),
      name: 'Identity C',
      email: 'identity-c@test.invalid',
    },
    D: {
      id: new Types.ObjectId().toString(),
      name: 'Identity D',
      email: 'identity-d@test.invalid',
    },
    E: {
      id: new Types.ObjectId().toString(),
      name: 'Identity E',
      email: 'identity-e@test.invalid',
    },
  } satisfies Record<'A' | 'B' | 'C' | 'D' | 'E', Identity>;
  await User.create(
    Object.values(identities).map((identity) => ({
      _id: identity.id,
      name: identity.name,
      email: identity.email,
      passwordHash: TEST_PASSWORD_HASH,
      isEmailVerified: true,
      emailVerifiedAt: new Date(),
    })),
  );

  const tokens = new Map(
    Object.entries(identities).map(([key, identity]) => [
      `integration-user-${key}`,
      { ...identity, avatar: null, isEmailVerified: true as const, emailVerifiedAt: new Date() },
    ]),
  );
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(
    '/api/workspaces',
    createWorkspaceRouter({
      authenticate: async (token) => {
        const user = tokens.get(token);
        if (!user) throw new ApiError(401, 'Authentication required', undefined, 'UNAUTHENTICATED');
        return user;
      },
      readDatabaseStatus: () => 'connected',
      ensureWorkspaceIndexes: verifyWorkspaceIndexes,
      clientUrl: 'http://localhost:5173',
      nodeEnv: 'test',
    }),
  );
  app.use(errorHandler);

  const response = await request(app)
    .post('/api/workspaces')
    .set('Cookie', 'worksync_access=integration-user-A')
    .set('Origin', 'http://localhost:5173')
    .send({ name: 'Alpha', description: 'Tenant Alpha' });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  const alphaId = new Types.ObjectId(response.body.workspace.id);

  await WorkspaceMember.create([
    { workspaceId: alphaId, userId: identities.B.id, role: 'ADMIN', status: 'ACTIVE' },
    { workspaceId: alphaId, userId: identities.C.id, role: 'MANAGER', status: 'ACTIVE' },
    { workspaceId: alphaId, userId: identities.D.id, role: 'MEMBER', status: 'ACTIVE' },
  ]);

  const betaId = new Types.ObjectId();
  const gammaId = new Types.ObjectId();
  await Workspace.create([
    {
      _id: betaId,
      name: 'Beta',
      slug: 'beta-fixture',
      description: 'Tenant Beta',
      ownerId: identities.B.id,
      createdBy: identities.B.id,
      status: 'ACTIVE',
    },
    {
      _id: gammaId,
      name: 'Gamma',
      slug: 'gamma-fixture',
      description: 'Tenant Gamma',
      ownerId: identities.E.id,
      createdBy: identities.E.id,
      status: 'ACTIVE',
    },
  ]);
  await WorkspaceMember.create([
    { workspaceId: betaId, userId: identities.B.id, role: 'OWNER', status: 'ACTIVE' },
    { workspaceId: betaId, userId: identities.A.id, role: 'MEMBER', status: 'ACTIVE' },
    { workspaceId: gammaId, userId: identities.E.id, role: 'OWNER', status: 'ACTIVE' },
  ]);
  return { identities, tokens, app, alphaId, betaId, gammaId };
}

function withIdentity(key: 'A' | 'B' | 'C' | 'D' | 'E') {
  return (test: request.Test) => test.set('Cookie', `worksync_access=integration-user-${key}`);
}

async function createWorkspaceFixture(ownerId: string, slug: string) {
  const workspace = await Workspace.create({
    name: 'Concurrent workspace',
    slug,
    description: '',
    ownerId,
    createdBy: ownerId,
    status: 'ACTIVE',
  });
  await WorkspaceMember.create({
    workspaceId: workspace._id,
    userId: ownerId,
    role: 'OWNER',
    status: 'ACTIVE',
  });
  return workspace;
}

beforeAll(async () => {
  if (mongoose.connection.readyState !== 0) {
    throw new Error('Integration suite requires an unused default Mongoose connection.');
  }
  replicaSet = await MongoMemoryReplSet.create({
    binary: { version: '8.0.17' },
    instanceOpts: [{ launchTimeout: 60_000 }],
    replSet: { count: 1, dbName: TEST_DATABASE, storageEngine: 'wiredTiger' },
  });
  const uri = replicaSet.getUri(TEST_DATABASE);
  await mongoose.connect(uri, { dbName: TEST_DATABASE, autoIndex: false });
  await assertIsolatedDatabase();
  await Promise.all([
    User.createIndexes(),
    Workspace.createIndexes(),
    WorkspaceMember.createIndexes(),
  ]);
  await verifyWorkspaceIndexes();
}, 180_000);

beforeEach(clearOnlyIsolatedCollections);

afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await assertIsolatedDatabase();
    await mongoose.disconnect();
  }
  if (replicaSet) await replicaSet.stop();
});

describe('workspace replica-set integration', () => {
  it('runs transactions and restores the database after a mid-transaction failure', async () => {
    const userId = new Types.ObjectId().toString();
    const service = createWorkspaceService({
      afterWorkspaceInsertedInTransaction: async () => {
        throw new Error('controlled integration failure');
      },
    });
    await expect(service.createWorkspace({ name: 'Rollback' }, userId)).rejects.toMatchObject({
      statusCode: 500,
      code: 'WORKSPACE_CREATE_FAILED',
    });
    expect(await Workspace.countDocuments({})).toBe(0);
    expect(await WorkspaceMember.countDocuments({})).toBe(0);
  });

  it('enforces actual index definitions and duplicate constraints in MongoDB', async () => {
    const indexes = await inspectWorkspaceIndexes();
    expect(indexes.missing).toEqual([]);
    expect(indexes.workspace.map((index) => index.name)).toEqual(
      expect.arrayContaining([
        'workspace_slug_unique',
        'workspace_status_recent',
        'workspace_owner_status',
      ]),
    );
    expect(indexes.membership.map((index) => index.name)).toEqual(
      expect.arrayContaining([
        'workspace_member_unique',
        'workspace_member_user_active',
        'workspace_member_workspace_active',
        'workspace_member_role',
        'workspace_one_active_owner',
      ]),
    );

    const ownerId = new Types.ObjectId();
    const otherId = new Types.ObjectId();
    const workspace = await createWorkspaceFixture(ownerId.toString(), 'unique-slug');
    await expect(
      Workspace.create({
        name: 'Duplicate slug',
        slug: 'unique-slug',
        ownerId: otherId,
        createdBy: otherId,
        status: 'ACTIVE',
      }),
    ).rejects.toMatchObject({ code: 11000 });
    await expect(
      WorkspaceMember.create({
        workspaceId: workspace._id,
        userId: ownerId,
        role: 'OWNER',
        status: 'ACTIVE',
      }),
    ).rejects.toMatchObject({ code: 11000 });
    await expect(
      WorkspaceMember.create({
        workspaceId: workspace._id,
        userId: otherId,
        role: 'OWNER',
        status: 'ACTIVE',
      }),
    ).rejects.toMatchObject({ code: 11000 });
    await WorkspaceMember.create({
      workspaceId: workspace._id,
      userId: otherId,
      role: 'OWNER',
      status: 'REMOVED',
    });
    const otherWorkspace = await createWorkspaceFixture(otherId.toString(), 'other-owner-slug');
    await WorkspaceMember.create({
      workspaceId: otherWorkspace._id,
      userId: ownerId,
      role: 'MEMBER',
      status: 'ACTIVE',
    });
  });

  it('fails closed when runtime indexes are missing without creating them', async () => {
    const fixture = await seedIdentities();
    await Workspace.collection.dropIndex('workspace_status_recent');

    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use(
      '/api/workspaces',
      createWorkspaceRouter({
        authenticate: async (token) => {
          const user = fixture.tokens.get(token);
          if (!user)
            throw new ApiError(401, 'Authentication required', undefined, 'UNAUTHENTICATED');
          return user;
        },
        readDatabaseStatus: () => 'connected',
        clientUrl: 'http://localhost:5173',
        nodeEnv: 'test',
      }),
    );
    app.use(errorHandler);

    const response = await request(app)
      .get('/api/workspaces')
      .set('Cookie', 'worksync_access=integration-user-A');
    expect(response.status).toBe(503);
    expect(response.body.code).toBe('WORKSPACE_INDEXES_NOT_READY');
    const remainingIndexes = await Workspace.collection.listIndexes().toArray();
    expect(remainingIndexes.some((index) => index.name === 'workspace_status_recent')).toBe(false);

    await Workspace.createIndexes();
    await verifyWorkspaceIndexes();
  });

  it('isolates five identities across tenants and enforces workspace role capabilities over HTTP', async () => {
    const fixture = await seedIdentities();
    const { app, alphaId, betaId, gammaId } = fixture;
    const callAs = (key: 'A' | 'B' | 'C' | 'D' | 'E') => withIdentity(key);

    const expectedVisible: Record<'A' | 'B' | 'C' | 'D' | 'E', string[]> = {
      A: [String(alphaId), String(betaId)],
      B: [String(alphaId), String(betaId)],
      C: [String(alphaId)],
      D: [String(alphaId)],
      E: [String(gammaId)],
    };
    for (const key of ['A', 'B', 'C', 'D', 'E'] as const) {
      const response = await callAs(key)(request(app).get('/api/workspaces'));
      expect(response.status).toBe(200);
      expect(
        response.body.workspaces.map((workspace: { id: string }) => workspace.id).sort(),
      ).toEqual(expectedVisible[key].sort());
    }

    const memberAlpha = await callAs('D')(request(app).get(`/api/workspaces/${alphaId}`));
    expect(memberAlpha.status).toBe(200);
    expect(memberAlpha.body.workspace.role).toBe('MEMBER');
    const foreignAlpha = await callAs('E')(request(app).get(`/api/workspaces/${alphaId}`));
    expect(foreignAlpha.status).toBe(404);
    const foreignPatch = await callAs('E')(
      request(app).patch(`/api/workspaces/${alphaId}`).set('Origin', 'http://localhost:5173'),
    ).send({ name: 'Tenant breach' });
    expect(foreignPatch.status).toBe(404);

    const adminPatch = await callAs('B')(
      request(app).patch(`/api/workspaces/${alphaId}`).set('Origin', 'http://localhost:5173'),
    ).send({ name: 'Alpha by admin' });
    expect(adminPatch.status).toBe(200);
    const managerPatch = await callAs('C')(
      request(app).patch(`/api/workspaces/${alphaId}`).set('Origin', 'http://localhost:5173'),
    ).send({ name: 'Forbidden manager edit' });
    expect(managerPatch.status).toBe(403);
    const memberPatch = await callAs('D')(
      request(app).patch(`/api/workspaces/${alphaId}`).set('Origin', 'http://localhost:5173'),
    ).send({ name: 'Forbidden member edit' });
    expect(memberPatch.status).toBe(403);
    const memberOnBetaPatch = await callAs('A')(
      request(app).patch(`/api/workspaces/${betaId}`).set('Origin', 'http://localhost:5173'),
    ).send({ name: 'Wrong tenant role' });
    expect(memberOnBetaPatch.status).toBe(403);
    const managerDelete = await callAs('C')(
      request(app).delete(`/api/workspaces/${alphaId}`).set('Origin', 'http://localhost:5173'),
    );
    expect(managerDelete.status).toBe(403);
    const adminDeleteAlpha = await callAs('B')(
      request(app).delete(`/api/workspaces/${alphaId}`).set('Origin', 'http://localhost:5173'),
    );
    expect(adminDeleteAlpha.status).toBe(403);
    const ownerDeleteBeta = await callAs('B')(
      request(app).delete(`/api/workspaces/${betaId}`).set('Origin', 'http://localhost:5173'),
    );
    expect(ownerDeleteBeta.status).toBe(200);
    const deletedBeta = await callAs('B')(request(app).get(`/api/workspaces/${betaId}`));
    expect(deletedBeta.status).toBe(404);

    const massAssignment = await callAs('A')(
      request(app).patch(`/api/workspaces/${alphaId}`).set('Origin', 'http://localhost:5173'),
    ).send({ ownerId: fixture.identities.E.id, role: 'OWNER' });
    expect(massAssignment.status).toBe(400);
    expect((await callAs('E')(request(app).get(`/api/workspaces/${gammaId}`))).status).toBe(200);
  });

  it('serializes a concurrent role revocation against a protected workspace mutation', async () => {
    const ownerId = new Types.ObjectId().toString();
    const adminId = new Types.ObjectId().toString();
    await User.create({
      _id: ownerId,
      name: 'Concurrency Owner',
      email: 'concurrency-owner@test.invalid',
      passwordHash: TEST_PASSWORD_HASH,
      isEmailVerified: true,
      emailVerifiedAt: new Date(),
    });
    await User.create({
      _id: adminId,
      name: 'Concurrency Admin',
      email: 'concurrency-admin@test.invalid',
      passwordHash: TEST_PASSWORD_HASH,
      isEmailVerified: true,
      emailVerifiedAt: new Date(),
    });
    const workspace = await createWorkspaceFixture(ownerId, 'concurrent-owner-slug');
    await WorkspaceMember.create({
      workspaceId: workspace._id,
      userId: adminId,
      role: 'ADMIN',
      status: 'ACTIVE',
    });

    let signalFence!: () => void;
    let releaseFence!: () => void;
    const fenceReached = new Promise<void>((resolve) => (signalFence = resolve));
    const holdFence = new Promise<void>((resolve) => (releaseFence = resolve));
    const service = createWorkspaceService({
      afterMembershipWriteFence: async () => {
        signalFence();
        await holdFence;
      },
    });
    const mutation = service.updateWorkspace(
      String(workspace._id),
      { name: 'Updated in order' },
      adminId,
    );
    await fenceReached;
    const revocation = mongoose.connection.transaction(async (session) => {
      const updated = await WorkspaceMember.findOneAndUpdate(
        { workspaceId: workspace._id, userId: new Types.ObjectId(adminId), status: 'ACTIVE' },
        { $set: { role: 'MEMBER' as const }, $inc: { authorizationVersion: 1 } },
        { returnDocument: 'after', session },
      );
      assert.ok(updated);
    });
    releaseFence();
    await Promise.all([mutation, revocation]);

    const member = await WorkspaceMember.findOne({
      workspaceId: workspace._id,
      userId: adminId,
    }).lean();
    const finalWorkspace = await Workspace.findById(workspace._id).lean();
    expect(member?.role).toBe('MEMBER');
    expect(member?.authorizationVersion).toBeGreaterThanOrEqual(2);
    expect(finalWorkspace?.name).toBe('Updated in order');
    await expect(
      createWorkspaceService().updateWorkspace(
        String(workspace._id),
        { name: 'After revocation' },
        adminId,
      ),
    ).rejects.toMatchObject({ statusCode: 404, code: 'WORKSPACE_NOT_FOUND' });
  });

  it('does not reveal workspace records to an unauthenticated request', async () => {
    const fixture = await seedIdentities();
    const response = await request(fixture.app).get('/api/workspaces');
    expect(response.status).toBe(401);
    expect(response.body.code).toBe('UNAUTHENTICATED');
  });
});
