import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AssistantUsageService } from './assistant-usage.service';

const intents = ['SEARCH_TRIPS', 'VIEW_UPCOMING', 'VIEW_HISTORY', 'VIEW_RECURRING', 'APP_HELP', 'RESULT_DETAILS', 'PUBLISH_TRIP', 'DRIVER_SUMMARY'] as const;
const resultFields = ['PICKUP', 'TIME', 'DIFFERENCE'] as const;
export type AssistantResultQuestion = { number?: number; fields: (typeof resultFields[number])[] };
const helpTopics = ['OVERVIEW', 'BOOKING', 'APPROVAL', 'RECURRING', 'COST_SHARING', 'PLATFORM_FEE',
  'SEARCH_RADIUS', 'STOP_WAIT', 'DEPARTURE_LEAD', 'DRIVER_ONBOARDING', 'DRIVER_PUBLISHING',
  'DRIVER_FEE_BALANCE', 'DRIVER_FEE_TOPUP', 'UNKNOWN'] as const;
export type AssistantHelpTopic = typeof helpTopics[number];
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
  publicationDraft?: PublicationPatch;
  currentResults?: { number: number; pickupTime: string; driverName?: string }[];
  recentUserTurns?: string[];
  lastDiscussedResult?: number;
}

export interface PublicationPatch {
  origin?: string;
  destination?: string;
  departure?: string;
  vehicle?: string;
  seats?: number;
  rate?: number;
  approval?: 'MANUAL' | 'AUTOMATIC';
  luggage?: 'NONE' | 'SMALL' | 'MEDIUM' | 'LARGE';
  notes?: string;
}

export type InterpretationResult =
  | { status: 'INTERPRETED'; intent: Exclude<AssistantIntent, 'APP_HELP' | 'RESULT_DETAILS'>; patch: AssistantDraftPatch; publicationPatch?: PublicationPatch }
  | { status: 'INTERPRETED'; intent: 'RESULT_DETAILS'; resultQuestion: AssistantResultQuestion }
  | { status: 'INTERPRETED'; intent: 'APP_HELP'; helpTopic: AssistantHelpTopic }
  | { status: 'AMBIGUOUS'; reason: typeof reasons[number]; patch?: AssistantDraftPatch }
  | { status: 'OUT_OF_SCOPE'; scopeReply?: string }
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
  if (value.scopeReply !== undefined && (value.status !== 'OUT_OF_SCOPE' || !boundedText(value.scopeReply, 320))) return unavailable;
  const patch = value.patch ?? {};
  if (!object(patch)) return unavailable;
  const publicationPatch = value.publicationPatch;
  if (publicationPatch !== undefined && publicationPatch !== null) {
    const publicationChecks: Record<keyof PublicationPatch, (field: unknown) => boolean> = {
      origin: field => boundedText(field, 120),
      destination: field => boundedText(field, 120),
      departure: field => typeof field === 'string' && /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/.test(field),
      vehicle: field => boundedText(field, 120),
      seats: field => integer(field, 1, 8),
      rate: field => integer(field, 1, 1000000),
      approval: field => field === 'MANUAL' || field === 'AUTOMATIC',
      luggage: field => ['NONE', 'SMALL', 'MEDIUM', 'LARGE'].some(choice => field === choice),
      notes: field => boundedText(field, 500),
    };
    if (value.status !== 'INTERPRETED' || value.intent !== 'PUBLISH_TRIP' || !object(publicationPatch) ||
        !Object.entries(publicationPatch).every(([key, field]) => field === null ||
          (Object.prototype.hasOwnProperty.call(publicationChecks, key) &&
          publicationChecks[key as keyof PublicationPatch](field)))) return unavailable;
  }
  if (!Object.entries(patch).every(([key, field]) =>
    Object.prototype.hasOwnProperty.call(checks, key) &&
    checks[key as keyof AssistantDraftPatch](field))) return unavailable;
  if (value.status === 'INTERPRETED' && value.reason === undefined) {
    const intent = intents.find(candidate => candidate === value.intent);
    if (intent === 'RESULT_DETAILS') {
      const query = value.resultQuestion;
      if (!object(query) || value.helpTopic !== undefined || Object.keys(patch).length ||
          !Array.isArray(query.fields) || query.fields.length < 1 || query.fields.length > 3 ||
          !query.fields.every(field => resultFields.some(allowed => allowed === field)) ||
          (query.number !== undefined && !integer(query.number, 1, 10))) return unavailable;
      return { status: 'INTERPRETED', intent, resultQuestion: {
        number: query.number as number | undefined, fields: query.fields,
      } };
    }
    if (value.resultQuestion !== undefined) return unavailable;
    if (intent === 'APP_HELP') {
      const helpTopic = helpTopics.find(topic => topic === value.helpTopic);
      return helpTopic && Object.keys(patch).length === 0
        ? { status: 'INTERPRETED', intent, helpTopic } : unavailable;
    }
    if (value.helpTopic !== undefined) return unavailable;
    if (intent && (intent === 'SEARCH_TRIPS' || Object.keys(patch).length === 0)) {
      return { status: 'INTERPRETED', intent, patch, publicationPatch: publicationPatch as PublicationPatch | undefined };
    }
  }
  if (value.intent !== undefined || value.helpTopic !== undefined || value.resultQuestion !== undefined) return unavailable;
  if (value.status === 'AMBIGUOUS') {
    const reason = reasons.find(candidate => candidate === value.reason);
    if (reason && Object.keys(patch).length === 0) return { status: 'AMBIGUOUS', reason };
    if (reason && reason !== 'AMBIGUOUS_INTENT') return { status: 'AMBIGUOUS', reason, patch };
  }
  if (Object.keys(patch).length > 0) return unavailable;
  return value.status === 'OUT_OF_SCOPE' && value.reason === undefined
    ? { status: 'OUT_OF_SCOPE', ...(typeof value.scopeReply === 'string' ? { scopeReply: value.scopeReply.trim() } : {}) } : unavailable;
}

@Injectable()
export class AssistantInterpretationClient {
  private readonly logger = new Logger(AssistantInterpretationClient.name);

  constructor(private readonly config: ConfigService, private readonly usage: AssistantUsageService) {}

  async interpret(input: InterpretationInput): Promise<InterpretationResult> {
    const startedAt = Date.now();
    const base = this.config.get<string>('ASSISTANT_INTERPRETER_URL');
    const secret = this.config.get<string>('ASSISTANT_INTERNAL_SECRET');
    if (!base || !secret || secret.length < 32) {
      this.logger.warn('Assistant interpreter configuration is missing or invalid');
      await this.usage.record(null, false, Date.now() - startedAt);
      return unavailable;
    }
    let usageHeader: string | null = null;
    let success = false;
    try {
      const endpoint = new URL('/internal/v1/interpret', base);
      if (!['http:', 'https:'].includes(endpoint.protocol)) return unavailable;
      const response = await fetch(endpoint.href, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(24000),
        headers: { 'content-type': 'application/json', 'x-assistant-service-key': secret },
        body: JSON.stringify(input),
      });
      usageHeader = response.headers.get('x-assistant-usage');
      if (!response.ok) {
        this.logger.warn(`Assistant interpreter returned HTTP ${response.status}`);
        return unavailable;
      }
      const result = readResult(await response.json());
      success = result.status !== 'UNAVAILABLE';
      if (result.status === 'UNAVAILABLE') this.logger.warn('Assistant interpreter returned an unavailable or invalid result');
      return result;
    } catch (error) {
      const cause = error instanceof Error ? (error as Error & { cause?: NodeJS.ErrnoException }).cause : undefined;
      this.logger.warn(`Assistant interpreter request failed (${cause?.code ?? (error instanceof Error ? error.name : 'unknown')})`);
      return unavailable;
    } finally {
      await this.usage.record(usageHeader, success, Date.now() - startedAt);
    }
  }
}
