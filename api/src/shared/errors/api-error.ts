import { HTTP_STATUS, ERROR_CODES } from '../../config/constants.js';

export interface ApiErrorDetails {
  status: number;
  code: string;
  message: string;
  details?: Record<string, unknown> | undefined;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details: Record<string, unknown> | undefined;

  constructor({ status, code, message, details }: ApiErrorDetails) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;

    // Maintain proper stack trace
    Error.captureStackTrace(this, this.constructor);
  }

  toJSON(): ApiErrorDetails {
    return {
      status: this.status,
      code: this.code,
      message: this.message,
      ...(this.details && { details: this.details }),
    };
  }

  // Factory methods for common errors
  static badRequest(message: string, details?: Record<string, unknown>): ApiError {
    return new ApiError({
      status: HTTP_STATUS.BAD_REQUEST,
      code: ERROR_CODES.VALIDATION_ERROR,
      message,
      details,
    });
  }

  static unauthorized(message = 'Authentication required'): ApiError {
    return new ApiError({
      status: HTTP_STATUS.UNAUTHORIZED,
      code: ERROR_CODES.INVALID_TOKEN,
      message,
    });
  }

  static forbidden(message = 'Access denied'): ApiError {
    return new ApiError({
      status: HTTP_STATUS.FORBIDDEN,
      code: ERROR_CODES.INSUFFICIENT_PERMISSIONS,
      message,
    });
  }

  static notFound(resource = 'Resource', id?: string): ApiError {
    const message = id ? `${resource} with id '${id}' not found` : `${resource} not found`;
    return new ApiError({
      status: HTTP_STATUS.NOT_FOUND,
      code: ERROR_CODES.NOT_FOUND,
      message,
    });
  }

  static conflict(message: string): ApiError {
    return new ApiError({
      status: HTTP_STATUS.CONFLICT,
      code: ERROR_CODES.CONFLICT,
      message,
    });
  }

  static alreadyExists(resource: string, field: string, value: string): ApiError {
    return new ApiError({
      status: HTTP_STATUS.CONFLICT,
      code: ERROR_CODES.ALREADY_EXISTS,
      message: `${resource} with ${field} '${value}' already exists`,
    });
  }

  static internal(message = 'An unexpected error occurred'): ApiError {
    return new ApiError({
      status: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      code: ERROR_CODES.INTERNAL_ERROR,
      message,
    });
  }

  static validationError(errors: Record<string, string[]>): ApiError {
    return new ApiError({
      status: HTTP_STATUS.UNPROCESSABLE_ENTITY,
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'Validation failed',
      details: { errors },
    });
  }

  static rateLimited(retryAfter: number): ApiError {
    return new ApiError({
      status: HTTP_STATUS.TOO_MANY_REQUESTS,
      code: ERROR_CODES.RATE_LIMITED,
      message: `Rate limit exceeded. Try again in ${retryAfter} seconds.`,
      details: { retryAfter },
    });
  }
}
