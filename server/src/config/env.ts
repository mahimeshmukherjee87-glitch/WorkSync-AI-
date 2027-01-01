import { z } from 'zod';

const mongodbUriSchema = z.string().refine((value) => {
  try {
    const uri = new URL(value);
    return (
      (uri.protocol === 'mongodb:' || uri.protocol === 'mongodb+srv:') && Boolean(uri.hostname)
    );
  } catch {
    return false;
  }
}, 'Expected a valid mongodb:// or mongodb+srv:// connection URI');

const optionalSecret = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().min(32, 'Must contain at least 32 characters').optional(),
);
const optionalText = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().min(1).optional(),
);
const smtpPortSchema = z.coerce.number().int().min(1).max(65_535).default(587);
const smtpSecureSchema = z
  .union([
    z.boolean(),
    z
      .string()
      .transform((value) => value.toLowerCase())
      .pipe(z.enum(['true', 'false']).transform((value) => value === 'true')),
  ])
  .default(false);

const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(5000),
    CLIENT_URL: z
      .string()
      .default('http://localhost:5173')
      .refine(
        (value) => value.split(',').every((origin) => z.url().safeParse(origin.trim()).success),
        'Expected one or more comma-separated frontend URLs',
      ),
    MONGODB_URI: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      mongodbUriSchema.optional(),
    ),
    JWT_ACCESS_SECRET: optionalSecret,
    JWT_REFRESH_SECRET: optionalSecret,
    JWT_ACCESS_EXPIRES_IN: z
      .string()
      .regex(/^\d+[smhd]$/)
      .default('15m'),
    JWT_REFRESH_EXPIRES_IN: z
      .string()
      .regex(/^\d+[smhd]$/)
      .default('7d'),
    OTP_HASH_SECRET: optionalSecret,
    OTP_EXPIRY_MINUTES: z.coerce.number().int().min(5).max(5).default(5),
    OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(60).default(60),
    OTP_MAX_ATTEMPTS: z.coerce.number().int().min(5).max(5).default(5),
    OTP_MAX_RESENDS: z.coerce.number().int().min(1).max(5).default(3),
    INVITATION_EXPIRY_HOURS: z.coerce.number().int().min(1).max(168).default(24),
    INVITATION_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(60).max(86_400).default(300),
    SMTP_HOST: optionalText,
    SMTP_PORT: smtpPortSchema,
    SMTP_SECURE: smtpSecureSchema,
    SMTP_USER: optionalText,
    SMTP_PASS: optionalText,
    SMTP_FROM_NAME: z.string().trim().min(1).default('WorkSync AI'),
    SMTP_FROM_EMAIL: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.email().optional(),
    ),
  })
  .superRefine((config, context) => {
    if (config.NODE_ENV === 'production') {
      if (!config.MONGODB_URI) {
        context.addIssue({
          code: 'custom',
          path: ['MONGODB_URI'],
          message: 'Required in production',
        });
      }
      for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'OTP_HASH_SECRET'] as const) {
        if (!config[key]) {
          context.addIssue({ code: 'custom', path: [key], message: 'Required in production' });
        }
      }
    }

    const hasSmtp = Boolean(
      config.SMTP_HOST || config.SMTP_USER || config.SMTP_PASS || config.SMTP_FROM_EMAIL,
    );
    if (hasSmtp) {
      for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM_EMAIL'] as const) {
        if (!config[key]) {
          context.addIssue({
            code: 'custom',
            path: [key],
            message: 'Required when SMTP is configured',
          });
        }
      }
    }
  });

export type ServerConfig = z.infer<typeof serverEnvSchema>;

export function getServerConfig(environment: NodeJS.ProcessEnv = process.env): ServerConfig {
  const parsed = serverEnvSchema.safeParse(environment);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid server environment configuration: ${details}`);
  }
  return parsed.data;
}
