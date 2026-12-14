import type { NextFunction, Request, Response } from 'express';
import { Workspace } from '../models/Workspace.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { ApiError } from '../utils/ApiError.js';

interface IndexInfo {
  name?: string;
  key: Record<string, number>;
  unique?: boolean;
  partialFilterExpression?: Record<string, unknown>;
}

interface RequiredIndex {
  fields: Record<string, number>;
  options: {
    name?: string;
    unique?: boolean;
    partialFilterExpression?: Record<string, unknown>;
  };
}

export interface WorkspaceIndexReadiness {
  workspace: IndexInfo[];
  membership: IndexInfo[];
  missing: string[];
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value) ?? String(value);
  return `{${Object.entries(value)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, nested]) => `${JSON.stringify(key)}:${canonical(nested)}`)
    .join(',')}}`;
}

function indexMatches(actual: IndexInfo, expected: RequiredIndex): boolean {
  if (canonical(actual.key) !== canonical(expected.fields)) return false;
  if (Boolean(actual.unique) !== Boolean(expected.options.unique)) return false;
  return (
    canonical(actual.partialFilterExpression ?? null) ===
    canonical(expected.options.partialFilterExpression ?? null)
  );
}

function requiredIndexes(
  indexes: Array<[Record<string, number>, Record<string, unknown>]>,
): RequiredIndex[] {
  return indexes.map(([fields, options]) => ({
    fields,
    options: {
      ...(typeof options.name === 'string' ? { name: options.name } : {}),
      ...(typeof options.unique === 'boolean' ? { unique: options.unique } : {}),
      ...(typeof options.partialFilterExpression === 'object' &&
      options.partialFilterExpression !== null
        ? {
            partialFilterExpression: options.partialFilterExpression as Record<string, unknown>,
          }
        : {}),
    },
  }));
}

async function readIndexes(collection: typeof Workspace.collection): Promise<IndexInfo[]> {
  return (await collection.listIndexes().toArray()) as IndexInfo[];
}

export async function inspectWorkspaceIndexes(): Promise<WorkspaceIndexReadiness> {
  try {
    const [workspace, membership] = await Promise.all([
      readIndexes(Workspace.collection),
      readIndexes(WorkspaceMember.collection),
    ]);
    const missing: string[] = [];
    const checkCollection = (
      collection: string,
      actualIndexes: IndexInfo[],
      expectedIndexes: RequiredIndex[],
    ) => {
      for (const expected of expectedIndexes) {
        if (!actualIndexes.some((actual) => indexMatches(actual, expected))) {
          missing.push(expected.options.name ?? `${collection}.${canonical(expected.fields)}`);
        }
      }
    };
    checkCollection(
      'workspaces',
      workspace,
      requiredIndexes(
        Workspace.schema.indexes() as unknown as Array<
          [Record<string, number>, Record<string, unknown>]
        >,
      ),
    );
    checkCollection(
      'workspacemembers',
      membership,
      requiredIndexes(
        WorkspaceMember.schema.indexes() as unknown as Array<
          [Record<string, number>, Record<string, unknown>]
        >,
      ),
    );
    return { workspace, membership, missing };
  } catch {
    throw new ApiError(
      503,
      'Workspace database indexes could not be verified.',
      undefined,
      'WORKSPACE_INDEXES_NOT_READY',
    );
  }
}

export async function verifyWorkspaceIndexes(): Promise<void> {
  const result = await inspectWorkspaceIndexes();
  if (result.missing.length > 0) {
    console.warn(
      `Workspace index readiness check found ${result.missing.length} missing or incompatible required index(es).`,
    );
    throw new ApiError(
      503,
      'Workspace database indexes are not ready. Contact an administrator.',
      undefined,
      'WORKSPACE_INDEXES_NOT_READY',
    );
  }
}

export function createWorkspaceIndexReadinessMiddleware(
  check: () => Promise<void> = verifyWorkspaceIndexes,
) {
  const successCacheMs = 30_000;
  const failureCacheMs = 3_000;
  let cachedUntil = 0;
  let cachedError: unknown;
  let pending: Promise<void> | undefined;

  return (_req: Request, _res: Response, next: NextFunction): void => {
    if (Date.now() < cachedUntil) {
      if (cachedError) next(cachedError);
      else next();
      return;
    }
    if (!pending) {
      pending = check()
        .then(() => {
          cachedError = undefined;
          cachedUntil = Date.now() + successCacheMs;
        })
        .catch((error: unknown) => {
          cachedError =
            error instanceof ApiError
              ? error
              : new ApiError(
                  503,
                  'Workspace database indexes could not be verified.',
                  undefined,
                  'WORKSPACE_INDEXES_NOT_READY',
                );
          cachedUntil = Date.now() + failureCacheMs;
          throw cachedError;
        })
        .finally(() => {
          pending = undefined;
        });
    }
    void pending.then(() => next(), next);
  };
}
