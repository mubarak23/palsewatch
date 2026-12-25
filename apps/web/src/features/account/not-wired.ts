import { ApiError } from '@/lib/api-client';

/**
 * Placeholder submit handler used until the account forms are wired to the API.
 * Shows `message` in the form's error alert. Delete this file once both cards are wired.
 */
export function notWired(message: string): () => Promise<never> {
  return () => Promise.reject(new ApiError(0, message));
}
