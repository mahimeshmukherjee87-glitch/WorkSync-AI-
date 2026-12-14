import { describe, expect, it } from 'vitest';
import { Workspace } from '../models/Workspace.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';

describe('workspace model constraints', () => {
  it('defines a unique slug index and immutable server-owned owner fields', () => {
    const indexes = Workspace.schema.indexes();
    expect(indexes).toContainEqual([{ slug: 1 }, { unique: true, name: 'workspace_slug_unique' }]);
    expect(Workspace.schema.path('ownerId').options.immutable).toBe(true);
    expect(Workspace.schema.path('createdBy').options.immutable).toBe(true);
    expect(Workspace.schema.options.autoIndex).toBe(false);
  });

  it('enforces unique memberships and one active OWNER per workspace', () => {
    const indexes = WorkspaceMember.schema.indexes();
    expect(WorkspaceMember.schema.options.autoIndex).toBe(false);
    expect(indexes).toContainEqual([
      { workspaceId: 1, userId: 1 },
      { unique: true, name: 'workspace_member_unique' },
    ]);
    expect(indexes).toContainEqual([
      { workspaceId: 1 },
      {
        unique: true,
        name: 'workspace_one_active_owner',
        partialFilterExpression: { role: 'OWNER', status: 'ACTIVE' },
      },
    ]);
    expect(indexes.some(([index]) => 'userId' in index && 'status' in index)).toBe(true);
    expect(
      indexes.some(
        ([index, options]) =>
          index.workspaceId === 1 &&
          index.status === 1 &&
          index.userId === 1 &&
          options.name === 'workspace_member_workspace_active',
      ),
    ).toBe(true);
    expect(indexes.some(([index]) => 'role' in index && 'workspaceId' in index)).toBe(true);
  });
});
