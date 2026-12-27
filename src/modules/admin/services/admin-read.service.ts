import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Trip } from '../../trips/entities/trip.entity';
import { DriverVerification } from '../../drivers/entities/driver-verification.entity';
import { VehicleVerification } from '../../vehicles/entities/vehicle-verification.entity';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';
import { AdminDriverVerificationInput, AdminOperationalFilter, AdminPageInput, AdminTripsInput, AdminUsersInput, AdminVehiclesInput } from '../dto/admin.dto';
import { Vehicle } from '../../vehicles/entities/vehicle.entity';
import { TripStatus } from '../../trips/enums/trip-status.enum';

// Fixed server-owned projections: never accept client SQL/table/column names.
const RECORD_SOURCES = {
  bookings: `SELECT b.id,b.booking_code AS reference,u.full_name AS subject,b.status,
    CASE WHEN b.fare_status='FINALIZED' THEN b.total_amount::text END AS amount,concat(b.pickup_label,' → ',b.dropoff_label) AS detail,b.requested_at AS "createdAt",b.trip_id AS "tripId"
    FROM bookings b JOIN users u ON u.id=b.passenger_id`,
  payments: `SELECT b.id,b.booking_code AS reference,u.full_name AS subject,
    CASE WHEN b.no_payment_reason IS NOT NULL OR b.total_amount=0 THEN 'NOT_REQUIRED'
         WHEN b.receipt_confirmed_at IS NOT NULL THEN 'RECEIVED'
         ELSE 'UNCONFIRMED' END AS status,
    b.total_amount::text AS amount,NULL::text AS detail,
    coalesce(b.completed_at,b.requested_at) AS "createdAt",
    b.platform_fee::text AS "platformFee",b.receipt_confirmed_amount::text AS "receiptAmount",
    b.receipt_confirmed_at AS "receiptAt",b.receipt_method AS "receiptMethod",b.trip_id AS "tripId"
    FROM bookings b JOIN users u ON u.id=b.passenger_id WHERE b.fare_status='FINALIZED'`,
  audit: `SELECT concat('driver:', d.id) AS id,d.id::text AS reference,
    coalesce(a.full_name,'') AS subject,'DRIVER_VERIFICATION'::text AS status,
    NULL::text AS amount,d.status::text AS detail,d.reviewed_at AS "createdAt"
    FROM driver_verifications d LEFT JOIN users a ON a.id=d.reviewed_by WHERE d.reviewed_at IS NOT NULL
    UNION ALL
    SELECT concat('vehicle:', v.id),v.id::text,coalesce(a.full_name,''),'VEHICLE_VERIFICATION',
    NULL::text,v.status::text,v.reviewed_at
    FROM vehicle_verifications v LEFT JOIN users a ON a.id=v.reviewed_by WHERE v.reviewed_at IS NOT NULL
    UNION ALL
    SELECT concat('support:', e.id),e.case_id::text,coalesce(a.full_name,''),'SUPPORT_CASE',
    NULL::text,e.kind,e.created_at
    FROM support_case_events e JOIN users a ON a.id=e.actor_id WHERE a.role='ADMIN'
    UNION ALL
    SELECT concat('setting:', c.id),c.setting_key,coalesce(a.full_name,''),'SYSTEM_SETTING',
    NULL::text,concat(coalesce(c.previous_value,'—'),' → ',c.next_value),c.created_at
    FROM admin_setting_changes c LEFT JOIN users a ON a.id=c.actor_id
    UNION ALL
    SELECT concat('rule:',r.code,':',r.version),r.code,coalesce(a.full_name,''),'CONDUCT_RULE',
    NULL::text,concat('Phiên bản ',r.version,' · ',r.snapshot->>'title',' · ',r.snapshot->>'points',' điểm · ',
      CASE WHEN (r.snapshot->>'active')::boolean THEN 'Áp dụng' ELSE 'Đã ngừng' END,' · ',r.reason),r.created_at
    FROM conduct_rule_changes r JOIN users a ON a.id=r.admin_id
    UNION ALL
    SELECT concat('incident:',r.id,':',e.kind),r.id::text,coalesce(a.full_name,''),'CONVERSATION_REPORT',
    NULL::text,e.kind,e.occurred_at
    FROM booking_incident_reports r JOIN users a ON a.id=r.assigned_admin_id
    CROSS JOIN LATERAL (VALUES ('CLAIMED',r.claimed_at),('RESOLVED',r.resolved_at)) e(kind,occurred_at)
    WHERE e.occurred_at IS NOT NULL
    UNION ALL
    SELECT concat('conduct:', c.id),c.id::text,coalesce(a.full_name,''),'CONDUCT_DECISION',
    NULL::text,CASE WHEN c.reverses IS NULL THEN 'RECORDED' ELSE 'REVERSED' END,c.created_at
    FROM conduct_decisions c LEFT JOIN users a ON a.id=c.admin_id
    UNION ALL
    SELECT concat('account-lock:',l.id,':',e.kind),l.user_id::text,coalesce(a.full_name,''),'ACCOUNT_LOCK',
    NULL::text,concat(e.kind,' · ',e.reason),e.occurred_at
    FROM account_locks l
    CROSS JOIN LATERAL (VALUES ('REQUESTED',l.requested_by,l.requested_at,l.reason),
      (CASE WHEN l.state='CANCELLED' THEN 'CANCELLED' ELSE 'UNLOCKED' END,l.ended_by,l.ended_at,l.end_reason)) e(kind,actor_id,occurred_at,reason)
    LEFT JOIN users a ON a.id=e.actor_id WHERE e.occurred_at IS NOT NULL`,
  reviews: `SELECT r.id,b.booking_code AS reference,u.full_name AS subject,r.role::text AS status,
    NULL::text AS amount,concat(r.rating,'/5 · ',coalesce(r.comment,'')) AS detail,r.created_at AS "createdAt",b.trip_id AS "tripId"
    FROM reviews r JOIN bookings b ON b.id=r.booking_id JOIN users u ON u.id=r.reviewer_id`,
  notifications: `SELECT n.id,coalesce(n.booking_id::text,n.trip_id::text,n.id::text) AS reference,u.full_name AS subject,
    CASE WHEN n.read_at IS NULL THEN 'UNREAD' ELSE 'READ' END AS status,NULL::text AS amount,
    n.title AS detail,n.created_at AS "createdAt",n.trip_id AS "tripId",
    p.state AS "pushState",p.updated_at AS "pushUpdatedAt"
    FROM notifications n JOIN users u ON u.id=n.recipient_id
    LEFT JOIN notification_push_outbox p ON p.notification_id=n.id`,
} as const;

@Injectable()
export class AdminReadService {
  constructor(private readonly db: DataSource) {}

  async dashboard() {
    return this.db.transaction('REPEATABLE READ', async (manager) => {
      const [stats] = await manager.query(`SELECT
        (SELECT count(*)::int FROM users) AS "totalUsers",
        (SELECT count(*)::int FROM users WHERE created_at >= ((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-6)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AS "newUsersLast7Days",
        (SELECT count(*)::int FROM driver_profiles WHERE verification_status='APPROVED') AS "approvedDrivers",
        (SELECT count(*)::int FROM driver_profiles WHERE verification_status='PENDING') AS "pendingDrivers",
        (SELECT count(*)::int FROM driver_verifications WHERE status='PENDING') AS "pendingDriverVerifications",
        (SELECT count(*)::int FROM vehicle_verifications WHERE status='PENDING') AS "pendingVehicleVerifications",
        (SELECT count(*)::int FROM trips WHERE status IN ('PUBLISHED','IN_PROGRESS')) AS "activeTrips",
        (SELECT count(*)::int FROM driver_violations WHERE NOT is_forgiven) AS "openViolations"`);
      const tripsByStatus = await manager.query('SELECT status,count(*)::int AS count FROM trips GROUP BY status ORDER BY status');
      const signupsByDay = await manager.query(`SELECT to_char(d.day,'YYYY-MM-DD') AS date,count(u.id)::int AS count
        FROM generate_series((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-6,(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,interval '1 day') d(day)
        LEFT JOIN users u ON (u.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date=d.day::date GROUP BY d.day ORDER BY d.day`);
      return { ...stats, tripsByStatus, signupsByDay };
    });
  }

  async verificationCounts() {
    const [counts] = await this.db.query(`SELECT
      (SELECT count(*)::int FROM driver_verifications WHERE status = 'PENDING') AS drivers,
      (SELECT count(*)::int FROM vehicle_verifications WHERE status = 'PENDING') AS vehicles`);
    return counts;
  }

  private driverVerificationQuery() {
    return this.db.getRepository(DriverVerification).createQueryBuilder('doc')
      .innerJoinAndSelect('doc.driverProfile', 'profile')
      .innerJoinAndSelect('profile.user', 'owner');
  }

  private vehicleVerificationQuery() {
    return this.db.getRepository(VehicleVerification).createQueryBuilder('doc')
      .innerJoinAndSelect('doc.vehicle', 'vehicle')
      .innerJoinAndSelect('vehicle.driverProfile', 'profile')
      .innerJoinAndSelect('profile.user', 'owner');
  }

  async driverVerificationQueue(input: AdminDriverVerificationInput) {
    const query = this.driverVerificationQuery().select([
      'doc.id', 'doc.type', 'doc.createdAt', 'profile.id', 'owner.id', 'owner.fullName',
    ]);
    if (input.type) query.andWhere('doc.type = :type', { type: input.type });
    const page = await this.verificationPage(query, input,
      ['owner.fullName', 'owner.email', 'owner.phone', 'doc.documentNumber']);
    return { ...page, items: page.items.map(({ id, type, createdAt, driverProfile }) => ({
      id, type, createdAt, ownerName: driverProfile.user.fullName,
    })) };
  }

  async vehicleVerificationQueue(input: AdminPageInput) {
    const query = this.vehicleVerificationQuery().select([
      'doc.id', 'doc.createdAt', 'vehicle.id', 'vehicle.plateNumber', 'vehicle.make', 'vehicle.model',
      'profile.id', 'owner.id', 'owner.fullName',
    ]);
    const page = await this.verificationPage(query, input,
      ['owner.fullName', 'vehicle.plateNumber', 'vehicle.make', 'vehicle.model', 'doc.documentNumber']);
    return { ...page, items: page.items.map(({ id, createdAt, vehicle }) => ({
      id, createdAt, plateNumber: vehicle.plateNumber, make: vehicle.make, model: vehicle.model,
      ownerName: vehicle.driverProfile.user.fullName,
    })) };
  }

  private async verificationPage<T extends ObjectLiteral>(
    query: SelectQueryBuilder<T>, input: AdminPageInput, fields: string[],
  ) {
    const { page, pageSize, offset } = this.paging(input);
    query.andWhere('doc.status = :pending', { pending: VerificationStatus.PENDING });
    const term = input.search?.trim();
    if (term) {
      query.andWhere(`(${fields.map(field => `strpos(lower(${field}), lower(:term)) > 0`).join(' OR ')})`, { term });
    }
    const [items, total] = await query
      .orderBy('doc.createdAt', 'ASC').addOrderBy('doc.id', 'ASC')
      .skip(offset).take(pageSize).getManyAndCount();
    return { items, total, page, pageSize };
  }

  async driverVerification(id: string) {
    const document = await this.driverVerificationQuery().where('doc.id = :id', { id }).getOne();
    if (!document) throw new NotFoundException('Không tìm thấy hồ sơ tài xế.');
    return document;
  }

  async vehicleVerification(id: string) {
    const document = await this.vehicleVerificationQuery().where('doc.id = :id', { id }).getOne();
    if (!document) throw new NotFoundException('Không tìm thấy hồ sơ phương tiện.');
    return document;
  }

  private paging(input: AdminPageInput) {
    const page = input.page ?? 1, pageSize = input.pageSize ?? 10;
    if (!Number.isInteger(page) || page < 1 || page > 100000 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100 || (input.search?.length ?? 0) > 100)
      throw new BadRequestException('Bộ lọc phân trang không hợp lệ.');
    return { page, pageSize, offset: (page - 1) * pageSize };
  }

  async users(input: AdminUsersInput) {
    const { page, pageSize, offset } = this.paging(input);
    const q = this.db.getRepository(User).createQueryBuilder('u');
    if (input.search?.trim()) q.andWhere('(u.fullName ILIKE :term OR u.email ILIKE :term OR u.phone ILIKE :term)', { term: `%${input.search.trim()}%` });
    if (input.role) q.andWhere('u.role=:role', { role: input.role });
    if (input.status) q.andWhere('u.status=:status', { status: input.status });
    const [items, total] = await q.orderBy('u.createdAt', 'DESC').addOrderBy('u.id', 'DESC').skip(offset).take(pageSize).getManyAndCount();
    return { items, total, page, pageSize };
  }

  async user(id: string) {
    const user = await this.db.getRepository(User).findOne({ where: { id }, relations: { driverProfile: { vehicles: true, verifications: true } } });
    if (!user) throw new NotFoundException('Không tìm thấy người dùng.');
    return user;
  }

  async trips(input: AdminTripsInput) {
    const { page, pageSize, offset } = this.paging(input);
    const q = this.db.getRepository(Trip).createQueryBuilder('t')
      .leftJoinAndSelect('t.driver', 'driver').leftJoinAndSelect('t.pricing', 'pricing').leftJoinAndSelect('t.stops', 'stops');
    if (input.status) q.andWhere('t.status=:status', { status: input.status });
    if (input.vehicleId) q.andWhere('t.vehicleId = :vehicleId', { vehicleId: input.vehicleId });
    if (input.search?.trim()) q.andWhere(`(driver.fullName ILIKE :term OR EXISTS(SELECT 1 FROM trip_stops s WHERE s.trip_id=t.id AND s.stop_name ILIKE :term))`, { term: `%${input.search.trim()}%` });
    const [items, total] = await q.orderBy('t.departureTime', 'DESC').addOrderBy('t.id', 'DESC').skip(offset).take(pageSize).getManyAndCount();
    for (const item of items) item.stops.sort((a, b) => a.sequenceOrder - b.sequenceOrder);
    return { items, total, page, pageSize };
  }

  async trip(id: string) {
    const trip = await this.db.getRepository(Trip).findOne({ where: { id }, relations: { driver: true, vehicle: true, stops: true, pricing: true } });
    if (!trip) throw new NotFoundException('Không tìm thấy chuyến đi.');
    trip.stops.sort((a, b) => a.sequenceOrder - b.sequenceOrder);
    return trip;
  }

  async tripExpiryReason(id: string) {
    const [record] = await this.db.query(`SELECT t.status, t.actual_started_at AS "startedAt",
      EXISTS (SELECT 1 FROM driver_violations v WHERE v.trip_id=t.id
        AND v.violation_type='EXPIRED_WITHOUT_PASSENGERS') AS "automaticExpiry"
      FROM trips t WHERE t.id=$1`, [id]);
    if (!record || record.status !== TripStatus.EXPIRED) return null;
    return record.automaticExpiry && !record.startedAt ? 'NOT_STARTED_WITHOUT_PASSENGERS' : 'UNKNOWN';
  }

  private vehicleQuery() {
    return this.db.getRepository(Vehicle).createQueryBuilder('vehicle')
      .innerJoinAndSelect('vehicle.driverProfile', 'profile')
      .innerJoinAndSelect('profile.user', 'owner');
  }

  async vehicles(input: AdminVehiclesInput) {
    const { page, pageSize, offset } = this.paging(input);
    const query = this.vehicleQuery();
    if (input.status) query.andWhere('vehicle.verificationStatus = :status', { status: input.status });
    const term = input.search?.trim();
    if (term) query.andWhere(`(strpos(lower(vehicle.plateNumber),lower(:term)) > 0
      OR strpos(lower(concat(vehicle.make,' ',vehicle.model)),lower(:term)) > 0
      OR strpos(lower(owner.fullName),lower(:term)) > 0)`, { term });
    const [items, total] = await query.orderBy('vehicle.createdAt', 'DESC').addOrderBy('vehicle.id', 'DESC')
      .skip(offset).take(pageSize).getManyAndCount();
    return { items, total, page, pageSize };
  }

  async vehicle(id: string) {
    const vehicle = await this.vehicleQuery().where('vehicle.id = :id', { id }).getOne();
    if (!vehicle) throw new NotFoundException('Không tìm thấy phương tiện.');
    return vehicle;
  }

  async vehicleReviews(vehicleId: string, input: AdminPageInput) {
    const { page, pageSize, offset } = this.paging(input);
    const [documents, total] = await this.db.getRepository(VehicleVerification).createQueryBuilder('doc')
      .leftJoin('doc.reviewedBy', 'reviewer')
      .select(['doc.id', 'doc.documentType', 'doc.status', 'doc.createdAt', 'doc.reviewedAt', 'doc.rejectReason', 'reviewer.id', 'reviewer.fullName'])
      .where('doc.vehicleId = :vehicleId', { vehicleId })
      .orderBy('doc.createdAt', 'DESC').addOrderBy('doc.id', 'DESC')
      .skip(offset).take(pageSize).getManyAndCount();
    const items = documents.map(({ id, documentType, status, createdAt, reviewedAt, rejectReason, reviewedBy }) => ({
      id, documentType, status, createdAt, reviewedAt, rejectReason, reviewerName: reviewedBy?.fullName ?? null,
    }));
    return { items, total, page, pageSize };
  }

  async journeyBookings(tripId: string, input: AdminPageInput) {
    const { page, pageSize, offset } = this.paging(input);
    return this.db.transaction('REPEATABLE READ', async (manager) => {
      if (!await manager.getRepository(Trip).existsBy({ id: tripId })) {
        throw new NotFoundException('Không tìm thấy chuyến đi.');
      }
      const [count] = await manager.query(
        'SELECT count(*)::int AS total FROM bookings WHERE trip_id = $1', [tripId],
      );
      const items = await manager.query(`SELECT b.id, b.booking_code AS "bookingCode",
        b.passenger_id AS "passengerId", u.full_name AS "passengerName", b.status, b.seats_booked AS seats,
        b.pickup_label AS "pickupLabel", b.dropoff_label AS "dropoffLabel",
        b.planned_pickup_time AS "plannedPickupAt", b.planned_dropoff_time AS "plannedDropoffAt",
        b.arrived_at AS "arrivedAt", events."boardedAt", events."alightedAt",
        coalesce(b.cancellation_reason_code, b.rejection_reason_code) AS "reasonCode",
        coalesce(b.cancellation_explanation, b.driver_rejection_explanation) AS explanation,
        CASE WHEN b.fare_status='FINALIZED' THEN b.total_amount::text END AS "finalizedAmount",
        b.receipt_confirmed_amount::text AS "receiptAmount", b.receipt_confirmed_at AS "receiptAt",
        b.no_payment_reason AS "exemptionReason"
        FROM (
          SELECT * FROM bookings WHERE trip_id = $1
          ORDER BY planned_pickup_time, id LIMIT $2 OFFSET $3
        ) b JOIN users u ON u.id=b.passenger_id
        LEFT JOIN LATERAL (
          SELECT min(occurred_at) FILTER (WHERE event_type='BOARD') AS "boardedAt",
                 min(occurred_at) FILTER (WHERE event_type='ALIGHT') AS "alightedAt"
          FROM booking_stop_events WHERE booking_id=b.id
        ) events ON true ORDER BY b.planned_pickup_time,b.id`, [tripId, pageSize, offset]);
      return { items, total: count.total, page, pageSize };
    });
  }

  async records(section: string, input: AdminPageInput, filter: AdminOperationalFilter = {}) {
    const { page, pageSize, offset } = this.paging(input);
    if (!Object.prototype.hasOwnProperty.call(RECORD_SOURCES, section)) throw new BadRequestException('Phân hệ chưa hỗ trợ tra cứu.');
    if (filter.fromDate && filter.throughDate && filter.fromDate > filter.throughDate)
      throw new BadRequestException('Ngày kết thúc không được trước ngày bắt đầu.');
    const source = RECORD_SOURCES[section as keyof typeof RECORD_SOURCES];
    const params: (string | number)[] = [];
    const where: string[] = [];
    const bind = (value: string) => `$${params.push(value)}`;
    const term = input.search?.trim();
    if (term) {
      const param = bind(term);
      where.push(`(strpos(lower(reference),lower(${param})) > 0 OR strpos(lower(subject),lower(${param})) > 0 OR strpos(lower(detail),lower(${param})) > 0)`);
    }
    if (filter.status) where.push(`status = ${bind(filter.status)}`);
    if (filter.fromDate) where.push(`"createdAt" >= (${bind(filter.fromDate)}::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')`);
    if (filter.throughDate) where.push(`"createdAt" < ((${bind(filter.throughDate)}::date + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')`);
    const from = `FROM (${source}) record${where.length ? ' WHERE ' + where.join(' AND ') : ''}`;
    return this.db.transaction('REPEATABLE READ', async (manager) => {
      const [count] = await manager.query(`SELECT count(*)::int AS total ${from}`, params);
      const items = await manager.query(
        `SELECT * ${from} ORDER BY "createdAt" DESC,id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, offset],
      );
      return { items, total: count.total, page, pageSize };
    });
  }
}
