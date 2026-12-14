import { z } from 'zod';
import { BCRYPT_PASSWORD_LIMIT_MESSAGE, isWithinBcryptInputLimit } from '@/utils/passwordPolicy';

export const registerSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter your name').max(100),
    email: z.email('Enter a valid email address').max(254),
    password: z
      .string()
      .min(12, 'Use at least 12 characters')
      .max(128, 'Use at most 128 characters')
      .regex(/[a-z]/, 'Add a lowercase letter')
      .regex(/[A-Z]/, 'Add an uppercase letter')
      .regex(/[0-9]/, 'Add a number')
      .refine(isWithinBcryptInputLimit, BCRYPT_PASSWORD_LIMIT_MESSAGE),
    confirmPassword: z.string().min(1, 'Confirm your password'),
  })
  .refine((values) => values.password === values.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

export type RegisterValues = z.infer<typeof registerSchema>;
