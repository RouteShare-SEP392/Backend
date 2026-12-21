import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';

function tokenCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 2147483647 ? value : null;
}

export function readUsage(header: string | null, pricing: string | undefined) {
  const unknown = { source: 'unknown', model: null, input: null, output: null, cached: null, cost: null };
  try {
    const data = JSON.parse(header ?? '{}');
    if (data.source === 'local') return { ...unknown, source: 'local', input: 0, output: 0, cached: 0, cost: 0 };
    if (data.source !== 'model') return unknown;
    const model = typeof data.model === 'string' && data.model.length <= 200 ? data.model : null;
    const input = tokenCount(data.inputTokens), output = tokenCount(data.outputTokens);
    const reportedCached = tokenCount(data.cachedInputTokens);
    const cached = reportedCached !== null && input !== null && reportedCached <= input ? reportedCached : null;
    let cost: number | null = null;
    try {
      const rates = JSON.parse(pricing ?? '{}');
      const rate = model && Object.prototype.hasOwnProperty.call(rates, model) ? rates[model] : null;
      const valid = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1000000;
      if (rate && input !== null && output !== null && valid(rate.input) && valid(rate.output)) {
        const cachedRate = rate.cachedInput ?? rate.input;
        if (valid(cachedRate) && (cached !== null || cachedRate === rate.input)) {
          cost = ((input - (cached ?? 0)) * rate.input + (cached ?? 0) * cachedRate + output * rate.output) / 1e6;
        }
      }
    } catch { /* Invalid pricing must not discard token evidence. */ }
    return { source: 'model', model, input, output, cached, cost };
  } catch { return unknown; }
}

@Injectable()
export class AssistantUsageService {
  private readonly logger = new Logger(AssistantUsageService.name);
  constructor(private readonly db: DataSource, private readonly config: ConfigService) {}

  async record(header: string | null, success: boolean, latencyMs: number) {
    const usage = readUsage(header, this.config.get<string>('ASSISTANT_PRICING_USD_PER_MILLION'));
    try {
      await this.db.query(`INSERT INTO assistant_usage
        (source, model, success, input_tokens, output_tokens, cached_input_tokens, cost_usd, latency_ms)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [usage.source, usage.model, success, usage.input, usage.output, usage.cached, usage.cost, latencyMs]);
    } catch { this.logger.warn('Unable to record assistant usage'); }
  }

  overview(days: number) {
    if (!Number.isInteger(days) || days < 1 || days > 90) throw new BadRequestException('Khoảng thời gian không hợp lệ.');
    return this.db.query(`SELECT (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text AS date,
      source, model, count(*)::float8 AS requests,
      count(*) FILTER (WHERE NOT success)::float8 AS failures,
      coalesce(sum(input_tokens),0)::float8 AS "inputTokens",
      coalesce(sum(output_tokens),0)::float8 AS "outputTokens",
      count(*) FILTER (WHERE input_tokens IS NULL OR output_tokens IS NULL)::float8 AS "unknownTokens",
      count(*) FILTER (WHERE cost_usd IS NULL)::float8 AS "unknownCost",
      coalesce(sum(cost_usd),0)::float8 AS "costUsd",
      sum(latency_ms)::float8 AS "latencyMs"
      FROM assistant_usage
      WHERE created_at >= (((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - ($1::int - 1))::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
      GROUP BY 1,2,3 ORDER BY 1 DESC,2,3`, [days]);
  }
}
