# Phase 2.3 — Team Invitation, Membership Management and RBAC

## Implementation summary

Added workspace-scoped member and invitation management using the existing React, Express, Mongoose, HttpOnly-cookie authentication, Nodemailer, and TanStack Query architecture. Invitation records store only a SHA-256 digest of a random 256-bit token. The team page uses authorized API data and server-provided roles. Invitation acceptance preserves the existing login and email OTP flow.

## Features completed

- Added `WorkspaceInvitation` lifecycle records with delivery state, timestamps, resend tracking, explicit expiry, and three named indexes.
- Added read-only invitation index readiness checks and `npm run verify:invitation-indexes --workspace server`. The verifier only lists existing index metadata and fails closed when indexes are unavailable, missing, or incompatible.
- Added invitation create/list/resend/revoke, member list/role update/soft removal, and public preview/accept/decline APIs.
- Added an email invitation template through the existing Nodemailer service. SMTP failure is recorded and returned as a sanitized 503; SMTP acceptance is not described as inbox delivery.
- Added a responsive `/team` page, page-scoped member search, API pagination, role-aware member actions, pending invitation delivery/expiry state, and accessible invite/remove/revoke dialogs.
- Added a standalone invitation page for sign-in, new account registration, OTP continuation, wrong-account handling, accept/decline, and post-acceptance workspace selection.
- Normalized repository formatting. `npm run format:check` now passes.

## Database schema and indexes

`WorkspaceInvitation` stores `workspaceId`, normalized `email`, `invitedBy`, a non-selected `tokenDigest`, role, status, `expiresAt`, delivery state, sent/accepted/declined/revoked timestamps, resend metadata, and created/updated timestamps. It has no TTL index; expiry is handled explicitly.

Required index contract:

1. Unique `tokenDigest` (`workspace_invitation_token_digest_unique`).
2. `{ workspaceId: 1, status: 1, createdAt: -1, _id: -1 }` (`workspace_invitation_status_recent`).
3. Unique `{ workspaceId: 1, email: 1 }` for `status: "PENDING"` only (`workspace_invitation_pending_email_unique`).

No Atlas index was created, changed, or deleted. The README contains a duplicate-key preflight and the reviewed manual index definitions. An administrator must apply the index migration through the normal database change process before enabling these endpoints on a database that lacks the required indexes.

## API endpoints

| Method and path                                                      | Access                                         |
| -------------------------------------------------------------------- | ---------------------------------------------- |
| `GET /api/workspaces/:workspaceId/members?page=1&limit=20`           | Active workspace member                        |
| `POST /api/workspaces/:workspaceId/invitations`                      | Owner or Admin                                 |
| `GET /api/workspaces/:workspaceId/invitations?page=1&limit=20`       | Owner or Admin                                 |
| `POST /api/workspaces/:workspaceId/invitations/:invitationId/resend` | Owner or Admin                                 |
| `DELETE /api/workspaces/:workspaceId/invitations/:invitationId`      | Owner or Admin                                 |
| `PATCH /api/workspaces/:workspaceId/members/:memberId`               | Owner or Admin, target role restrictions apply |
| `DELETE /api/workspaces/:workspaceId/members/:memberId`              | Owner or Admin, target role restrictions apply |
| `POST /api/invitations/preview`                                      | Invitation bearer link; read-only              |
| `POST /api/invitations/accept`                                       | Verified user with matching invitation email   |
| `POST /api/invitations/decline`                                      | Verified user with matching invitation email   |

## Role permission matrix

| Role    | View members | Invite                 | Change member roles             | Remove members                  | Manage invitations                  | Delete workspace |
| ------- | ------------ | ---------------------- | ------------------------------- | ------------------------------- | ----------------------------------- | ---------------- |
| OWNER   | Yes          | Admin, Manager, Member | Eligible non-owner members      | Eligible non-owner members      | Yes                                 | Yes              |
| ADMIN   | Yes          | Manager, Member        | Manager and Member targets only | Manager and Member targets only | Eligible Manager/Member invitations | No               |
| MANAGER | Yes          | No                     | No                              | No                              | No                                  | No               |
| MEMBER  | Yes          | No                     | No                              | No                              | No                                  | No               |

The API re-reads active membership and workspace state for protected operations. Self-role changes, self-removal, Owner demotion/removal, Admin control of other Admins, and cross-workspace access are rejected. Ownership transfer is not implemented.

## Invitation lifecycle and security

- Invitation expiry defaults to 24 hours (`INVITATION_EXPIRY_HOURS`, accepted range 1–168). Resend cooldown defaults to 300 seconds (`INVITATION_RESEND_COOLDOWN_SECONDS`, range 60–86400).
- Tokens use `crypto.randomBytes(32)` and only their SHA-256 digests are stored. Resend rotates the digest so the prior link immediately becomes invalid.
- The emailed URL carries the bearer token in a URL fragment. The browser removes it from the visible URL and passes it through memory/React Router state only; it is never placed in localStorage, API paths, logs, analytics, or error text.
- Acceptance uses a MongoDB transaction to check pending/unexpired status, matching verified email, active workspace, membership creation/reactivation, and one-time token consumption. Concurrent replay and duplicate membership creation are covered by integration tests and unique indexes.
- Member removal sets membership status to `REMOVED`; it does not delete the membership record. Invitation status and timestamps remain available for audit.
- GET invitation lists and POST preview do not write invitation state. Expiry is displayed from timestamps and is persisted when a state-changing action handles an expired invitation.
- No real invitation email was sent and no live Atlas data was written during this work.

## Security stabilization

- Resend and revoke now resolve active workspace membership, actor role, and target invitation role before any expiry or status write. Expired state changes happen inside the transaction and commit before the API returns the expired response.
- Accept and decline now verify the authenticated user's verified email against the invitation before recording expiry. A wrong-account attempt against an expired invitation leaves the invitation record unchanged.
- Regression coverage checks status, expiry, digest, and `updatedAt` remain unchanged after unauthorized resend/revoke attempts, and checks wrong-account accept/decline attempts do not persist expiry.
- Invitation tokens now live in a module-scoped in-memory continuation across login, registration, and OTP. Routes carry only non-secret email hints; the browser history entry and fragment are sanitized on legacy links.
- Invitation preview query keys contain only an in-memory generation number. Accept/decline mutations read the token at execution time rather than retaining it in mutation variables. Tokens clear after acceptance, decline, or explicit abandonment.

## Files created and modified

Created:

- `client/src/components/team/InviteMemberDialog.tsx`
- `client/src/components/team/teamPresentation.ts`
- `client/src/hooks/useWorkspaceTeam.ts`
- `client/src/pages/InvitationAcceptancePage.tsx` and its test
- `client/src/pages/TeamMembersPage.tsx` and its test
- `client/src/services/teamApi.ts`
- `server/src/controllers/invitationController.ts`
- `server/src/controllers/workspaceTeamController.ts`
- `server/src/models/WorkspaceInvitation.ts`
- `server/src/routes/invitationRoutes.ts`
- `server/src/scripts/verifyInvitationIndexes.ts`
- `server/src/services/invitationIndexReadiness.ts`
- `server/src/services/workspacePermissions.ts`
- `server/src/services/workspaceTeamService.ts`
- `server/src/test/invitationIndexReadiness.test.ts`
- `server/src/test/workspacePermissions.test.ts`
- This report.

Modified:

- `.gitattributes`, `README.md`, `server/.env.example`, `server/package.json`
- Existing server environment, email, workspace authorization, routes, app wiring, validation, and integration/unit tests
- Existing client routes and login, registration, OTP continuation, and app route tests
- Existing files touched by repository-wide Prettier normalization

No package dependency was added. No real `.env` file was modified.

## Test and build results

| Check                                         | Result                                                         |
| --------------------------------------------- | -------------------------------------------------------------- |
| `npm run lint`                                | Passed                                                         |
| `npm run typecheck`                           | Passed                                                         |
| `npm run format:check`                        | Passed                                                         |
| `npm test`                                    | Passed: client 119/119, server 112/112, audit-policy tests 8/8 |
| `npm run test:integration --workspace server` | Passed: 14/14 on an isolated temporary MongoDB replica set     |
| `npm run audit:dependencies`                  | Policy passed; existing findings listed below                  |
| `npm run build`                               | Passed for client and server                                   |

The first frontend test/build attempt hit the known Windows sandbox restriction where esbuild could not read the workspace parent directory. Both completed successfully using the documented elevated runner workaround. The production client build emitted two non-blocking existing Zod annotation warnings.

Dependency audit findings: production-only tree has one moderate finding in `mongoose`; the full tree has one high and three moderate findings. High `ws`, moderate `@isaacs/nonrecursive-glob-match`, and moderate `minimatch` are development-only findings. The audit policy passes because there are no high or critical production findings. No dependency upgrade or audit-policy change was made.

Baseline note: before implementation, `format:check` failed on 18 repository files. The requested repository-wide formatting normalized them, and `.gitattributes` now enforces LF checkout line endings so Windows `core.autocrlf` cannot reintroduce the failures. The final check passes. An early baseline test run performed alongside other CPU-heavy checks had two sidebar failures; the isolated baseline client rerun passed 93/93 and the final complete run passed.

## Screenshots and browser verification

No screenshot is included. A browser-control session was not available in this environment, so no visual browser verification is claimed. Responsive widths are covered by frontend DOM/class regression checks at 320, 360, 390, 768, 1024, and 1440 pixels; this is not a substitute for a real browser layout inspection.

## Manual verification and remaining work

1. Review and apply the three invitation indexes through the approved database change process; then run `npm run verify:invitation-indexes --workspace server` with the intended configured database. The verifier is read-only.
2. Configure the existing SMTP settings in the deployment environment if invitation delivery is desired. No credentials were changed.
3. After indexes and SMTP are configured, manually test invitation delivery and acceptance using approved development accounts. Automated tests used mocks and the disposable replica set only.
4. Credential rotation remains a separate outstanding security task.
5. Full browser visual and real inbox delivery verification remain unperformed.

## GitHub and CI/CD

- Branch: `feature/phase-2.3-team-membership`
- Base commit at branch creation: `88accc4` (synchronized `main`)
- Pull request: [#7](https://github.com/mahimeshmukherjee87-glitch/WorkSync-AI-/pull/7), targeting `main`.
- Prior verified PR head: `16fcc82`; its Quality gates and MongoDB integration checks passed.
- Security stabilization commit: `66cdcfa78c37e27048e57e6e1e5ad9c43208f782`, pushed to the existing PR branch.
- GitHub Actions run [#31](https://github.com/mahimeshmukherjee87-glitch/WorkSync-AI-/actions/runs/53178135236) passed on the security stabilization commit, including Quality gates and MongoDB integration tests.

No merge, deployment, repository visibility change, or security setting change was performed. Phase 3 was not started.
