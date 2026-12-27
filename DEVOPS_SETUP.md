# WorkSync AI DevOps Setup

This guide describes the private source repository workflow and GitHub Actions checks for the existing npm-workspace application. It does not configure hosting or public deployment.

## 1. Repository structure

- `client/` contains the React, TypeScript, and Vite application.
- `server/` contains the Express, TypeScript, and Mongoose API.
- Root `package.json` and `package-lock.json` manage both npm workspaces.
- `.github/workflows/ci.yml` runs CI and gated artifact preparation.
- `.github/dependabot.yml` requests weekly dependency and action updates.
- `scripts/audit-dependencies.mjs` applies the dependency audit policy.
- `scripts/prepare-delivery-artifact.mjs` packages and scans build output.
- `scripts/create-source-archive.ps1` creates a local source-only archive and validates its entries; generated archives stay ignored and are not uploaded.

## 2. Git and GitHub setup

The approved remote for this project is:

```text
https://github.com/mahimeshmukherjee87-glitch/WorkSync-AI-.git
```

Verify that this repository is private in GitHub before the first push. Do not change its visibility or use another remote. If Git has not been initialized in the project folder, initialize it there—not in a parent folder:

```powershell
Set-Location 'C:\Users\mahim\Desktop\MY Project'
git init -b main
git remote add origin https://github.com/mahimeshmukherjee87-glitch/WorkSync-AI-.git
git remote -v
git status --short --branch
```

If a repository already exists, keep its history and inspect its branch, working tree, remotes, and commit history before making changes. Do not replace an unrelated remote or force-push. Configure `user.name` and `user.email` locally if Git requests an identity; use your own identity and do not change global settings for this project.

Before staging, verify that local environment and generated files are ignored:

```powershell
git check-ignore -v server/.env client/.env
git status --short --ignored
```

Only `.env.example` templates belong in Git. They must contain placeholders, not copied values from local configuration. A local environment file remains on the computer when ignored.

## 3. Branching strategy

- `main` is the stable branch.
- Never implement ordinary fixes, features, tests, or documentation directly on `main`.
- Begin each task from the latest fast-forwarded `main`, then create a dedicated branch for that task.
- Preserve pre-existing working-tree changes. If they prevent a safe branch switch, stop and resolve ownership before proceeding; do not discard or automatically stash them.
- Push the development branch and open a pull request to `main`. Wait for both required CI jobs, review the complete diff, and obtain the project owner's merge approval before merging.
- This repository does not require a separate `develop` branch.
- Do not pre-create branches for future product phases.

Use this sequence, replacing the example branch name for each task:

```powershell
git status --short --branch
git remote -v
git fetch origin
git switch main
git pull --ff-only origin main
git switch -c fix/short-description
git branch --show-current
```

Examples include `feature/workspace-frontend`, `fix/session-refresh`, and `chore/ci-cd-pipeline`.

## 4. Local development and verification

Use Node.js 24 LTS, as selected by `.nvmrc`, and npm 10 or later. Install reproducibly from the project root:

```powershell
npm ci
```

If PowerShell blocks the `npm.ps1` shim under the machine's execution policy, use `npm.cmd` for the same commands. Run both workspaces together with `npm run dev`.

Before opening a pull request, run:

```powershell
npm run lint
npm run typecheck
npm test
npm run test:integration --workspace server
npm run format:check
npm run audit:dependencies
npm run build
```

`npm test` runs the frontend and backend Vitest suites plus audit-policy regression tests. The application unit/API tests use mocks and must not connect to the configured application database or send real email. `npm run test:integration --workspace server` separately starts MongoDB 8.0.17 as a one-node temporary replica set and uses only `worksync_ai_phase_2_1_1_test` on loopback. It verifies the loopback host/database before cleanup, removes `MONGODB_URI` and SMTP settings in its test setup, and uses generated test-only signing secrets. The six passing tests recorded in the Phase 2.1.1 report used an injected verifier. The current suite retains them and adds actual login-cookie/session verification and authenticated workspace CRUD via the real Express app. CI passes no Atlas or SMTP credentials.

Current Phase 2.1.2 command results, including the local Windows sandbox workarounds and Atlas connection status, are recorded in [PHASE_2_1_2_FINAL_REPORT.md](PHASE_2_1_2_FINAL_REPORT.md).

`npm run verify:workspace-indexes --workspace server` is a separate, read-only inspection of the configured Atlas database. It disables Mongoose automatic index and collection creation, lists only workspace index metadata, reports present/missing/incompatible definitions, and closes its connection. It never runs as an integration test and never creates or repairs indexes or records. If an index is missing, review the exact index contract and prepare a separate non-destructive database change; request explicit authorization before modifying Atlas.

## 5. Commit conventions and feature branches

Use short Conventional Commit style subjects, for example:

```text
feat(workspace): add workspace selection flow
fix(auth): reject stale refresh sessions
chore(devops): tune dependency audit policy
```

Typical PowerShell workflow:

```powershell
git switch main
git pull --ff-only origin main
git switch -c feature/short-description
npm ci
npm run lint
npm run typecheck
npm test
npm run format:check
npm run audit:dependencies
npm run build
git status --short
git add <reviewed-file-paths>
git diff --cached --check
git diff --cached
git commit -m "feat(area): describe the change"
git push -u origin fix/short-description
```

Review the staged file list and diff. Do not use a blanket add before checking ignored environment files, archives, database dumps, screenshots, recordings, browser state, and generated output.

## 6. Pull request workflow

Open a pull request from the feature branch to `main`. The template asks for a summary, changes, test results, security considerations, and a checklist. GitHub Actions runs on pull requests targeting `main`; the trigger is `pull_request`, not `pull_request_target`. The workflow does not use application secrets. Do not merge while either **Quality gates** or **MongoDB integration tests** is pending or failing. Stop for explicit owner approval before merging; do not self-approve or enable auto-merge without authorization. Continuous Delivery artifacts are produced only by a successful `main` push after merge.

Merge only after the **Quality gates** job succeeds and the change has been reviewed. Continue using a single-developer-friendly review process; do not require an impossible second reviewer for a solo project.

## 7. CI pipeline architecture

The workflow is `.github/workflows/ci.yml`. It runs on pushes to `main`, pull requests targeting `main`, and manual dispatch. The `Quality gates` job uses an Ubuntu 24.04 GitHub-hosted runner and Node.js 24. It installs the lockfile using `npm ci --no-audit`, then runs ESLint, TypeScript, unit/API and audit-policy tests, formatting, dependency audit, and both builds. The separate **MongoDB integration tests** job runs `npm run test:integration --workspace server` on Ubuntu 24.04 with a 25-minute job timeout. MongoDB 8.0 supports the Ubuntu 24.04 binary family used by `mongodb-memory-server-core`; CI pins the test binary at 8.0.17. The job caches only that MongoDB binary (not test database files), using a full SHA-pinned cache action on non-PR events. On pull requests it downloads the test binary into the runner's temporary directory without restoring or saving a cache. Neither job receives application, Atlas, or SMTP secrets. Any required command failure fails its job.

Concurrency cancels superseded runs for the same pull request or branch. Jobs have explicit timeouts and read-only `contents` permission. Actions are pinned to verified full commit SHAs, with release tags in comments. Checkout credentials are not persisted. No secrets are passed to pull request code.

## 8. Continuous Delivery and build artifacts

The `Prepare validated build artifacts` job requires both **Quality gates** and **MongoDB integration tests** to succeed. It runs only after a push to `main`, checks out the same commit SHA, installs locked dependencies, rebuilds both workspaces, and runs the local artifact scanner. It uploads a GitHub Actions artifact named with the full commit SHA and keeps it for 10 days.

The artifact contains `client/dist`, compiled server files except tests, integration tests, and utility scripts, the root and workspace package manifests, the lockfile, and commit metadata. It excludes runtime environment files, installed dependencies, test output, and local user data. Review the artifact contents before any future deployment. It is not a complete deployment package: runtime configuration, installed production dependencies, hosting selection, and deployment steps remain unresolved.

This is Continuous Delivery: it prepares a validated artifact for later use. Continuous Deployment would publish that artifact to a live environment; no hosting provider, deployment credentials, public URL, or automatic deployment is configured.

## 9. Dependency audit

Run `npm run audit:dependencies` from the root. The script requests both `npm audit --json` and `npm audit --omit=dev --json`. The production-only report supplies the high/critical delivery policy. The full report preserves all production and development findings; entries present in the production report are treated as production findings, including packages that also occur in the development tree. Package entries found only in the full report and additional full-report install paths omitted from the production report are summarized as development-related. A vulnerability shared with production is therefore never downgraded to development-only. Invalid output, incomplete advisory data, or registry errors fail closed. Do not use `npm audit fix --force` to bypass review.

Dependabot is configured weekly for the npm workspaces and GitHub Actions, groups minor and patch updates, limits open update pull requests, and excludes automatic major-version updates. Repository availability and account-level security settings must be verified before describing its updates or alerts as operational.

## 10. Environment variables and credentials

The CI and delivery workflows do not require application secrets. Automated tests use mocks and non-sensitive test values. Never copy `server/.env` or `client/.env` into GitHub Actions, an artifact, or documentation.

Future runtime configuration may include `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `OTP_HASH_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_NAME`, and `SMTP_FROM_EMAIL`. Add real values only to the explicitly selected hosting environment's secret manager after a deployment target is authorized. Keep backend credentials out of `VITE_` variables because Vite embeds those values in client assets.

The project history notes that earlier archives included a real server environment file. Manually rotate the credentials that may have been exposed; this guide and the diagnostics do not modify `server/.env` or rotate values:

1. Replace the Atlas database user's password in Atlas, update the local `MONGODB_URI`, verify the new connection and read-only index check, then revoke the old password.
2. Create a replacement Gmail SMTP App Password and update local `SMTP_PASS`. Verify SMTP connectivity without sending a test message, then revoke the old App Password.
3. Generate separate random values for `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `OTP_HASH_SECRET`, and update the local environment. Access/refresh secret rotation invalidates existing sessions; OTP secret rotation invalidates outstanding verification challenges.
4. Restart the local server and verify the replacement configuration before revoking any old credential that remains active. Coordinate MongoDB and SMTP updates with all local processes using those credentials.

The required environment variable names are `MONGODB_URI`, `SMTP_PASS`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `OTP_HASH_SECRET`. Rotation has not been claimed complete; the account owner must perform and confirm it manually.

## 11. Troubleshooting GitHub Actions

- **Install fails:** verify the lockfile matches all workspace manifests and rerun `npm ci` locally.
- **Lint, typecheck, tests, format, or build fail:** reproduce the exact command from the project root and fix the underlying issue; do not suppress required failures.
- **Dependency audit cannot retrieve a report:** check GitHub Actions access to the npm registry and rerun the workflow. The audit fails closed when advisory data is unavailable.
- **Delivery does not run:** confirm the workflow run is a successful push to `main`; pull requests and manual runs execute CI but do not upload delivery artifacts.
- **Artifact scan fails:** review only the reported file paths and categories, remove unintended private data from the build inputs, and rerun CI.
- **No artifact is listed:** verify that the delivery job succeeded and that the artifact has not passed its 10-day retention period.

## 12. Branch protection recommendations

Configure `main` in GitHub repository settings to require pull requests and both the **Quality gates** and **MongoDB integration tests** status checks, block force pushes, and prevent branch deletion. Resolve review conversations when reviews are enabled. Do not require an independent approval for a solo developer; retain the owner's explicit merge approval in the task workflow. These repository administration settings are recommendations and are not changed by CI.

## 13. Future deployment preparation

When deployment is authorized, choose hosting for the frontend and backend, create separate staging and production environments, add only the required environment-specific secrets, and define health checks and rollback steps. Add deployment as a gated job that consumes the validated artifact. No provider is selected now, and this guide creates no cloud resources or public URLs.

## 14. Privacy and artifact handling

The repository is intended to remain private. Verify visibility in GitHub before pushing. Review staged diffs and downloaded artifacts locally. `.gitignore` excludes local environment files, archives, database files, browser profiles and authentication state, screenshots, and walkthrough recordings. Ignoring a file leaves the local file untouched; it does not remove secrets from existing Git history. If any secret enters history, stop before pushing, rotate it, and plan a separately authorized history remediation.

For a local source archive, commit the intended files first and review `git status`, `git ls-tree -r --name-only HEAD`, and the committed diff. `scripts/create-source-archive.ps1` wraps `git archive` for committed `HEAD`, rejects tracked environment files, dependencies, generated output, browser state, screenshots, recordings, database files, private keys, and other private artifacts, and scans the archive for common credential patterns. It writes under ignored `artifacts/`, reports only paths and finding categories, and never uploads the archive. The equivalent direct command is `git archive --format=zip --output=WorkSync-AI-Source.zip HEAD`; use it only after the same committed-content and secret checks.
