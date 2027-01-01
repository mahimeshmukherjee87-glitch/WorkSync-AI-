import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { getServerConfig } from '../config/env.js';
import { configureAtlasDnsResolvers } from '../config/dns.js';
import { inspectInvitationIndexes } from '../services/invitationIndexReadiness.js';

configureAtlasDnsResolvers();

const config = getServerConfig();
if (!config.MONGODB_URI) {
  throw new Error('MONGODB_URI is required to inspect invitation index readiness.');
}

try {
  await connectDatabase(config.MONGODB_URI);
  const result = await inspectInvitationIndexes();
  console.info(`MongoDB database: ${mongoose.connection.name}`);
  console.info(`Required invitation indexes: ${result.required}`);
  console.info(`Present invitation indexes: ${result.present.length}`);
  console.info(`Missing invitation indexes: ${result.missing.length}`);
  console.info(`Incompatible invitation indexes: ${result.incompatible.length}`);
  if (result.missing.length > 0) console.error(`Missing: ${result.missing.join(', ')}`);
  if (result.incompatible.length > 0)
    console.error(`Incompatible: ${result.incompatible.join(', ')}`);
  if (result.missing.length > 0 || result.incompatible.length > 0) process.exitCode = 1;
  else console.info('Workspace invitation index readiness verified successfully.');
} finally {
  await disconnectDatabase();
}
