import 'dotenv/config';
import { ApiError } from '../utils/ApiError.js';

const { createEmailService } = await import('../services/emailService.js');
const mailer = createEmailService();

if (!mailer.configured) {
  console.error('SMTP verification failed: SMTP settings are not configured.');
  process.exitCode = 1;
} else {
  try {
    await mailer.verifyConnection();
    console.info('SMTP transporter verification succeeded.');
  } catch (error) {
    const code = error instanceof ApiError ? error.code : 'SMTP_VERIFICATION_FAILED';
    const diagnostic = (
      typeof error === 'object' && error !== null ? Reflect.get(error, 'smtpDiagnostic') : undefined
    ) as { errorName?: string; code?: string; command?: string; responseCode?: number } | undefined;
    const details = diagnostic
      ? [
          diagnostic.code,
          diagnostic.responseCode ? `SMTP ${diagnostic.responseCode}` : undefined,
          diagnostic.command ? `during ${diagnostic.command}` : undefined,
          diagnostic.errorName,
        ]
          .filter(Boolean)
          .join('; ')
      : code;
    console.error(
      `SMTP transporter verification failed (${details || code}). Credentials were not logged.`,
    );
    process.exitCode = 1;
  }
}
