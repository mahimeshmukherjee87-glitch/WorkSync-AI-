# WorkSync AI

[![WorkSync AI CI and Continuous Delivery](https://github.com/mahimeshmukherjee87-glitch/WorkSync-AI-/actions/workflows/ci.yml/badge.svg)](https://github.com/mahimeshmukherjee87-glitch/WorkSync-AI-/actions/workflows/ci.yml)

GitHub repository: [`WorkSync-AI-`](https://github.com/mahimeshmukherjee87-glitch/WorkSync-AI-).

WorkSync AI is an AI-powered project management and team collaboration platform built as a TypeScript MERN monorepo. Phases 1.2 to 1.4 established email/password authentication, one-time email verification, and session security. Phase 2.1 added secure workspace persistence and authorization, Phase 2.2 added workspace frontend workflows, and Phase 2.3 adds team invitations and membership management.

## Current status - Phase 2.3

Phase 2.3 implements workspace invitations, role-aware member administration, OTP-compatible invitation acceptance, and the `/team` frontend. See [PHASE_2_3_REPORT.md](PHASE_2_3_REPORT.md) for implementation and verification results. Automated invitation tests use mocked SMTP and an isolated disposable MongoDB replica set; they do not send real invitations or write to Atlas.

Workspace index and authenticated CRUD readiness evidence remains in [PHASE_2_1_2_FINAL_REPORT.md](PHASE_2_1_2_FINAL_REPORT.md). Phase 2.2 workspace frontend behavior is recorded in [PHASE_2_2_REPORT.md](PHASE_2_2_REPORT.md).

### Implemented

- React 19, TypeScript, Vite, Tailwind CSS 4, Shadcn UI-compatible components, and reusable dashboard UI.
- Responsive dashboard shell, mobile navigation drawer, existing routes and custom 404 page.
- Persistent light and dark themes. Redux Toolkit holds UI preferences; TanStack Query holds server state.
- Clearly labeled mock project, task, activity, and deadline data.
- Axios API client and Zod-validated health responses with distinct loading, database-unavailable, network, timeout, rate-limit, server-error, and invalid-response states.
- Express 5 and TypeScript API with validated environment configuration, Helmet, configured credentialed CORS, bounded request bodies, rate limiting, safe request logging, and centralized JSON errors.
- Actual Mongoose connection-state reporting from `GET /api/health`.
- Bounded retry of failed initial MongoDB connections, nonblocking development startup, production database startup requirements, and graceful cancellation of pending retries.
- Reusable database-readiness middleware for future database-dependent endpoints.
- Login, registration, email OTP verification, rotating refresh sessions, protected routes, and actual user identity in the dashboard header.
- Registration rejects passwords over bcrypt's 72 UTF-8 byte limit on both client and server, without truncating new passwords.
- OTP verification accepts only the account's current canonical challenge. Login, resend, and verification update account-level state atomically; old challenge rows and codes cannot remain valid after rotation or email change.
- Cross-tab refresh uses the browser Web Locks API where supported. A recently rotated refresh-token digest is retained briefly to identify and reject in-flight duplicates without revoking the winning session; stale replay after the short overlap revokes it.
- Protected routes wait for the initial session result, then retain dashboard content during routine background revalidation. User-scoped query data is cleared after logout, session loss, or a user identity change.
- Nodemailer SMTP integration with Gmail STARTTLS enforcement on port 587 and reusable HTML/plain-text verification email templates.
- Automated frontend and backend tests use mocked SMTP and models. They do not require production credentials or modify MongoDB data.
- Workspace and membership persistence with workspace-scoped OWNER, ADMIN, MANAGER, and MEMBER roles; no global workspace role is stored on User.
- Workspace creation atomically creates the workspace and its OWNER membership in one MongoDB transaction. Transaction-unavailable databases return a safe 503 instead of falling back to partial writes.
- Workspace listing is restricted to active memberships and uses a paginated MongoDB aggregation. Workspace detail, update, and soft-delete operations resolve current membership and role server-side.
- `/team` displays current API-backed members and invitation history for the selected workspace, with pagination, retryable loading/error states, and page-scoped member search.
- Owners can invite Admin, Manager, and Member roles and manage all non-owner members. Admins can invite Manager and Member roles and manage only Manager/Member targets. Managers and Members can view active membership only.
- Invitation tokens are generated with cryptographic randomness, SHA-256 digested in MongoDB, rotated on resend, limited by expiry and resend cooldown, and never returned in API responses. Email links carry the token in a URL fragment; frontend auth transitions hold it only in route/component memory.
- Acceptance requires an authenticated, email-verified user whose normalized email matches the invitation. Accept/decline are one-time operations; acceptance creates or reactivates membership within a transaction. Removal marks membership `REMOVED` and retains the audit record.
- Invitation indexes have an exact read-only readiness check. `verify:invitation-indexes` only lists and compares existing indexes; it never creates, modifies, or deletes them.

### Implemented authentication behaviors

- Registration stores normalized email and a bcrypt password hash, immediately creates a canonical verification challenge, and sends a one-time code without creating a full session.
- First login by an existing unverified user resumes the active challenge or creates a new six-digit OTP challenge when needed. Verified-user logins do not send OTP.
- Nodemailer submission results are checked against the exact normalized account recipient. Accepted, rejected, unknown, and failed sends are logged with sanitized counts/status only; SMTP acceptance does not confirm inbox delivery.
- Registration or resend email failures preserve an unverified account and a cookie-bound challenge so the user can retry safely after the cooldown.
- Email codes expire after five minutes. Each challenge permits five failed attempts, a resend cooldown of sixty seconds, and up to three resends.
- Verification consumes the challenge and marks the MongoDB account verified in a transaction before issuing a session.
- Verified-user logins skip OTP and create a session directly. Verification status is stored on the User document and survives logout and new devices.
- Access JWTs expire after fifteen minutes. Refresh JWTs rotate on use and are represented by server-side sessions that store only a SHA-256 digest.
- Refresh digests from the immediately previous rotation are kept for ten seconds for duplicate detection only; the previous token never refreshes successfully. Reuse after that window revokes the session.
- Login, registration, email verification, resend, refresh, logout, and current-user API routes are under `/api/auth`.

### Planned

- Project, task, and team-member persistence and CRUD workflows.
- Real-time collaboration, chat, and notifications.
- Calendar and document workflows.
- AI planning, task generation, analytics, and a RAG-based assistant.

No project or task CRUD, sockets, AI provider integrations, vector search, Redis, payments, containers, or deployment setup are included in Phases 2.1 to 2.3.

## Technology stack

| Area    | Technologies                                                                                                                               |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Client  | React 19, TypeScript, Vite, Tailwind CSS 4, React Router, Redux Toolkit, TanStack Query, Axios, Lucide, React Hook Form, Zod               |
| Server  | Node.js, Express 5, TypeScript, MongoDB, Mongoose, bcryptjs, JWT, Nodemailer, dotenv, CORS, Helmet, Cookie Parser, Express Rate Limit, Zod |
| Tooling | npm workspaces, ESLint, Prettier, Vitest, React Testing Library, Supertest, mongodb-memory-server, concurrently                            |

The root manifest aliases Rollup to the official `@rollup/wasm-node` build to support environments that restrict native add-ons. Builds can be slower than with Rollup's native binary.

## Project structure

```text
worksync-ai/
├── client/
│   ├── public/
│   └── src/
│       ├── components/       # dashboard, layout, common states, UI primitives
│       ├── data/             # clearly labeled mock dashboard data
│       ├── hooks/            # typed Redux hooks
│       ├── pages/            # dashboard, placeholders, 404
│       ├── routes/           # application routes
│       ├── services/         # Axios API client and health validation
│       ├── store/            # Redux UI preferences
│       └── test/             # test setup
├── server/
│   └── src/
│       ├── config/           # validated environment and MongoDB management
│       ├── controllers/      # health and workspace controllers
│       ├── middlewares/      # database readiness, authentication, tenant authorization
│       ├── models/           # users, sessions, workspaces, memberships, OTP challenges
│       ├── routes/           # health, authentication, workspace APIs
│       ├── services/         # authentication, email, workspace persistence and index readiness
│       ├── test/             # isolated Vitest unit/API tests
│       └── integration/      # disposable MongoDB replica-set tests
├── package.json
├── package-lock.json
└── README.md
```

Authentication files are organized into reusable `client/src/components/auth`, `client/src/pages/auth`, and `client/src/hooks` modules, plus backend `server/src/models`, `server/src/services`, and `server/src/routes`. Workspace persistence, workspace UI, and team membership workflows are implemented; project/task models remain out of scope.

## Requirements and installation

- Node.js 24 LTS (see [.nvmrc](.nvmrc)); this version is used by CI.
- npm 10+.
- A MongoDB instance or Atlas URI for a healthy database status.

Install from the repository root:

```bash
npm ci
```

Local environment files are ignored by Git. Preserve any existing local environment file; create one from its example only when it does not already exist.

```bash
# macOS/Linux
[ -f client/.env ] || cp client/.env.example client/.env
[ -f server/.env ] || cp server/.env.example server/.env

# Windows PowerShell
if (!(Test-Path client/.env)) { Copy-Item client/.env.example client/.env }
if (!(Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
```

The example files contain placeholders only. Never put backend credentials in a `VITE_` variable; Vite exposes those values in browser bundles.

### MongoDB Atlas

For a new setup, create an Atlas database user, allow the development machine's IP in Network Access, and copy the Node.js driver URI into `server/.env` as `MONGODB_URI=...`. URL-encode special characters in passwords. Do not put the URI in source files or commit it.

### Environment variables

| Variable       | Workspace | Purpose                                   | Default                                      |
| -------------- | --------- | ----------------------------------------- | -------------------------------------------- |
| `VITE_API_URL` | Client    | Public API base URL                       | `/api` (Vite proxies to port 5000)           |
| `NODE_ENV`     | Server    | `development`, `test`, or `production`    | `development`                                |
| `PORT`         | Server    | HTTP API port                             | `5000`                                       |
| `CLIENT_URL`   | Server    | Allowed frontend origins; comma-separated | `http://localhost:5173`                      |
| `MONGODB_URI`  | Server    | MongoDB driver URI                        | Unset in development; required in production |

The server loads dotenv from the server workspace working directory through `dotenv/config`. The documented npm workspace commands use that directory. Environment validation reports field names and reasons without printing configured values. The existing DNS resolver override is preserved from the previously working Atlas setup; deployments should use their approved resolver configuration.

## Database connection and readiness

In development, the HTTP API begins listening immediately, even when MongoDB is disconnected. If a valid URI is configured, the server makes up to three initial connection attempts with 500 ms and 1,000 ms delays (bounded by a 2,000 ms maximum delay). A missing or malformed URI is not retried. After a connection succeeds, Mongoose handles its normal reconnection behavior; the application retry loop applies only to initial connection establishment. Graceful shutdown cancels a pending delay and waits for an active initial attempt before disconnecting.

Production requires a valid `MONGODB_URI` and waits for the bounded initial attempts to connect before opening the HTTP listener. If configuration is missing or all attempts fail, startup stops with a sanitized error.

The reusable `databaseReady` middleware allows a database-dependent request only when Mongoose reports `connected`. Otherwise it returns HTTP 503 with:

```json
{
  "success": false,
  "message": "Database is currently unavailable",
  "code": "DATABASE_UNAVAILABLE"
}
```

It is not applied globally. The public health route and any route that does not require MongoDB remain available.

## API

### Authentication architecture

The client uses TanStack Query for the current user and Redux Toolkit only for UI preferences. `GET /api/auth/me` initializes the session on page load; the Axios client attempts one cookie-based refresh after an access-token 401. Access and refresh tokens are never stored in browser storage or returned in JSON.

Registration creates an unverified account, creates a six-digit OTP challenge, sends the message to the normalized email stored on that account, and sets an opaque, short-lived HttpOnly challenge cookie. The user goes directly to `/verify-email`; no full session is created until verification succeeds. If SMTP delivery fails or cannot be confirmed, the account remains and the response identifies the failure while preserving a secure retry path. Existing unverified users can sign in to resume verification. The API stores only an HMAC of the code and a SHA-256 digest of the challenge identifier. The verification page obtains its masked recipient and server timestamps from the challenge cookie, so a browser-supplied email cannot authorize verification or change the recipient.

The OTP is valid for five minutes. Each challenge expires after fifteen minutes, allows five incorrect attempts, waits sixty seconds between sends, and allows at most three resends. Resend returns the server's refreshed expiry and cooldown timestamps even when SMTP fails after OTP rotation; the page updates its absolute countdown from those timestamps and restores it after refresh. An expired OTP remains replaceable while its overall verification challenge is still valid. A fully expired challenge requires another credential-verified sign-in. A hidden pointer on the user record identifies the single canonical challenge. Resend atomically claims the account cooldown and rotates only that challenge; stale challenge rows cannot verify. Atomic account counters limit failed attempts and OTP sends across browser sessions. MongoDB TTL indexes remove expired verification challenges and refresh sessions after their expiry time.

Correct verification consumes the canonical challenge, marks `User.isEmailVerified` and `emailVerifiedAt`, invalidates other outstanding challenges, updates `lastLoginAt`, and creates the first session inside a MongoDB transaction. Verified accounts skip OTP on later logins. Email changes through document saves and supported Mongoose query updates reset verification, clear the active challenge pointer, and increment `authVersion`; old challenges also fail their email snapshot check, and old access/refresh JWTs fail version checks. Raw collection writes and bulk operations can bypass Mongoose middleware and must not be used for email changes.

New passwords must fit within 72 UTF-8 bytes. Existing bcrypt hashes cannot reveal whether the old password was longer than that boundary because bcrypt previously ignored suffix bytes. Legacy users can continue using their existing password as before; they should change it to a password within the limit once a password-change/recovery workflow is available. Support-assisted recredentialing is the manual remediation if a legacy user cannot sign in. Do not edit password hashes directly.

The browser-wide refresh lock requires the Web Locks API, available in current secure-context browsers and localhost. When it is unavailable, refresh falls back to same-tab coordination; duplicate requests are still rejected server-side and do not revoke a session during the ten-second overlap, but the tab whose stale request lost the race may need to retry its action.

| Collection               | Purpose                                                                                                                                                                                                                                            |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                  | Normalized unique email, bcrypt password hash, verification state/timestamp, profile data, `authVersion`, canonical OTP challenge digest, and hidden OTP throttling counters. `passwordHash` is excluded from normal queries and public responses. |
| `verificationchallenges` | Challenge digest and secret-derived nonce, email snapshot, user ID, HMAC OTP digest, OTP and challenge expiry, failed attempts, resend count, last-sent time, and consumption time.                                                                |
| `authsessions`           | User ID, current refresh-token digest, recent previous digest/time for duplicate detection, expiry, and revocation time. Refresh rotation remains atomic; logout revokes the record.                                                               |
| `workspaces`             | Workspace name, immutable generated slug, description, owner/creator references, active/deleted status, and soft-delete audit fields.                                                                                                              |
| `workspacemembers`       | Workspace/user references, workspace-specific role, membership status, and join timestamp. A unique workspace/user index prevents duplicate membership rows.                                                                                       |

### Authentication endpoints

All account and session endpoints use database-readiness checks. Request bodies are Zod validated; mutating requests enforce allowed origins and rate limits. Responses use `{ success, message, code }` for errors.

| Method and path               | Behavior                                                                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/register`     | Validates name, email, and a strong password; creates an unverified account and starts OTP verification without a full session.       |
| `POST /api/auth/login`        | Validates credentials; verified accounts receive session cookies, unverified accounts receive a verification challenge and OTP email. |
| `GET /api/auth/challenge`     | Returns the masked email and challenge timestamps for the HttpOnly challenge cookie.                                                  |
| `POST /api/auth/verify-email` | Accepts `{ "otp": "123456" }`; verifies and consumes the challenge, persists verification, and creates the session.                   |
| `POST /api/auth/resend-otp`   | Replaces the active code after cooldown and account/IP limits.                                                                        |
| `POST /api/auth/refresh`      | Rotates the refresh JWT using the refresh cookie and server-side session record.                                                      |
| `POST /api/auth/logout`       | Revokes the current session when its token matches and clears auth cookies.                                                           |
| `GET /api/auth/me`            | Returns the sanitized authenticated user; rejects missing, invalid, revoked, unverified, or expired sessions.                         |

### Workspace architecture and endpoints

Workspace records and membership records are separate. Membership is the only source of workspace roles; `User` has no global workspace role. A user may have different roles in different workspaces. All workspace endpoints require the existing verified-user access-cookie session and database readiness. Unsafe requests also pass the configured origin check.

`POST /api/workspaces` creates the workspace and its active `OWNER` membership in one MongoDB transaction. The owner is taken from the authenticated session, never from the request. A unique URL-safe slug is generated by the server and stays stable when the name changes. If the configured MongoDB deployment does not support transactions, creation returns `503 WORKSPACE_TRANSACTIONS_UNAVAILABLE` and does not attempt non-transactional writes. MongoDB Atlas replica-set deployments support transactions; local standalone MongoDB must be configured as a replica set for creation to work.

| Method and path                       | Access                                 | Behavior                                                                                                                                                                                             |
| ------------------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/workspaces`                | Any authenticated, email-verified user | Creates a workspace and owner membership atomically. Body: `{ "name": "Operations", "description": "Optional" }`. Returns HTTP 201 with a safe workspace DTO and role `OWNER`.                       |
| `GET /api/workspaces?page=1&limit=20` | Active workspace memberships           | Returns only active workspaces visible through the caller's active memberships, in deterministic newest-first order. `limit` is 1–100; response includes `page`, `limit`, `total`, and `totalPages`. |
| `GET /api/workspaces/:workspaceId`    | Active member                          | Returns workspace details and the caller's role. Missing, deleted, and non-member workspaces return the same 404 response.                                                                           |
| `PATCH /api/workspaces/:workspaceId`  | `OWNER` or `ADMIN`                     | Updates only `name` and/or `description`; rejects unknown and server-managed fields. The slug remains unchanged.                                                                                     |
| `DELETE /api/workspaces/:workspaceId` | `OWNER` only                           | Soft-deletes the workspace and records the server time and deleting owner. Workspace and membership records remain for audit.                                                                        |

The safe workspace DTO contains `id`, `name`, `slug`, `description`, `ownerId`, `createdAt`, `updatedAt`, and the caller's `role`. Errors use the shared `{ success: false, message, code }` format. Non-members receive 404 to avoid exposing workspace existence; members without the required role receive 403. Workspace authorization is resolved on every request from the active workspace and membership records; client-supplied roles and owner IDs are rejected. Update and delete operations repeat the role check inside their MongoDB transaction and increment the membership's `authorizationVersion` as a write fence. Any future role/status mutation must write that same membership document and increment the version inside a transaction. Ownership transfer must update both the workspace owner and old/new owner membership records in one transaction.

The membership model has a unique `(workspaceId, userId)` index, active-user and active-workspace membership lookup indexes, a workspace-role lookup index, and a partial unique index allowing at most one active `OWNER` membership per workspace. Workspace creation enforces the matching `ownerId` and OWNER membership in the same transaction. Requests verify that the required workspace indexes already exist; this runtime check is read-only and returns `503 WORKSPACE_INDEXES_NOT_READY` if an index is missing or incompatible. It never builds or drops indexes on the application database.

### Team invitations and membership

Membership permissions are checked again in the API on every request. Owners can invite and manage Admin, Manager, and Member roles; Admins can manage only Manager and Member targets; Managers and Members can view active members. Owners cannot be demoted or removed, and users cannot change their own role or remove themselves through these endpoints.

| Method and path                                                      | Access                                      | Behavior                                                                                                                     |
| -------------------------------------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/workspaces/:workspaceId/members?page=1&limit=20`           | Any active member                           | Lists active members with server-provided roles and pagination.                                                              |
| `GET /api/workspaces/:workspaceId/invitations?page=1&limit=20`       | Owner or Admin                              | Lists invitation lifecycle and email delivery status.                                                                        |
| `POST /api/workspaces/:workspaceId/invitations`                      | Owner or Admin                              | Body `{ "email": "person@example.test", "role": "MANAGER" }`; creates a cryptographically random invitation and sends email. |
| `POST /api/workspaces/:workspaceId/invitations/:invitationId/resend` | Owner or Admin                              | Rotates the token and sends a new link after the configured cooldown.                                                        |
| `DELETE /api/workspaces/:workspaceId/invitations/:invitationId`      | Owner or Admin                              | Revokes a pending invitation.                                                                                                |
| `PATCH /api/workspaces/:workspaceId/members/:memberId`               | Owner or Admin                              | Body `{ "role": "MEMBER" }`; updates only a role allowed to the actor.                                                       |
| `DELETE /api/workspaces/:workspaceId/members/:memberId`              | Owner or Admin                              | Soft-removes membership and retains its audit record.                                                                        |
| `POST /api/invitations/preview`                                      | Invitation bearer link                      | Body `{ "token": "..." }`; returns invitation details and current status without changing invitation state.                  |
| `POST /api/invitations/accept`                                       | Verified user and matching invitation email | Body `{ "token": "..." }`; transactionally creates/reactivates membership and consumes the invitation.                       |
| `POST /api/invitations/decline`                                      | Verified user and matching invitation email | Body `{ "token": "..." }`; consumes the invitation once.                                                                     |

`INVITATION_EXPIRY_HOURS` defaults to 24 and accepts values from 1 to 168. `INVITATION_RESEND_COOLDOWN_SECONDS` defaults to 300 and accepts values from 60 to 86400. Email delivery failures are stored as a safe status and return a sanitized 503. Tokens are stored only as SHA-256 digests, never appear in API DTOs, and are rotated on resend. Invitation links put the bearer token after `#` so browsers do not send it to the HTTP server in the request URL. The acceptance page removes the fragment from the visible location and carries the token only in memory through sign-in and OTP verification.

The invitation collection is `workspaceinvitations`. Indexes are not built by application startup, API requests, tests against Atlas, or the verifier. A database administrator must review and apply the model contract through the normal database change process. First check duplicate keys and ensure the collection exists; then apply the three indexes below in the intended database:

```javascript
// Preflight: both result sets must be empty before creating unique indexes.
db.workspaceinvitations.aggregate([
  { $group: { _id: '$tokenDigest', count: { $sum: 1 } } },
  { $match: { count: { $gt: 1 } } },
]);
db.workspaceinvitations.aggregate([
  { $match: { status: 'PENDING' } },
  { $group: { _id: { workspaceId: '$workspaceId', email: '$email' }, count: { $sum: 1 } } },
  { $match: { count: { $gt: 1 } } },
]);

db.workspaceinvitations.createIndex(
  { tokenDigest: 1 },
  { unique: true, name: 'workspace_invitation_token_digest_unique' },
);
db.workspaceinvitations.createIndex(
  { workspaceId: 1, status: 1, createdAt: -1, _id: -1 },
  { name: 'workspace_invitation_status_recent' },
);
db.workspaceinvitations.createIndex(
  { workspaceId: 1, email: 1 },
  {
    unique: true,
    name: 'workspace_invitation_pending_email_unique',
    partialFilterExpression: { status: 'PENDING' },
  },
);
```

After the approved migration, `npm run verify:invitation-indexes --workspace server` only reads index metadata and reports required, present, missing, or incompatible indexes. It does not repair the database. Do not point migration commands at a live database without a separately reviewed change.

To prepare indexes deliberately, use a separate URI and explicit database confirmation. This command does not read `server/.env`, only creates missing indexes, and requires an additional explicit opt-in for remote hosts:

```powershell
$env:WORKSPACE_INDEX_DATABASE_URI = 'mongodb://127.0.0.1:27017/your_disposable_db?replicaSet=rs0'
$env:WORKSPACE_INDEX_CONFIRM_DATABASE = 'your_disposable_db'
# For an Atlas/other remote database, set this only after reviewing the target:
# $env:WORKSPACE_INDEX_ALLOW_REMOTE = 'YES'
npm run workspace:indexes:prepare --workspace server
Remove-Item Env:WORKSPACE_INDEX_DATABASE_URI
Remove-Item Env:WORKSPACE_INDEX_CONFIRM_DATABASE
Remove-Item Env:WORKSPACE_INDEX_ALLOW_REMOTE -ErrorAction SilentlyContinue
```

Do not point this command at a production database unless the change has been reviewed and approved through your normal database change process.

#### MongoDB transaction and tenant integration tests

`npm run test:integration --workspace server` starts a temporary MongoDB 8.0.17 single-node replica set using `mongodb-memory-server-core`. It uses the fixed database name `worksync_ai_phase_2_1_1_test`, checks the loopback host/database before any cleanup, creates indexes only in that temporary database, and never reads `MONGODB_URI` or loads `.env`. The six tests recorded in the Phase 2.1.1 report used an injected token verifier. The current suite retains those tests and adds real `/api/auth/login` cookie/session verification plus authenticated workspace CRUD and tenant authorization through `createApp`. Test-only signing secrets are generated in the integration runner; SMTP configuration and Atlas URIs are removed there. CI uses the same isolated command without application database or SMTP credentials.

For the separately configured application database, `npm run verify:workspace-indexes --workspace server` loads server configuration and only calls MongoDB index-listing operations. It disables Mongoose automatic collection/index creation, prints sanitized database and index metadata, and exits unsuccessfully if a required index is missing, incompatible, or cannot be inspected. It does not modify data or indexes. Never use the explicit `workspace:indexes:prepare` command against Atlas without a separately reviewed and authorized database change.

#### Source-only archive

Create a source archive from committed `HEAD` content only, after reviewing the commit and confirming all intended implementation files are committed:

```powershell
.\scripts\create-source-archive.ps1
```

The script wraps `git archive`, rejects tracked environment files, dependencies, build output, coverage, logs, archives, database files, screenshots, browser state, keys, and recordings, then scans the ZIP contents for common credential patterns without printing values. It writes under ignored `artifacts/`, refuses to overwrite, and does not upload or publish the archive. The equivalent direct Git command is `git archive --format=zip --output=WorkSync-AI-Source.zip HEAD`; run it only after the same committed-content and secret checks.

#### Local workspace API smoke test

Start the app with `npm run dev`, then sign in through the local UI using a verified test account. In the browser console on the same-origin app, run the snippet below to create, list, inspect, update, and soft-delete a disposable test workspace. It uses the browser's HttpOnly session cookie and does not print tokens. Run it only in a development/test database; deletion is soft and keeps the test records for audit.

```js
const api = async (path, init = {}) => {
  const response = await fetch(`/api/workspaces${path}`, {
    ...init,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...init.headers },
  });
  const body = await response.json();
  if (!response.ok) throw new Error(`${response.status} ${body.code}`);
  return body;
};

const { workspace } = await api('', {
  method: 'POST',
  body: JSON.stringify({ name: 'Phase 2.1 Acceptance', description: 'Disposable smoke test' }),
});
await api('?page=1&limit=20');
await api(`/${workspace.id}`);
await api(`/${workspace.id}`, {
  method: 'PATCH',
  body: JSON.stringify({ name: 'Phase 2.1 Acceptance Updated' }),
});
await api(`/${workspace.id}`, { method: 'DELETE' });
```

The workspace smoke test covers workspace routes only. Team invitation and member authorization behavior is tested against an isolated disposable replica set; do not run write-based acceptance tests against a shared database without separate approval.

### SMTP setup

Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_NAME`, and `SMTP_FROM_EMAIL` in `server/.env`. The example file contains blank credential placeholders. For Gmail, enable 2-Step Verification, create a Google App Password for the dedicated account, and use that App Password as `SMTP_PASS`; do not use the account’s normal password. Store the value only in the ignored server environment file and never in a `VITE_` variable. Gmail on port 587 always uses STARTTLS, regardless of an inconsistent `SMTP_SECURE` value. App Password spaces are removed in memory to support Google’s grouped display format.

Verify SMTP without sending a message:

```bash
npm run smtp:verify --workspace server
```

Send one test verification message only to an explicitly authorized mailbox:

```powershell
$env:WORKSYNC_SMTP_TEST_RECIPIENT = 'authorized-test@example.com'
npm run smtp:test-email --workspace server
Remove-Item Env:WORKSYNC_SMTP_TEST_RECIPIENT
```

The test command runs `transporter.verify()` before sending and does not log the recipient or code. To avoid npm echoing a recipient supplied as a command-line argument, set `WORKSYNC_SMTP_TEST_RECIPIENT` in the shell and run `npm run smtp:test-email --workspace server`. A failed transporter verification stops the delivery test. SMTP acceptance is not evidence of inbox receipt. Actual results for this checkout are in `PHASE_1_4_REPORT.md`.

### Authentication environment variables

`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `OTP_HASH_SECRET` must each be at least 32 characters. Generate independent secrets with Node.js and put them in `server/.env`:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Run the command three times and assign each output to a different secret. The local `server/.env` was preserved; only missing authentication secret entries were appended. Never commit that file or copy its secret values into `server/.env.example`.

Additional authentication values are `JWT_ACCESS_EXPIRES_IN` (`15m`), `JWT_REFRESH_EXPIRES_IN` (`7d`), `OTP_EXPIRY_MINUTES` (`5`), `OTP_RESEND_COOLDOWN_SECONDS` (`60`), `OTP_MAX_ATTEMPTS` (`5`), and `OTP_MAX_RESENDS` (`3`). Invitation settings are `INVITATION_EXPIRY_HOURS` (`24`, range 1 to 168) and `INVITATION_RESEND_COOLDOWN_SECONDS` (`300`, range 60 to 86400). Production startup requires MongoDB and all three authentication secrets. SMTP is optional for server startup; when it is unavailable, the account remains unverified, no session is created, and the API returns a recovery challenge rather than claiming an email was sent.

### `GET /api/health`

The health response reflects the live Mongoose connection state. Connected response (HTTP 200):

```json
{
  "success": true,
  "message": "WorkSync AI API is running",
  "database": "connected"
}
```

For `connecting`, `disconnected`, `disconnecting`, or `unknown`, the endpoint returns HTTP 503, `success: false`, the actual `database` state, and the message `Database is currently unavailable`. It does not return hostnames, URIs, credentials, environment values, or stack traces. Health checks are excluded from the general API rate limiter.

The dashboard accepts HTTP 200 only when `success` is true and the database is connected. A structurally valid HTTP 503 indicates that the API responded but MongoDB is unavailable. Network failures, timeouts, HTTP 429, server errors, and malformed or inconsistent responses have separate UI states. TanStack Query refreshes periodically; health errors are not retried automatically.

### Error responses

Errors use JSON with `success: false`, a human-readable `message`, and a stable `code`. Invalid input and malformed JSON return 400; unknown routes return 404; oversized request bodies return 413; rate limits return 429; database-dependent requests return 503; and unexpected errors return 500. Production errors omit internal details. Validation responses include field paths and messages without echoing submitted values.

## Security foundation

- Helmet retains its standard security headers.
- Credentialed CORS accepts only the origins configured in `CLIENT_URL`.
- JSON request bodies are limited to 1 MB and malformed JSON is rejected safely.
- The API rate limiter returns the shared error shape; `/api/health` is exempt.
- Request logs contain method, path without query parameters, status, and duration. They omit headers, cookies, and bodies.
- Production error responses do not include stacks or internal error messages.
- `.gitignore` protects local environment files while keeping safe `.env.example` templates trackable. It excludes dependency folders, build output, coverage, logs, archives, database files, browser state, generated screenshots and recordings, and local capture utilities. `.prettierignore` also skips these local and generated files during formatting checks.
- A project archive was previously shared with local environment data. Rotate any MongoDB credentials, SMTP App Password, JWT secrets, and OTP HMAC secret that may have been exposed. Never paste the replacements into source control or reports.
- Workspace and team authorization are enforced by server-side membership lookups and transaction write fences. Frontend role checks only control presentation. Invitation acceptance still requires the existing verified-user HttpOnly-cookie session; it does not bypass login or OTP. Credential rotation remains a separate outstanding security task.

## Development and verification commands

Run both workspaces together:

```bash
npm run dev
```

The client is served at `http://localhost:5173`; the API listens at `http://localhost:5000`. Vite proxies relative `/api` requests to the API. The workspaces can also run independently:

```bash
npm run dev --workspace client
npm run dev --workspace server
```

Run checks from the repository root:

```bash
npm run build
npm run lint
npm run typecheck
npm test
npm run format:check
npm run audit:dependencies
```

The automated suite uses Vitest, React Testing Library, Supertest, and Node's built-in test runner for audit-policy regression tests. `npm test` runs unit/API tests with mocked dependencies; the separate integration command above uses an isolated temporary replica set and never targets the configured application database. Keep integration tests separate from the normal test command so temporary database work is explicit.

## GitHub Actions and contribution workflow

The [`ci.yml`](.github/workflows/ci.yml) workflow checks pull requests to `main`, pushes to `main`, and manual runs. It installs the lockfile with `npm ci`, runs ESLint, TypeScript checks, frontend and backend tests, audit-policy regression tests, the isolated MongoDB integration suite, Prettier, the dependency audit, and both production builds. The MongoDB job uses an Ubuntu 24.04 runner and caches only the pinned MongoDB 8.0.17 test binary on non-PR runs. Jobs use read-only repository permissions and do not receive application, Atlas, or SMTP secrets.

On a successful push to `main`, a dependent delivery job waits for both **Quality gates** and **MongoDB integration tests**, rebuilds that exact commit, excludes test, integration, and utility-script output, scans the package for credentials and private files, and uploads a GitHub Actions artifact for 10 days. The artifact contains the client and server build output plus dependency manifests and commit metadata. It does not contain installed dependencies, runtime secrets, or hosting configuration, so it is preparation for future deployment rather than a ready-to-run deployment package. No deployment or release publishing is configured.

Never develop ordinary changes directly on `main`. Check the working tree, fetch and fast-forward `main`, then create a dedicated branch before editing. Preserve unrelated changes and stop if they prevent a safe switch. Run the local checks, review/stage only intended files, push the branch, and open a pull request targeting `main`. Wait for both **Quality gates** and **MongoDB integration tests**, review the complete diff, and obtain explicit owner approval before merging. Delivery artifacts are produced only after a successful push to `main`. See [DEVOPS_SETUP.md](DEVOPS_SETUP.md) for commands, branch protection recommendations, and troubleshooting.

`npm run audit:dependencies` evaluates separate full-tree and `--omit=dev` reports. High and critical findings in the production-only report block delivery. The full report retains all production and development findings; entries also present in the production report are counted as production findings, package entries unique to the full report are listed as development-only, and extra installed paths from shared entries are reported separately when available. Invalid or unavailable advisory reports fail closed. Dependabot is configured for weekly npm and GitHub Actions updates, grouped for minor and patch releases; major updates are excluded. Repository availability and security features must be confirmed in GitHub before describing Dependabot or branch rules as active.

## Platform notes and limitations

The workspace scripts and Vite aliases use Node APIs and URL-based paths intended for supported Windows and Linux systems. Use the Node and npm versions above. The WASM Rollup alias is retained for managed environments that restrict native add-ons. IP/account HTTP rate limiters use in-memory state and are intended for this single-process setup; per-user OTP attempt and send counters persist in MongoDB. Dashboard project, task, and analytics data remains demonstration data. Production deployment and full browser automation remain out of scope; see the Phase 2.3 report for actual verification status.

## Roadmap

1. **Phase 1 - Foundation:** dashboard, routes, shared UI, environment setup, health API, and tooling (implemented).
2. **Phase 1.1 - Stabilization:** database readiness, retries, health validation, error handling, security review, and expanded tests (implemented).
3. **Phase 1.2 - Authentication:** registration, one-time email OTP verification, refresh sessions, protected routes, and dashboard identity (implemented).
4. **Phase 1.3 - Authentication stabilization:** bcrypt byte limits, OTP concurrency, refresh replay handling, guarded route refetching, and secret hygiene (implemented).
5. **Phase 1.4 - OTP delivery and onboarding:** direct registration verification, delivery-result handling, and resend recovery (implemented; real OTP browser E2E remains unverified).
6. **Phase 2.1 - Workspace backend:** workspace persistence, transactional owner membership, tenant-scoped listing, and workspace role authorization (implemented; see [PHASE_2_1_REPORT.md](PHASE_2_1_REPORT.md)).
7. **Phase 2.1.1 - Workspace stabilization:** implemented; [PHASE_2_1_1_REPORT.md](PHASE_2_1_1_REPORT.md) records six historical isolated MongoDB integration tests with an injected verifier.
8. **Phase 2.1.2 - Backend readiness:** compound index contracts, current isolated real-auth CRUD coverage, read-only application database index diagnostics, and CI status are recorded in [PHASE_2_1_2_REPORT.md](PHASE_2_1_2_REPORT.md). No live Atlas CRUD writes are part of this phase.
9. **Phase 2.2 - Workspace frontend:** workspace selection, creation, details, editing, and soft deletion ([PHASE_2_2_REPORT.md](PHASE_2_2_REPORT.md)).
10. **Phase 2.3 - Team and membership:** invitation email lifecycle, acceptance/decline, membership administration, and role-based UI ([PHASE_2_3_REPORT.md](PHASE_2_3_REPORT.md)).
11. **Phase 3 - Projects and tasks:** planning, lifecycle, assignments, comments, and activity history.
12. **Phase 4 - Collaboration:** real-time chat, notifications, shared calendar, and documents.
13. **Phase 5 - AI workflows:** planning assistant, assignment suggestions, risk insights, and reports.
14. **Phase 6 - Knowledge assistant:** document ingestion, RAG, and vector search.
