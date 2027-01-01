import { afterEach, describe, expect, it, vi } from 'vitest';
import { getServerConfig } from '../config/env.js';
import { createEmailService } from '../services/emailService.js';

afterEach(() => vi.restoreAllMocks());

function smtpConfig(overrides: Record<string, string> = {}) {
  return getServerConfig({
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_PORT: '587',
    SMTP_SECURE: 'false',
    SMTP_USER: 'mailer@example.com',
    SMTP_PASS: 'test-only-smtp-password',
    SMTP_FROM_NAME: 'WorkSync AI',
    SMTP_FROM_EMAIL: 'mailer@example.com',
    ...overrides,
  });
}

describe('Nodemailer delivery service', () => {
  it('requires STARTTLS for Gmail on port 587 and verifies the transporter', async () => {
    const transport = { verify: vi.fn().mockResolvedValue(true), sendMail: vi.fn() };
    const createTransport = vi.fn().mockReturnValue(transport);
    const mailer = createEmailService(smtpConfig(), createTransport as never);

    await mailer.verifyConnection();

    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.gmail.com',
        port: 587,
        secure: false,
        requireTLS: true,
        ignoreTLS: false,
        tls: { minVersion: 'TLSv1.2' },
        logger: false,
        debug: false,
      }),
    );
    expect(transport.verify).toHaveBeenCalledOnce();
  });

  it('sends a branded plain-text and HTML message without logging or returning the code', async () => {
    const infoLog = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const transport = {
      verify: vi.fn(),
      sendMail: vi.fn().mockResolvedValue({
        messageId: 'smtp-id',
        accepted: ['recipient@example.com'],
        rejected: [],
        response: '250 2.0.0 OK',
      }),
    };
    const mailer = createEmailService(
      smtpConfig({ SMTP_FROM_EMAIL: 'sender@example.com' }),
      vi.fn().mockReturnValue(transport) as never,
    );

    await expect(
      mailer.sendVerificationEmail('recipient@example.com', '<Taylor>', '012345'),
    ).resolves.toBe('accepted');

    const message = transport.sendMail.mock.calls[0]?.[0] as {
      subject: string;
      text: string;
      html: string;
      to: string;
      from: { address: string };
    };
    expect(message.to).toBe('recipient@example.com');
    expect(message.from.address).toBe('sender@example.com');
    expect(message.subject).toBe('WorkSync AI — Verify your email address');
    expect(message.text).toContain('012345');
    expect(message.text).toContain('five minutes');
    expect(message.text).toContain('Do not share');
    expect(message.html).toContain('&lt;Taylor&gt;');
    expect(message.html).toContain('012345');
    expect(JSON.stringify({ success: true })).not.toContain('012345');
    expect(JSON.stringify(infoLog.mock.calls)).not.toContain('recipient@example.com');
    expect(JSON.stringify(infoLog.mock.calls)).not.toContain('012345');
  });

  it('returns a safe error when SMTP is not configured or delivery fails', async () => {
    const unavailable = createEmailService(getServerConfig(), vi.fn() as never);
    await expect(
      unavailable.sendVerificationEmail('recipient@example.com', 'Taylor', '123456'),
    ).rejects.toMatchObject({ statusCode: 503, code: 'EMAIL_DELIVERY_UNAVAILABLE' });

    const transport = {
      verify: vi.fn(),
      sendMail: vi.fn().mockRejectedValue(new Error('SMTP private details')),
    };
    const mailer = createEmailService(smtpConfig(), vi.fn().mockReturnValue(transport) as never);
    let message = '';
    try {
      await mailer.sendVerificationEmail('recipient@example.com', 'Taylor', '123456');
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toBe('Email delivery is temporarily unavailable. Please try again later.');
    expect(message).not.toContain('private details');
  });

  it('distinguishes an SMTP recipient rejection from an unknown submission result', async () => {
    const rejectedTransport = {
      verify: vi.fn(),
      sendMail: vi.fn().mockResolvedValue({
        accepted: [],
        rejected: ['recipient@example.com'],
        response: '550 5.1.1 Recipient rejected',
      }),
    };
    const rejectedMailer = createEmailService(
      smtpConfig(),
      vi.fn().mockReturnValue(rejectedTransport) as never,
    );
    await expect(
      rejectedMailer.sendVerificationEmail('recipient@example.com', 'Taylor', '123456'),
    ).rejects.toMatchObject({ code: 'EMAIL_DELIVERY_REJECTED' });

    const unknownTransport = {
      verify: vi.fn(),
      sendMail: vi.fn().mockResolvedValue({ messageId: 'smtp-id' }),
    };
    const unknownMailer = createEmailService(
      smtpConfig(),
      vi.fn().mockReturnValue(unknownTransport) as never,
    );
    await expect(
      unknownMailer.sendVerificationEmail('recipient@example.com', 'Taylor', '123456'),
    ).rejects.toMatchObject({ code: 'EMAIL_DELIVERY_UNKNOWN' });
  });

  it('sends a branded invitation and never logs the bearer link', async () => {
    const infoLog = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const invitationToken = 'invite-secret-that-must-not-be-logged';
    const transport = {
      verify: vi.fn(),
      sendMail: vi.fn().mockResolvedValue({
        accepted: ['recipient@example.com'],
        rejected: [],
        response: '250 2.0.0 OK',
      }),
    };
    const mailer = createEmailService(smtpConfig(), vi.fn().mockReturnValue(transport) as never);

    await expect(
      mailer.sendWorkspaceInvitationEmail({
        to: 'recipient@example.com',
        workspaceName: '<Design Studio>',
        inviterName: 'Taylor & Jordan',
        role: 'MANAGER',
        invitationUrl: `https://worksync.example/invitations/accept#${invitationToken}`,
        expiresInHours: 24,
      }),
    ).resolves.toBe('accepted');
    const message = transport.sendMail.mock.calls[0]?.[0] as { text: string; html: string };
    expect(message.text).toContain('<Design Studio>');
    expect(message.text).toContain('Accept or decline within 24 hours');
    expect(message.html).toContain('&lt;Design Studio&gt;');
    expect(message.html).toContain('Taylor &amp; Jordan');
    expect(JSON.stringify(infoLog.mock.calls)).not.toContain(invitationToken);
  });

  it('does not report SMTP rejection as successful invitation delivery', async () => {
    const transport = {
      verify: vi.fn(),
      sendMail: vi.fn().mockResolvedValue({
        accepted: [],
        rejected: ['recipient@example.com'],
        response: '550 5.1.1 Recipient rejected',
      }),
    };
    const mailer = createEmailService(smtpConfig(), vi.fn().mockReturnValue(transport) as never);
    await expect(
      mailer.sendWorkspaceInvitationEmail({
        to: 'recipient@example.com',
        workspaceName: 'Design Studio',
        inviterName: 'Taylor',
        role: 'MEMBER',
        invitationUrl: 'https://worksync.example/invitations/accept#secret',
        expiresInHours: 24,
      }),
    ).rejects.toMatchObject({ statusCode: 503, code: 'EMAIL_DELIVERY_REJECTED' });
  });
});
