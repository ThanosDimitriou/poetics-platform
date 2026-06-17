/** Input validation constants and helpers */

export const INPUT_LIMITS = {
  POD_NAME: 100,
  GUEST_NAME: 100,
  EXPERIENCE_NAME: 100,
  OPERATOR_NAME: 50,
  NOTES: 1000,
  PASSCODE: 100,
} as const;

/** Sanitize and trim a string input, enforcing max length */
export function sanitizeInput(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

/** Validate a required string field */
export function validateRequired(value: string, fieldName: string, maxLength: number): string | null {
  const trimmed = value.trim();
  if (!trimmed) return `${fieldName} is required`;
  if (trimmed.length > maxLength) return `${fieldName} must be ${maxLength} characters or less`;
  return null;
}
