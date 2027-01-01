import nodemailer, { type Transporter } from 'nodemailer';
import { getServerConfig, type ServerConfig } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

export interface VerificationEmailService {
  readonly configured: boolean;
  verifyConnection(): Promise<void>;
  sendVerificationEmail(to: string, name: string, otp: string): Promise<'accepted'>;
}

export interface WorkspaceInvitationEmailInput {
  to: string;
  workspaceName: string;
  inviterName: string;
  role: 'ADMIN' | 'MANAGER' | 'MEMBER';
  invitationUrl: string;
  expiresInHours: number;
}

export interface WorkspaceInvitationEmailService {
  sendWorkspaceInvitationEmail(input: WorkspaceInvitationEmailInput): Promise<'accepted'>;
}

export type VerificationEmailStatus = 'pending' | 'accepted' | 'rejected' | 'unknown' | 'failed';

type TransportFactory = typeof nodemailer.createTransport;

interface SafeSmtpDiagnostic {
  errorName: string;
  code?: string;
  command?: string;
  responseCode?: number;
}

function safeSmtpDiagnostic(error: unknown): SafeSmtpDiagnostic {
  if (typeof error !== 'object' || error === null) return { errorName: 'UnknownError' };
  const getString = (key: string): string | undefined => {
    const value = Reflect.get(error, key);
    return typeof value === 'string' && /^[A-Z0-9 _-]{1,40}$/i.test(value) ? value : undefined;
  };
  const responseCode = Reflect.get(error, 'responseCode');
  const rawCommand = getString('command');
  const commandPrefix = rawCommand?.trim().split(/\s+/).slice(0, 2).join(' ');
  const safeCommand =
    commandPrefix &&
    /^(CONN|AUTH|AUTH PLAIN|AUTH LOGIN|MAIL FROM|RCPT TO|DATA|STARTTLS|QUIT)$/i.test(commandPrefix)
      ? commandPrefix
      : undefined;
  return {
    errorName: error instanceof Error ? error.name : 'UnknownError',
    ...(getString('code') ? { code: getString('code') } : {}),
    ...(safeCommand ? { command: safeCommand } : {}),
    ...(typeof responseCode === 'number' ? { responseCode } : {}),
  };
}

function acceptedRecipientMatches(info: unknown, expectedRecipient: string): boolean {
  if (typeof info !== 'object' || info === null) return false;
  const accepted = Reflect.get(info, 'accepted');
  if (!Array.isArray(accepted)) return false;
  return accepted.some((entry) => {
    const address =
      typeof entry === 'string'
        ? entry
        : typeof entry === 'object' &&
            entry !== null &&
            typeof Reflect.get(entry, 'address') === 'string'
          ? (Reflect.get(entry, 'address') as string)
          : '';
    return address.trim().toLowerCase() === expectedRecipient.trim().toLowerCase();
  });
}

function smtpResponseCode(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const match = /^(\d{3})\b/.exec(value.trim());
  return match ? Number(match[1]) : undefined;
}

function numericArrayLength(info: unknown, key: 'accepted' | 'rejected'): number {
  if (typeof info !== 'object' || info === null) return 0;
  const value = Reflect.get(info, key);
  return Array.isArray(value) ? value.length : 0;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const escaped: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return escaped[character] ?? character;
  });
}

function isSmtpConfigured(config: ServerConfig): boolean {
  return Boolean(
    config.SMTP_HOST && config.SMTP_USER && config.SMTP_PASS && config.SMTP_FROM_EMAIL,
  );
}

export function createEmailService(
  config: ServerConfig = getServerConfig(),
  createTransport: TransportFactory = nodemailer.createTransport,
): VerificationEmailService & WorkspaceInvitationEmailService {
  const configured = isSmtpConfigured(config);
  let transporter: Transporter | undefined;

  function getTransporter(): Transporter {
    if (!configured || !config.SMTP_HOST || !config.SMTP_USER || !config.SMTP_PASS) {
      throw new ApiError(
        503,
        'Email delivery is not configured',
        undefined,
        'EMAIL_DELIVERY_UNAVAILABLE',
      );
    }
    if (!transporter) {
      const host = config.SMTP_HOST.toLowerCase();
      const port = config.SMTP_PORT;
      const gmailStartTls = host === 'smtp.gmail.com' && port === 587;
      transporter = createTransport({
        host: config.SMTP_HOST,
        port,
        secure: gmailStartTls ? false : port === 465 || config.SMTP_SECURE,
        requireTLS: gmailStartTls,
        ignoreTLS: false,
        tls: { minVersion: 'TLSv1.2' },
        auth: {
          user: config.SMTP_USER,
          // Google displays App Passwords in groups for readability; SMTP expects the compact value.
          pass: host === 'smtp.gmail.com' ? config.SMTP_PASS.replace(/\s/g, '') : config.SMTP_PASS,
        },
        logger: false,
        debug: false,
      });
    }
    return transporter;
  }

  return {
    configured,
    async verifyConnection() {
      try {
        await getTransporter().verify();
      } catch (originalError) {
        const safeError = new ApiError(
          503,
          'SMTP connection verification failed',
          undefined,
          'SMTP_VERIFICATION_FAILED',
        );
        Object.defineProperty(safeError, 'smtpDiagnostic', {
          value: safeSmtpDiagnostic(originalError),
          enumerable: false,
        });
        throw safeError;
      }
    },
    async sendVerificationEmail(to, name, otp) {
      if (!config.SMTP_FROM_EMAIL) {
        throw new ApiError(
          503,
          'Email delivery is not configured',
          undefined,
          'EMAIL_DELIVERY_UNAVAILABLE',
        );
      }

      const greeting = escapeHtml(name || 'there');
      const fromName = escapeHtml(config.SMTP_FROM_NAME);
      const subject = 'WorkSync AI — Verify your email address';
      const text = [
        `Hello ${name || 'there'},`,
        '',
        `Your WorkSync AI verification code is: ${otp}`,
        'This code expires in five minutes. Do not share it with anyone.',
        'If you did not initiate this login, you can ignore this email.',
      ].join('\n');
      const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f5f6fb;font-family:Arial,Helvetica,sans-serif;color:#1b2030">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:36px 12px;background:#f5f6fb"><tr><td align="center">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#fff;border:1px solid #e7e8f0;border-radius:18px;overflow:hidden">
      <tr><td style="padding:26px 32px;background:#6257d9;color:#fff;font-size:18px;font-weight:700">${fromName}</td></tr>
      <tr><td style="padding:32px"><h1 style="margin:0 0 12px;font-size:23px;line-height:1.3">Verify your email address</h1>
        <p style="margin:0 0 22px;color:#555b6b;line-height:1.6">Hello ${greeting}, use this one-time code to finish signing in to WorkSync AI.</p>
        <div aria-label="Verification code" style="padding:18px;border-radius:12px;background:#f3f2ff;text-align:center;color:#5146c6;font-size:32px;font-weight:700;letter-spacing:10px">${otp}</div>
        <p style="margin:22px 0 8px;color:#555b6b;line-height:1.6">This code expires in <strong>five minutes</strong>. Never share it with anyone.</p>
        <p style="margin:0;color:#73798a;font-size:13px;line-height:1.6">If you did not initiate this login, you can ignore this email.</p>
      </td></tr>
      <tr><td style="padding:18px 32px;border-top:1px solid #ececf2;color:#85899a;font-size:12px">WorkSync AI · Your work, in sync</td></tr>
    </table>
  </td></tr></table>
</body></html>`;

      try {
        console.info('[email] Verification message submission started.');
        const info = await getTransporter().sendMail({
          from: { name: config.SMTP_FROM_NAME, address: config.SMTP_FROM_EMAIL },
          to,
          subject,
          text,
          html,
        });
        const acceptedCount = numericArrayLength(info, 'accepted');
        const rejectedCount = numericArrayLength(info, 'rejected');
        const responseCode =
          typeof info === 'object' && info !== null
            ? smtpResponseCode(Reflect.get(info, 'response'))
            : undefined;
        if (acceptedRecipientMatches(info, to)) {
          console.info('[email] Verification message accepted by SMTP.', {
            acceptedCount,
            rejectedCount,
            ...(responseCode === undefined ? {} : { smtpResponseCode: responseCode }),
          });
          return 'accepted';
        }
        if (rejectedCount > 0 || (responseCode !== undefined && responseCode >= 400)) {
          console.warn('[email] Verification message rejected by SMTP.', {
            acceptedCount,
            rejectedCount,
            ...(responseCode === undefined ? {} : { smtpResponseCode: responseCode }),
          });
          throw new ApiError(
            503,
            'The email provider did not accept the verification message. Please retry later.',
            undefined,
            'EMAIL_DELIVERY_REJECTED',
          );
        }
        console.warn('[email] Verification message submission status is unknown.', {
          acceptedCount,
          rejectedCount,
          ...(responseCode === undefined ? {} : { smtpResponseCode: responseCode }),
        });
        throw new ApiError(
          503,
          'We could not confirm that the email provider accepted the verification message. Please retry later.',
          undefined,
          'EMAIL_DELIVERY_UNKNOWN',
        );
      } catch (error) {
        if (error instanceof ApiError) throw error;
        const diagnostic = safeSmtpDiagnostic(error);
        console.warn('[email] Verification message submission failed.', diagnostic);
        throw new ApiError(
          503,
          'Email delivery is temporarily unavailable. Please try again later.',
          undefined,
          'EMAIL_DELIVERY_FAILED',
        );
      }
    },
    async sendWorkspaceInvitationEmail({
      to,
      workspaceName,
      inviterName,
      role,
      invitationUrl,
      expiresInHours,
    }) {
      if (!config.SMTP_FROM_EMAIL) {
        throw new ApiError(
          503,
          'Email delivery is not configured',
          undefined,
          'EMAIL_DELIVERY_UNAVAILABLE',
        );
      }
      const safeWorkspaceName = escapeHtml(workspaceName);
      const safeInviterName = escapeHtml(inviterName);
      const safeInvitationUrl = escapeHtml(invitationUrl);
      const safeFromName = escapeHtml(config.SMTP_FROM_NAME);
      const subject = 'You are invited to join a WorkSync AI workspace';
      const text = [
        `Hello,`,
        '',
        `${inviterName} invited you to join ${workspaceName} as ${role}.`,
        '',
        `Accept or decline within ${expiresInHours} hours: ${invitationUrl}`,
        '',
        'If you did not expect this invitation, you can ignore this email.',
      ].join('\n');
      const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f5f6fb;font-family:Arial,Helvetica,sans-serif;color:#1b2030">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:36px 12px;background:#f5f6fb"><tr><td align="center">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#fff;border:1px solid #e7e8f0;border-radius:18px;overflow:hidden">
      <tr><td style="padding:26px 32px;background:#6257d9;color:#fff;font-size:18px;font-weight:700">${safeFromName}</td></tr>
      <tr><td style="padding:32px"><h1 style="margin:0 0 12px;font-size:23px;line-height:1.3">You are invited to a workspace</h1>
        <p style="margin:0 0 12px;color:#555b6b;line-height:1.6"><strong>${safeInviterName}</strong> invited you to join <strong>${safeWorkspaceName}</strong> as <strong>${role}</strong>.</p>
        <p style="margin:0 0 24px;color:#73798a;font-size:13px;line-height:1.6">This invitation expires in ${expiresInHours} hours.</p>
        <a href="${safeInvitationUrl}" style="display:inline-block;border-radius:12px;background:#6257d9;padding:12px 20px;color:#fff;text-decoration:none;font-weight:700">Review invitation</a>
        <p style="margin:24px 0 0;color:#73798a;font-size:13px;line-height:1.6">If you did not expect this invitation, you can ignore this email.</p>
      </td></tr>
      <tr><td style="padding:18px 32px;border-top:1px solid #ececf2;color:#85899a;font-size:12px">WorkSync AI Â· Your work, in sync</td></tr>
    </table>
  </td></tr></table>
</body></html>`;

      try {
        console.info('[email] Workspace invitation submission started.');
        const info = await getTransporter().sendMail({
          from: { name: config.SMTP_FROM_NAME, address: config.SMTP_FROM_EMAIL },
          to,
          subject,
          text,
          html,
        });
        const acceptedCount = numericArrayLength(info, 'accepted');
        const rejectedCount = numericArrayLength(info, 'rejected');
        const responseCode =
          typeof info === 'object' && info !== null
            ? smtpResponseCode(Reflect.get(info, 'response'))
            : undefined;
        if (acceptedRecipientMatches(info, to)) {
          console.info('[email] Workspace invitation accepted by SMTP.', {
            acceptedCount,
            rejectedCount,
            ...(responseCode === undefined ? {} : { smtpResponseCode: responseCode }),
          });
          return 'accepted';
        }
        const code =
          rejectedCount > 0 || (responseCode !== undefined && responseCode >= 400)
            ? 'EMAIL_DELIVERY_REJECTED'
            : 'EMAIL_DELIVERY_UNKNOWN';
        throw new ApiError(
          503,
          'The email provider did not confirm the invitation delivery.',
          undefined,
          code,
        );
      } catch (error) {
        if (error instanceof ApiError) throw error;
        console.warn('[email] Workspace invitation submission failed.', safeSmtpDiagnostic(error));
        throw new ApiError(
          503,
          'Email delivery is temporarily unavailable. Please try again later.',
          undefined,
          'EMAIL_DELIVERY_FAILED',
        );
      }
    },
  };
}

export const emailService = createEmailService();
