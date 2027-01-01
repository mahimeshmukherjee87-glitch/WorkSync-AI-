import type { NextFunction, Request, Response } from 'express';
import { WorkspaceInvitation } from '../models/WorkspaceInvitation.js';
import { ApiError } from '../utils/ApiError.js';

type IndexShape = {
  name?: string;
  key: Record<string, unknown>;
  unique?: boolean;
  partialFilterExpression?: Record<string, unknown>;
  sparse?: boolean;
  hidden?: boolean;
  expireAfterSeconds?: number;
};

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value) ?? String(value);
  return `{${Object.entries(value)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, nested]) => `${JSON.stringify(key)}:${canonical(nested)}`)
    .join(',')}}`;
}

function matches(
  actual: IndexShape,
  fields: Record<string, unknown>,
  options: Record<string, unknown>,
) {
  const actualFields = Object.entries(actual.key);
  const requiredFields = Object.entries(fields);
  if (
    actualFields.length !== requiredFields.length ||
    actualFields.some(
      ([field, direction], index) =>
        requiredFields[index]?.[0] !== field || requiredFields[index]?.[1] !== direction,
    )
  ) {
    return false;
  }
  for (const key of [
    'unique',
    'partialFilterExpression',
    'sparse',
    'hidden',
    'expireAfterSeconds',
  ]) {
    const expected = options[key];
    const found = actual[key as keyof IndexShape];
    if (
      expected === undefined
        ? found !== undefined && found !== false
        : canonical(found) !== canonical(expected)
    ) {
      return false;
    }
  }
  return true;
}

export interface InvitationIndexReadiness {
  required: number;
  present: string[];
  missing: string[];
  incompatible: string[];
}

export function assessInvitationIndexes(actual: IndexShape[]): InvitationIndexReadiness {
  const expected = WorkspaceInvitation.schema.indexes() as Array<
    [Record<string, unknown>, Record<string, unknown>]
  >;
  const present: string[] = [];
  const missing: string[] = [];
  const incompatible: string[] = [];

  for (const [fields, options] of expected) {
    const name = String(options.name ?? Object.keys(fields).join('_'));
    const exact = actual.some((index) => matches(index, fields, options));
    if (exact) present.push(name);
    else if (actual.some((index) => index.name === name)) incompatible.push(name);
    else missing.push(name);
  }
  return { required: expected.length, present, missing, incompatible };
}

export async function inspectInvitationIndexes(): Promise<InvitationIndexReadiness> {
  try {
    const actual = (await WorkspaceInvitation.collection.listIndexes().toArray()) as IndexShape[];
    return assessInvitationIndexes(actual);
  } catch {
    throw new ApiError(
      503,
      'Invitation storage is temporarily unavailable.',
      undefined,
      'INVITATION_INDEXES_UNAVAILABLE',
    );
  }
}

export async function verifyInvitationIndexes(): Promise<void> {
  const result = await inspectInvitationIndexes();
  if (result.missing.length > 0 || result.incompatible.length > 0) {
    throw new ApiError(
      503,
      'Team invitation storage is not ready. Contact the administrator.',
      undefined,
      'INVITATION_INDEXES_NOT_READY',
    );
  }
}

export function createInvitationIndexReadinessMiddleware(
  verify: () => Promise<void> = verifyInvitationIndexes,
) {
  return (_req: Request, _res: Response, next: NextFunction): void => {
    void verify().then(
      () => next(),
      (error: unknown) => next(error),
    );
  };
}
