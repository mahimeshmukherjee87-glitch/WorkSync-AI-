# Phase 1.4 Report — OTP Delivery, Resend, and Registration

## Verification status

Phase 1.4 implementation and mocked regression coverage are complete. SMTP authentication and a standalone message submission to the explicitly authorized test mailbox were verified. Gmail accepted that message with SMTP response code 250, one accepted recipient, and zero rejected recipients. Inbox receipt was not checked.

The read-only MongoDB recipient audit found the authorized mailbox’s account, confirmed its stored address matches the normalized recipient, and found it remains unverified. No account or other database record was modified. The real registration-to-OTP-to-dashboard workflow and returning-user browser login remain unverified. Do not describe authentication as fully operational until those workflows have been completed interactively.

## Findings and root causes

- `transporter.verify()` confirms SMTP connectivity and authentication; it does not send a message or confirm inbox delivery.
- The previous email service awaited `sendMail()` but discarded Nodemailer’s `accepted`, `rejected`, and `response` fields. A fulfilled call could therefore be treated as “sent” without confirming that the intended recipient was accepted. Its logs also could not distinguish acceptance from rejection or an ambiguous response. This was the confirmed application diagnostic defect; inbox nonreceipt itself cannot be attributed to Gmail or a recipient rejection without mailbox evidence.
- Recipient selection in the auth workflow uses the normalized email on the user record (`user.email`). The configured SMTP sender is used only in the message `from` field. The read-only audit confirmed the authorized test account’s stored email matches that normalized recipient. No complete address is included in this report.
- Resend rotated the OTP before attempting SMTP delivery. If delivery failed, the endpoint returned an error without the replacement expiry/cooldown metadata, and the page left its old countdown and code state in place. Successful resend also relied on invalidating and refetching a query instead of applying the authoritative response directly.
- Registration previously created an unverified user only and redirected to login. OTP issuance occurred only after a separate login, causing the unwanted second credential entry.

## Changes implemented

- Registration now creates an unverified user and reuses the canonical OTP challenge service to issue and email a six-digit code. It sets the existing HttpOnly challenge cookie, redirects directly to `/verify-email`, and creates no authenticated session before verification.
- If email delivery fails or is ambiguous, the account and challenge remain available for secure resend recovery. The API returns a failure status and safe metadata rather than claiming delivery. Duplicate registration remains blocked; an existing unverified user can recover by signing in with credentials.
- Nodemailer now checks that the exact requested recipient appears in the accepted list. It distinguishes accepted, rejected, unknown, and failed submissions. Logs include only status, recipient counts, safe error codes, and numeric SMTP response codes. They do not include recipient addresses, OTPs, credentials, or raw SMTP responses.
- Resend returns fresh OTP expiry, resend availability, overall challenge expiry, delivery state, and server time. A failed send after OTP rotation returns the same safe metadata with HTTP 503, allowing the frontend to clear the stale code and show the updated cooldown accurately.
- Expired OTPs remain resendable while the overall challenge is valid. An expired overall challenge directs the user to sign in again. The existing cooldown, resend cap, account/IP rate limits, atomic challenge rotation, HMAC digest, and canonical challenge pointer remain in force.
- The verification page applies successful resend metadata immediately, reconciles status after errors, uses absolute server timestamps with a clock offset, and restores countdowns after refresh. It shows SMTP failure, timeout/network, cooldown, and expired-challenge recovery states.
- Login and registration clear password fields and reset their short-lived mutation state after each request. Passwords are not put in navigation state, persistent browser storage, or retained in TanStack Query’s mutation cache.
- The SMTP test script supports `WORKSYNC_SMTP_TEST_RECIPIENT` so npm does not echo the recipient as part of a command-line argument.

## Security and behavior preserved

- OTPs remain six-digit cryptographically random values; only HMAC digests are stored. Codes expire after five minutes. Verification remains bound to the cookie challenge, account, canonical challenge pointer, and email snapshot.
- Verification and session creation remain transactional. No session is created at registration or while email verification is pending.
- Verified-user login continues directly to the dashboard without sending another OTP. No OTP bypass or hardcoded code was introduced.
- JWTs remain in HttpOnly cookies; existing refresh rotation, replay protection, CSRF/origin checks, protected routes, database-readiness middleware, and logout revocation remain unchanged.
- Gmail port 587 continues to require STARTTLS. `server/.env` was not overwritten, printed, or added to the report.

## SMTP and recipient results

| Check                                         | Result                                                                                                                                             |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run smtp:verify --workspace server`      | Passed; Nodemailer `transporter.verify()` succeeded using the local configuration.                                                                 |
| Authorized standalone `smtp:test-email`       | Passed; SMTP returned 250, accepted one recipient, rejected zero. The test recipient and generated code were not logged by the test script.        |
| Inbox receipt                                 | Not confirmed; no mailbox messages were read.                                                                                                      |
| OTP from the live registration/login workflow | Not tested. The standalone test message is not an OTP workflow test.                                                                               |
| Authorized account recipient audit            | Read-only lookup succeeded; stored email matched the normalized authorized recipient, and the account is unverified. No database writes were made. |

SMTP acceptance means the provider accepted the message for processing; it does not prove delivery to the inbox. Check the inbox/spam folder separately if receipt confirmation is needed.

For transparency, the live test was initially invoked with `--to=...`, and npm printed that argument in its own command notice. The test script did not log the address or code. It now supports `WORKSYNC_SMTP_TEST_RECIPIENT`; use that environment variable for future tests to avoid npm echoing the recipient argument.

## Automated and live verification

Automated tests use mocked SMTP and mocked Mongoose models; they do not modify MongoDB records.

| Check                                | Result                                                                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Backend tests                        | 71 passed, 0 failed, 0 skipped (7 test files).                                                                                                         |
| Frontend tests                       | 51 passed, 0 failed, 0 skipped (3 test files).                                                                                                         |
| `npm run build`                      | Passed for client and server. Vite emitted non-fatal annotation notices from installed Zod files.                                                      |
| `npm run lint`                       | Passed for both workspaces.                                                                                                                            |
| `npm run typecheck`                  | Passed for both workspaces.                                                                                                                            |
| `npm test`                           | 122 passed, 0 failed, 0 skipped: 71 backend and 51 frontend.                                                                                           |
| `npm run format:check`               | Passed; all checked files match Prettier.                                                                                                              |
| `npm run dev`                        | Started successfully. Existing listeners occupied 5173 and 5000, so client used 5174 and fresh server used 5001; existing processes were left running. |
| Fresh frontend and `GET /api/health` | Frontend returned HTTP 200 at 5174. Fresh server at 5001 reported `success: true` and MongoDB `connected`.                                             |
| Live MongoDB health                  | Existing API at 5000 and the fresh Phase 1.4 server both returned `success: true` and `database: connected`.                                           |
| Browser end-to-end workflow          | Not run; no interactive OTP entry was performed and no inbox was read.                                                                                 |

## Files changed

- `server/src/services/emailService.ts`
- `server/src/services/authService.ts`
- `server/src/routes/authRoutes.ts`
- `server/src/models/VerificationChallenge.ts`
- `server/src/scripts/testSmtpEmail.ts`
- `server/src/test/emailService.test.ts`
- `server/src/test/auth.test.ts`
- `client/src/services/authApi.ts`
- `client/src/pages/auth/RegisterPage.tsx`
- `client/src/pages/auth/LoginPage.tsx`
- `client/src/pages/auth/VerifyEmailPage.tsx`
- `client/src/App.test.tsx`
- `README.md`
- `PHASE_1_4_REPORT.md`

## Remaining limitations and readiness

- To finish end-to-end verification, use a dedicated authorized test account, register it, enter the OTP received through an authorized interactive process, confirm MongoDB verification and dashboard access, refresh, log out, and log back in to verify the no-repeat-OTP behavior. No private mailbox was inspected here.
- The in-memory IP rate limiters remain intended for the existing single-process development setup.
- The SMTP test confirms provider acceptance only. Inbox placement and delivery delays remain outside Nodemailer’s confirmation.
- Phase 1.4 is implemented and its mocked regressions pass. Workspace management remains out of scope and should wait until the real OTP and returning-user browser workflow is verified.
