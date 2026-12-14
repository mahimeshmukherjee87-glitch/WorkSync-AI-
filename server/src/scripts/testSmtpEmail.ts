import 'dotenv/config';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { ApiError } from '../utils/ApiError.js';

const recipientArg =
  process.env.WORKSYNC_SMTP_TEST_RECIPIENT ??
  process.argv.find((argument) => argument.startsWith('--to='))?.slice(5);
const parsedRecipient = z.email().safeParse(recipientArg);
if (!parsedRecipient.success) {
  console.error(
    'Set WORKSYNC_SMTP_TEST_RECIPIENT to an explicitly authorized mailbox. No email was sent.',
  );
  process.exitCode = 1;
} else {
  const { createEmailService } = await import('../services/emailService.js');
  const mailer = createEmailService();
  if (!mailer.configured) {
    console.error('OTP delivery test failed: SMTP settings are not configured.');
    process.exitCode = 1;
  } else {
    try {
      await mailer.verifyConnection();
      const testOtp = String(randomInt(0, 1_000_000)).padStart(6, '0');
      await mailer.sendVerificationEmail(
        parsedRecipient.data,
        'WorkSync AI test recipient',
        testOtp,
      );
      console.info(
        'Test verification email was accepted for delivery. Recipient and OTP were not logged.',
      );
    } catch (error) {
      const code = error instanceof ApiError ? error.code : 'EMAIL_DELIVERY_FAILED';
      console.error(
        `OTP delivery test failed (${code}). Credentials, recipient, and OTP were not logged.`,
      );
      process.exitCode = 1;
    }
  }
}
