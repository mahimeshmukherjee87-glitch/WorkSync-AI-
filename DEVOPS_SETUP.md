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
- Create a descriptive feature or fix branch from `main` for each change.
- This repository does not require a separate `develop` branch.
- Do not pre-create branches for future product phases.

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
npm run format:check
npm run audit:dependencies
npm run build
```

`npm test` runs the existing frontend and backend Vitest suites. These tests use mocks and test configuration; they must not connect to the application MongoDB database or send real email. The separate backend integration command is not part of CI and remains a future database-verification step.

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
git push -u origin feature/short-description
```

Review the staged file list and diff. Do not use a blanket add before checking ignored environment files, archives, database dumps, screenshots, recordings, browser state, and generated output.

## 6. Pull request workflow

Open a pull request from the feature branch to `main`. The template asks for a summary, changes, test results, security considerations, and a checklist. GitHub Actions runs on pull requests targeting `main`; the trigger is `pull_request`, not `pull_request_target`. The workflow does not use application secrets.

Merge only after the **Quality gates** job succeeds and the change has been reviewed. Continue using a single-developer-friendly review process; do not require an impossible second reviewer for a solo project.

## 7. CI pipeline architecture

The workflow is `.github/workflows/ci.yml`. It runs on pushes to `main`, pull requests targeting `main`, and manual dispatch. The `Quality gates` job uses an Ubuntu 24.04 GitHub-hosted runner and Node.js 24. It installs the lockfile using `npm ci --no-audit`, then runs ESLint, TypeScript, all existing tests, formatting, dependency audit, and both builds. Any required command failure fails the job.

Concurrency cancels superseded runs for the same pull request or branch. Jobs have explicit timeouts and read-only `contents` permission. Actions are pinned to verified full commit SHAs, with release tags in comments. Checkout credentials are not persisted. No secrets are passed to pull request code.

## 8. Continuous Delivery and build artifacts

The `Prepare validated build artifacts` job requires the `Quality gates` job to succeed. It runs only after a push to `main`, checks out the same commit SHA, installs locked dependencies, rebuilds both workspaces, and runs the local artifact scanner. It uploads a GitHub Actions artifact named with the full commit SHA and keeps it for 10 days.

The artifact contains `client/dist`, compiled server files except tests, integration tests, and utility scripts, the root and workspace package manifests, the lockfile, and commit metadata. It excludes runtime environment files, installed dependencies, test output, and local user data. Review the artifact contents before any future deployment. It is not a complete deployment package: runtime configuration, installed production dependencies, hosting selection, and deployment steps remain unresolved.

This is Continuous Delivery: it prepares a validated artifact for later use. Continuous Deployment would publish that artifact to a live environment; no hosting provider, deployment credentials, public URL, or automatic deployment is configured.

## 9. Dependency audit

Run `npm run audit:dependencies` from the root. The script requests current npm advisory data, reports production and development findings separately, and fails if a high or critical vulnerability affects a production dependency. Lower severity findings and development-only findings are reported for review. It also fails closed if the registry audit cannot return a complete report. Do not use `npm audit fix --force` to bypass review.

Dependabot is configured weekly for the npm workspaces and GitHub Actions, groups minor and patch updates, limits open update pull requests, and excludes automatic major-version updates. Repository availability and account-level security settings must be verified before describing its updates or alerts as operational.

## 10. Environment variables and credentials

The CI and delivery workflows do not require application secrets. Automated tests use mocks and non-sensitive test values. Never copy `server/.env` or `client/.env` into GitHub Actions, an artifact, or documentation.

Future runtime configuration may include `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `OTP_HASH_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_NAME`, and `SMTP_FROM_EMAIL`. Add real values only to the explicitly selected hosting environment's secret manager after a deployment target is authorized. Keep backend credentials out of `VITE_` variables because Vite embeds those values in client assets.

The project history notes that earlier archives included a real server environment file. Rotate MongoDB credentials, the Gmail SMTP App Password, JWT access and refresh secrets, and the OTP HMAC secret if they may have been exposed. Rotation is a manual operation; this workflow does not read or upload the local environment file.

## 11. Troubleshooting GitHub Actions

- **Install fails:** verify the lockfile matches all workspace manifests and rerun `npm ci` locally.
- **Lint, typecheck, tests, format, or build fail:** reproduce the exact command from the project root and fix the underlying issue; do not suppress required failures.
- **Dependency audit cannot retrieve a report:** check GitHub Actions access to the npm registry and rerun the workflow. The audit fails closed when advisory data is unavailable.
- **Delivery does not run:** confirm the workflow run is a successful push to `main`; pull requests and manual runs execute CI but do not upload delivery artifacts.
- **Artifact scan fails:** review only the reported file paths and categories, remove unintended private data from the build inputs, and rerun CI.
- **No artifact is listed:** verify that the delivery job succeeded and that the artifact has not passed its 10-day retention period.

## 12. Branch protection recommendations

After the first successful bootstrap run, consider configuring `main` in GitHub repository settings to require pull requests and the **Quality gates** status check, block force pushes, and prevent branch deletion. Resolve review conversations when reviews are enabled. Do not require an independent approval for a solo developer. These repository administration settings are recommendations and are not changed by the workflow.

## 13. Future deployment preparation

When deployment is authorized, choose hosting for the frontend and backend, create separate staging and production environments, add only the required environment-specific secrets, and define health checks and rollback steps. Add deployment as a gated job that consumes the validated artifact. No provider is selected now, and this guide creates no cloud resources or public URLs.

## 14. Privacy and artifact handling

The repository is intended to remain private. Verify visibility in GitHub before pushing. Review staged diffs and downloaded artifacts locally. `.gitignore` excludes local environment files, archives, database files, browser profiles and authentication state, screenshots, and walkthrough recordings. Ignoring a file leaves the local file untouched; it does not remove secrets from existing Git history. If any secret enters history, stop before pushing, rotate it, and plan a separately authorized history remediation.
