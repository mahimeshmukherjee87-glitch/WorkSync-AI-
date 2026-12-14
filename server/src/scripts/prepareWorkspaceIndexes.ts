import mongoose from 'mongoose';
import { Workspace } from '../models/Workspace.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { verifyWorkspaceIndexes } from '../services/workspaceIndexReadiness.js';

function requiredValue(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Set ${name} before preparing workspace indexes.`);
  return value;
}

function validateTarget(uri: string, confirmedDatabase: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error('WORKSPACE_INDEX_DATABASE_URI must be a valid MongoDB URI.');
  }
  if (!['mongodb:', 'mongodb+srv:'].includes(parsed.protocol) || !parsed.hostname) {
    throw new Error('WORKSPACE_INDEX_DATABASE_URI must be a valid MongoDB URI.');
  }
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!database || database !== confirmedDatabase) {
    throw new Error('The URI database must exactly match WORKSPACE_INDEX_CONFIRM_DATABASE.');
  }
  const isLoopback = ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname.toLowerCase());
  if (!isLoopback && process.env.WORKSPACE_INDEX_ALLOW_REMOTE !== 'YES') {
    throw new Error(
      'Remote index preparation is disabled. Set WORKSPACE_INDEX_ALLOW_REMOTE=YES only after reviewing the target.',
    );
  }
  return parsed;
}

async function main(): Promise<void> {
  const uri = requiredValue('WORKSPACE_INDEX_DATABASE_URI');
  const confirmedDatabase = requiredValue('WORKSPACE_INDEX_CONFIRM_DATABASE');
  const target = validateTarget(uri, confirmedDatabase);

  try {
    await mongoose.connect(uri, { autoIndex: false, serverSelectionTimeoutMS: 15_000 });
    const connectedDatabase = mongoose.connection.db?.databaseName;
    const connectedHost = mongoose.connection.host.toLowerCase();
    const targetIsLoopback = ['localhost', '127.0.0.1', '::1'].includes(
      target.hostname.toLowerCase(),
    );
    const actualIsLoopback = ['localhost', '127.0.0.1', '::1'].includes(connectedHost);
    if (
      connectedDatabase !== confirmedDatabase ||
      targetIsLoopback !== actualIsLoopback ||
      (!targetIsLoopback && connectedHost !== target.hostname.toLowerCase())
    ) {
      throw new Error(
        'The connected MongoDB target did not match the explicitly confirmed target.',
      );
    }

    await Workspace.createIndexes();
    await WorkspaceMember.createIndexes();
    await verifyWorkspaceIndexes();
    console.info(
      'Workspace indexes are present and compatible on the explicitly confirmed database.',
    );
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  const name = error instanceof Error ? error.name : 'UnknownError';
  console.error(
    `Workspace index preparation failed (${name}). Review the target and configuration locally.`,
  );
  process.exitCode = 1;
});
