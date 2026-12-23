/** Mirrors the API password policy: min 10 chars, at least one letter and one digit. */
export const PASSWORD_RULE_TEXT = 'At least 10 characters, including a letter and a digit.';

export function validatePassword(value: string): true | string {
  if (!value || value.length < 10) return 'Password must be at least 10 characters.';
  if (!/[A-Za-z]/.test(value)) return 'Password must contain at least one letter.';
  if (!/\d/.test(value)) return 'Password must contain at least one digit.';
  return true;
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const requiredMsg = (label: string) => `${label} is required.`;
