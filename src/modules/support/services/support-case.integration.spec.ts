import { AdminReadService } from '../../admin/services/admin-read.service';
import { IncidentHandlingService } from './incident-handling.service';
import { HandleConversationReports1795161637000 } from '../../../core/database/migrations/1795161637000-HandleConversationReports';
import { ManageConductRules1795161636000 } from '../../../core/database/migrations/1795161636000-ManageConductRules';
import { randomUUID } from "node:crypto";
import { DataSource } from "typeorm";
import { ConfigService } from "@nestjs/config";
import { StorageService } from "../../../core/storage/storage.service";
import { AddSupportCasePhotos1795161613000 } from "../../../core/database/migrations/1795161613000-AddSupportCasePhotos";
import { ExpandPickupDropoffSupportIssues1795161612000 } from "../../../core/database/migrations/1795161612000-ExpandPickupDropoffSupportIssues";
import { AllowSupportCaseRequeueEvent1795161608000 } from "../../../core/database/migrations/1795161608000-AllowSupportCaseRequeueEvent";
import { AddSupportCaseRequestAliases1795161606000 } from "../../../core/database/migrations/1795161606000-AddSupportCaseRequestAliases";
import { AddSupportNotificationSubject1795161605000 } from "../../../core/database/migrations/1795161605000-AddSupportNotificationSubject";
import { CreatePostTripSupportCases1795161604000 } from "../../../core/database/migrations/1795161604000-CreatePostTripSupportCases";
import { CreatePostTripSupportCatalog1795161603000 } from "../../../core/database/migrations/1795161603000-CreatePostTripSupportCatalog";
import { CreateSupportCaseEvidence1795161607000 } from "../../../core/database/migrations/1795161607000-CreateSupportCaseEvidence";
import { CreateConductDecisions1795161609000 } from "../../../core/database/migrations/1795161609000-CreateConductDecisions";
import { LinkConductDecisionToSupportCase1795161629000 } from "../../../core/database/migrations/1795161629000-LinkConductDecisionToSupportCase";
import { ConductService } from "../../conduct/conduct.service";
import { ConductAccountRole } from "../../conduct/conduct.dto";
import { ChatReportEvidenceReader } from "../../chat/services/chat-report-evidence.reader";
import { NotificationDeliveryService } from "../../notifications/services/notification-delivery.service";
import { NotificationInbox } from "../../notifications/services/notification-inbox.service";
import { AdminSupportCaseService } from "./admin-support-case.service";
import { AdminSupportCatalogService } from "./admin-support-catalog.service";
import { readCaseTimeline } from "./case-timeline";
import { SupportCaseService } from "./support-case.service";
import { SupportCatalogService } from "./support-catalog.service";

const port = Number(process.env.ROUTESHARE_SUPPORT_TEST_PORT);
const local = port > 0 ? describe : describe.skip;

local("post-trip support PostgreSQL flow", () => {
  const schema = `support_${randomUUID().replaceAll("-", "")}`;
  const db = new DataSource({
    type: "postgres",
    host: "127.0.0.1",
    port,
    username: "support_verify",
    password: "support_local_test_only",
    database: "support_verify",
    schema,
    extra: { options: `-c search_path=${schema},public` },
    migrations: [
      CreatePostTripSupportCatalog1795161603000,
      CreatePostTripSupportCases1795161604000,
      AddSupportNotificationSubject1795161605000,
      AddSupportCaseRequestAliases1795161606000,
      CreateSupportCaseEvidence1795161607000,
      AllowSupportCaseRequeueEvent1795161608000,
      CreateConductDecisions1795161609000,
      ExpandPickupDropoffSupportIssues1795161612000,
      AddSupportCasePhotos1795161613000,
      LinkConductDecisionToSupportCase1795161629000,
      ManageConductRules1795161636000,
      HandleConversationReports1795161637000,
    ],
  });
  const passenger = randomUUID();
  const driver = randomUUID();
  const admin = randomUUID();
  const secondAdmin = randomUUID();
  const tripId = randomUUID();
  const bookingId = randomUUID();
  const catalog = new SupportCatalogService(db);
  const storage = new StorageService(new ConfigService());
  const cases = new SupportCaseService(db, catalog, storage);
  const dispatcher = { enqueueCreated: jest.fn(async () => undefined) };
  const delivery = new NotificationDeliveryService(dispatcher as never);
  const conduct = new ConductService(db, delivery);
  const adminCases = new AdminSupportCaseService(
    db,
    delivery,
    new ChatReportEvidenceReader(db),
    cases,
  );
  const adminCatalog = new AdminSupportCatalogService(db);

  beforeAll(async () => {
    await db.initialize();
    await db.query(`CREATE SCHEMA "${schema}"`);
    await db.query(`
      CREATE TABLE users (id uuid PRIMARY KEY, role text, status text, phone text, is_phone_verified boolean,
        full_name text DEFAULT 'Người dùng thử');
      CREATE TABLE trips (id uuid PRIMARY KEY, driver_id uuid, status text, departure_time timestamptz,
        actual_started_at timestamptz, actual_completed_at timestamptz);
      CREATE TABLE bookings (id uuid PRIMARY KEY, trip_id uuid, passenger_id uuid, status text,
        confirmed_at timestamptz, planned_pickup_time timestamptz, pickup_label text, dropoff_label text,
        cancellation_reason_code text, fare_status text, total_amount numeric, receipt_confirmed_at timestamptz,
        booking_code text DEFAULT 'RS-TEST', requested_at timestamptz, arrived_at timestamptz, cancelled_at timestamptz,
        cancelled_by uuid, cancellation_reason text, cancellation_explanation text, planned_dropoff_time timestamptz,
        receipt_confirmed_by uuid, unpaid_reported_at timestamptz, unpaid_reported_by uuid, unpaid_report_note text);
      CREATE TABLE account_locks (id uuid, user_id uuid, state text, reason text, requested_by uuid, requested_at timestamptz,
        ended_by uuid, ended_at timestamptz, end_reason text);
      CREATE TABLE trip_stops (trip_id uuid, stop_type text, stop_address text, sequence_order int);
      CREATE TABLE booking_stop_events (booking_id uuid, event_type text, occurred_at timestamptz);
      CREATE TABLE booking_chat_conversations (id uuid PRIMARY KEY, booking_id uuid, enrollment_id uuid);
      CREATE TABLE booking_chat_messages (id uuid PRIMARY KEY, conversation_id uuid, position bigint, sender_id uuid,
        body text, milestone text, created_at timestamptz, expires_at timestamptz);
      CREATE TABLE driver_verifications(id uuid, status text, reviewed_by uuid, reviewed_at timestamptz);
      CREATE TABLE vehicle_verifications(LIKE driver_verifications);
      CREATE TABLE admin_setting_changes(id uuid,setting_key text,previous_value text,next_value text,created_at timestamptz,actor_id uuid);
      CREATE TABLE booking_incident_reports(id uuid PRIMARY KEY, reporter_id uuid, booking_id uuid, enrollment_id uuid);
      CREATE TABLE notifications (
        id uuid PRIMARY KEY,event_id uuid,recipient_id uuid,notification_type text,booking_id uuid,trip_id uuid,
        aggregate_version int,title text,body text,recurring_template_id uuid,recurring_enrollment_id uuid,
        recurring_management_id uuid,created_at timestamptz DEFAULT statement_timestamp(),read_at timestamptz,
        UNIQUE(event_id,recipient_id,notification_type),
        CONSTRAINT notifications_subject_check CHECK(num_nonnulls(booking_id,trip_id,recurring_template_id,recurring_enrollment_id,recurring_management_id)=1)
      );
      CREATE TABLE notification_push_outbox (notification_id uuid PRIMARY KEY, expires_at timestamptz);
      CREATE TABLE recurring_publication_reminder_expiries (notification_id uuid PRIMARY KEY, expires_at timestamptz);
    `);
    await db.runMigrations({ transaction: "all" });
    await db.query(
      `INSERT INTO users (id,role,status,phone,is_phone_verified) VALUES ($1,'USER','ACTIVE','0900001234',true),
      ($2,'USER','ACTIVE','0900001235',true),($3,'ADMIN','ACTIVE',null,false),($4,'ADMIN','ACTIVE',null,false)`,
      [passenger, driver, admin, secondAdmin],
    );
    await db.query(
      "INSERT INTO trips VALUES ($1,$2,'COMPLETED',now(),now(),now())",
      [tripId, driver],
    );
    await db.query(
      `INSERT INTO bookings VALUES ($1,$2,$3,'COMPLETED',now(),now(),'Điểm đón','Điểm trả',
      NULL,'FINALIZED',53000,NULL)`,
      [bookingId, tripId, passenger],
    );
  }, 20000);

  afterAll(async () => {
    if (db.isInitialized) {
      try {
        await db.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await db.destroy();
      }
    }
  });

  it("orders recorded and planned milestones and names who cancelled", async () => {
    const [trip, booking] = [randomUUID(), randomUUID()];
    const at = (minutes: number) => new Date(Date.UTC(2026, 0, 5, 1, minutes));
    await db.query("INSERT INTO trips VALUES ($1,$2,'COMPLETED',$3,$3,$4)", [trip, driver, at(10), at(60)]);
    await db.query(
      `INSERT INTO bookings(id,trip_id,passenger_id,status,requested_at,confirmed_at,planned_pickup_time,arrived_at,
        cancelled_at,cancelled_by,cancellation_explanation,planned_dropoff_time,pickup_label,dropoff_label)
       VALUES ($1,$2,$3,'CANCELLED',$4,$5,$6,$7,$8,$9,'Khách không có mặt',$10,'Điểm đón','Điểm trả')`,
      [booking, trip, passenger, at(0), at(5), at(20), at(32), at(45), driver, at(50)],
    );
    const steps = await readCaseTimeline(db.manager, { bookingId: booking, tripId: null });
    expect(steps.map(({ kind, planned, actorRole }) => [kind, planned, actorRole])).toEqual([
      ["BOOKING_REQUESTED", false, "PASSENGER"],
      ["BOOKING_CONFIRMED", false, null],
      ["TRIP_STARTED", false, "DRIVER"],
      ["PICKUP_PLANNED", true, null],
      ["DRIVER_ARRIVED", false, "DRIVER"],
      ["BOOKING_CANCELLED", false, "DRIVER"],
      ["DROPOFF_PLANNED", true, null],
      ["TRIP_COMPLETED", false, null],
    ]);
    expect(steps[5].note).toBe("Khách không có mặt");
    expect((await readCaseTimeline(db.manager, { bookingId: null, tripId: trip })).map(({ kind }) => kind))
      .toEqual(["DEPARTURE_PLANNED", "TRIP_STARTED", "TRIP_COMPLETED"]);
    await db.query("DELETE FROM bookings WHERE id=$1", [booking]);
    await db.query("DELETE FROM trips WHERE id=$1", [trip]);
  });

  it("limits catalog by owner, role, subject and boarding evidence", async () => {
    await expect(catalog.list(admin, bookingId)).rejects.toThrow(
      "Không tìm thấy",
    );
    const initial = await catalog.list(passenger, bookingId);
    expect(initial.phoneSuffix).toBe("1234");
    await db.query("UPDATE users SET full_name = 'Tài xế thử' WHERE id = $1", [driver]);
    expect(await catalog.list(passenger, bookingId)).toMatchObject({ bookingCode: "RS-TEST", counterpartName: "Tài xế thử" });
    expect(await catalog.list(driver, bookingId)).toMatchObject({ bookingCode: "RS-TEST", counterpartName: "Người dùng thử" });
    expect(initial.issues.some((issue) => issue.key === "left_item")).toBe(
      false,
    );
    await db.query(
      "INSERT INTO booking_stop_events VALUES ($1,'BOARD',now())",
      [bookingId],
    );
    expect(
      (await catalog.list(passenger, bookingId)).issues.some(
        (issue) => issue.key === "left_item",
      ),
    ).toBe(true);
    expect(
      (await catalog.list(driver, undefined, tripId)).issues.map(
        (issue) => issue.key,
      ),
    ).toEqual(["accident", "unsafe_vehicle"]);
  });

  it("returns the five newest eligible entries by role, without another account's bookings", async () => {
    const ids = Array.from({ length: 7 }, () => randomUUID());
    await db.transaction(async (manager) => {
      for (const [index, id] of ids.entries()) {
        await manager.query(`INSERT INTO bookings (id, trip_id, passenger_id, status, confirmed_at, planned_pickup_time)
          VALUES ($1, $2, $3, $4, CASE WHEN $4 = 'COMPLETED' THEN now() END, now() + $5 * interval '1 day')`,
          [id, tripId, passenger, index === 6 ? 'REJECTED' : 'COMPLETED', index + 1]);
      }
      expect((await catalog.recentSubjects(passenger, 'PASSENGER', manager)).map(({ id }) => id))
        .toEqual(ids.slice(1, 6).reverse());
      expect(await catalog.recentSubjects(driver, 'PASSENGER')).toEqual([]);
      expect((await catalog.recentSubjects(driver, 'DRIVER')).map(({ id }) => id)).toEqual([tripId]);
      expect(await catalog.recentSubjects(passenger, 'DRIVER')).toEqual([]);
      await manager.query('DELETE FROM bookings WHERE id = ANY($1::uuid[])', [ids]);
    });
  });

  it("links one explicit deduction to an assigned case and exposes it only in Admin and the affected ledger", async () => {
    const report = await cases.submit(passenger, {
      bookingId, issueKey: "offensive_behavior", answer: "Hành vi đã được đối chiếu", clientRequestId: randomUUID(),
    });
    const reason = "Đã xác minh nội dung xúc phạm";
    await expect(conduct.deductFromCase(admin, report.id, "D04", reason)).rejects.toThrow("giao cho bạn");
    await adminCases.claim(admin, report.id);
    await expect(conduct.deductFromCase(secondAdmin, report.id, "D04", reason)).rejects.toThrow("giao cho bạn");
    await expect(conduct.deductFromCase(admin, report.id, "P04", reason)).rejects.toThrow("Quy tắc");
    await expect(conduct.previewCaseDeduction(secondAdmin, report.id, "D04", 1)).rejects.toThrow("giao cho bạn");
    await expect(conduct.previewCaseDeduction(admin, report.id, "P04", 1)).rejects.toThrow("Quy tắc");
    await expect(conduct.previewCaseDeduction(admin, report.id, "D04", 9)).rejects.toThrow("đã thay đổi");
    const preview = await conduct.previewCaseDeduction(admin, report.id, "D04", 1);
    expect(preview).toMatchObject({ standardPoints: 1, points: 1, balance: 12, balanceAfter: 11 });
    // Vietnam month start is 17:00 UTC on the last day of the previous month.
    expect(preview.resetsAt.getTime()).toBeGreaterThan(Date.now());
    expect(preview.resetsAt.toISOString()).toMatch(/T17:00:00\.000Z$/);
    expect(await conduct.history(driver, ConductAccountRole.DRIVER, 1)).toMatchObject({ balance: 12, items: [] });
    const attempts = await Promise.allSettled([
      conduct.deductFromCase(admin, report.id, "D04", reason),
      conduct.deductFromCase(admin, report.id, "D04", reason),
    ]);
    const decision = attempts.find((attempt) => attempt.status === "fulfilled");
    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    if (!decision) throw new Error("Missing linked decision");
    expect(await adminCases.detail(admin, report.id)).toMatchObject({
      status: "ASSIGNED", conductDecision: { id: decision.value, code: "D04", delta: -1, reversed: false },
      conductSubjectId: driver, conductSubjectStatus: "ACTIVE",
    });
    await expect(conduct.previewCaseDeduction(admin, report.id, "D04", 1)).rejects.toThrow("đã có quyết định");
    expect(await conduct.history(driver, ConductAccountRole.DRIVER, 1)).toMatchObject({ balance: 11, items: [{ id: decision.value, reason }] });
    expect(await conduct.history(passenger, ConductAccountRole.PASSENGER, 1)).toMatchObject({ balance: 12, items: [] });
    expect(await cases.detail(passenger, report.id)).not.toHaveProperty("conductDecision");
    await adminCases.publish(admin, report.id, "Đã kiểm tra sự việc.");
    await expect(conduct.deductFromCase(admin, report.id, "D04", reason)).rejects.toThrow("giao cho bạn");
    await conduct.reverse(admin, decision.value, "Cập nhật sau khi xác minh lại");
    expect(await adminCases.detail(admin, report.id)).toMatchObject({
      status: "RESOLVED", conductDecision: { id: decision.value, reversed: true },
    });
    expect(await conduct.history(driver, ConductAccountRole.DRIVER, 1)).toMatchObject({ balance: 12 });

    const driverReport = await cases.submit(driver, {
      bookingId, issueKey: "offensive_behavior", answer: "Đối chiếu lời lẽ của khách", clientRequestId: randomUUID(),
    });
    await adminCases.claim(admin, driverReport.id);
    const passengerDecision = await conduct.deductFromCase(admin, driverReport.id, "P04", reason);
    expect(await conduct.history(passenger, ConductAccountRole.PASSENGER, 1)).toMatchObject({
      balance: 11, items: [{ id: passengerDecision, bookingId }],
    });
    expect(await db.query(`SELECT recipient_id AS "recipientId" FROM notifications
      WHERE event_id IN ($1, $2) ORDER BY event_id`, [decision.value, passengerDecision])).toEqual(
      expect.arrayContaining([{ recipientId: driver }, { recipientId: passenger }]),
    );
  });

  it("persists photos once and signs them only for the reporter and assigned admin", async () => {
    const photoKey = `uploads/${passenger}/support_photo/${randomUUID()}-evidence.jpg`;
    const validate = jest.spyOn(storage, "validateSupportPhoto").mockResolvedValue(photoKey);
    const sign = jest.spyOn(storage, "getReadSasUrl").mockResolvedValue("https://storage.test/private-photo");
    try {
      const input = {
        bookingId,
        clientRequestId: randomUUID(),
        issueKey: "wrong_pickup",
        answer: "Tôi chờ tại cổng bên cạnh.",
        photoKeys: [photoKey],
      };
      const created = await cases.submit(passenger, input);
      expect((await cases.submit(passenger, input)).id).toBe(created.id);
      expect(validate).toHaveBeenCalledTimes(1);
      await expect(cases.submit(passenger, { ...input, photoKeys: [] })).rejects.toThrow("Mã yêu cầu");
      await expect(cases.detail(driver, created.id)).rejects.toThrow("Không tìm thấy");
      expect((await adminCases.detail(admin, created.id)).photoUrls).toEqual([]);
      expect((await cases.detail(passenger, created.id)).photoUrls).toHaveLength(1);
      await adminCases.claim(admin, created.id);
      expect((await adminCases.detail(admin, created.id)).photoUrls).toHaveLength(1);
      expect((await adminCases.detail(secondAdmin, created.id)).photoUrls).toEqual([]);
      sign.mockRejectedValueOnce(new Error("Storage unavailable"));
      await expect(adminCases.detail(admin, created.id)).resolves.toMatchObject({
        id: created.id,
        photoUrls: [],
        photoLinksUnavailable: true,
      });
      await expect(adminCases.detail(secondAdmin, created.id)).resolves.toMatchObject({
        photoUrls: [],
        photoLinksUnavailable: false,
      });
    } finally {
      validate.mockRestore();
      sign.mockRestore();
    }
  });

  it("accepts a booking report after verified alighting while the trip is active", async () => {
    const activeTripId = randomUUID();
    const activeBookingId = randomUUID();
    await db.query(
      "INSERT INTO trips VALUES ($1,$2,'IN_PROGRESS',now(),now(),NULL)",
      [activeTripId, driver],
    );
    await db.query(
      `INSERT INTO bookings VALUES ($1,$2,$3,'CONFIRMED',now(),now(),'Điểm đón','Điểm trả',
      NULL,'FINALIZED',53000,NULL)`,
      [activeBookingId, activeTripId, passenger],
    );
    await db.query(
      "INSERT INTO booking_stop_events VALUES ($1,'BOARD',now())",
      [activeBookingId],
    );
    await expect(catalog.list(passenger, activeBookingId)).rejects.toThrow(
      "Không tìm thấy",
    );
    await db.query(
      "INSERT INTO booking_stop_events VALUES ($1,'ALIGHT',now())",
      [activeBookingId],
    );
    const result = await cases.submit(passenger, {
      bookingId: activeBookingId,
      clientRequestId: randomUUID(),
      issueKey: "left_item",
      answer: "Túi",
    });
    expect(result.bookingId).toBe(activeBookingId);
    await expect(catalog.list(driver, undefined, activeTripId)).rejects.toThrow(
      "Không tìm thấy",
    );
  });

  it("requeues a case only once when its assigned admin loses access", async () => {
    const caseOwner = randomUUID();
    await db.query(
      "INSERT INTO users (id,role,status,is_phone_verified) VALUES ($1,'ADMIN','ACTIVE',false)",
      [caseOwner],
    );
    const created = await cases.submit(driver, {
      tripId,
      clientRequestId: randomUUID(),
      issueKey: "unsafe_vehicle",
      answer: "",
    });
    await adminCases.claim(caseOwner, created.id);
    await expect(
      adminCases.requeue(admin, created.id, "Bàn giao hồ sơ"),
    ).rejects.toThrow("vẫn có người");
    await db.query("UPDATE users SET role = 'USER' WHERE id = $1", [caseOwner]);
    const attempts = await Promise.allSettled([
      adminCases.requeue(admin, created.id, "Người phụ trách đã mất quyền"),
      adminCases.requeue(secondAdmin, created.id, "Bàn giao hồ sơ"),
    ]);
    expect(
      attempts.filter(({ status }) => status === "fulfilled"),
    ).toHaveLength(1);
    const detail = await adminCases.detail(admin, created.id);
    expect(detail).toMatchObject({ status: "QUEUED", assignedAdminId: null });
    expect(
      detail.history.filter(
        (event: { kind: string }) => event.kind === "REQUEUED",
      ),
    ).toHaveLength(1);
    await adminCases.claim(admin, created.id);
    await adminCases.publish(admin, created.id, "Đã xử lý.");
  });

  it("claims a conversation once and publishes only the public answer once", async () => {
    const handling = new IncidentHandlingService(db, delivery);
    for (const enrollment of [false, true]) {
      const id = randomUUID();
      await db.query('INSERT INTO booking_incident_reports(id, reporter_id, booking_id, enrollment_id) VALUES($1,$2,$3,$4)',
        [id, passenger, enrollment ? null : bookingId, enrollment ? randomUUID() : null]);
      const owners = [admin, secondAdmin];
      const attempts = await Promise.allSettled(owners.map(actor => handling.claim(actor,id)));
      expect(attempts.filter(a => a.status === 'fulfilled')).toHaveLength(1);
      const index = attempts.findIndex(a => a.status === 'fulfilled');
      await expect(handling.publish(owners[1-index],id,'Sai người')).rejects.toThrow();
      await expect(handling.publish(owners[index],id,'  ')).rejects.toThrow();
      const results = await Promise.allSettled([1,2].map(() => handling.publish(owners[index],id,id,'Riêng tư')));
      expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
      expect(await db.query('SELECT recipient_id,body FROM notifications WHERE body=$1',[id]))
        .toEqual([{recipient_id:passenger,body:id}]);
      expect(await db.query('SELECT internal_note FROM booking_incident_reports WHERE id=$1',[id]))
        .toEqual([{internal_note:'Riêng tư'}]);
      const audit = await new AdminReadService(db).records('audit',{page:1,pageSize:10,search:id},{status:'CONVERSATION_REPORT'});
      expect(audit.items.map(row => row.detail)).toEqual(['RESOLVED','CLAIMED']);
      expect(JSON.stringify(audit.items)).not.toContain('Riêng tư');
    }
  });

  it("deduplicates, claims atomically, protects internal details and publishes a reporter notification", async () => {
    const conversation = randomUUID();
    const message = randomUUID();
    await db.query(
      "INSERT INTO booking_chat_conversations VALUES ($1,$2,NULL)",
      [conversation, bookingId],
    );
    await db.query(
      "INSERT INTO booking_chat_messages VALUES ($1,$2,1,$3,'Tin nhắn liên quan',NULL,now(),now()+interval '30 days')",
      [message, conversation, passenger],
    );
    const input = {
      bookingId,
      issueKey: "cash_difference",
      answer: "60000",
      clientRequestId: randomUUID(),
    };
    await expect(
      cases.submit(passenger, { ...input, answer: "" }),
    ).rejects.toThrow("điền thông tin");
    const duplicate = {
      ...input,
      clientRequestId: randomUUID(),
      answer: "62000",
    };
    const [first, second] = await Promise.all([
      cases.submit(passenger, input),
      cases.submit(passenger, duplicate),
    ]);
    expect(second.id).toBe(first.id);
    expect(
      (await cases.list(passenger, 20)).filter(
        (item: { bookingId: string; originalIssueKey: string }) =>
          item.bookingId === bookingId && item.originalIssueKey === "cash_difference",
      ),
    ).toHaveLength(1);
    await expect(cases.detail(driver, first.id)).rejects.toThrow(
      "Không tìm thấy",
    );
    const attempts = await Promise.allSettled([
      adminCases.claim(admin, first.id),
      adminCases.claim(secondAdmin, first.id),
    ]);
    expect(
      attempts.filter(({ status }) => status === "fulfilled"),
    ).toHaveLength(1);
    const owner = attempts[0].status === "fulfilled" ? admin : secondAdmin;
    const other = owner === admin ? secondAdmin : admin;
    expect((await adminCases.detail(owner, first.id)).callbackPhone).toBe(
      "0900001234",
    );
    expect((await adminCases.detail(other, first.id)).callbackPhone).toBeNull();
    expect((await adminCases.detail(owner, first.id)).conductGuidance).toMatchObject({
      reportedRole: "DRIVER",
      rules: [{ code: "D05", points: 4 }],
    });
    await expect(
      adminCases.saveEvidence(other, first.id, message),
    ).rejects.toThrow("không còn thuộc");
    await expect(
      adminCases.saveEvidence(owner, first.id, message),
    ).resolves.toBe(true);
    await expect(
      adminCases.saveEvidence(owner, first.id, message),
    ).resolves.toBe(true);
    expect(
      (await adminCases.detail(owner, first.id)).savedEvidence,
    ).toHaveLength(1);
    await adminCases.reassign(owner, first.id, other);
    await expect(
      adminCases.publish(owner, first.id, "Không còn quyền"),
    ).rejects.toThrow("không còn thuộc");
    await adminCases.reclassify(
      other,
      first.id,
      "threat",
      "Nội dung có dấu hiệu đe dọa",
    );
    expect(await adminCases.detail(other, first.id)).toMatchObject({
      handlingIssueKey: "threat",
      originalIssueKey: "cash_difference",
      conductGuidance: { reportedRole: "DRIVER", rules: [{ code: "S02", points: 4 }] },
    });
    await adminCases.publish(
      other,
      first.id,
      "Đã xác minh thông tin.",
      "Ghi chú chỉ dành cho quản trị viên.",
    );
    expect((await cases.detail(passenger, first.id)).responses).toEqual([
      { response: "Đã xác minh thông tin.", createdAt: expect.any(Date) },
    ]);
    expect(
      (await new NotificationInbox(db).list(passenger, 10)).items[0]
        ?.supportCaseId,
    ).toBe(first.id);
    expect((await cases.submit(passenger, duplicate)).id).toBe(first.id);
    expect(
      (await cases.reopen(passenger, first.id, "Cần xem lại khoản tiền"))
        .status,
    ).toBe("QUEUED");
    expect((await cases.detail(passenger, first.id)).responses).toHaveLength(1);
  });

  it("uses admin catalog changes for new reports and preserves existing submissions", async () => {
    const topic = {
      key: "test_topic",
      label: "Chủ đề thử",
      sortOrder: 20,
      enabled: true,
    };
    const issue = {
      ...topic,
      key: "test_issue",
      topicKey: topic.key,
      label: "Nội dung lúc gửi",
      prompt: "Bạn cần hỗ trợ gì?",
      audience: "PASSENGER",
      bookingRequirement: "CONFIRMED_HISTORY",
      answerRequired: true,
      tripWide: false,
    };
    await adminCatalog.saveSupportTopic(topic);
    await adminCatalog.saveSupportIssue(issue);
    const created = await cases.submit(passenger, {
      bookingId,
      clientRequestId: randomUUID(),
      issueKey: issue.key,
      answer: "Nội dung đã gửi",
    });
    await adminCatalog.saveSupportIssue({
      ...issue,
      enabled: false,
      label: "Tên sau khi sửa",
    });
    expect(
      (await catalog.list(passenger, bookingId)).issues.some(
        (item) => item.key === issue.key,
      ),
    ).toBe(false);
    expect((await cases.detail(passenger, created.id)).issueLabel).toBe(
      issue.label,
    );
    await expect(
      cases.submit(driver, {
        bookingId,
        clientRequestId: randomUUID(),
        issueKey: issue.key,
        answer: "Yêu cầu sai vai trò",
      }),
    ).rejects.toThrow("điền thông tin");
    const tripCase = await cases.submit(driver, {
      tripId,
      clientRequestId: randomUUID(),
      issueKey: "accident",
      answer: "",
    });
    expect(
      (await adminCases.detail(admin, tripCase.id)).relatedBookings[0]?.id,
    ).toBe(bookingId);
    expect((await adminCases.list(25))[0]?.id).toBe(tripCase.id);
  });
});
