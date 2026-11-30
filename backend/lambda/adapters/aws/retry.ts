/**
 * Retries for the AWS calls a long pass makes many of at once. Adaptive mode
 * slows the client down by itself when the service throttles, so a pass can
 * run wide without tripping the API's rate limits; the attempts are enough
 * to ride out a burst of throttling.
 */
export const ADAPTIVE_RETRY = { retryMode: 'adaptive', maxAttempts: 10 } as const;
