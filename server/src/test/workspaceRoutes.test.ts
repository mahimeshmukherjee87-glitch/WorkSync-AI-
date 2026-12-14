import cookieParser from 'cookie-parser';
import express from 'express';
import { Types } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { errorHandler } from '../middlewares/errorHandler.js';
import { createApp } from '../app.js';
import { createWorkspaceRouter } from '../routes/workspaceRoutes.js';
import type { WorkspaceService } from '../services/workspaceService.js';

const modelMocks = vi.hoisted(() => ({
  Workspace: { findOne: vi.fn(), findOneAndUpdate: vi.fn(), create: vi.fn(), aggregate: vi.fn() },
  WorkspaceMember: {
    findOne: vi.fn(),
    findOneAndUpdate: vi.fn(),
    create: vi.fn(),
    aggregate: vi.fn(),
  },
}));

vi.mock('../models/Workspace.js', () => ({ Workspace: modelMocks.Workspace }));
vi.mock('../models/WorkspaceMember.js', () => ({
  WORKSPACE_ROLES: ['OWNER', 'ADMIN', 'MANAGER', 'MEMBER'],
  WorkspaceMember: modelMocks.WorkspaceMember,
}));

function queryResult<T>(value: T) {
  const query = {
    select: vi.fn(() => query),
    lean: vi.fn(() => Promise.resolve(value)),
  };
  return query;
}

const userId = new Types.ObjectId();
const workspaceId = new Types.ObjectId();
const user = {
  id: String(userId),
  name: 'Jordan Lee',
  email: 'jordan@example.com',
  avatar: null,
  isEmailVerified: true,
  emailVerifiedAt: new Date('2026-12-01T00:00:00.000Z'),
};
const workspace = {
  _id: workspaceId,
  name: 'Operations',
  slug: 'operations-a1b2c3',
  description: 'Internal operations',
  ownerId: userId,
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
  updatedAt: new Date('2026-12-01T00:00:00.000Z'),
};

function setup(role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' = 'OWNER', authenticatedUser = user) {
  const service = {
    createWorkspace: vi
      .fn()
      .mockResolvedValue({ ...workspace, id: String(workspaceId), role: 'OWNER' }),
    listWorkspaces: vi.fn().mockResolvedValue({
      workspaces: [{ ...workspace, id: String(workspaceId), role }],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    }),
    updateWorkspace: vi.fn().mockResolvedValue({ ...workspace, id: String(workspaceId), role }),
    softDeleteWorkspace: vi.fn().mockResolvedValue(undefined),
  };
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(
    '/api/workspaces',
    createWorkspaceRouter({
      service: service as unknown as WorkspaceService,
      authenticate: async (token) => {
        if (token !== 'test-access') throw new Error('invalid token');
        return authenticatedUser;
      },
      readDatabaseStatus: () => 'connected',
      clientUrl: 'http://localhost:5173',
      nodeEnv: 'test',
      ensureWorkspaceIndexes: async () => undefined,
    }),
  );
  app.use(errorHandler);
  return { app, service };
}

function withSession<T extends request.Test>(test: T): T {
  return test.set('Cookie', 'worksync_access=test-access');
}

beforeEach(() => {
  for (const model of Object.values(modelMocks)) {
    for (const method of Object.values(model)) method.mockReset();
  }
});

describe('workspace API authentication and validation', () => {
  it('requires a valid access-cookie session and an available database', async () => {
    const { app } = setup();
    const missingCookie = await request(app).get('/api/workspaces');
    expect(missingCookie.status).toBe(401);
    expect(missingCookie.body.code).toBe('UNAUTHENTICATED');
    const challengeCookieOnly = await request(app)
      .get('/api/workspaces')
      .set('Cookie', 'worksync_challenge=unverified-challenge');
    expect(challengeCookieOnly.status).toBe(401);

    const unavailableApp = express();
    unavailableApp.use(express.json());
    unavailableApp.use(cookieParser());
    unavailableApp.use(
      '/api/workspaces',
      createWorkspaceRouter({
        authenticate: async () => user,
        readDatabaseStatus: () => 'disconnected',
        clientUrl: 'http://localhost:5173',
        nodeEnv: 'test',
      }),
    );
    unavailableApp.use(errorHandler);
    const unavailable = await withSession(request(unavailableApp).get('/api/workspaces'));
    expect(unavailable.status).toBe(503);
    expect(unavailable.body.code).toBe('DATABASE_UNAVAILABLE');

    const registered = await request(createApp({ readDatabaseStatus: () => 'connected' })).get(
      '/api/workspaces',
    );
    expect(registered.status).toBe(401);
    expect(registered.body.code).toBe('UNAUTHENTICATED');

    const unverified = setup('OWNER', { ...user, isEmailVerified: false });
    const challengeOnlyUser = await withSession(request(unverified.app).get('/api/workspaces'));
    expect(challengeOnlyUser.status).toBe(401);
    expect(challengeOnlyUser.body.code).toBe('UNAUTHENTICATED');
    expect(unverified.service.listWorkspaces).not.toHaveBeenCalled();
  });

  it('creates a workspace from validated fields and assigns ownership from the authenticated identity', async () => {
    const { app, service } = setup();
    const response = await withSession(request(app).post('/api/workspaces'))
      .set('Origin', 'http://localhost:5173')
      .send({ name: '  Operations  ', description: 'Team space' });
    expect(response.status).toBe(201);
    expect(service.createWorkspace).toHaveBeenCalledWith(
      { name: 'Operations', description: 'Team space' },
      user.id,
    );
    expect(response.body.workspace.role).toBe('OWNER');
    expect(JSON.stringify(response.body)).not.toContain('passwordHash');
  });

  it('rejects mass-assigned ownership and workspace role fields', async () => {
    const { app, service } = setup();
    const response = await withSession(request(app).post('/api/workspaces'))
      .set('Origin', 'http://localhost:5173')
      .send({ name: 'Operations', ownerId: String(new Types.ObjectId()), role: 'OWNER' });
    expect(response.status).toBe(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(service.createWorkspace).not.toHaveBeenCalled();
  });

  it('blocks mutations from an unapproved origin', async () => {
    const { app, service } = setup();
    const response = await withSession(request(app).post('/api/workspaces'))
      .set('Origin', 'https://untrusted.example')
      .send({ name: 'Operations' });
    expect(response.status).toBe(403);
    expect(response.body.code).toBe('ORIGIN_NOT_ALLOWED');
    expect(service.createWorkspace).not.toHaveBeenCalled();
  });

  it('validates bounded pagination and lists only service-scoped memberships', async () => {
    const { app, service } = setup();
    const response = await withSession(request(app).get('/api/workspaces?page=2&limit=50'));
    expect(response.status).toBe(200);
    expect(service.listWorkspaces).toHaveBeenCalledWith(user.id, 2, 50);
    expect(response.body.pagination).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });

    const tooMany = await withSession(request(app).get('/api/workspaces?limit=1000'));
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.code).toBe('VALIDATION_ERROR');
  });
});

describe('workspace membership isolation and role permissions', () => {
  it('resolves active membership using both workspace and authenticated user IDs', async () => {
    modelMocks.Workspace.findOne.mockReturnValue(queryResult(workspace));
    modelMocks.WorkspaceMember.findOne.mockReturnValue(queryResult({ role: 'MEMBER' }));
    const { app } = setup('MEMBER');
    const response = await withSession(request(app).get(`/api/workspaces/${workspaceId}`));
    expect(response.status).toBe(200);
    expect(response.body.workspace.role).toBe('MEMBER');
    expect(modelMocks.WorkspaceMember.findOne).toHaveBeenCalledWith({
      workspaceId,
      userId,
      status: 'ACTIVE',
    });
  });

  it('returns the same not-found response for absent, deleted, and non-member workspaces', async () => {
    modelMocks.Workspace.findOne.mockReturnValue(queryResult(workspace));
    modelMocks.WorkspaceMember.findOne
      .mockReturnValueOnce(queryResult({ _id: workspaceId }))
      .mockReturnValueOnce(queryResult(null));
    const { app } = setup();
    const response = await withSession(request(app).get(`/api/workspaces/${workspaceId}`));
    expect(response.status).toBe(404);
    expect(response.body.code).toBe('WORKSPACE_NOT_FOUND');

    modelMocks.Workspace.findOne.mockReturnValue(queryResult(null));
    const deleted = await withSession(request(app).get(`/api/workspaces/${workspaceId}`));
    expect(deleted.status).toBe(404);
    expect(modelMocks.Workspace.findOne).toHaveBeenLastCalledWith({
      _id: workspaceId,
      status: 'ACTIVE',
    });
  });

  it('allows OWNER and ADMIN workspace edits while denying MANAGER and MEMBER edits', async () => {
    modelMocks.Workspace.findOne.mockReturnValue(queryResult(workspace));
    modelMocks.WorkspaceMember.findOne.mockReturnValue(queryResult({ role: 'ADMIN' }));
    const admin = setup('ADMIN');
    const updated = await withSession(request(admin.app).patch(`/api/workspaces/${workspaceId}`))
      .set('Origin', 'http://localhost:5173')
      .send({ name: 'Operations 2' });
    expect(updated.status).toBe(200);
    expect(admin.service.updateWorkspace).toHaveBeenCalledWith(
      String(workspaceId),
      { name: 'Operations 2' },
      user.id,
    );

    modelMocks.WorkspaceMember.findOne.mockReturnValue(queryResult({ role: 'MANAGER' }));
    const manager = setup('MANAGER');
    const denied = await withSession(request(manager.app).patch(`/api/workspaces/${workspaceId}`))
      .set('Origin', 'http://localhost:5173')
      .send({ name: 'Forbidden edit' });
    expect(denied.status).toBe(403);
    expect(manager.service.updateWorkspace).not.toHaveBeenCalled();

    modelMocks.WorkspaceMember.findOne.mockReturnValue(queryResult({ role: 'OWNER' }));
    const owner = setup('OWNER');
    const ownerUpdated = await withSession(
      request(owner.app).patch(`/api/workspaces/${workspaceId}`),
    )
      .set('Origin', 'http://localhost:5173')
      .send({ description: 'Updated by owner' });
    expect(ownerUpdated.status).toBe(200);
    expect(owner.service.updateWorkspace).toHaveBeenCalledWith(
      String(workspaceId),
      { description: 'Updated by owner' },
      user.id,
    );

    const massAssigned = await withSession(
      request(owner.app).patch(`/api/workspaces/${workspaceId}`),
    )
      .set('Origin', 'http://localhost:5173')
      .send({ ownerId: String(new Types.ObjectId()), role: 'OWNER' });
    expect(massAssigned.status).toBe(400);
    expect(owner.service.updateWorkspace).toHaveBeenCalledTimes(1);
  });

  it('allows only the workspace OWNER to soft-delete and rejects invalid IDs', async () => {
    modelMocks.Workspace.findOne.mockReturnValue(queryResult(workspace));
    modelMocks.WorkspaceMember.findOne.mockReturnValue(queryResult({ role: 'MEMBER' }));
    const member = setup('MEMBER');
    const denied = await withSession(
      request(member.app).delete(`/api/workspaces/${workspaceId}`),
    ).set('Origin', 'http://localhost:5173');
    expect(denied.status).toBe(403);
    expect(member.service.softDeleteWorkspace).not.toHaveBeenCalled();

    modelMocks.WorkspaceMember.findOne.mockReturnValue(queryResult({ role: 'OWNER' }));
    const owner = setup('OWNER');
    const deleted = await withSession(
      request(owner.app).delete(`/api/workspaces/${workspaceId}`),
    ).set('Origin', 'http://localhost:5173');
    expect(deleted.status).toBe(200);
    expect(owner.service.softDeleteWorkspace).toHaveBeenCalledWith(String(workspaceId), user.id);

    const invalid = await withSession(request(member.app).get('/api/workspaces/not-an-object-id'));
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe('VALIDATION_ERROR');
  });
});
