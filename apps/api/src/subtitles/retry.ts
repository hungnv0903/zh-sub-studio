export interface RetryOptions {
  maxRetries: number;
  baseDelayMs: number;
}

function getHttpStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }

  const record = error as Record<string, unknown>;
  if (typeof record.status === 'number') {
    return record.status;
  }
  if (typeof record.statusCode === 'number') {
    return record.statusCode;
  }
  if (typeof record.code === 'number') {
    return record.code;
  }
  return undefined;
}

export function isDailyQuotaExceededError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return /(requests per day|per day on free tier|daily.*limit|retry in \d+h|GenerateRequestsPerDay)/i.test(
    error.message,
  );
}

export function isRetryableGenAiError(error: unknown): boolean {
  if (isDailyQuotaExceededError(error)) {
    return false;
  }

  const status = getHttpStatus(error);
  if (status === 429 || status === 503) {
    return true;
  }

  if (error instanceof Error) {
    return /\b(429|503|rate limit|resource_exhausted|overloaded|unavailable)\b/i.test(
      error.message,
    );
  }

  return false;
}

export function isFallbackEligibleGenAiError(error: unknown): boolean {
  if (isDailyQuotaExceededError(error)) {
    return true;
  }

  const status = getHttpStatus(error);
  if (status === 429 || status === 503 || status === 500 || status === 404) {
    return true;
  }

  if (error instanceof Error) {
    return /\b(429|503|500|404|rate limit|resource_exhausted|quota|overloaded|unavailable|timeout|timed out|aborted)\b/i.test(
      error.message,
    );
  }

  return false;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withExponentialBackoff<T>(
  operation: () => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  let attempt = 0;

  while (true) {
    try {
      return await operation();
    } catch (error: unknown) {
      if (attempt >= options.maxRetries || !isRetryableGenAiError(error)) {
        throw error;
      }

      const delayMs = options.baseDelayMs * 2 ** attempt;
      attempt++;
      await sleep(delayMs);
    }
  }
}
