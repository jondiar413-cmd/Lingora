import { Injectable } from '@nestjs/common';

/**
 * In-process Prometheus metrics (text exposition format, no extra deps).
 *
 * HONEST LIMITS:
 *  - Counters live in this process only: they reset on restart and are NOT
 *    aggregated across API instances. Prometheus scrapes each instance and
 *    `sum(rate(...))` across them; that is the intended aggregation point.
 *  - `lingora_queue_depth` is derived from real enqueue/complete counters in
 *    this process. BullMQ workers do not report completion back yet (there
 *    is no worker entrypoint), so until they call recordQueueCompleted() the
 *    gauge is an upper bound ("enqueued here, not yet known complete"), not
 *    a live Redis queue length. It is labelled as such in HELP text.
 *  - AI counters are incremented by the AI gateway when a provider call is
 *    persisted (recordAiUsage) and by the HTTP interceptor for AI/speech
 *    route requests. No user ids or content ever become label values.
 */

const LATENCY_BUCKETS_SECONDS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

function labelKey(labels: Record<string, string>): string {
  return Object.keys(labels)
    .sort()
    .map((k) => `${k}="${labels[k].replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`)
    .join(',');
}

/** Normalise a route for use as a label: collapse ids to `:id` (cardinality!). */
export function normalizeRoute(path: string): string {
  return path
    .split('?')[0]
    .replace(/\/api\/v1/, '')
    .split('/')
    .map((seg) =>
      /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(seg) || /^c[a-z0-9]{20,}$/i.test(seg) || /^\d+$/.test(seg)
        ? ':id'
        : seg,
    )
    .join('/') || '/';
}

interface Histogram {
  buckets: number[];
  sum: number;
  count: number;
}

@Injectable()
export class MetricsService {
  private readonly startedAt = Date.now();
  private readonly counters = new Map<string, number>();
  private readonly histograms = new Map<string, Histogram>();
  private readonly queueEnqueued = new Map<string, number>();
  private readonly queueCompleted = new Map<string, number>();
  private readonly queueDropped = new Map<string, number>();

  private inc(map: Map<string, number>, key: string, by = 1): void {
    map.set(key, (map.get(key) ?? 0) + by);
  }

  recordHttpRequest(method: string, route: string, status: number, durationSeconds: number): void {
    const labels = { method: method.toUpperCase(), route: normalizeRoute(route), status: String(status) };
    this.inc(this.counters, `lingora_http_requests_total{${labelKey(labels)}}`);
    const hKey = `lingora_http_request_duration_seconds{${labelKey({ method: labels.method, route: labels.route })}}`;
    let hist = this.histograms.get(hKey);
    if (!hist) {
      hist = { buckets: LATENCY_BUCKETS_SECONDS.map(() => 0), sum: 0, count: 0 };
      this.histograms.set(hKey, hist);
    }
    LATENCY_BUCKETS_SECONDS.forEach((bound, i) => {
      if (durationSeconds <= bound) hist!.buckets[i] += 1;
    });
    hist.sum += durationSeconds;
    hist.count += 1;
  }

  /** One persisted provider call (chat/feedback/stt/tts) with token counts. */
  recordAiUsage(feature: string, inputTokens = 0, outputTokens = 0): void {
    const safeFeature = /^[a-z0-9-]{1,40}$/i.test(feature) ? feature : 'other';
    this.inc(this.counters, `lingora_ai_requests_total{${labelKey({ feature: safeFeature })}}`);
    if (inputTokens > 0) {
      this.inc(this.counters, `lingora_ai_tokens_total{${labelKey({ feature: safeFeature, direction: 'input' })}}`, inputTokens);
    }
    if (outputTokens > 0) {
      this.inc(this.counters, `lingora_ai_tokens_total{${labelKey({ feature: safeFeature, direction: 'output' })}}`, outputTokens);
    }
  }

  recordQueueEnqueued(queue: string): void {
    this.inc(this.queueEnqueued, queue);
  }

  /** Workers must call this when a job finishes; see class doc for limits. */
  recordQueueCompleted(queue: string): void {
    this.inc(this.queueCompleted, queue);
  }

  /** Job dropped because REDIS_URL is unset (never silently pretended sent). */
  recordQueueDropped(queue: string): void {
    this.inc(this.queueDropped, queue);
  }

  queueDepth(queue: string): number {
    return Math.max(0, (this.queueEnqueued.get(queue) ?? 0) - (this.queueCompleted.get(queue) ?? 0));
  }

  /** Test hook / graceful-restart accounting. */
  reset(): void {
    this.counters.clear();
    this.histograms.clear();
    this.queueEnqueued.clear();
    this.queueCompleted.clear();
    this.queueDropped.clear();
  }

  renderPrometheus(): string {
    const lines: string[] = [];
    const seenFamilies = new Set<string>();
    const family = (name: string, help: string, type: string) => {
      if (seenFamilies.has(name)) return;
      seenFamilies.add(name);
      lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`);
    };

    family('lingora_http_requests_total', 'HTTP requests handled by this API process.', 'counter');
    family('lingora_http_request_duration_seconds', 'HTTP request latency in seconds.', 'histogram');
    family('lingora_ai_requests_total', 'Persisted AI/speech provider calls by feature.', 'counter');
    family('lingora_ai_tokens_total', 'AI tokens by feature and direction.', 'counter');

    for (const [series, value] of [...this.counters.entries()].sort()) {
      lines.push(`${series} ${value}`);
    }
    for (const [series, hist] of [...this.histograms.entries()].sort()) {
      const base = series.slice(0, series.indexOf('{'));
      const labels = series.slice(series.indexOf('{') + 1, -1);
      LATENCY_BUCKETS_SECONDS.forEach((bound, i) => {
        lines.push(`${base}_bucket{${labels},le="${bound}"} ${hist.buckets[i]}`);
      });
      lines.push(`${base}_bucket{${labels},le="+Inf"} ${hist.count}`);
      lines.push(`${base}_sum{${labels}} ${hist.sum.toFixed(6)}`);
      lines.push(`${base}_count{${labels}} ${hist.count}`);
    }

    const queues = new Set([
      ...this.queueEnqueued.keys(),
      ...this.queueCompleted.keys(),
      ...this.queueDropped.keys(),
    ]);
    family('lingora_queue_jobs_enqueued_total', 'Jobs enqueued by this process.', 'counter');
    family('lingora_queue_jobs_dropped_total', 'Jobs dropped because REDIS_URL is unset.', 'counter');
    family(
      'lingora_queue_depth',
      'Enqueued minus worker-reported completions in this process (upper bound until workers report; not a live Redis length).',
      'gauge',
    );
    for (const queue of [...queues].sort()) {
      const labels = labelKey({ queue });
      lines.push(`lingora_queue_jobs_enqueued_total{${labels}} ${this.queueEnqueued.get(queue) ?? 0}`);
      lines.push(`lingora_queue_jobs_dropped_total{${labels}} ${this.queueDropped.get(queue) ?? 0}`);
      lines.push(`lingora_queue_depth{${labels}} ${this.queueDepth(queue)}`);
    }

    family('lingora_process_uptime_seconds', 'Seconds since this API process started.', 'gauge');
    lines.push(`lingora_process_uptime_seconds ${((Date.now() - this.startedAt) / 1000).toFixed(3)}`);
    family('lingora_process_memory_rss_bytes', 'Resident set size of this API process.', 'gauge');
    lines.push(`lingora_process_memory_rss_bytes ${process.memoryUsage().rss}`);
    return `${lines.join('\n')}\n`;
  }
}
