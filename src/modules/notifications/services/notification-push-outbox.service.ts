import { isDocumentReviewNotice } from '../../drivers/document-review-notice';
import { notificationSubject } from "../notification-subject";
import { recurringInvitationIsCurrent } from './recurring-invitation-query';
import { RECURRING_ENROLLMENT_NOTICES } from '../../bookings/recurring/recurring-enrollment-notices';
import { ForbiddenException, Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";
import { DataSource, EntityManager } from "typeorm";
import { FirebaseNotificationService } from "./firebase-notification.service";
import {
  MAX_PUSH_ATTEMPTS,
  PUSH_LEASE_SECONDS,
  pushRelevant,
  retryDelay,
  PushRetryError,
  PushFailedError,
} from "./notification-push-policy";
function isChatNotice(type: string): boolean {
  return type === 'booking.chat.message' || type === 'enrollment.chat.message';
}

interface Notice {
  recipient_id: string;
  title: string;
  body: string;
  notification_type: string;
  booking_id?: string;
  trip_id?: string;
  recurring_template_id?: string;
  recurring_management_id?: string;
  support_case_id?: string;
  wallet_owner_id?: string;
  account_lock_id?: string;
  driver_profile_id?: string;
  recurring_enrollment_id?: string;
  bookingStatus?: string;
  tripStatus: string;
  boarded: boolean;
  alighted: boolean;
  arrived: boolean;
  absent: boolean;
  recurringInvitationActive?: boolean;
}
@Injectable()
export class NotificationPushOutboxService {
  constructor(
    private readonly db: DataSource,
    private readonly push: FirebaseNotificationService,
  ) {}
  async deliver(outboxId: string): Promise<void> {
    const fence = randomUUID();
    const notice = await this.db.transaction(async (m) => {
      const claimed = await m.query(
        `WITH changed AS (UPDATE notification_push_outbox SET state='LEASED',fence=$2,
       lease_until=now()+make_interval(secs=>$3),updated_at=now()
       WHERE notification_id=$1 AND state='PENDING' AND available_at<=now() RETURNING *,expires_at<=clock_timestamp() AS expired) SELECT * FROM changed`,
        [outboxId, fence, PUSH_LEASE_SECONDS],
      );
      if (!claimed.length) return null;
      const [row]: Notice[] = await m.query(
        `SELECT n.*,b.status AS "bookingStatus",t.status AS "tripStatus",
       EXISTS(SELECT 1 FROM booking_stop_events WHERE booking_id=b.id AND event_type='BOARD') AS boarded,
       EXISTS(SELECT 1 FROM booking_stop_events WHERE booking_id=b.id AND event_type='ALIGHT') AS alighted,
       (b.arrived_at IS NOT NULL) AS arrived,
       coalesce(b.cancellation_reason_code='PASSENGER_ABSENCE_REPORTED',false) AS absent
       FROM notifications n LEFT JOIN bookings b ON b.id=n.booking_id
       LEFT JOIN trips t ON t.id=coalesce(n.trip_id,b.trip_id) WHERE n.id=$1`,
        [outboxId],
      );
      if(row?.notification_type===RECURRING_ENROLLMENT_NOTICES.INVITED)
        row.recurringInvitationActive=await recurringInvitationIsCurrent(m,outboxId);
      if (
        !row ||
        claimed[0].expired ||
        !pushRelevant(row.notification_type, row) ||
        (isChatNotice(row.notification_type) && !await this.chatPushIsCurrent(m, outboxId))
      ) {
        const state = claimed[0].expired ? "EXPIRED" : "SKIPPED";
        await this.finish(m, outboxId, fence, state);
        return null;
      }
      if (!claimed[0].devices_snapshotted) {
        await m.query(
          `INSERT INTO notification_push_devices(notification_id,token_id,token_fingerprint)
         SELECT $1,id,encode(digest(token,'sha256'),'hex') FROM user_push_tokens
         WHERE user_id=$2 AND created_at<=$3 AND updated_at<=$3 ON CONFLICT DO NOTHING`,
          [outboxId, row.recipient_id, claimed[0].created_at],
        );
        await m.query(
          `UPDATE notification_push_outbox SET devices_snapshotted=true WHERE notification_id=$1`,
          [outboxId],
        );
      }
      return row;
    });
    if (!notice) return;
    // SDK transport uses a 15s request timeout; keep the lease alive across SDK retries/token refresh.
    const heartbeat = setInterval(() => {
      void this.db
        .query(
          `UPDATE notification_push_outbox
     SET lease_until=now()+make_interval(secs=>$3) WHERE notification_id=$1 AND fence=$2 AND state='LEASED'`,
          [outboxId, fence, PUSH_LEASE_SECONDS],
        )
        .catch(() => {});
    }, 30_000);
    heartbeat.unref();
    let delay = 2000;
    try {
      const devices = await this.db.query(
        `SELECT token_id FROM notification_push_devices WHERE notification_id=$1 AND state='PENDING'`,
        [outboxId],
      );
      for (const device of devices) {
        const attempt = await this.db.transaction(async (m) => {
          const [lease] = await m.query(
            `SELECT * FROM notification_push_outbox WHERE notification_id=$1 AND fence=$2
           AND state='LEASED' AND lease_until>now() AND expires_at>clock_timestamp() FOR UPDATE`,
            [outboxId, fence],
          );
          if (!lease) return null;
          if (
            (notice.notification_type === RECURRING_ENROLLMENT_NOTICES.INVITED && !await recurringInvitationIsCurrent(m, outboxId)) ||
            (isChatNotice(notice.notification_type) && !await this.chatPushIsCurrent(m, outboxId))
          ) {
            await m.query(`UPDATE notification_push_devices SET state='SKIPPED',updated_at=now()
              WHERE notification_id=$1 AND token_id=$2 AND state='PENDING'`,[outboxId,device.token_id]);
            return null;
          }
          const [token] = await m.query(
            `SELECT p.token FROM user_push_tokens p JOIN notification_push_devices d ON d.token_id=p.id
           WHERE d.notification_id=$1 AND d.token_id=$2 AND p.user_id=$3
           AND encode(digest(p.token,'sha256'),'hex')=d.token_fingerprint`,
            [outboxId, device.token_id, notice.recipient_id],
          );
          if (!token) {
            await m.query(
              `UPDATE notification_push_devices SET state='SKIPPED',updated_at=now()
           WHERE notification_id=$1 AND token_id=$2 AND state='PENDING'`,
              [outboxId, device.token_id],
            );
            return null;
          }
          const [row] = await m.query(
            `WITH changed AS (UPDATE notification_push_devices SET attempts=attempts+1,updated_at=now()
           WHERE notification_id=$1 AND token_id=$2 AND state='PENDING' AND attempts<$3 RETURNING attempts) SELECT * FROM changed`,
            [outboxId, device.token_id, MAX_PUSH_ATTEMPTS],
          );
          if (!row) {
            await m.query(
              `UPDATE notification_push_devices SET state='FAILED',last_error_code='ATTEMPTS_EXHAUSTED'
           WHERE notification_id=$1 AND token_id=$2 AND state='PENDING'`,
              [outboxId, device.token_id],
            );
            return null;
          }
          return { token: token.token, attempts: row.attempts, expiresAt: new Date(lease.expires_at).getTime() };
        });
        if (!attempt || Date.now() >= attempt.expiresAt) continue;
        let status: "success" | "invalid" | "transient" | "permanent" =
          "transient";
        let code = "PROVIDER_UNAVAILABLE";
        try {
          const [result] = await this.push.sendToTokens([attempt.token], {
            title: notice.title,
            body: notice.notification_type.startsWith('wallet.')
              ? 'Mở RouteShare để xem chi tiết giao dịch ví.'
              // The reason must not appear on the phone's lock screen.
              : notice.notification_type.startsWith('account.lock.') || isDocumentReviewNotice(notice.notification_type)
                ? 'Mở RouteShare để xem chi tiết.'
              : notice.body.split(' Đã giải phóng khoản giữ ')[0],
            data: {
              notificationId: outboxId,
               ...(['conduct.passenger', 'conduct.driver'].includes(notice.notification_type) || isChatNotice(notice.notification_type)
                || isDocumentReviewNotice(notice.notification_type)
                ? { notificationType: notice.notification_type }
                : {}),
              ...notificationSubject({bookingId: notice.booking_id, tripId: notice.trip_id,
                recurringManagementId: notice.recurring_management_id, recurringTemplateId: notice.recurring_template_id,
                recurringEnrollmentId: notice.recurring_enrollment_id, supportCaseId: notice.support_case_id,
                walletOwnerId: notice.wallet_owner_id, accountLockId: notice.account_lock_id,
                driverProfileId: notice.driver_profile_id}),
            },
          });
          status = result?.status ?? "transient";
          code = result?.code ?? status.toUpperCase();
          delay = Math.max(delay, result?.retryAfterMs ?? 0);
        } catch {
          /* Persist uncertainty; never log provider payloads or credentials. */
        }
        delay = Math.max(delay, retryDelay(attempt.attempts));
        const state =
          status === "success"
            ? "ACCEPTED"
            : status === "invalid"
              ? "INVALID"
              : status === "permanent" || attempt.attempts >= MAX_PUSH_ATTEMPTS
                ? "FAILED"
                : "PENDING";
        await this.db.transaction(async (m) => {
          const owned = await m.query(
            `SELECT 1 FROM notification_push_outbox WHERE notification_id=$1 AND fence=$2
           AND state='LEASED' FOR UPDATE`,
            [outboxId, fence],
          );
          if (!owned.length) return;
          await m.query(
            `UPDATE notification_push_devices SET state=$3,last_error_code=$4,updated_at=now()
           WHERE notification_id=$1 AND token_id=$2`,
            [outboxId, device.token_id, state, code],
          );
          if (status === "invalid")
            await m.query(
              `DELETE FROM user_push_tokens WHERE id=$1 AND user_id=$2 AND token=$3`,
              [device.token_id, notice.recipient_id, attempt.token],
            );
        });
      }
      const pending = await this.db.transaction(async (m) => {
        const [owned] = await m.query(
          `SELECT notification_id, expires_at<=clock_timestamp() AS expired FROM notification_push_outbox WHERE notification_id=$1 AND fence=$2
         AND state='LEASED' FOR UPDATE`,
          [outboxId, fence],
        );
        if (!owned) return null;
        const rows = await m.query(
          `SELECT state FROM notification_push_devices WHERE notification_id=$1`,
          [outboxId],
        );
        const again = rows.some((r) => r.state === "PENDING");
        const state = again && owned.expired ? "EXPIRED" : again
          ? "PENDING"
          : rows.some((r) => r.state === "FAILED")
            ? "FAILED"
            : rows.some((r) => r.state === "ACCEPTED")
              ? "ACCEPTED"
              : rows.length
                ? "SKIPPED"
                : "NO_DEVICE";
        await this.finish(m, outboxId, fence, state, delay);
        return state;
      });
      if (pending === "PENDING") throw new PushRetryError(delay);
      if (pending === "FAILED")
        throw new PushFailedError(
          "Push đã hết lượt gửi hoặc gặp lỗi cấu hình.",
        );
    } finally {
      clearInterval(heartbeat);
    }
  }
  private async finish(
    m: EntityManager,
    id: string,
    fence: string,
    state: string,
    delay = 0,
  ): Promise<void> {
    await m.query(
      `UPDATE notification_push_outbox SET state=$3,fence=NULL,lease_until=NULL,dispatch_until=NULL,
     available_at=LEAST(expires_at,now()+($4::double precision*interval '1 millisecond')),updated_at=now()
     WHERE notification_id=$1 AND fence=$2`,
      [id, fence, state, delay],
    );
  }
  async replayFailed(
    outboxId: string,
    actorId: string,
    reason: string,
  ): Promise<void> {
    if (!reason.trim() || reason.trim().length > 200)
      throw new ForbiddenException("Cần lý do gửi lại hợp lệ.");
    await this.db.transaction(async (m) => {
      const admin = await m.query(
        `SELECT id FROM users WHERE id=$1 AND role='ADMIN' FOR SHARE`,
        [actorId],
      );
      if (!admin.length)
        throw new ForbiddenException("Bạn không có quyền gửi lại thông báo.");
      const [row] = await m.query(
        `WITH changed AS (UPDATE notification_push_outbox SET state='PENDING',generation=generation+1,
       available_at=now(),dispatch_until=NULL,updated_at=now() WHERE notification_id=$1 AND state='FAILED'
       AND expires_at>now() RETURNING generation) SELECT * FROM changed`,
        [outboxId],
      );
      if (!row)
        throw new ForbiddenException("Thông báo không đủ điều kiện gửi lại.");
      await m.query(
        `INSERT INTO notification_push_replays(notification_id,actor_id,reason,generation,device_outcomes)
       SELECT $1,$2,$3,$4,coalesce(jsonb_agg(jsonb_build_object('tokenId',token_id,'state',state,'attempts',attempts,'errorCode',last_error_code)),'[]'::jsonb)
       FROM notification_push_devices WHERE notification_id=$1`,
        [outboxId, actorId, reason.trim(), row.generation],
      );
      await m.query(
        `UPDATE notification_push_devices SET state='PENDING',attempts=0,last_error_code=NULL,updated_at=now()
       WHERE notification_id=$1 AND state='FAILED'`,
        [outboxId],
      );
    });
  }

  private async chatPushIsCurrent(manager: EntityManager, notificationId: string): Promise<boolean> {
    const rows = await manager.query(
      `SELECT 1 FROM notifications n
       JOIN booking_chat_messages msg ON msg.id = n.event_id
       JOIN booking_chat_conversations c ON c.id = msg.conversation_id
         AND (c.booking_id = n.booking_id OR c.enrollment_id = n.recurring_enrollment_id)
       LEFT JOIN bookings b ON b.id = c.booking_id
       LEFT JOIN trips t ON t.id = b.trip_id
       LEFT JOIN recurring_trip_enrollments e ON e.id = c.enrollment_id
       LEFT JOIN recurring_trip_templates template ON template.id = e.template_id
       LEFT JOIN booking_chat_read_positions r ON r.conversation_id = c.id AND r.account_id = n.recipient_id
       WHERE n.id = $1 AND n.recipient_id IN (coalesce(t.driver_id, template.owner_id), coalesce(b.passenger_id, e.passenger_id))
         AND msg.expires_at > statement_timestamp()
         AND msg.position > coalesce(r.through_position, 0)
         AND (c.send_cutoff_at IS NULL OR c.send_cutoff_at + interval '24 hours' > statement_timestamp())`,
      [notificationId],
    );
    return rows.length > 0;
  }
}
