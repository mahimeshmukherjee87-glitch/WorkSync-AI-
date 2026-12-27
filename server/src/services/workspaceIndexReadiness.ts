import type { NextFunction, Request, Response } from 'express';
import { Workspace } from '../models/Workspace.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { ApiError } from '../utils/ApiError.js';

export interface IndexInfo {
  name?: string;
  key: Record<string, unknown>;
  unique?: boolean;
  partialFilterExpression?: Record<string, unknown>;
  sparse?: boolean;
  collation?: Record<string, unknown>;
  expireAfterSeconds?: number;
  hidden?: boolean;
  wildcardProjection?: Record<string, unknown>;
}

interface RequiredIndex {
  fields: Record<string, unknown>;
  options: Record<string, unknown> & { name?: string };
}

export type IndexCheckStatus = 'present' | 'missing' | 'incompatible';

export interface RequiredIndexCheck {
  collection: 'workspaces' | 'workspacemembers';
  name: string;
  key: Record<string, unknown>;
  options: Record<string, unknown>;
  status: IndexCheckStatus;
  /** Names and definitions of nearby candidates, limited to index metadata. */
  candidates: IndexInfo[];
}

export interface WorkspaceIndexReadiness {
  workspace: IndexInfo[];
  membership: IndexInfo[];
  checks: RequiredIndexCheck[];
  present: string[];
  /** Unsatisfied required indexes, retained for the existing readiness API. */
  missing: string[];
  incompatible: string[];
}

function canonicalSemanticValue(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalSemanticValue).join(',')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value) ?? String(value);
  return `{${Object.entries(value)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, nested]) => `${JSON.stringify(key)}:${canonicalSemanticValue(nested)}`)
    .join(',')}}`;
}

function orderedKeyMatches(
  actual: Record<string, unknown>,
  expected: Record<string, unknown>,
): boolean {
  const actualEntries = Object.entries(actual);
  const expectedEntries = Object.entries(expected);
  return (
    actualEntries.length === expectedEntries.length &&
    actualEntries.every(
      ([field, direction], index) =>
        expectedEntries[index]?.[0] === field && expectedEntries[index]?.[1] === direction,
    )
  );
}

const semanticOptionNames = [
  'unique',
  'partialFilterExpression',
  'sparse',
  'collation',
  'expireAfterSeconds',
  'hidden',
  'wildcardProjection',
] as const;

function meaningfulActualOption(index: IndexInfo, name: (typeof semanticOptionNames)[number]) {
  const value = index[name];
  if (
    value === undefined ||
    ((name === 'unique' || name === 'sparse' || name === 'hidden') && value === false)
  ) {
    return undefined;
  }
  return value;
}

function semanticOptionsMatch(actual: IndexInfo, expected: RequiredIndex): boolean {
  for (const name of semanticOptionNames) {
    const actualValue = meaningfulActualOption(actual, name);
    const expectedValue = expected.options[name];
    if (expectedValue === undefined) {
      if (actualValue !== undefined) return false;
      continue;
    }
    if (actualValue === undefined) return false;
    if (canonicalSemanticValue(actualValue) !== canonicalSemanticValue(expectedValue)) return false;
  }
  return true;
}

function indexMatches(actual: IndexInfo, expected: RequiredIndex): boolean {
  return orderedKeyMatches(actual.key, expected.fields) && semanticOptionsMatch(actual, expected);
}

function indexesFromSchema(
  indexes: Array<[Record<string, unknown>, Record<string, unknown>]>,
): RequiredIndex[] {
  return indexes.map(([fields, options]) => ({ fields, options }));
}

function isRelatedIndex(actual: IndexInfo, expected: RequiredIndex): boolean {
  if (actual.name && expected.options.name === actual.name) return true;
  const expectedFields = Object.keys(expected.fields);
  const actualFields = Object.keys(actual.key);
  const actualIsSubset = actualFields.every((field) => expectedFields.includes(field));
  const expectedIsSubset = expectedFields.every((field) => actualFields.includes(field));
  return actualIsSubset || expectedIsSubset;
}

function checkCollection(
  collection: RequiredIndexCheck['collection'],
  actualIndexes: IndexInfo[],
  expectedIndexes: RequiredIndex[],
): RequiredIndexCheck[] {
  return expectedIndexes.map((expected) => {
    const candidates = actualIndexes.filter((actual) => isRelatedIndex(actual, expected));
    const compatible = actualIndexes.some((actual) => indexMatches(actual, expected));
    return {
      collection,
      name: expected.options.name ?? `${collection}.${canonicalSemanticValue(expected.fields)}`,
      key: expected.fields,
      options: Object.fromEntries(
        Object.entries(expected.options).filter(([name]) => name !== 'name'),
      ),
      status: compatible ? 'present' : candidates.length > 0 ? 'incompatible' : 'missing',
      candidates,
    };
  });
}

/** Compare current collection index metadata to the exact model index contract. */
export function assessWorkspaceIndexes(
  workspace: IndexInfo[],
  membership: IndexInfo[],
): Pick<WorkspaceIndexReadiness, 'checks' | 'present' | 'missing' | 'incompatible'> {
  const checks = [
    ...checkCollection(
      'workspaces',
      workspace,
      indexesFromSchema(
        Workspace.schema.indexes() as unknown as Array<
          [Record<string, unknown>, Record<string, unknown>]
        >,
      ),
    ),
    ...checkCollection(
      'workspacemembers',
      membership,
      indexesFromSchema(
        WorkspaceMember.schema.indexes() as unknown as Array<
          [Record<string, unknown>, Record<string, unknown>]
        >,
      ),
    ),
  ];
  const present = checks.filter((check) => check.status === 'present').map((check) => check.name);
  const missing = checks.filter((check) => check.status !== 'present').map((check) => check.name);
  const incompatible = checks
    .filter((check) => check.status === 'incompatible')
    .map((check) => check.name);
  return { checks, present, missing, incompatible };
}

async function readIndexes(collection: typeof Workspace.collection): Promise<IndexInfo[]> {
  try {
    return (await collection.listIndexes().toArray()) as IndexInfo[];
  } catch (error) {
    const candidate = error as { code?: unknown; codeName?: unknown };
    if (candidate?.code === 26 || candidate?.codeName === 'NamespaceNotFound') {
      return [];
    }
    throw error;
  }
}

export async function inspectWorkspaceIndexes(): Promise<WorkspaceIndexReadiness> {
  try {
    const [workspace, membership] = await Promise.all([
      readIndexes(Workspace.collection),
      readIndexes(WorkspaceMember.collection),
    ]);
    return { workspace, membership, ...assessWorkspaceIndexes(workspace, membership) };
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
