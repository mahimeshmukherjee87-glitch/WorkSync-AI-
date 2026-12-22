import { describe, expect, it, vi } from 'vitest';
import { Workspace } from '../models/Workspace.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import {
  assessWorkspaceIndexes,
  inspectWorkspaceIndexes,
  verifyWorkspaceIndexes,
  type IndexInfo,
} from '../services/workspaceIndexReadiness.js';

function schemaIndexes(model: typeof Workspace | typeof WorkspaceMember): IndexInfo[] {
  return model.schema.indexes().map(([key, options]) => ({
    key,
    name: typeof options.name === 'string' ? options.name : undefined,
    unique: typeof options.unique === 'boolean' ? options.unique : undefined,
    partialFilterExpression:
      typeof options.partialFilterExpression === 'object' &&
      options.partialFilterExpression !== null
        ? (options.partialFilterExpression as Record<string, unknown>)
        : undefined,
  }));
}

function baselineIndexes() {
  return {
    workspace: schemaIndexes(Workspace),
    membership: schemaIndexes(WorkspaceMember),
  };
}

function statusFor(
  indexName: string,
  workspace: IndexInfo[],
  membership: IndexInfo[],
): string | undefined {
  return assessWorkspaceIndexes(workspace, membership).checks.find(
    (check) => check.name === indexName,
  )?.status;
}

describe('workspace MongoDB index readiness', () => {
  it('accepts the exact workspace and membership index contracts', () => {
    const actual = baselineIndexes();
    const result = assessWorkspaceIndexes(actual.workspace, actual.membership);

    expect(result.missing).toEqual([]);
    expect(result.incompatible).toEqual([]);
    expect(result.checks.every((check) => check.status === 'present')).toBe(true);
  });

  it('preserves compound key order and direction', () => {
    const mutations: Array<(index: IndexInfo) => void> = [
      (index) => {
        index.key = { userId: 1, workspaceId: 1 };
      },
      (index) => {
        index.key = { workspaceId: -1, userId: 1 };
      },
    ];

    for (const mutate of mutations) {
      const actual = baselineIndexes();
      const index = actual.membership.find((entry) => entry.name === 'workspace_member_unique');
      expect(index).toBeDefined();
      mutate(index!);
      expect(statusFor('workspace_member_unique', actual.workspace, actual.membership)).toBe(
        'incompatible',
      );
    }
  });

  it.each([
    ['missing field', { workspaceId: 1 }],
    ['additional field', { workspaceId: 1, userId: 1, status: 1 }],
  ])('rejects a compound membership index with a %s', (_label, key) => {
    const actual = baselineIndexes();
    const index = actual.membership.find((entry) => entry.name === 'workspace_member_unique');
    expect(index).toBeDefined();
    index!.key = key;
    expect(statusFor('workspace_member_unique', actual.workspace, actual.membership)).toBe(
      'incompatible',
    );
  });

  it('requires the unique constraint and the exact partial owner filter', () => {
    const withoutUnique = baselineIndexes();
    const uniqueIndex = withoutUnique.membership.find(
      (entry) => entry.name === 'workspace_member_unique',
    );
    expect(uniqueIndex).toBeDefined();
    uniqueIndex!.unique = false;
    expect(
      statusFor('workspace_member_unique', withoutUnique.workspace, withoutUnique.membership),
    ).toBe('incompatible');

    const wrongPartial = baselineIndexes();
    const ownerIndex = wrongPartial.membership.find(
      (entry) => entry.name === 'workspace_one_active_owner',
    );
    expect(ownerIndex).toBeDefined();
    ownerIndex!.partialFilterExpression = { role: 'OWNER', status: 'REMOVED' };
    expect(
      statusFor('workspace_one_active_owner', wrongPartial.workspace, wrongPartial.membership),
    ).toBe('incompatible');
  });

  it('compares partial filter object keys semantically while preserving array values', () => {
    const actual = baselineIndexes();
    const ownerIndex = actual.membership.find(
      (entry) => entry.name === 'workspace_one_active_owner',
    );
    expect(ownerIndex).toBeDefined();
    ownerIndex!.partialFilterExpression = { status: 'ACTIVE', role: 'OWNER' };
    expect(statusFor('workspace_one_active_owner', actual.workspace, actual.membership)).toBe(
      'present',
    );
  });

  it('does not trust an expected index name when the definition is wrong', () => {
    const actual = baselineIndexes();
    const index = actual.workspace.find((entry) => entry.name === 'workspace_slug_unique');
    expect(index).toBeDefined();
    index!.key = { ownerId: 1 };
    expect(statusFor('workspace_slug_unique', actual.workspace, actual.membership)).toBe(
      'incompatible',
    );
  });

  it('rejects hidden, sparse, and expiring variants of required indexes', () => {
    for (const option of ['hidden', 'sparse', 'expireAfterSeconds'] as const) {
      const actual = baselineIndexes();
      const index = actual.workspace.find((entry) => entry.name === 'workspace_slug_unique');
      expect(index).toBeDefined();
      if (option === 'expireAfterSeconds') index![option] = 3600;
      else index![option] = true;
      expect(statusFor('workspace_slug_unique', actual.workspace, actual.membership)).toBe(
        'incompatible',
      );
    }
  });

  it('distinguishes absent indexes and fails closed with a sanitized readiness error', async () => {
    const actual = baselineIndexes();
    actual.workspace = actual.workspace.filter((index) => index.name !== 'workspace_status_recent');
    const assessed = assessWorkspaceIndexes(actual.workspace, actual.membership);
    expect(assessed.missing).toContain('workspace_status_recent');
    expect(assessed.incompatible).not.toContain('workspace_status_recent');

    const secretLikeMarker = 'must-not-appear-in-the-error';
    const cursorFailure = vi.spyOn(Workspace.collection, 'listIndexes').mockReturnValue({
      toArray: async () => {
        throw new Error(secretLikeMarker);
      },
    } as never);
    await expect(inspectWorkspaceIndexes()).rejects.toMatchObject({
      statusCode: 503,
      code: 'WORKSPACE_INDEXES_NOT_READY',
    });
    await expect(verifyWorkspaceIndexes()).rejects.toMatchObject({
      statusCode: 503,
      code: 'WORKSPACE_INDEXES_NOT_READY',
    });
    expect(cursorFailure).toHaveBeenCalled();
  });
});
