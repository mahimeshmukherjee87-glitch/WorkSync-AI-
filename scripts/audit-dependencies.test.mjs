import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyReports, parseAuditResult, runAudit } from './audit-dependencies.mjs';

function makeReport(entries = {}) {
  const counts = { critical: 0, high: 0, moderate: 0, low: 0, info: 0 };
  for (const vulnerability of Object.values(entries)) counts[vulnerability.severity] += 1;

  return {
    vulnerabilities: entries,
    metadata: { vulnerabilities: counts },
  };
}

function makeVulnerability(name, severity) {
  return {
    name,
    severity,
    via: [{ source: 123, title: 'Test advisory', url: 'https://example.invalid/advisory' }],
    nodes: [`node_modules/${name}`],
  };
}

function processResult(report, status = 0) {
  return { status, stdout: JSON.stringify(report), stderr: '' };
}

function silentLogger() {
  return { log() {}, error() {} };
}

test('production vulnerability blocks even when the package also appears in the full report', () => {
  const sharedVulnerability = {
    ...makeVulnerability('express', 'high'),
    nodes: ['node_modules/express', 'server/node_modules/express'],
  };
  const full = makeReport({ express: sharedVulnerability });
  const production = makeReport({ express: makeVulnerability('express', 'high') });
  const result = classifyReports(full, production);

  assert.equal(result.blockingCount, 1);
  assert.deepEqual(result.presentInBoth, ['express']);
  assert.deepEqual(result.developmentOnly, []);
  assert.deepEqual(result.developmentOnlyNodes, [
    { name: 'express', severity: 'high', nodes: ['server/node_modules/express'] },
  ]);
});

test('a high development-only finding is reported but does not block production policy', () => {
  const full = makeReport({ vitest: makeVulnerability('vitest', 'high') });
  const production = makeReport();
  const result = classifyReports(full, production);

  assert.equal(result.blockingCount, 0);
  assert.deepEqual(result.developmentOnly, [['vitest', full.vulnerabilities.vitest]]);
});

test('production-only findings enforce the high and critical threshold', () => {
  const report = makeReport({ server: makeVulnerability('server', 'critical') });
  assert.equal(
    runAudit({
      npmCli: 'npm-cli.js',
      execute: () => processResult(report, 1),
      logger: silentLogger(),
    }),
    1,
  );
});

test('audit runs full and production-only reports and accepts npm vulnerability exit codes', () => {
  const full = makeReport({ shared: makeVulnerability('shared', 'moderate') });
  const production = makeReport({ shared: makeVulnerability('shared', 'moderate') });
  const calls = [];
  const status = runAudit({
    npmCli: 'npm-cli.js',
    execute(_node, args) {
      calls.push(args);
      return calls.length === 1 ? processResult(full, 1) : processResult(production, 1);
    },
    logger: silentLogger(),
  });

  assert.equal(status, 0);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].slice(1), ['audit', '--json']);
  assert.deepEqual(calls[1].slice(1), ['audit', '--omit=dev', '--json']);
});

test('invalid JSON, failed advisory retrieval, and malformed reports fail closed', () => {
  assert.throws(
    () => parseAuditResult({ status: 2, stdout: '{' }, 'Full'),
    /could not retrieve a complete report/,
  );
  assert.throws(
    () => parseAuditResult({ status: 1, stdout: '{' }, 'Full'),
    /did not return readable JSON/,
  );
  assert.throws(
    () =>
      parseAuditResult({ status: 1, stdout: JSON.stringify({ error: { code: 'E503' } }) }, 'Full'),
    /could not retrieve advisory data/,
  );
  assert.throws(
    () => parseAuditResult(processResult({ vulnerabilities: {} }), 'Full'),
    /incomplete report/,
  );
});

test('malformed vulnerability advisory data fails closed', () => {
  const report = makeReport({ broken: { ...makeVulnerability('broken', 'high'), nodes: [] } });
  assert.throws(() => parseAuditResult(processResult(report, 1), 'Full'), /invalid advisory data/);
});

test('inconsistent severity totals and production findings fail closed', () => {
  const inconsistent = makeReport();
  inconsistent.metadata.vulnerabilities.high = 1;
  assert.throws(
    () => parseAuditResult(processResult(inconsistent, 1), 'Full'),
    /inconsistent high\/critical advisory data/,
  );

  const productionOnly = makeReport({ express: makeVulnerability('express', 'high') });
  assert.throws(
    () => classifyReports(makeReport(), productionOnly),
    /missing from the full dependency report/,
  );
});

test('a malformed production report prevents a pass even after a valid full report', () => {
  const validFull = makeReport();
  const calls = [];
  const status = runAudit({
    npmCli: 'npm-cli.js',
    execute() {
      calls.push(true);
      return calls.length === 1
        ? processResult(validFull)
        : { status: 2, stdout: JSON.stringify({ error: { code: 'E503' } }) };
    },
    logger: silentLogger(),
  });

  assert.equal(status, 2);
  assert.equal(calls.length, 2);
});
