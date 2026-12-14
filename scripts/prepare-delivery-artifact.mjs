import { copyFile, lstat, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const commit = process.env.GITHUB_SHA ?? `local-${Date.now()}`;
const artifactDirectory = path.join(projectRoot, 'artifacts', `delivery-${commit}`);
const buildSources = [
  ['client/dist', 'client/dist'],
  ['server/dist', 'server/dist'],
];
const manifestFiles = [
  'package.json',
  'package-lock.json',
  'client/package.json',
  'server/package.json',
];

const forbiddenPath = /(^|[/\\])(?:\.env(?:$|\.)|node_modules|\.git)(?:[/\\]|$)/i;
const forbiddenExtension =
  /\.(?:pem|key|p12|pfx|crt|cer|jks|keystore|dump|bson|sqlite3?|db|zip|webm|mp4|har)$/i;
const secretPatterns = [
  ['MongoDB URI credential', /mongodb(?:\+srv)?:\/\/[^\s/@:]+:[^\s/@]+@/i],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{30,})\b/],
  ['Cloud access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Private key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  ['JWT token', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/],
  [
    'Hardcoded application secret',
    /\b(?:MONGODB_URI|SMTP_PASS|JWT_ACCESS_SECRET|JWT_REFRESH_SECRET|OTP_HASH_SECRET)\s*[:=]\s*['"][^'"]{8,}['"]/,
  ],
];

async function copyBuildDirectory(sourceRelative, destinationRelative) {
  const source = path.join(projectRoot, sourceRelative);
  const destination = path.join(artifactDirectory, destinationRelative);
  await lstat(source);
  await mkdir(destination, { recursive: true });

  async function copyTree(sourcePath, destinationPath, relativeParts = []) {
    const entries = await readdir(sourcePath, { withFileTypes: true });
    for (const entry of entries) {
      if (['test', 'tests', 'integration', 'scripts'].includes(entry.name.toLowerCase())) continue;

      const nextParts = [...relativeParts, entry.name];
      const nextSource = path.join(sourcePath, entry.name);
      const nextDestination = path.join(destinationPath, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error(
          `Symbolic links are not allowed in build output: ${sourceRelative}/${nextParts.join('/')}`,
        );
      }
      if (entry.isDirectory()) {
        await mkdir(nextDestination, { recursive: true });
        await copyTree(nextSource, nextDestination, nextParts);
      } else if (entry.isFile()) {
        await copyFile(nextSource, nextDestination);
      }
    }
  }

  await copyTree(source, destination);
}

async function listFiles(directory) {
  const files = [];
  async function walk(currentDirectory) {
    for (const entry of await readdir(currentDirectory, { withFileTypes: true })) {
      const filePath = path.join(currentDirectory, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`Symbolic link found in artifact: ${filePath}`);
      if (entry.isDirectory()) await walk(filePath);
      else if (entry.isFile()) files.push(filePath);
    }
  }
  await walk(directory);
  return files;
}

try {
  await mkdir(path.dirname(artifactDirectory), { recursive: true });
  await mkdir(artifactDirectory);

  for (const [source, destination] of buildSources) {
    await copyBuildDirectory(source, destination);
  }

  for (const file of manifestFiles) {
    await copyFile(path.join(projectRoot, file), path.join(artifactDirectory, file));
  }

  await mkdir(path.join(artifactDirectory, 'metadata'), { recursive: true });
  const metadataPath = path.join(artifactDirectory, 'metadata', 'build.json');
  const metadata = {
    commit,
    createdAt: new Date().toISOString(),
    contents: [
      'client/dist',
      'server/dist without tests, integration tests, or utility scripts',
      ...manifestFiles,
    ],
    note: 'Build outputs and dependency manifests only; runtime configuration, installed dependencies, and hosting setup are not included.',
  };
  await writeFile(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`, 'utf8');

  const findings = [];
  for (const filePath of await listFiles(artifactDirectory)) {
    const relativePath = path.relative(artifactDirectory, filePath).split(path.sep).join('/');
    if (forbiddenPath.test(relativePath) || forbiddenExtension.test(relativePath)) {
      findings.push(`${relativePath}: forbidden file or directory`);
      continue;
    }

    if (!/\.(?:js|css|html|json|map|txt)$/i.test(relativePath)) continue;
    const content = await readFile(filePath, 'utf8');
    for (const [category, pattern] of secretPatterns) {
      if (pattern.test(content)) findings.push(`${relativePath}: ${category}`);
    }
  }

  if (findings.length > 0) {
    console.error(
      'Delivery artifact security check failed. Findings are paths and categories only:',
    );
    for (const finding of findings) console.error(`- ${finding}`);
    process.exitCode = 1;
  } else {
    const fileCount = (await listFiles(artifactDirectory)).length;
    console.log(
      `Sanitized delivery artifact prepared: ${path.relative(projectRoot, artifactDirectory)}`,
    );
    console.log(`Files included: ${fileCount}; commit: ${commit}`);
  }
} catch (error) {
  const message = error instanceof Error ? error.message : 'unknown error';
  console.error(`Delivery artifact preparation failed: ${message}`);
  process.exitCode = 1;
}
