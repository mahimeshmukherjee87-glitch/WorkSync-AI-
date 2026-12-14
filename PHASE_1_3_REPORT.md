# WorkSync AI — Phase 1.3 Authentication Stabilization Report

**Prepared:** 2026-12-10  
**Scope:** Password byte limits, OTP and refresh concurrency, protected-route session handling, and secret/archive hygiene  
**Status:** Stabilization changes are implemented. Authentication is **not yet verified end to end** because Gmail SMTP authentication failed; no OTP email was sent.

## Issues identified

- Registration accepted passwords up to 128 characters although bcrypt only processes the first 72 UTF-8 bytes.
- Repeated login could create additional challenge records containing copies of an active OTP hash. Concurrent resend and verification paths also needed account-level serialization.
- A second refresh using the same just-rotated cookie could revoke a legitimate session during concurrent tab activity.
- Protected routes treated any background current-user refetch as an initial load and unmounted the dashboard.
- Email verification reset ran on document saves but query-based email updates could bypass it.
- Ignore rules did not cover all generated, temporary, and archive files.

## Changes and files

- Added `server/src/utils/passwordPolicy.ts` and `client/src/utils/passwordPolicy.ts`; moved client validation into `client/src/pages/auth/registerSchema.ts`; updated `server/src/routes/authRoutes.ts` and `client/src/pages/auth/RegisterPage.tsx` to enforce a 72-byte UTF-8 password limit without truncation.
- Updated `server/src/services/authService.ts`, `server/src/models/User.ts`, and `server/src/models/VerificationChallenge.ts` for a canonical account challenge pointer, secret-derived challenge handle, email snapshot, atomic cooldown/attempt updates, stale-challenge rejection, and one-time transaction-backed verification/session creation.
- Updated `server/src/models/AuthSession.ts` and `server/src/services/authService.ts` for refresh overlap detection and auth-version revalidation.
- Updated `client/src/services/api.ts`, added `client/src/services/refreshCoordinator.ts`, and changed `client/src/hooks/useAuth.ts` and `client/src/routes/AuthRouteGuards.tsx` to coordinate refreshes across tabs, gate only initial session checks, and clear user-scoped query data after logout, session loss, or account changes.
- Added backend regression coverage in `server/src/test/auth.test.ts` and `server/src/test/userEmailChange.test.ts`; added client coverage in `client/src/services/refreshCoordinator.test.ts` and `client/src/App.test.tsx`.
- Expanded `.gitignore` and `.prettierignore`; updated `README.md` and this report.
- No dependencies were added. `server/.env` was not edited, replaced, or printed.

## Password validation

- Frontend uses `TextEncoder`; backend uses `Buffer.byteLength(..., 'utf8')` and repeats the check in the registration service. ASCII and multibyte Unicode at 72 bytes are accepted; inputs above 72 bytes are rejected before bcrypt hashes them.
- Existing bcrypt hashes cannot reveal whether the original password exceeded 72 bytes because prior bcrypt behavior discarded the suffix. Existing users retain their prior login behavior. They should change to a password within the limit when a password-change/recovery workflow is available; support-assisted recredentialing is the manual option if they cannot sign in. No hashes are exposed or modified.

## OTP challenge concurrency and email changes

- A user record identifies one canonical active challenge digest. The opaque challenge cookie handle is HMAC-derived from a random stored nonce and the server-side OTP secret; the bearer handle itself is not stored in MongoDB or returned in JSON.
- Concurrent sends compete through a conditional account update. Resend cooldown, account send limits, and account-wide failed-attempt limits are checked atomically. A resend updates the selected challenge conditionally, changes its OTP digest, and invalidates obsolete rows. A stale copied challenge cannot verify because its digest no longer matches the account pointer.
- Correct OTP verification conditionally updates the user and consumes the exact challenge in one MongoDB transaction before creating the session. Concurrent successful verifications cannot create two sessions. Wrong attempts remain capped per account even when submitted concurrently.
- Each challenge binds to the email address at issuance. Document saves and supported `updateOne`, `updateMany`, and `findOneAndUpdate` email changes normalize the address, clear verification and the active challenge pointer, and increment `authVersion`. Access and refresh tokens with an older version fail revalidation. Pipeline updates and replacement operations are rejected. Raw collection writes and bulk operations bypass Mongoose hooks and must not be used for email changes; a future email-change endpoint must perform these invariants transactionally.

## Refresh-token behavior

- Browser tabs use the Web Locks API to serialize refresh requests without storing tokens in browser storage. The Axios client retains its existing same-tab request coalescing.
- Server rotation remains atomic. The server stores the current refresh digest and the immediately previous digest/time. A duplicate previous token is rejected; during the 10-second overlap it does not revoke the session, avoiding false revocation during an in-flight concurrent request. Reuse outside that overlap rejects and revokes the session. The previous token is never accepted to mint a replacement.
- When Web Locks are unavailable, the client falls back to same-tab coordination. Duplicate refresh requests are still rejected by the server; the losing tab may need to retry its original action.

## Protected-route behavior

- Initial session checks show a loading state and do not render protected content until the backend responds. Routine background checks no longer unmount the dashboard. A confirmed unauthenticated response redirects to login; an initial network failure shows a retryable error screen.
- TanStack Query clears user-scoped cache entries after logout, an expired session, or an account identity change. The health query is preserved.

## SMTP verification and actual email delivery

- Ran `npm run smtp:verify --workspace server` using the existing local SMTP configuration and unchanged Gmail STARTTLS settings (`secure: false`, `requireTLS: true` on port 587).
- **Actual SMTP result: failed.** Nodemailer reached Gmail authentication and returned the sanitized `EAUTH` / SMTP `535` error during `AUTH PLAIN`. Credentials were not logged.
- **Actual email delivery result: not sent and not verified.** The delivery test was not run because SMTP verification failed. No OTP or test message was sent, and no mailbox was read.
- Manually confirm that `SMTP_USER` is the Gmail account that issued the current App Password and replace `SMTP_PASS` privately if needed. Then rerun `npm run smtp:verify --workspace server`; only after it succeeds should a test delivery and interactive OTP E2E be attempted with the authorized test account.

## Automated verification results

| Command/check               | Result                                                                                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                  | **Passed:** 112 tests total (64 backend, 48 frontend); 0 failed, 0 skipped. Backend model/SMTP behavior is mocked; tests do not modify real database records.       |
| `npm run build`             | **Passed.** Client and server builds completed. Rollup emitted non-fatal annotation notices from installed Zod files.                                               |
| `npm run lint`              | **Passed** for both workspaces.                                                                                                                                     |
| `npm run typecheck`         | **Passed** for both workspaces.                                                                                                                                     |
| `npm run format:check`      | **Passed** for repository files included by Prettier.                                                                                                               |
| `npm run dev`               | **Passed on temporary ports.** Existing processes occupied 5173 and 5000, so Vite used 5174 and Express used 5001. The standard-port attempt reported `EADDRINUSE`. |
| Live `GET /api/health`      | **Passed on the fresh Express process at port 5001.** It reported MongoDB connected. This checks connectivity only; no live authentication workflow was run.        |
| Frontend `GET /`            | **Passed** with HTTP 200 from the fresh Vite process at port 5174.                                                                                                  |
| SMTP `transporter.verify()` | **Failed:** sanitized Gmail `EAUTH` / 535 at SMTP authentication.                                                                                                   |
| Actual OTP email delivery   | **Not run:** SMTP verification failed before delivery.                                                                                                              |

## End-to-end authentication verification

**Not verified.** No real browser/device workflow or live database registration/login/OTP flow was run. SMTP rejected authentication, and completing the flow would require an interactive OTP. The test suite verifies frontend behavior in jsdom and backend behavior with mocked models/mailer; it is not evidence of real email delivery, MongoDB transaction behavior, or browser E2E behavior. No private email was read and no real account/database records were changed during tests.

## Secret and archive hygiene

- Ignore rules now cover `.env` files (while retaining `.env.example`), dependency folders, build output, coverage, caches, logs, temporary files, TypeScript build metadata, and ZIP archives.
- Ignore rules do not sanitize archives made outside Git. Explicitly exclude `server/.env`, `node_modules`, build outputs, logs, and temporary files when creating any shareable archive.
- A prior project ZIP included environment data. Rotate any MongoDB credentials, Gmail SMTP App Password, JWT secrets, and OTP HMAC secret that may have been exposed. Perform rotation privately; do not place values in source control, reports, or chat.

## Remaining limitations and readiness

- Fix Gmail account/App Password configuration, verify SMTP, send an authorized test message, and complete the interactive new-user and returning-user E2E before calling authentication fully operational.
- The IP/account HTTP rate limiters still use in-memory storage and are intended for one server process.
- Legacy Phase 1.2 challenges without the new nonce/email snapshot cannot be restored or verified by the stabilized flow; after the resend cooldown, a fresh challenge replaces them.
- Browser refresh locking depends on Web Locks support for cross-tab serialization. Server-side stale-token rejection and overlap handling remain active without it.
- No workspace, team, project, or task functionality was started.

**Workspace-phase readiness:** the stabilization code and mocked regression suite are ready for review, but real onboarding remains gated on successful Gmail SMTP verification and end-to-end authentication checks. Do not describe authentication as fully operational until those checks pass.
