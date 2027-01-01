import { describe, expect, it, vi } from 'vitest';
import { WorkspaceInvitation } from '../models/WorkspaceInvitation.js';
import {
  assessInvitationIndexes,
  inspectInvitationIndexes,
  verifyInvitationIndexes,
} from '../services/invitationIndexReadiness.js';

function schemaIndexes() {
  return WorkspaceInvitation.schema.indexes().map(([key, options]) => ({
    name: String(options.name),
    key: key as Record<string, unknown>,
    unique: options.unique === true,
    partialFilterExpression: options.partialFilterExpression as Record<string, unknown> | undefined,
  }));
}

describe('workspace invitation index readiness', () => {
  it('accepts only the exact model index contract', () => {
    const indexes = schemaIndexes();
    expect(assessInvitationIndexes(indexes)).toEqual({
      required: 3,
      present: [
        'workspace_invitation_token_digest_unique',
        'workspace_invitation_status_recent',
        'workspace_invitation_pending_email_unique',
      ],
      missing: [],
      incompatible: [],
    });
  });

  it('distinguishes missing and incompatible definitions', () => {
    const indexes = schemaIndexes();
    indexes.pop();
    indexes[0]!.unique = false;
    const result = assessInvitationIndexes(indexes);
    expect(result.incompatible).toContain('workspace_invitation_token_digest_unique');
    expect(result.missing).toContain('workspace_invitation_pending_email_unique');
  });

  it('reads index metadata and fails closed without modifying indexes', async () => {
    const listIndexes = vi.spyOn(WorkspaceInvitation.collection, 'listIndexes').mockReturnValue({
      toArray: async () => schemaIndexes(),
    } as never);
    const createIndexes = vi.spyOn(WorkspaceInvitation, 'createIndexes');

    await expect(inspectInvitationIndexes()).resolves.toMatchObject({ required: 3, missing: [] });
    await expect(verifyInvitationIndexes()).resolves.toBeUndefined();
    expect(listIndexes).toHaveBeenCalledTimes(2);
    expect(createIndexes).not.toHaveBeenCalled();
  });

  it('returns a sanitized readiness error when MongoDB metadata cannot be read', async () => {
    vi.spyOn(WorkspaceInvitation.collection, 'listIndexes').mockReturnValue({
      toArray: async () => {
        throw new Error('private database details');
      },
    } as never);
    await expect(verifyInvitationIndexes()).rejects.toMatchObject({
      statusCode: 503,
      code: 'INVITATION_INDEXES_UNAVAILABLE',
    });
  });
});
