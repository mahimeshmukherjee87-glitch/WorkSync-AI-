import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import { createHash } from 'node:crypto';
import express from 'express';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { AuthSession } from '../models/AuthSession.js';
import { User } from '../models/User.js';
import { Workspace } from '../models/Workspace.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { WorkspaceInvitation } from '../models/WorkspaceInvitation.js';
import { createInvitationRouter } from '../routes/invitationRoutes.js';
import { VerificationChallenge } from '../models/VerificationChallenge.js';
import { createWorkspaceRouter } from '../routes/workspaceRoutes.js';
import { createWorkspaceService } from '../services/workspaceService.js';
import {
  inspectWorkspaceIndexes,
  verifyWorkspaceIndexes,
} from '../services/workspaceIndexReadiness.js';
import { errorHandler } from '../middlewares/errorHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { emailService } from '../services/emailService.js';
import { verifyInvitationIndexes } from '../services/invitationIndexReadiness.js';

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
    AuthSession.deleteMany({}),
    VerificationChallenge.deleteMany({}),
    WorkspaceInvitation.deleteMany({}),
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
  const authenticate = async (token: string) => {
    const user = tokens.get(token);
    if (!user) throw new ApiError(401, 'Authentication required', undefined, 'UNAUTHENTICATED');
    return user;
  };
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(
    '/api/workspaces',
    createWorkspaceRouter({
      authenticate,
      readDatabaseStatus: () => 'connected',
      ensureWorkspaceIndexes: verifyWorkspaceIndexes,
      ensureInvitationIndexes: verifyInvitationIndexes,
      clientUrl: 'http://localhost:5173',
      nodeEnv: 'test',
    }),
  );
  app.use(
    '/api/invitations',
    createInvitationRouter({
      authenticate,
      readDatabaseStatus: () => 'connected',
      ensureInvitationIndexes: verifyInvitationIndexes,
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

const AUTHENTICATED_TEST_PASSWORD = 'IntegrationPassword2026!';
const AUTHENTICATED_USERS = ['A', 'B', 'C', 'D', 'E'] as const;

async function createRealAuthenticationFixture() {
  const identities = Object.fromEntries(
    AUTHENTICATED_USERS.map((key) => [
      key,
      {
        id: new Types.ObjectId().toString(),
        name: `Authenticated user ${key}`,
        email: `authenticated-${key.toLowerCase()}@test.invalid`,
      },
    ]),
  ) as Record<'A' | 'B' | 'C' | 'D' | 'E', Identity>;
  const passwordHash = await bcrypt.hash(AUTHENTICATED_TEST_PASSWORD, 4);
  await User.create(
    Object.values(identities).map((identity) => ({
      _id: identity.id,
      name: identity.name,
      email: identity.email,
      passwordHash,
      isEmailVerified: true,
      emailVerifiedAt: new Date(),
    })),
  );

  const app = createApp({
    clientUrl: 'http://localhost:5173',
    nodeEnv: 'test',
    readDatabaseStatus: () => 'connected',
    ensureWorkspaceIndexes: verifyWorkspaceIndexes,
  });
  const agents = Object.fromEntries(
    AUTHENTICATED_USERS.map((key) => [key, request.agent(app)]),
  ) as Record<'A' | 'B' | 'C' | 'D' | 'E', ReturnType<typeof request.agent>>;

  for (const key of AUTHENTICATED_USERS) {
    const login = await agents[key]
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ email: identities[key].email, password: AUTHENTICATED_TEST_PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.requiresEmailVerification).toBe(false);
    expect(login.body.user.id).toBe(identities[key].id);
    expect(String(login.headers['set-cookie'])).toContain('worksync_access=');
    expect(String(login.headers['set-cookie'])).toContain('HttpOnly');
  }

  return { app, agents, identities };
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
    WorkspaceInvitation.createIndexes(),
  ]);
  await verifyWorkspaceIndexes();
  await verifyInvitationIndexes();
}, 180_000);

beforeEach(clearOnlyIsolatedCollections);
afterEach(() => vi.restoreAllMocks());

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

  it('verifies authenticated HTTP workspace CRUD, tenant isolation, and role permissions', async () => {
    const { app, agents, identities } = await createRealAuthenticationFixture();
    const anonymousCreate = await request(app)
      .post('/api/workspaces')
      .set('Origin', 'http://localhost:5173')
      .send({ name: 'Anonymous workspace' });
    expect(anonymousCreate.status).toBe(401);

    const unverifiedId = new Types.ObjectId();
    await User.create({
      _id: unverifiedId,
      name: 'Unverified test identity',
      email: 'unverified@test.invalid',
      passwordHash: await bcrypt.hash(AUTHENTICATED_TEST_PASSWORD, 4),
      isEmailVerified: false,
    });
    const unverified = request.agent(app);
    const unverifiedLogin = await unverified
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'unverified@test.invalid', password: AUTHENTICATED_TEST_PASSWORD });
    expect(unverifiedLogin.status).toBe(503);
    expect(String(unverifiedLogin.headers['set-cookie'])).not.toContain('worksync_access=');
    expect((await unverified.post('/api/workspaces').send({ name: 'No session' })).status).toBe(
      401,
    );

    const forgedCreate = await agents.A.post('/api/workspaces')
      .set('Origin', 'http://localhost:5173')
      .send({ name: 'Forged owner', ownerId: identities.E.id });
    expect(forgedCreate.status).toBe(400);

    const alphaResponse = await agents.A.post('/api/workspaces')
      .set('Origin', 'http://localhost:5173')
      .send({ name: 'Workspace Alpha', description: 'Created through real login' });
    expect(alphaResponse.status).toBe(201);
    const alphaId = new Types.ObjectId(alphaResponse.body.workspace.id);
    expect(alphaResponse.body.workspace.ownerId).toBe(identities.A.id);
    expect(alphaResponse.body.workspace.role).toBe('OWNER');
    expect(await Workspace.countDocuments({ _id: alphaId })).toBe(1);
    expect(
      await WorkspaceMember.countDocuments({
        workspaceId: alphaId,
        userId: identities.A.id,
        role: 'OWNER',
        status: 'ACTIVE',
      }),
    ).toBe(1);

    const betaResponse = await agents.B.post('/api/workspaces')
      .set('Origin', 'http://localhost:5173')
      .send({ name: 'Workspace Beta' });
    const gammaResponse = await agents.E.post('/api/workspaces')
      .set('Origin', 'http://localhost:5173')
      .send({ name: 'Workspace Gamma' });
    expect(betaResponse.status).toBe(201);
    expect(gammaResponse.status).toBe(201);
    const betaId = new Types.ObjectId(betaResponse.body.workspace.id);
    const gammaId = new Types.ObjectId(gammaResponse.body.workspace.id);
    await WorkspaceMember.create([
      { workspaceId: alphaId, userId: identities.B.id, role: 'ADMIN', status: 'ACTIVE' },
      { workspaceId: alphaId, userId: identities.C.id, role: 'MANAGER', status: 'ACTIVE' },
      { workspaceId: alphaId, userId: identities.D.id, role: 'MEMBER', status: 'ACTIVE' },
      { workspaceId: betaId, userId: identities.A.id, role: 'MEMBER', status: 'ACTIVE' },
    ]);

    const alphaSlug = alphaResponse.body.workspace.slug as string;
    const paginatedList = await agents.A.get('/api/workspaces?page=1&limit=1');
    expect(paginatedList.status).toBe(200);
    expect(paginatedList.body.pagination).toMatchObject({
      page: 1,
      limit: 1,
      total: 2,
      totalPages: 2,
    });
    expect(paginatedList.body.workspaces).toHaveLength(1);
    expect((await agents.A.get('/api/workspaces?unsupported=true')).status).toBe(400);

    const visibleByIdentity: Record<'A' | 'B' | 'C' | 'D' | 'E', string[]> = {
      A: [String(alphaId), String(betaId)],
      B: [String(alphaId), String(betaId)],
      C: [String(alphaId)],
      D: [String(alphaId)],
      E: [String(gammaId)],
    };
    for (const key of AUTHENTICATED_USERS) {
      const listing = await agents[key].get('/api/workspaces');
      expect(listing.status).toBe(200);
      expect(
        listing.body.workspaces.map((workspace: { id: string }) => workspace.id).sort(),
      ).toEqual(visibleByIdentity[key].sort());
    }

    for (const key of ['A', 'B', 'C', 'D'] as const) {
      expect((await agents[key].get(`/api/workspaces/${alphaId}`)).status).toBe(200);
    }
    expect((await agents.E.get(`/api/workspaces/${alphaId}`)).status).toBe(404);
    expect((await agents.A.get('/api/workspaces/not-an-object-id')).status).toBe(400);

    const adminUpdate = await agents.B.patch(`/api/workspaces/${alphaId}`)
      .set('Origin', 'http://localhost:5173')
      .send({ name: 'Alpha renamed by admin' });
    expect(adminUpdate.status).toBe(200);
    expect(adminUpdate.body.workspace.slug).toBe(alphaSlug);
    expect(
      (
        await agents.A.patch(`/api/workspaces/${alphaId}`)
          .set('Origin', 'http://localhost:5173')
          .send({ description: 'Owner can edit' })
      ).status,
    ).toBe(200);
    for (const key of ['C', 'D'] as const) {
      expect(
        (
          await agents[key]
            .patch(`/api/workspaces/${alphaId}`)
            .set('Origin', 'http://localhost:5173')
            .send({ name: 'Role escalation attempt' })
        ).status,
      ).toBe(403);
    }
    expect(
      (
        await agents.A.patch(`/api/workspaces/${betaId}`)
          .set('Origin', 'http://localhost:5173')
          .send({ name: 'Owner in another tenant' })
      ).status,
    ).toBe(403);
    const forgedRole = await agents.A.patch(`/api/workspaces/${alphaId}`)
      .set('Origin', 'http://localhost:5173')
      .send({ ownerId: identities.E.id, status: 'ACTIVE', role: 'OWNER' });
    expect(forgedRole.status).toBe(400);
    expect(
      (await agents.E.patch(`/api/workspaces/${alphaId}`).send({ name: 'Non-member' })).status,
    ).toBe(404);

    for (const key of ['B', 'C', 'D'] as const) {
      expect(
        (
          await agents[key]
            .delete(`/api/workspaces/${alphaId}`)
            .set('Origin', 'http://localhost:5173')
        ).status,
      ).toBe(403);
    }
    expect(
      (await agents.A.delete(`/api/workspaces/${betaId}`).set('Origin', 'http://localhost:5173'))
        .status,
    ).toBe(403);

    const deleted = await agents.A.delete(`/api/workspaces/${alphaId}`).set(
      'Origin',
      'http://localhost:5173',
    );
    expect(deleted.status).toBe(200);
    const storedDeleted = await Workspace.findById(alphaId).lean();
    expect(storedDeleted?.status).toBe('DELETED');
    expect(storedDeleted?.deletedBy?.toString()).toBe(identities.A.id);
    expect(storedDeleted?.deletedAt).toBeInstanceOf(Date);
    expect(await WorkspaceMember.countDocuments({ workspaceId: alphaId })).toBe(4);
    const activeWorkspaceIds = (await agents.A.get('/api/workspaces')).body.workspaces.map(
      (workspace: { id: string }) => workspace.id,
    );
    expect(activeWorkspaceIds).not.toContain(String(alphaId));
    expect((await agents.A.get(`/api/workspaces/${alphaId}`)).status).toBe(404);
    expect(
      (
        await agents.A.patch(`/api/workspaces/${alphaId}`)
          .set('Origin', 'http://localhost:5173')
          .send({ name: 'Revive deleted workspace' })
      ).status,
    ).toBe(404);
    expect((await agents.B.get(`/api/workspaces/${betaId}`)).status).toBe(200);

    await WorkspaceMember.updateOne(
      { workspaceId: betaId, userId: identities.A.id },
      { $set: { status: 'REMOVED' } },
    );
    expect((await agents.A.get(`/api/workspaces/${betaId}`)).status).toBe(404);
    expect(
      (await agents.A.get('/api/workspaces')).body.workspaces.map((row: { id: string }) => row.id),
    ).toEqual([]);
    expect((await agents.E.get(`/api/workspaces/${gammaId}`)).status).toBe(200);
    expect(
      (await agents.E.delete(`/api/workspaces/${gammaId}`).set('Origin', 'http://localhost:5173'))
        .status,
    ).toBe(200);
    expect((await agents.E.get('/api/workspaces')).body.workspaces).toEqual([]);
  });

  it('rejects owner authority when active OWNER membership and ownerId disagree', async () => {
    const { agents, identities } = await createRealAuthenticationFixture();
    const created = await agents.A.post('/api/workspaces')
      .set('Origin', 'http://localhost:5173')
      .send({ name: 'Inconsistent ownership' });
    expect(created.status).toBe(201);
    const workspaceId = new Types.ObjectId(created.body.workspace.id);
    await WorkspaceMember.create({
      workspaceId,
      userId: identities.B.id,
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    await WorkspaceMember.updateOne(
      { workspaceId, userId: identities.A.id, role: 'OWNER', status: 'ACTIVE' },
      { $set: { userId: identities.E.id } },
    );

    for (const key of ['A', 'B', 'E'] as const) {
      const details = await agents[key].get(`/api/workspaces/${workspaceId}`);
      expect(details.status).toBe(503);
      expect(details.body.code).toBe('WORKSPACE_OWNERSHIP_INCONSISTENT');
    }
    expect(
      (
        await agents.E.delete(`/api/workspaces/${workspaceId}`).set(
          'Origin',
          'http://localhost:5173',
        )
      ).status,
    ).toBe(503);
    const unchanged = await Workspace.findById(workspaceId).lean();
    expect(unchanged?.ownerId.toString()).toBe(identities.A.id);
    expect(unchanged?.status).toBe('ACTIVE');
    expect(
      await WorkspaceMember.countDocuments({
        workspaceId,
        userId: identities.E.id,
        role: 'OWNER',
        status: 'ACTIVE',
      }),
    ).toBe(1);
  });

  it('rejects revoked and expired sessions through the actual access-cookie verifier', async () => {
    const { agents, identities } = await createRealAuthenticationFixture();
    expect((await agents.A.get('/api/workspaces')).status).toBe(200);
    const revokedSession = await AuthSession.findOne({ userId: identities.A.id });
    expect(revokedSession).not.toBeNull();
    await AuthSession.updateOne({ _id: revokedSession!._id }, { $set: { revokedAt: new Date() } });
    expect((await agents.A.get('/api/workspaces')).status).toBe(401);

    expect((await agents.B.get('/api/workspaces')).status).toBe(200);
    const expiredSession = await AuthSession.findOne({ userId: identities.B.id });
    expect(expiredSession).not.toBeNull();
    await AuthSession.updateOne(
      { _id: expiredSession!._id },
      { $set: { expiresAt: new Date(Date.now() - 60_000) } },
    );
    expect((await agents.B.get('/api/workspaces')).status).toBe(401);
  });
});

describe('workspace team and invitation integration', () => {
  it('creates digest-only invitations, enforces recipient identity, and accepts once', async () => {
    const fixture = await seedIdentities();
    const delivery = vi
      .spyOn(emailService, 'sendWorkspaceInvitationEmail')
      .mockResolvedValue('accepted');
    const created = await request(fixture.app)
      .post(`/api/workspaces/${fixture.alphaId}/invitations`)
      .set('Cookie', 'worksync_access=integration-user-A')
      .set('Origin', 'http://localhost:5173')
      .send({ email: fixture.identities.E.email.toUpperCase(), role: 'MEMBER' });
    expect(created.status).toBe(201);
    expect(created.body.invitation).toMatchObject({
      email: fixture.identities.E.email,
      role: 'MEMBER',
      status: 'PENDING',
      deliveryStatus: 'SENT',
    });
    expect(JSON.stringify(created.body)).not.toContain('tokenDigest');
    expect(delivery).toHaveBeenCalledOnce();
    const link = delivery.mock.calls[0]?.[0].invitationUrl;
    expect(link).toContain('/invitations/accept#');
    const token = new URL(link!).hash.slice(1);
    const record = await WorkspaceInvitation.findById(created.body.invitation.id)
      .select('+tokenDigest')
      .lean();
    expect(record?.tokenDigest).toBe(createHash('sha256').update(token).digest('hex'));
    expect(record?.tokenDigest).not.toBe(token);

    const preview = await request(fixture.app).post('/api/invitations/preview').send({ token });
    expect(preview.status).toBe(200);
    expect(preview.body.invitation).toMatchObject({
      workspaceName: 'Alpha',
      role: 'MEMBER',
      status: 'PENDING',
      workspaceAvailable: true,
    });
    const listed = await request(fixture.app)
      .get(`/api/workspaces/${fixture.alphaId}/invitations`)
      .set('Cookie', 'worksync_access=integration-user-A');
    expect(listed.status).toBe(200);
    expect(listed.body.invitations[0]).not.toHaveProperty('tokenDigest');

    const wrongAccount = await request(fixture.app)
      .post('/api/invitations/accept')
      .set('Cookie', 'worksync_access=integration-user-B')
      .set('Origin', 'http://localhost:5173')
      .send({ token });
    expect(wrongAccount.status).toBe(403);
    expect(wrongAccount.body.code).toBe('INVITATION_EMAIL_MISMATCH');

    const accepted = await request(fixture.app)
      .post('/api/invitations/accept')
      .set('Cookie', 'worksync_access=integration-user-E')
      .set('Origin', 'http://localhost:5173')
      .send({ token });
    expect(accepted.status).toBe(200);
    expect(accepted.body.workspaceId).toBe(String(fixture.alphaId));
    const replay = await request(fixture.app)
      .post('/api/invitations/accept')
      .set('Cookie', 'worksync_access=integration-user-E')
      .set('Origin', 'http://localhost:5173')
      .send({ token });
    expect(replay.status).toBe(409);
    expect(
      await WorkspaceMember.countDocuments({
        workspaceId: fixture.alphaId,
        userId: fixture.identities.E.id,
        status: 'ACTIVE',
      }),
    ).toBe(1);
  });

  it('enforces the OWNER and ADMIN matrix, prevents owner/self changes, and soft-removes members', async () => {
    const fixture = await seedIdentities();
    vi.spyOn(emailService, 'sendWorkspaceInvitationEmail').mockResolvedValue('accepted');
    const base = `/api/workspaces/${fixture.alphaId}`;
    const memberList = await request(fixture.app)
      .get(`${base}/members?page=1&limit=20`)
      .set('Cookie', 'worksync_access=integration-user-C');
    expect(memberList.status).toBe(200);
    expect(memberList.body.pagination.total).toBe(4);

    const adminInvite = await request(fixture.app)
      .post(`${base}/invitations`)
      .set('Cookie', 'worksync_access=integration-user-B')
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'new-person@test.invalid', role: 'ADMIN' });
    expect(adminInvite.status).toBe(403);
    const allowedAdminInvite = await request(fixture.app)
      .post(`${base}/invitations`)
      .set('Cookie', 'worksync_access=integration-user-B')
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'new-person@test.invalid', role: 'MANAGER' });
    expect(allowedAdminInvite.status).toBe(201);
    const managerInviteList = await request(fixture.app)
      .get(`${base}/invitations`)
      .set('Cookie', 'worksync_access=integration-user-C');
    expect(managerInviteList.status).toBe(403);
    const managerInvite = await request(fixture.app)
      .post(`${base}/invitations`)
      .set('Cookie', 'worksync_access=integration-user-C')
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'another-person@test.invalid', role: 'MEMBER' });
    expect(managerInvite.status).toBe(403);

    const ownerMember = memberList.body.members.find(
      (member: { userId: string }) => member.userId === fixture.identities.A.id,
    );
    const adminMember = memberList.body.members.find(
      (member: { userId: string }) => member.userId === fixture.identities.B.id,
    );
    const managerMember = memberList.body.members.find(
      (member: { userId: string }) => member.userId === fixture.identities.C.id,
    );
    const memberMember = memberList.body.members.find(
      (member: { userId: string }) => member.userId === fixture.identities.D.id,
    );
    expect(ownerMember).toBeTruthy();
    expect(adminMember).toBeTruthy();
    const selfRoleChange = await request(fixture.app)
      .patch(`${base}/members/${adminMember.id}`)
      .set('Cookie', 'worksync_access=integration-user-B')
      .set('Origin', 'http://localhost:5173')
      .send({ role: 'MEMBER' });
    expect(selfRoleChange.status).toBe(403);
    const adminCannotChangeAdmin = await request(fixture.app)
      .patch(`${base}/members/${adminMember.id}`)
      .set('Cookie', 'worksync_access=integration-user-B')
      .set('Origin', 'http://localhost:5173')
      .send({ role: 'MANAGER' });
    expect(adminCannotChangeAdmin.status).toBe(403);
    const adminCannotAssignAdmin = await request(fixture.app)
      .patch(`${base}/members/${memberMember.id}`)
      .set('Cookie', 'worksync_access=integration-user-B')
      .set('Origin', 'http://localhost:5173')
      .send({ role: 'ADMIN' });
    expect(adminCannotAssignAdmin.status).toBe(403);
    const adminCannotRemoveOwner = await request(fixture.app)
      .delete(`${base}/members/${ownerMember.id}`)
      .set('Cookie', 'worksync_access=integration-user-B')
      .set('Origin', 'http://localhost:5173');
    expect(adminCannotRemoveOwner.status).toBe(403);
    const ownerCannotDemoteOwner = await request(fixture.app)
      .patch(`${base}/members/${ownerMember.id}`)
      .set('Cookie', 'worksync_access=integration-user-A')
      .set('Origin', 'http://localhost:5173')
      .send({ role: 'ADMIN' });
    expect(ownerCannotDemoteOwner.status).toBe(403);

    const adminRoleChange = await request(fixture.app)
      .patch(`${base}/members/${memberMember.id}`)
      .set('Cookie', 'worksync_access=integration-user-B')
      .set('Origin', 'http://localhost:5173')
      .send({ role: 'MANAGER' });
    expect(adminRoleChange.status).toBe(200);
    expect(adminRoleChange.body.member.role).toBe('MANAGER');
    const removed = await request(fixture.app)
      .delete(`${base}/members/${managerMember.id}`)
      .set('Cookie', 'worksync_access=integration-user-A')
      .set('Origin', 'http://localhost:5173');
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    expect(await WorkspaceMember.findById(managerMember.id).select('status').lean()).toMatchObject({
      status: 'REMOVED',
    });
    const afterRemoval = await request(fixture.app)
      .get(`${base}/members`)
      .set('Cookie', 'worksync_access=integration-user-A');
    expect(afterRemoval.body.pagination.total).toBe(3);
    expect(
      (
        await request(fixture.app)
          .get(`${base}/members`)
          .set('Cookie', 'worksync_access=integration-user-C')
      ).status,
    ).toBe(404);
    expect(
      (
        await request(fixture.app)
          .get(`/api/workspaces/${fixture.gammaId}/members`)
          .set('Cookie', 'worksync_access=integration-user-A')
      ).status,
    ).toBe(404);
    expect((await request(fixture.app).get(`${base}/members`)).status).toBe(401);
  });

  it('prevents duplicate invitations, rotates resend tokens, expires and revokes links, and reports SMTP failure', async () => {
    const fixture = await seedIdentities();
    const delivery = vi
      .spyOn(emailService, 'sendWorkspaceInvitationEmail')
      .mockResolvedValue('accepted');
    const base = `/api/workspaces/${fixture.alphaId}`;
    const created = await request(fixture.app)
      .post(`${base}/invitations`)
      .set('Cookie', 'worksync_access=integration-user-A')
      .set('Origin', 'http://localhost:5173')
      .send({ email: fixture.identities.E.email, role: 'MEMBER' });
    expect(created.status).toBe(201);
    const oldToken = new URL(delivery.mock.calls[0]![0].invitationUrl).hash.slice(1);
    const duplicate = await request(fixture.app)
      .post(`${base}/invitations`)
      .set('Cookie', 'worksync_access=integration-user-A')
      .set('Origin', 'http://localhost:5173')
      .send({ email: fixture.identities.E.email.toUpperCase(), role: 'MANAGER' });
    expect(duplicate.status).toBe(409);

    await WorkspaceInvitation.updateOne(
      { _id: created.body.invitation.id },
      { $set: { lastResentAt: new Date(Date.now() - 10 * 60_000) } },
    );
    const resent = await request(fixture.app)
      .post(`${base}/invitations/${created.body.invitation.id}/resend`)
      .set('Cookie', 'worksync_access=integration-user-A')
      .set('Origin', 'http://localhost:5173');
    expect(resent.status).toBe(200);
    expect(resent.body.invitation.resendCount).toBe(1);
    const newToken = new URL(delivery.mock.calls[1]![0].invitationUrl).hash.slice(1);
    expect(newToken).not.toBe(oldToken);
    expect(
      (await request(fixture.app).post('/api/invitations/preview').send({ token: oldToken }))
        .status,
    ).toBe(404);
    expect(
      (await request(fixture.app).post('/api/invitations/preview').send({ token: newToken }))
        .status,
    ).toBe(200);

    const tooSoon = await request(fixture.app)
      .post(`${base}/invitations/${created.body.invitation.id}/resend`)
      .set('Cookie', 'worksync_access=integration-user-A')
      .set('Origin', 'http://localhost:5173');
    expect(tooSoon.status).toBe(429);
    const revoked = await request(fixture.app)
      .delete(`${base}/invitations/${created.body.invitation.id}`)
      .set('Cookie', 'worksync_access=integration-user-A')
      .set('Origin', 'http://localhost:5173');
    expect(revoked.status, JSON.stringify(revoked.body)).toBe(200);
    expect(
      (await request(fixture.app).post('/api/invitations/preview').send({ token: newToken })).body
        .invitation.status,
    ).toBe('REVOKED');

    delivery.mockRejectedValueOnce(new Error('private SMTP response'));
    const failed = await request(fixture.app)
      .post(`${base}/invitations`)
      .set('Cookie', 'worksync_access=integration-user-A')
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'failed-delivery@test.invalid', role: 'MEMBER' });
    expect(failed.status).toBe(503);
    const listed = await request(fixture.app)
      .get(`${base}/invitations`)
      .set('Cookie', 'worksync_access=integration-user-A');
    expect(listed.body.invitations).toContainEqual(
      expect.objectContaining({
        email: 'failed-delivery@test.invalid',
        deliveryStatus: 'FAILED',
        deliveryErrorCode: 'EMAIL_DELIVERY_FAILED',
      }),
    );
    expect(JSON.stringify(failed.body)).not.toContain('private SMTP response');
  });

  it('authorizes the actor and invitation role before expiring invitations during resend or revoke', async () => {
    const fixture = await seedIdentities();
    const delivery = vi
      .spyOn(emailService, 'sendWorkspaceInvitationEmail')
      .mockResolvedValue('accepted');
    const base = `/api/workspaces/${fixture.alphaId}`;
    const adminInvitation = await request(fixture.app)
      .post(`${base}/invitations`)
      .set('Cookie', 'worksync_access=integration-user-A')
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'admin-target@test.invalid', role: 'ADMIN' });
    const memberInvitation = await request(fixture.app)
      .post(`${base}/invitations`)
      .set('Cookie', 'worksync_access=integration-user-A')
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'member-target@test.invalid', role: 'MEMBER' });
    expect(adminInvitation.status).toBe(201);
    expect(memberInvitation.status).toBe(201);

    const expiredAt = new Date(Date.now() - 1_000);
    await WorkspaceInvitation.updateMany(
      { _id: { $in: [adminInvitation.body.invitation.id, memberInvitation.body.invitation.id] } },
      { $set: { expiresAt: expiredAt } },
    );
    const before = await WorkspaceInvitation.find({
      _id: { $in: [adminInvitation.body.invitation.id, memberInvitation.body.invitation.id] },
    })
      .select('+tokenDigest')
      .sort({ email: 1 })
      .lean();

    const adminCannotResendAdminInvitation = await request(fixture.app)
      .post(`${base}/invitations/${adminInvitation.body.invitation.id}/resend`)
      .set('Cookie', 'worksync_access=integration-user-B')
      .set('Origin', 'http://localhost:5173');
    const adminCannotRevokeAdminInvitation = await request(fixture.app)
      .delete(`${base}/invitations/${adminInvitation.body.invitation.id}`)
      .set('Cookie', 'worksync_access=integration-user-B')
      .set('Origin', 'http://localhost:5173');
    const managerCannotResendMemberInvitation = await request(fixture.app)
      .post(`${base}/invitations/${memberInvitation.body.invitation.id}/resend`)
      .set('Cookie', 'worksync_access=integration-user-C')
      .set('Origin', 'http://localhost:5173');
    const managerCannotRevokeMemberInvitation = await request(fixture.app)
      .delete(`${base}/invitations/${memberInvitation.body.invitation.id}`)
      .set('Cookie', 'worksync_access=integration-user-C')
      .set('Origin', 'http://localhost:5173');

    expect([
      adminCannotResendAdminInvitation.status,
      adminCannotRevokeAdminInvitation.status,
      managerCannotResendMemberInvitation.status,
      managerCannotRevokeMemberInvitation.status,
    ]).toEqual([403, 403, 403, 403]);
    const afterUnauthorizedAttempts = await WorkspaceInvitation.find({
      _id: { $in: [adminInvitation.body.invitation.id, memberInvitation.body.invitation.id] },
    })
      .select('+tokenDigest')
      .sort({ email: 1 })
      .lean();
    expect(afterUnauthorizedAttempts).toHaveLength(2);
    expect(
      afterUnauthorizedAttempts.map((item) => ({
        status: item.status,
        expiresAt: item.expiresAt,
        tokenDigest: item.tokenDigest,
        updatedAt: item.updatedAt,
      })),
    ).toEqual(
      before.map((item) => ({
        status: item.status,
        expiresAt: item.expiresAt,
        tokenDigest: item.tokenDigest,
        updatedAt: item.updatedAt,
      })),
    );
    expect(delivery).toHaveBeenCalledTimes(2);

    const authorizedExpiredRevoke = await request(fixture.app)
      .delete(`${base}/invitations/${adminInvitation.body.invitation.id}`)
      .set('Cookie', 'worksync_access=integration-user-A')
      .set('Origin', 'http://localhost:5173');
    const authorizedExpiredResend = await request(fixture.app)
      .post(`${base}/invitations/${memberInvitation.body.invitation.id}/resend`)
      .set('Cookie', 'worksync_access=integration-user-A')
      .set('Origin', 'http://localhost:5173');
    expect(authorizedExpiredRevoke.status).toBe(410);
    expect(authorizedExpiredResend.status).toBe(410);
    expect(
      await WorkspaceInvitation.find({
        _id: { $in: [adminInvitation.body.invitation.id, memberInvitation.body.invitation.id] },
      }).distinct('status'),
    ).toEqual(['EXPIRED']);
    expect(delivery).toHaveBeenCalledTimes(2);
  });

  it('expires invitations and accepts concurrent requests only once', async () => {
    const fixture = await seedIdentities();
    const delivery = vi
      .spyOn(emailService, 'sendWorkspaceInvitationEmail')
      .mockResolvedValue('accepted');
    const base = `/api/workspaces/${fixture.alphaId}`;
    const created = await request(fixture.app)
      .post(`${base}/invitations`)
      .set('Cookie', 'worksync_access=integration-user-A')
      .set('Origin', 'http://localhost:5173')
      .send({ email: fixture.identities.E.email, role: 'MEMBER' });
    const expiredToken = new URL(delivery.mock.calls[0]![0].invitationUrl).hash.slice(1);
    await WorkspaceInvitation.updateOne(
      { _id: created.body.invitation.id },
      { $set: { expiresAt: new Date(Date.now() - 1_000) } },
    );
    const expiredListed = await request(fixture.app)
      .get(`${base}/invitations`)
      .set('Cookie', 'worksync_access=integration-user-A');
    expect(expiredListed.body.invitations[0].status).toBe('EXPIRED');
    expect((await WorkspaceInvitation.findById(created.body.invitation.id).lean())?.status).toBe(
      'PENDING',
    );
    const expiredPreview = await request(fixture.app)
      .post('/api/invitations/preview')
      .send({ token: expiredToken });
    expect(expiredPreview.body.invitation.status).toBe('EXPIRED');
    const wrongAccountExpiredAccept = await request(fixture.app)
      .post('/api/invitations/accept')
      .set('Cookie', 'worksync_access=integration-user-B')
      .set('Origin', 'http://localhost:5173')
      .send({ token: expiredToken });
    expect(wrongAccountExpiredAccept.status).toBe(403);
    expect((await WorkspaceInvitation.findById(created.body.invitation.id).lean())?.status).toBe(
      'PENDING',
    );
    const expiredAccept = await request(fixture.app)
      .post('/api/invitations/accept')
      .set('Cookie', 'worksync_access=integration-user-E')
      .set('Origin', 'http://localhost:5173')
      .send({ token: expiredToken });
    expect(expiredAccept.status).toBe(410);
    expect((await WorkspaceInvitation.findById(created.body.invitation.id).lean())?.status).toBe(
      'EXPIRED',
    );

    const expiredDeclineCreated = await request(fixture.app)
      .post(`${base}/invitations`)
      .set('Cookie', 'worksync_access=integration-user-A')
      .set('Origin', 'http://localhost:5173')
      .send({ email: fixture.identities.E.email, role: 'MEMBER' });
    const expiredDeclineToken = new URL(delivery.mock.calls[1]![0].invitationUrl).hash.slice(1);
    await WorkspaceInvitation.updateOne(
      { _id: expiredDeclineCreated.body.invitation.id },
      { $set: { expiresAt: new Date(Date.now() - 1_000) } },
    );
    const wrongAccountExpiredDecline = await request(fixture.app)
      .post('/api/invitations/decline')
      .set('Cookie', 'worksync_access=integration-user-B')
      .set('Origin', 'http://localhost:5173')
      .send({ token: expiredDeclineToken });
    expect(wrongAccountExpiredDecline.status).toBe(403);
    expect(
      (await WorkspaceInvitation.findById(expiredDeclineCreated.body.invitation.id).lean())?.status,
    ).toBe('PENDING');
    const expiredDecline = await request(fixture.app)
      .post('/api/invitations/decline')
      .set('Cookie', 'worksync_access=integration-user-E')
      .set('Origin', 'http://localhost:5173')
      .send({ token: expiredDeclineToken });
    expect(expiredDecline.status).toBe(410);
    expect(
      (await WorkspaceInvitation.findById(expiredDeclineCreated.body.invitation.id).lean())?.status,
    ).toBe('EXPIRED');

    const concurrent = await request(fixture.app)
      .post(`${base}/invitations`)
      .set('Cookie', 'worksync_access=integration-user-A')
      .set('Origin', 'http://localhost:5173')
      .send({ email: fixture.identities.E.email, role: 'MEMBER' });
    expect(concurrent.status).toBe(201);
    const concurrentToken = new URL(delivery.mock.calls[2]![0].invitationUrl).hash.slice(1);
    const results = await Promise.all(
      [1, 2].map(() =>
        request(fixture.app)
          .post('/api/invitations/accept')
          .set('Cookie', 'worksync_access=integration-user-E')
          .set('Origin', 'http://localhost:5173')
          .send({ token: concurrentToken }),
      ),
    );
    expect(results.filter((result) => result.status === 200)).toHaveLength(1);
    expect(
      results
        .filter((result) => result.status !== 200)
        .every((result) => [409, 503].includes(result.status)),
    ).toBe(true);
    expect(
      await WorkspaceMember.countDocuments({
        workspaceId: fixture.alphaId,
        userId: fixture.identities.E.id,
        status: 'ACTIVE',
      }),
    ).toBe(1);
  });
});
