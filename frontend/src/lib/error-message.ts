import { ApiError } from './api/client';
import { validationMessage } from './validation-message';

export function errorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (error instanceof ApiError) {
    return validationMessage(error) ?? (error.message || fallback);
  }
  if (error instanceof Error) {
    return error.message || fallback;
  }
  return fallback;
}
