export const BCRYPT_MAX_INPUT_BYTES = 72;
export const BCRYPT_PASSWORD_LIMIT_MESSAGE =
  'Use a password of no more than 72 UTF-8 bytes to avoid bcrypt truncation';

export function isWithinBcryptInputLimit(password: string): boolean {
  return new TextEncoder().encode(password).length <= BCRYPT_MAX_INPUT_BYTES;
}
