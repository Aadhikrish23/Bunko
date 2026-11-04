import { test, expect } from '@playwright/test';
import { validationMessage } from './validation-message';

const validation = (field: string, issue: string) => ({ code: 'VALIDATION_ERROR', details: [{ field, issue }] });

test.describe('validationMessage (R13-06)', () => {
  test('names the field and the problem instead of "Request failed validation"', () => {
    expect(validationMessage(validation('displayName', 'String must contain at least 1 character(s)'))).toBe("Display name can't be empty.");
    expect(validationMessage(validation('name', 'String must contain at most 80 character(s)'))).toBe('Name must be 80 characters or fewer.');
  });

  test('other issues keep their own wording', () => {
    expect(validationMessage(validation('email', 'Invalid email'))).toBe('Email: Invalid email.');
  });

  test('anything that is not a validation error is left to the caller', () => {
    expect(validationMessage({ code: 'CONFLICT' })).toBeNull();
    expect(validationMessage({ code: 'VALIDATION_ERROR', details: [] })).toBeNull();
  });
});
