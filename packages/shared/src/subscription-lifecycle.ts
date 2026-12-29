/**
 * Subscription lifecycle derivation: pure decisions over a stored
 * subscription record (provider status + period/trial/grace timestamps).
 * Callers own billing and persistence; this only answers "what state is the
 * user in right now, and are they entitled?".
 *
 * An end timestamp is exclusive: at the exact `currentPeriodEnd` /
 * `trialEndsAt` / `graceEndsAt` instant the entitlement has ended.
 */

export type SubscriptionState =
  | 'trial' | 'active' | 'grace' | 'cancelled_active' | 'expired' | 'none';

export interface SubscriptionRecord {
  /**
   * Provider status, e.g. 'trialing' | 'active' | 'past_due' | 'cancelled'
   * | 'expired' | 'incomplete'. Unknown values fall back to the timestamps.
   */
  status?: string | null;
  trialEndsAt?: Date | string | number | null;
  currentPeriodEnd?: Date | string | number | null;
  cancelledAt?: Date | string | number | null;
  /** End of the payment-retry grace window (past-due but still entitled). */
  graceEndsAt?: Date | string | number | null;
}

function toTime(value: Date | string | number | null | undefined): number | null {
  if (value == null) return null;
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

/**
 * Derive the lifecycle state at `now`.
 *
 * Precedence: none (no record / free) > grace (past-due inside the grace
 * window) > cancelled_active (cancelled but paid/trial time remains) >
 * trial > active > expired. A record with status 'active'/'trialing' but
 * no end timestamp is treated as open-ended (e.g. a manual grant).
 */
export function deriveSubscriptionState(
  input: SubscriptionRecord | null | undefined,
  now: Date = new Date(),
): SubscriptionState {
  if (!input) return 'none';
  const status = (input.status ?? '').trim().toLowerCase();
  const nowMs = now.getTime();
  const trialEnd = toTime(input.trialEndsAt);
  const periodEnd = toTime(input.currentPeriodEnd);
  const graceEnd = toTime(input.graceEndsAt);
  const cancelled = input.cancelledAt != null
    || status === 'cancelled' || status === 'canceled';
  const accessEnd = Math.max(trialEnd ?? 0, periodEnd ?? 0) || null;

  if (!status && accessEnd === null && graceEnd === null && !cancelled) return 'none';
  if (status === 'none' || status === 'free') return 'none';

  // Past-due inside the grace window stays entitled, even if the paid
  // period has already ended.
  if (graceEnd !== null && graceEnd > nowMs
    && (status === 'past_due' || status === 'grace'
      || (periodEnd !== null && periodEnd <= nowMs))) {
    return 'grace';
  }

  if (cancelled) {
    return accessEnd !== null && accessEnd > nowMs ? 'cancelled_active' : 'expired';
  }
  if (status === 'trialing' || status === 'trial') {
    if (trialEnd === null) return 'trial';
    if (trialEnd > nowMs) return 'trial';
    // Trial over: fall through to the paid period, if any.
    return periodEnd !== null && periodEnd > nowMs ? 'active' : 'expired';
  }
  if (status === 'expired' || status === 'incomplete_expired') return 'expired';
  if (periodEnd !== null) return periodEnd > nowMs ? 'active' : 'expired';
  if (trialEnd !== null) return trialEnd > nowMs ? 'trial' : 'expired';
  if (status === 'active' || status === 'past_due') return 'active';
  return 'expired';
}

/** Whether a derived state grants premium entitlement. */
export function isEntitled(state: SubscriptionState): boolean {
  return state === 'trial' || state === 'active'
    || state === 'grace' || state === 'cancelled_active';
}

/** Convenience: derive the state and check entitlement in one call. */
export function isSubscriptionEntitled(
  input: SubscriptionRecord | null | undefined,
  now: Date = new Date(),
): boolean {
  return isEntitled(deriveSubscriptionState(input, now));
}

/**
 * Next instant money moves or access converts: trial end while trialling,
 * otherwise the current period end. Null when cancelled (no renewal),
 * expired/none, or no future end timestamp is known.
 */
export function nextRenewalAt(
  input: SubscriptionRecord | null | undefined,
  now: Date = new Date(),
): Date | null {
  const state = deriveSubscriptionState(input, now);
  if (!input || state === 'none' || state === 'expired' || state === 'cancelled_active') {
    return null;
  }
  const candidate = state === 'trial' ? toTime(input.trialEndsAt) : toTime(input.currentPeriodEnd);
  return candidate !== null && candidate > now.getTime() ? new Date(candidate) : null;
}

/** Whole days until the next renewal (rounded up), or null if none. */
export function daysUntilRenewal(
  input: SubscriptionRecord | null | undefined,
  now: Date = new Date(),
): number | null {
  const renewal = nextRenewalAt(input, now);
  if (!renewal) return null;
  return Math.ceil((renewal.getTime() - now.getTime()) / 86_400_000);
}

/** When to send a renewal reminder `leadDays` before the next renewal. */
export function renewalReminderAt(
  input: SubscriptionRecord | null | undefined,
  leadDays = 3,
  now: Date = new Date(),
): Date | null {
  const renewal = nextRenewalAt(input, now);
  if (!renewal) return null;
  return new Date(renewal.getTime() - Math.max(0, leadDays) * 86_400_000);
}

/** True when `now` is inside the reminder window before the next renewal. */
export function isRenewalReminderDue(
  input: SubscriptionRecord | null | undefined,
  now: Date = new Date(),
  leadDays = 3,
): boolean {
  const reminder = renewalReminderAt(input, leadDays, now);
  const renewal = nextRenewalAt(input, now);
  return reminder !== null && renewal !== null
    && now.getTime() >= reminder.getTime() && now.getTime() < renewal.getTime();
}
