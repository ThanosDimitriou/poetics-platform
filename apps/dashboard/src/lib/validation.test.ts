import { describe, it, expect } from 'vitest';
import { INPUT_LIMITS, sanitizeInput, validateRequired } from './validation';

describe('INPUT_LIMITS constants', () => {
  it('POD_NAME max is 100', () => {
    expect(INPUT_LIMITS.POD_NAME).toBe(100);
  });

  it('GUEST_NAME max is 100', () => {
    expect(INPUT_LIMITS.GUEST_NAME).toBe(100);
  });

  it('EXPERIENCE_NAME max is 100', () => {
    expect(INPUT_LIMITS.EXPERIENCE_NAME).toBe(100);
  });

  it('OPERATOR_NAME max is 50', () => {
    expect(INPUT_LIMITS.OPERATOR_NAME).toBe(50);
  });

  it('NOTES max is 1000', () => {
    expect(INPUT_LIMITS.NOTES).toBe(1000);
  });

  it('PASSCODE max is 100', () => {
    expect(INPUT_LIMITS.PASSCODE).toBe(100);
  });
});

describe('sanitizeInput', () => {
  it('trims whitespace and slices to max length', () => {
    const long = 'a'.repeat(150);
    expect(sanitizeInput(long, 100)).toHaveLength(100);
  });

  it('returns trimmed value when under max length', () => {
    expect(sanitizeInput('  hello  ', 100)).toBe('hello');
  });

  it('empty string stays empty', () => {
    expect(sanitizeInput('', 100)).toBe('');
  });

  it('whitespace only yields empty string', () => {
    expect(sanitizeInput('   ', 100)).toBe('');
  });
});

describe('validateRequired', () => {
  it('valid string returns null', () => {
    expect(validateRequired('Pod A', 'Pod name', 100)).toBeNull();
  });

  it('empty string returns error', () => {
    expect(validateRequired('', 'Guest name', 100)).toBe('Guest name is required');
  });

  it('whitespace only returns error', () => {
    expect(validateRequired('   ', 'Guest name', 100)).toBe('Guest name is required');
  });

  it('value exceeding max length returns error', () => {
    const long = 'a'.repeat(101);
    expect(validateRequired(long, 'Pod name', 100)).toBe('Pod name must be 100 characters or less');
  });

  it('value at exactly max length passes', () => {
    const exact = 'a'.repeat(100);
    expect(validateRequired(exact, 'Pod name', 100)).toBeNull();
  });

  it('NOTES at exactly 1000 passes', () => {
    const notes = 'a'.repeat(1000);
    expect(validateRequired(notes, 'Notes', 1000)).toBeNull();
  });

  it('NOTES at 1001 exceeds limit', () => {
    const notes = 'a'.repeat(1001);
    expect(validateRequired(notes, 'Notes', 1000)).toBe('Notes must be 1000 characters or less');
  });

  it('OPERATOR_NAME at 50 passes', () => {
    const name = 'a'.repeat(50);
    expect(validateRequired(name, 'Operator name', 50)).toBeNull();
  });

  it('OPERATOR_NAME at 51 fails', () => {
    const name = 'a'.repeat(51);
    expect(validateRequired(name, 'Operator name', 50)).toBe('Operator name must be 50 characters or less');
  });

  it('EXPERIENCE_NAME at max (100) passes', () => {
    const name = 'a'.repeat(100);
    expect(validateRequired(name, 'Experience name', 100)).toBeNull();
  });
});
