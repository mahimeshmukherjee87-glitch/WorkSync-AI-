import 'dotenv/config';
import mongoose from 'mongoose';
import { configureAtlasDnsResolvers } from '../config/dns.js';
import { getServerConfig } from '../config/env.js';

configureAtlasDnsResolvers();

function isAtlasHost(hostname: string): boolean {
  return hostname.toLowerCase().endsWith('.mongodb.net');
}

function sanitizedFailure(error: unknown): string {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current instanceof Error; depth += 1) {
    const details = current as Error & { code?: unknown; codeName?: unknown; cause?: unknown };
    if (typeof details.code === 'string' && /^[A-Z0-9_]+$/.test(details.code)) {
      return `${current.name}, ${details.code}`;
    }
    if (typeof details.code === 'number') return `${current.name}, MongoDB code ${details.code}`;
    if (typeof details.codeName === 'string' && /^[A-Za-z0-9_]+$/.test(details.codeName)) {
      return `${current.name}, ${details.codeName}`;
    }
    current = details.cause;
  }
  return error instanceof Error ? error.name : 'UnknownError';
}

async function main(): Promise<void> {
  let uri: URL;
  let mongoUri: string;
  try {
    const config = getServerConfig();
    if (!config.MONGODB_URI) {
      throw new Error('MONGODB_URI is not configured.');
    }
    mongoUri = config.MONGODB_URI;
    uri = new URL(mongoUri);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid server configuration.';
    console.error(`Workspace index inspection was not started: ${message}`);
    process.exitCode = 1;
    return;
  }

  if (!isAtlasHost(uri.hostname)) {
    console.error(
      'Workspace index inspection was not started: MONGODB_URI does not identify an Atlas host. No database was contacted.',
    );
    process.exitCode = 1;
    return;
  }

  mongoose.set('autoCreate', false);
  mongoose.set('autoIndex', false);
  try {
    const { inspectWorkspaceIndexes } = await import('../services/workspaceIndexReadiness.js');
    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 10_000,
      autoCreate: false,
      autoIndex: false,
    });
    const database = mongoose.connection.name || '(driver default)';
    console.info(`Read-only workspace index inspection connected to Atlas database: ${database}`);

    const result = await inspectWorkspaceIndexes();
    for (const check of result.checks) {
      console.info(`${check.status.toUpperCase()} ${check.collection}.${check.name}`);
      if (check.status !== 'present') {
        console.info(`  required key: ${JSON.stringify(check.key)}`);
        if (Object.keys(check.options).length > 0) {
          console.info(`  required options: ${JSON.stringify(check.options)}`);
        }
        for (const candidate of check.candidates) {
          const candidateOptions = Object.fromEntries(
            Object.entries(candidate).filter(([key]) =>
              [
                'unique',
                'partialFilterExpression',
                'sparse',
                'collation',
                'expireAfterSeconds',
                'hidden',
                'wildcardProjection',
              ].includes(key),
            ),
          );
          console.info(
            `  candidate ${candidate.name ?? '(unnamed)'}: key=${JSON.stringify(candidate.key)} options=${JSON.stringify(candidateOptions)}`,
          );
        }
      }
    }

    if (result.missing.length > 0) {
      console.error(
        `Workspace indexes are not ready: ${result.missing.length} required index definition(s) are missing or incompatible.`,
      );
      process.exitCode = 1;
      return;
    }
    console.info(
      `Workspace index readiness verified (${result.present.length} required indexes present).`,
    );
  } catch (error) {
    if (error instanceof Error && error.name === 'ApiError') {
      console.error(
        'Workspace index readiness could not be verified; check Atlas access and collection index listing permissions.',
      );
    } else {
      console.error(
        `Workspace index inspection could not complete (${sanitizedFailure(error)}). No database records or indexes were changed.`,
      );
    }
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect().catch(() => undefined);
  }
}

void main();
