import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { RedisService } from '../../../core/redis/redis.service';
import type { AssistantDraftPatch, AssistantField, AssistantIntent } from './assistant-interpretation.client';
import type { AssistantSearchState } from './assistant-search.service';
import type { AssistantBookingReadState } from './assistant-booking-read.service';
import type { AssistantDestination } from './assistant-driver-read.service';
import type { PublicationDraft } from './assistant-publication.service';
import type { AssistantPublicationPreview } from '../assistant-chat.dto';

const ttl = 1800;
const claimTurn = `
local raw = redis.call('GET', KEYS[1])
if not raw then return {'EXPIRED'} end
local s = cjson.decode(raw)
if s.id ~= ARGV[1] then return {'EXPIRED'} end
local previous = s.processed[ARGV[2]]
if previous then
  if previous.fingerprint ~= ARGV[3] then return {'CONFLICT'} end
  return {'REPLAY', raw, previous.reply}
end
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
if s.claim and s.claim.deadline > now then
  if s.claim.id == ARGV[2] and s.claim.fingerprint ~= ARGV[3] then return {'CONFLICT'} end
  return {'PROCESSING'}
end
local rateId = ARGV[1] .. ':' .. ARGV[2]
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', now - 60000)
if not redis.call('ZSCORE', KEYS[2], rateId) then
  if redis.call('ZCARD', KEYS[2]) >= 10 then
    local oldest = redis.call('ZRANGE', KEYS[2], 0, 0, 'WITHSCORES')
    return {'LIMITED', math.max(1, math.ceil((oldest[2] + 60000 - now) / 1000))}
  end
  redis.call('ZADD', KEYS[2], now, rateId)
  redis.call('EXPIRE', KEYS[2], 60)
end
if s.claim and s.claim.id == ARGV[2] and s.claim.fingerprint ~= ARGV[3] then return {'CONFLICT'} end
s.claim = {id = ARGV[2], fingerprint = ARGV[3], token = ARGV[4], deadline = now + 45000}
local updated = cjson.encode(s)
redis.call('SET', KEYS[1], updated, 'EX', ARGV[5])
return {'CLAIMED', updated}
`;

const finishTurn = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local s = cjson.decode(raw)
if s.id ~= ARGV[1] or not s.claim or s.claim.token ~= ARGV[2] then return 0 end
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
if s.claim.deadline <= now then return 0 end
redis.call('SET', KEYS[1], ARGV[3], 'EX', ARGV[4])
return 1
`;

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

export interface AssistantSession {
  lastSubstantiveReply?: string;
  publicationDraft?: PublicationDraft;
  publicationPreview?: AssistantPublicationPreview;
  destination?: AssistantDestination;
  chooseTripRole?: boolean;
  id: string;
  messages: AssistantMessage[];
  draft: AssistantDraftPatch;
  search?: AssistantSearchState;
  bookingRead?: AssistantBookingReadState;
  intent?: AssistantIntent;
  pendingField?: AssistantField;
  processed: Record<string, { fingerprint: string; reply: string }>;
}

type RejectedClaim = { kind: 'EXPIRED' | 'CONFLICT' | 'PROCESSING' } | { kind: 'LIMITED'; retryAfter: number };
type Claim =
  | { kind: 'CLAIMED'; session: AssistantSession; token: string; fingerprint: string }
  | { kind: 'REPLAY'; session: AssistantSession; reply: string }
  | RejectedClaim;

@Injectable()
export class AssistantSessionService {
  constructor(private readonly redis: RedisService) {}

  private key(owner: string) {
    return `assistant:v2:{${owner}}:session`;
  }

  private async access<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch {
      throw new ServiceUnavailableException('Trợ lý AI hiện chưa khả dụng.');
    }
  }

  async open(owner: string): Promise<AssistantSession> {
    const session: AssistantSession = { id: randomUUID(), messages: [], draft: {}, processed: {} };
    await this.access(() => this.redis.setJsonStrict(this.key(owner), session, ttl));
    return session;
  }

  async get(owner: string, id: string): Promise<AssistantSession> {
    const session = await this.access(() => this.redis.getJsonStrict<AssistantSession>(this.key(owner)));
    if (session?.id !== id) throw new NotFoundException('Phiên trò chuyện đã kết thúc.');
    return this.normalize(session);
  }

  async claim(owner: string, id: string, messageId: string, fingerprintInput: string): Promise<Claim> {
    const token = randomUUID();
    const fingerprint = createHash('sha256').update(fingerprintInput).digest('hex');
    const result = await this.access(() => this.redis.evalStrict(
      claimTurn, [this.key(owner), `assistant:v2:{${owner}}:rate`],
      [id, messageId, fingerprint, token, String(ttl)],
    )) as [string, string | number, string?];
    const [kind, value, reply] = result;
    if (kind === 'CLAIMED') return { kind, session: this.normalize(JSON.parse(String(value))), token, fingerprint };
    if (kind === 'REPLAY') return { kind, session: this.normalize(JSON.parse(String(value))), reply };
    if (kind === 'LIMITED') return { kind, retryAfter: Number(value) };
    if (kind === 'EXPIRED' || kind === 'CONFLICT' || kind === 'PROCESSING') return { kind };
    throw new ServiceUnavailableException('Trợ lý AI hiện chưa khả dụng.');
  }

  async finish(owner: string, session: AssistantSession, token: string): Promise<boolean> {
    return (await this.access(() => this.redis.evalStrict(
      finishTurn, [this.key(owner)], [session.id, token, JSON.stringify(session), String(ttl)],
    ))) === 1;
  }

  private normalize(session: AssistantSession): AssistantSession {
    const preview = session.publicationPreview;
    if (preview) {
      if (!Array.isArray(preview.waypoints)) preview.waypoints = [];
      preview.departureTime = new Date(preview.departureTime);
      preview.estimatedArrivalTime = new Date(preview.estimatedArrivalTime);
      preview.stops = preview.stops.map((stop) => ({
        ...stop, plannedArrivalTime: new Date(stop.plannedArrivalTime),
        plannedDepartureTime: new Date(stop.plannedDepartureTime),
      }));
    }
    return {
      id: session.id,
      messages: Array.isArray(session.messages) ? session.messages : [],
      lastSubstantiveReply: session.lastSubstantiveReply,
      draft: session.draft,
      intent: session.intent,
      pendingField: session.pendingField,
      processed: session.processed,
      search: session.search,
      bookingRead: session.bookingRead,
      destination: session.destination,
      publicationDraft: session.publicationDraft,
      publicationPreview: session.publicationPreview,
      chooseTripRole: session.chooseTripRole,
    };
  }
}
