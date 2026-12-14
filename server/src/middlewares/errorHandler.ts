import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { ApiError } from '../utils/ApiError.js';

export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: 'Request validation failed',
      code: 'VALIDATION_ERROR',
      errors: error.issues.map(({ path, message, code }) => ({ path, message, code })),
    });
    return;
  }

  if (error instanceof ApiError) {
    res.status(error.statusCode).json({
      success: false,
      message: redactSensitiveText(error.message),
      code: error.code,
      ...(error.details === undefined || process.env.NODE_ENV === 'production'
        ? {}
        : { details: redactSensitiveValue(error.details) }),
    });
    return;
  }

  const errorType = getErrorProperty(error, 'type');
  if (errorType === 'entity.parse.failed') {
    res.status(400).json({
      success: false,
      message: 'Malformed JSON request body',
      code: 'MALFORMED_JSON',
    });
    return;
  }
  if (errorType === 'entity.too.large') {
    res.status(413).json({
      success: false,
      message: 'Request body is too large',
      code: 'PAYLOAD_TOO_LARGE',
    });
    return;
  }

  const errorName = error instanceof Error ? error.name : 'UnknownError';
  const safeMessage = redactSensitiveText(
    error instanceof Error ? error.message : 'An unexpected error occurred',
  );
  console.error(`Unhandled API error (${errorName}): ${safeMessage}`);
  res.status(500).json({
    success: false,
    message: process.env.NODE_ENV === 'production' ? 'Internal server error' : safeMessage,
    code: 'INTERNAL_SERVER_ERROR',
  });
};

function getErrorProperty(error: unknown, property: string): unknown {
  if (typeof error !== 'object' || error === null) return undefined;
  return Reflect.get(error, property);
}

function redactSensitiveText(value: string): string {
  return value
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"'<>]+/gi, '[redacted MongoDB URI]')
    .replace(
      /(authorization\s*[:=]\s*)(?:Bearer\s+)?[^\s,;]+|((?:cookie|password|token|api[_-]?key|secret|otp|verification[_-]?code|smtp[_-]?pass)\s*[:=]\s*)[^\s,;]+/gi,
      (_match, authorizationPrefix: string | undefined, otherPrefix: string | undefined) =>
        `${authorizationPrefix ?? otherPrefix}[redacted]`,
    );
}

function redactSensitiveValue(value: unknown): unknown {
  if (typeof value === 'string') return redactSensitiveText(value);
  if (Array.isArray(value)) return value.map(redactSensitiveValue);
  if (typeof value !== 'object' || value === null) return value;

  return Object.fromEntries(
    Object.entries(value).map(([key, nestedValue]) => [
      key,
      /authorization|cookie|password|token|api[_-]?key|secret|otp|verification[_-]?code|smtp[_-]?pass|mongo(?:db)?[_-]?uri/i.test(
        key,
      )
        ? '[redacted]'
        : redactSensitiveValue(nestedValue),
    ]),
  );
}
