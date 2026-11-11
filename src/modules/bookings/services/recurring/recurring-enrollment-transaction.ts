import { ConflictException } from '@nestjs/common';
import { createHash } from 'crypto';
import { EntityManager } from 'typeorm';
import { RecurringTripEnrollment } from '../../entities/recurring-trip-enrollment.entity';
import { RecurringTripEnrollmentChange } from '../../entities/recurring-trip-enrollment-change.entity';

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object' && !(value instanceof Date))
    return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,v])=>[key,canonical(v)]));
  return value;
}
export function enrollmentFingerprint(operation: string, input: unknown): string {
  return createHash('sha256').update(JSON.stringify(canonical({operation,input}))).digest('hex');
}
export async function lockEnrollmentRequest(manager: EntityManager, actorId: string, requestId: string): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`recurring-enrollment-request:${actorId}:${requestId}`]);
}
export async function enrollmentReplay(manager: EntityManager, actorId: string, requestId: string, fingerprint: string): Promise<RecurringTripEnrollment | null> {
  const row = await manager.findOneBy(RecurringTripEnrollmentChange,{actorId,clientRequestId:requestId});
  if (!row) return null;
  if (row.fingerprint !== fingerprint) throw new ConflictException('Mã yêu cầu đã dùng cho thay đổi khác.');
  const result = manager.create(RecurringTripEnrollment,row.result as unknown as RecurringTripEnrollment);
  for (const key of ['createdAt','updatedAt','approvedAt','stoppedAt'] as const)
    if(result[key]) result[key]=new Date(result[key]);
  return result;
}
export async function recordEnrollmentChange(manager: EntityManager, actorId: string, requestId: string, fingerprint: string,
  operation: string, before: RecurringTripEnrollment | null, after: RecurringTripEnrollment,decision?:Record<string,unknown>): Promise<void> {
  await manager.save(RecurringTripEnrollmentChange,manager.create(RecurringTripEnrollmentChange,{
    enrollmentId:after.id,actorId,clientRequestId:requestId,fingerprint,operation,
    beforeValues: before ? JSON.parse(JSON.stringify(before)) : null,
    afterValues:{...JSON.parse(JSON.stringify(after)),...(decision?{decision}:{})},result:JSON.parse(JSON.stringify(after)),
  }));
}
