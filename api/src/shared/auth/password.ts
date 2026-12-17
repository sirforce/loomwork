import bcrypt from 'bcrypt';

export const PASSWORD_MIN_LENGTH = 12;
const BCRYPT_COST_FACTOR = 12;

export interface PasswordValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Hash a password using bcrypt with cost factor 12
 */
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST_FACTOR);
}

/**
 * Verify a password against a bcrypt hash
 */
export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  if (!password) {
    return false;
  }
  return bcrypt.compare(password, hash);
}

/**
 * Validate password strength according to modern practices:
 * - Minimum 12 characters
 * - No arbitrary complexity rules (per NIST guidelines)
 */
export function validatePasswordStrength(
  password: string
): PasswordValidationResult {
  const errors: string[] = [];

  if (!password || password.length < PASSWORD_MIN_LENGTH) {
    errors.push(`Password must be at least ${PASSWORD_MIN_LENGTH} characters`);
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
