import { spawnSync } from 'node:child_process';

const npmCli = process.env.npm_execpath;
if (!npmCli) {
  console.error('Run this check through npm: npm run audit:dependencies.');
  process.exit(2);
}

const result = spawnSync(process.execPath, [npmCli, 'audit', '--json'], {
  encoding: 'utf8',
  windowsHide: true,
});

if (result.error) {
  const code = result.error.code ?? 'unknown';
  console.error(`npm audit could not start (code: ${code}).`);
  process.exit(2);
}

let report;
try {
  report = JSON.parse(result.stdout ?? '');
} catch {
  console.error('npm audit did not return a readable JSON report; dependency status is unknown.');
  process.exit(2);
}

if (report.error) {
  const code = report.error.code ?? 'unknown';
  console.error(`npm audit could not retrieve advisory data (code: ${code}).`);
  process.exit(2);
}

if (!report.vulnerabilities || !report.metadata?.vulnerabilities) {
  console.error('npm audit returned an incomplete report; dependency status is unknown.');
  process.exit(2);
}

const severities = ['critical', 'high', 'moderate', 'low', 'info'];
const counts = {
  production: Object.fromEntries(severities.map((severity) => [severity, 0])),
  development: Object.fromEntries(severities.map((severity) => [severity, 0])),
};
const findings = { production: [], development: [] };

for (const [name, vulnerability] of Object.entries(report.vulnerabilities)) {
  const group = vulnerability.dev ? 'development' : 'production';
  const severity = severities.includes(vulnerability.severity) ? vulnerability.severity : 'info';
  counts[group][severity] += 1;
  findings[group].push(`${name} (${severity})`);
}

const formatCounts = (group) =>
  severities
    .filter((severity) => counts[group][severity] > 0)
    .map((severity) => `${severity}: ${counts[group][severity]}`)
    .join(', ') || 'none';

console.log('Dependency audit findings:');
console.log(`  Production: ${formatCounts('production')}`);
console.log(`  Development: ${formatCounts('development')}`);

for (const group of ['production', 'development']) {
  if (findings[group].length > 0) {
    console.log(
      `  ${group === 'production' ? 'Production' : 'Development'} packages: ${findings[group].join(', ')}`,
    );
  }
}

const blockingCount = counts.production.critical + counts.production.high;
if (blockingCount > 0) {
  console.error(
    'Dependency audit policy failed: high or critical production vulnerabilities block delivery.',
  );
  process.exit(1);
}

console.log('Dependency audit policy passed: no high or critical production vulnerabilities.');
