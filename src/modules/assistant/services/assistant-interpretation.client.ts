import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const intents = ['SEARCH_TRIPS', 'VIEW_UPCOMING', 'VIEW_HISTORY'] as const;
const reasons = ['AMBIGUOUS_INTENT', 'AMBIGUOUS_PICKUP', 'AMBIGUOUS_DESTINATION', 'AMBIGUOUS_TIME'] as const;
export type AssistantIntent = typeof intents[number];
export type AssistantField = 'PICKUP' | 'DESTINATION' | 'DEPARTURE' | 'SEATS';

export interface AssistantDraftPatch {
  pickupText?: string;
  destinationText?: string;
  departureText?: string;
  seatsNeeded?: number;
  departureShiftMinutes?: number;
}

export interface InterpretationInput {
  text: string;
  vietnamNow: string;
  activeIntent?: AssistantIntent;
  pendingField?: AssistantField;
  draft?: AssistantDraftPatch;
}

export type InterpretationResult =
  | { status: 'INTERPRETED'; intent: AssistantIntent; patch: AssistantDraftPatch }
  | { status: 'AMBIGUOUS'; reason: typeof reasons[number] }
  | { status: 'OUT_OF_SCOPE' }
  | { status: 'UNAVAILABLE' };

const unavailable: InterpretationResult = { status: 'UNAVAILABLE' };
const boundedText = (value: unknown, max: number) =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const integer = (value: unknown, min: number, max: number) =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const checks: Record<keyof AssistantDraftPatch, (value: unknown) => boolean> = {
  pickupText: value => boundedText(value, 120),
  destinationText: value => boundedText(value, 120),
  departureText: value => boundedText(value, 100),
  seatsNeeded: value => integer(value, 1, 4),
  departureShiftMinutes: value => integer(value, -1440, 1440),
};

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readResult(value: unknown): InterpretationResult {
  if (!object(value)) return unavailable;
  const patch = value.patch ?? {};
  if (!object(patch)) return unavailable;
  if (!Object.entries(patch).every(([key, field]) =>
    Object.prototype.hasOwnProperty.call(checks, key) &&
    checks[key as keyof AssistantDraftPatch](field))) return unavailable;
  if (value.status === 'INTERPRETED' && value.reason === undefined) {
    const intent = intents.find(candidate => candidate === value.intent);
    if (intent && (intent === 'SEARCH_TRIPS' || Object.keys(patch).length === 0)) {
      return { status: 'INTERPRETED', intent, patch };
    }
  }
  if (value.intent !== undefined || Object.keys(patch).length > 0) return unavailable;
  if (value.status === 'AMBIGUOUS') {
    const reason = reasons.find(candidate => candidate === value.reason);
    if (reason) return { status: 'AMBIGUOUS', reason };
  }
  return value.status === 'OUT_OF_SCOPE' && value.reason === undefined
    ? { status: 'OUT_OF_SCOPE' } : unavailable;
}

@Injectable()
export class AssistantInterpretationClient {
  constructor(private readonly config: ConfigService) {}

  async interpret(input: InterpretationInput): Promise<InterpretationResult> {
    const base = this.config.get<string>('ASSISTANT_INTERPRETER_URL');
    const secret = this.config.get<string>('ASSISTANT_INTERNAL_SECRET');
    if (!base || !secret || secret.length < 32) return unavailable;
    try {
      const endpoint = new URL('/internal/v1/interpret', base);
      if (!['http:', 'https:'].includes(endpoint.protocol)) return unavailable;
      const response = await fetch(endpoint.href, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        headers: { 'content-type': 'application/json', 'x-assistant-service-key': secret },
        body: JSON.stringify(input),
      });
      return response.ok ? readResult(await response.json()) : unavailable;
    } catch {
      return unavailable;
    }
  }
}
