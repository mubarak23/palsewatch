const DAY_MS = 86_400_000;

/** Spec §7.4: alert once each at 14, 7 and 1 days left. */
export const SSL_ALERT_THRESHOLDS = [14, 7, 1] as const;

/** Whole days until expiry, rounded down; negative once expired. */
export const sslDaysLeft = (expiresAt: Date, now: Date) =>
  Math.floor((expiresAt.getTime() - now.getTime()) / DAY_MS);

/** The lowest threshold reached (3 days left → 7), or null with more than 14 days left. */
export function sslThreshold(daysLeft: number): number | null {
  let reached: number | null = null;
  for (const t of SSL_ALERT_THRESHOLDS) if (daysLeft <= t) reached = t;
  return reached;
}

export interface SslPlan {
  /** New `ssl_alerted_threshold`. */
  alertedThreshold: number | null;
  /** Alert to send now, if any. */
  alert: { threshold: number; daysLeft: number } | null;
}

/**
 * What a fresh certificate reading means. Each threshold alerts at most once; a certificate
 * first seen close to expiry sends only the lowest threshold reached (not 14, 7 and 1 at once).
 * A later expiry date (renewal) or more than 14 days left clears the history, so the next
 * certificate is alerted again.
 */
export function planSslAlert(input: {
  expiresAt: Date;
  previousExpiresAt: Date | null;
  alertedThreshold: number | null;
  now: Date;
}): SslPlan {
  const renewed = input.previousExpiresAt !== null && input.expiresAt > input.previousExpiresAt;
  const alerted = renewed ? null : input.alertedThreshold;
  const daysLeft = sslDaysLeft(input.expiresAt, input.now);
  const threshold = sslThreshold(daysLeft);

  if (threshold === null) return { alertedThreshold: null, alert: null };
  if (alerted !== null && threshold >= alerted) return { alertedThreshold: alerted, alert: null };
  return { alertedThreshold: threshold, alert: { threshold, daysLeft } };
}
