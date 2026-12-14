export const BCRYPT_MAX_INPUT_BYTES = 72;

export function isWithinBcryptInputLimit(password: string): boolean {
  return Buffer.byteLength(password, 'utf8') <= BCRYPT_MAX_INPUT_BYTES;
}

export const BCRYPT_PASSWORD_LIMIT_MESSAGE =
  'Password must be no more than 72 UTF-8 bytes to avoid bcrypt truncation';
