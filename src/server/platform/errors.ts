/**
 * Classified failures for every external provider. Responsibility: let callers decide between
 * retrying, falling back and giving up without parsing messages.
 * Public: ProviderError, RateLimitError, ProviderTimeoutError, ProviderNotConfiguredError.
 */
export class ProviderError extends Error {
  readonly code: string;
  readonly isRetryable: boolean;

  constructor(code: string, message: string, isRetryable: boolean) {
    super(message);
    this.code = code;
    this.isRetryable = isRetryable;
  }
}

export class RateLimitError extends ProviderError {
  readonly retryAfterSeconds: number;

  constructor(message: string, retryAfterSeconds: number) {
    super("rate_limited", message, true);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class ProviderTimeoutError extends ProviderError {
  constructor(message: string) {
    super("timeout", message, true);
  }
}

export class ProviderNotConfiguredError extends ProviderError {
  constructor(provider: string) {
    super("not_configured", `Real adapter for ${provider} is not available`, false);
  }
}
