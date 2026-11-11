jest.mock('@nestjs/bullmq',()=>({InjectQueue:()=>()=>{}}));
import { randomUUID } from 'crypto';
import { existsSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { AddRecurringTripPublication1793836800000 } from '../src/core/database/migrations/1793836800000-AddRecurringTripPublication';
import { CreateSystemSettings1791676800000 } from '../src/core/database/migrations/1791676800000-CreateSystemSettings';

// Isolated migration boundary fixtures; never load .env or application credentials.
const schema = `recurring_enrollment_${randomUUID().replace(/-/g, '')}`;
const db = new DataSource({
  type: 'postgres', host: '127.0.0.1', port: 55439,
  username: 'postgres', password: 'routeshare-local-test', database: 'routeshare_test',
  schema,synchronize: false, extra: { max: 8, options: `-c statement_timeout=15000 -c search_path=${schema},public` },
});
let runner: ReturnType<DataSource['createQueryRunner']>;
const driver = randomUUID(), passenger = randomUUID(), stranger = randomUUID();
const trip = randomUUID(), template = randomUUID(), occurrence = randomUUID(), batch = randomUUID();
const tables = [
  'recurring_trip_enrollments', 'recurring_trip_enrollment_exceptions',
  'recurring_trip_enrollment_occurrences', 'recurring_trip_enrollment_changes', 'recurring_work_outbox',
];
const scope = {
  weekdays: [1], seatsBooked: 2, pickup: {latitude: 10.8, longitude: 106.8},
  dropoff: {latitude: 10.9, longitude: 106.9}, pickupLabel: 'A', dropoffLabel: 'B',
  pickupWindowStart: '07:00', pickupWindowEnd: '08:00', maxCostPerKm: '1200',
};
async function requireSchema() {
  const found = await runner.query('SELECT tablename FROM pg_tables WHERE schemaname=$1 AND tablename=ANY($2)', [schema, tables]);
  expect(found.map((row: {tablename: string}) => row.tablename).sort()).toEqual([...tables].sort());
}
async function enrollment(overrides: {passengerId?: string; status?: string; seats?: number} = {}) {
  const id = randomUUID();
  await runner.query(`INSERT INTO recurring_trip_enrollments
    (id,template_id,passenger_id,mode,status,scope,approved_scope,template_version,seats_booked)
    VALUES($1,$2,$3,'AUTO_BOOK',$4,$5,$5,1,$6)`,
    [id, template, overrides.passengerId ?? passenger, overrides.status ?? 'APPROVED', scope, overrides.seats ?? 2]);
  return id;
}
beforeAll(async () => {
  await db.initialize();
  runner = db.createQueryRunner();
  await runner.connect();
  await runner.query(`CREATE SCHEMA "${schema}"`);
  await runner.query(`SET search_path TO "${schema}",public`);
  await runner.query(`CREATE TABLE users(id uuid PRIMARY KEY);
    CREATE TABLE trips(id uuid PRIMARY KEY,departure_time timestamptz NOT NULL);
    CREATE TABLE bookings(id uuid PRIMARY KEY,trip_id uuid REFERENCES trips(id),passenger_id uuid REFERENCES users(id),planned_pickup_time timestamptz);
    CREATE TABLE notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),event_id uuid NOT NULL,
      recipient_id uuid NOT NULL REFERENCES users(id),notification_type varchar(80) NOT NULL,
      aggregate_version integer NOT NULL,booking_id uuid REFERENCES bookings(id),trip_id uuid REFERENCES trips(id),
      title text NOT NULL,body text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),read_at timestamptz,
      CONSTRAINT notifications_subject_check CHECK(num_nonnulls(booking_id,trip_id)=1),
      UNIQUE(event_id,recipient_id,notification_type));
    CREATE TABLE notification_push_outbox(notification_id uuid PRIMARY KEY REFERENCES notifications(id),state text NOT NULL DEFAULT 'PENDING');
    INSERT INTO users VALUES('${driver}'),('${passenger}'),('${stranger}');
    INSERT INTO trips VALUES('${trip}','2026-11-11 00:00:00+00');`);
  await new CreateSystemSettings1791676800000().up(runner);
  await runner.query("INSERT INTO system_settings(setting_key,setting_value) VALUES('recurring.passenger_priority_minutes','45')");
  await new AddRecurringTripPublication1793836800000().up(runner);
  await runner.query(`INSERT INTO recurring_trip_templates(id,owner_id,weekdays,local_time,prepared) VALUES($1,$2,ARRAY[1]::smallint[],'07:00','{}')`, [template, driver]);
  await runner.query(`INSERT INTO recurring_trip_batches(id,owner_id,template_id,template_version,client_request_id,fingerprint,window_start,state,outcomes,trip_ids)
    VALUES($1,$2,$3,1,$4,$5,'2026-11-10','PUBLISHED','[]','[]')`, [batch, driver, template, randomUUID(), '0'.repeat(64)]);
  await runner.query('INSERT INTO recurring_trip_occurrences(id,template_id,local_date,batch_id,current_trip_id) VALUES($1,$2,$3,$4,$5)', [occurrence, template, '2026-11-11', batch, trip]);
  const migrationPath = join(__dirname, '../src/core/database/migrations/1794355200000-AddRecurringEnrollmentAutomation.ts');
  if (existsSync(migrationPath)) {
    const {AddRecurringEnrollmentAutomation1794355200000} = require(migrationPath);
    await new AddRecurringEnrollmentAutomation1794355200000().up(runner);
  }
  const subjectMigrationPath = join(__dirname, '../src/core/database/migrations/1794355201000-AddRecurringNotificationSubjects.ts');
  if (existsSync(subjectMigrationPath)) {
    const {AddRecurringNotificationSubjects1794355201000} = require(subjectMigrationPath);
    await new AddRecurringNotificationSubjects1794355201000().up(runner);
  }
});
afterAll(async () => {
  if (runner) {
    await runner.query('SET search_path TO public');
    await runner.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await runner.release();
  }
  if (db.isInitialized) await db.destroy();
});
afterEach(async () => {
  if (!runner) return;
  const exists = await runner.query('SELECT to_regclass($1) AS name', [`${schema}.recurring_trip_enrollments`]);
  if (exists[0].name) await runner.query('TRUNCATE notification_push_outbox,notifications,recurring_work_outbox,recurring_trip_enrollment_changes,recurring_trip_enrollment_occurrences,recurring_trip_enrollment_exceptions,recurring_trip_enrollments');
});

it('upgrades legacy templates without publishing trips or overwriting admin configuration', async () => {
  await requireSchema();
  const [row] = await runner.query('SELECT publication_mode,automation_authorization_version,next_check_at FROM recurring_trip_templates WHERE id=$1', [template]);
  expect(row).toEqual({publication_mode: 'REMINDER_ONLY', automation_authorization_version: 0, next_check_at: null});
  expect((await runner.query('SELECT departure_time FROM trips WHERE id=$1', [trip]))[0].departure_time.toISOString()).toBe('2026-11-11T00:00:00.000Z');
  const settings = await runner.query("SELECT setting_key,setting_value FROM system_settings WHERE setting_key LIKE 'recurring.%'");
  expect(Object.fromEntries(settings.map((r: {setting_key: string; setting_value: string}) => [r.setting_key,r.setting_value]))).toEqual({
    'recurring.passenger_priority_minutes': '45', 'recurring.driver_check_local_time': '18:00', 'recurring.driver_reminder_lead_minutes': '2880',
  });
  expect((await runner.query('SELECT count(*)::int AS n FROM trips'))[0].n).toBe(1);
});

it('rejects duplicate active enrollments but preserves stopped history', async () => {
  await requireSchema();
  await enrollment();
  await expect(enrollment()).rejects.toMatchObject({code: '23505'});
  await enrollment({status: 'STOPPED'});
  expect((await runner.query('SELECT count(*)::int AS n FROM recurring_trip_enrollments'))[0].n).toBe(2);
});

it('requires positive seats, valid date ranges and real owner references', async () => {
  await requireSchema();
  await expect(enrollment({seats: 0})).rejects.toMatchObject({code: '23514'});
  await expect(enrollment({passengerId: randomUUID()})).rejects.toMatchObject({code: '23503'});
  const id = await enrollment();
  await expect(runner.query(`INSERT INTO recurring_trip_enrollment_exceptions(enrollment_id,from_local_date,through_local_date,reason,actor_id)
    VALUES($1,'2026-11-12','2026-11-11','SKIPPED',$2)`, [id, passenger])).rejects.toMatchObject({code: '23514'});
});

it('deduplicates dated priority rights and binds them to the same template and passenger', async () => {
  await requireSchema();
  const id = await enrollment();
  const insert = (holder = passenger) => runner.query(`INSERT INTO recurring_trip_enrollment_occurrences
    (enrollment_id,occurrence_id,template_id,trip_id,passenger_id,seats_booked,spans,consent_snapshot,priority_until,state)
    VALUES($1,$2,$3,$4,$5,2,$6,$7,now()+interval '6 hours','READY')`,
    [id, occurrence, template, trip, holder, JSON.stringify([{tripLegId: randomUUID(),startFraction: '0',endFraction: '1'}]), scope]);
  await expect(insert(stranger)).rejects.toMatchObject({code: '23503'});
  await insert();
  await expect(insert()).rejects.toMatchObject({code: '23505'});
});

it('deduplicates work intent and rejects an orphaned lease', async () => {
  await requireSchema();
  const insert = (lease: string | null = null) => runner.query(`INSERT INTO recurring_work_outbox
    (operation_key,kind,template_id,template_version,authorization_version,due_at,lease_token)
    VALUES('run-one','GENERATE_BATCH',$1,1,1,now(),$2)`, [template, lease]);
  await expect(insert(randomUUID())).rejects.toMatchObject({code: '23514'});
  await insert();
  await expect(insert()).rejects.toMatchObject({code: '23505'});
});

it('persists recurring subjects and push intent in the caller transaction without a trip', async () => {
  const columns = await runner.query("SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND table_name='notifications' AND column_name LIKE 'recurring_%'", [schema]);
  expect(columns.map((r: {column_name: string}) => r.column_name).sort()).toEqual(['recurring_enrollment_id','recurring_template_id']);
  const {NotificationDeliveryService} = require('../src/modules/notifications/services/notification-delivery.service');
  const delivery = new NotificationDeliveryService({enqueueCreated: async () => undefined});
  const id = await enrollment();
  const eventId = randomUUID();
  const notice = {eventId,type:'recurring.approved',recurringEnrollmentId:id,aggregateVersion:1,messages:[{recipientId:passenger,title:'Đăng ký định kỳ',body:'Đăng ký đã được duyệt.'}]};
  await runner.startTransaction();
  await delivery.persist(runner.manager, notice);
  await runner.rollbackTransaction();
  expect((await runner.query('SELECT count(*)::int AS n FROM notifications'))[0].n).toBe(0);
  expect((await runner.query('SELECT count(*)::int AS n FROM notification_push_outbox'))[0].n).toBe(0);
  await runner.startTransaction();
  await delivery.persist(runner.manager, notice);
  await delivery.persist(runner.manager, notice);
  await runner.commitTransaction();
  expect(await runner.query('SELECT recurring_enrollment_id,trip_id,booking_id FROM notifications')).toEqual([{recurring_enrollment_id:id,trip_id:null,booking_id:null}]);
  expect((await runner.query('SELECT count(*)::int AS n FROM notification_push_outbox'))[0].n).toBe(1);
  await expect(runner.query(`INSERT INTO notifications(event_id,recipient_id,notification_type,aggregate_version,title,body,trip_id,recurring_template_id)
    VALUES($1,$2,'invalid',1,'T','B',$3,$4)`, [randomUUID(),passenger,trip,template])).rejects.toMatchObject({code:'23514'});
});

function workOutbox() {
  const {RecurringWorkOutboxService}=require('../src/modules/trips/services/recurring/recurring-work-outbox.service');
  return new RecurringWorkOutboxService(db);
}
const workIntent=()=>({operationKey:`run:${randomUUID()}`,kind:'GENERATE_BATCH',templateId:template,templateVersion:1,authorizationVersion:1,
  dueAt:new Date(Date.now()-60000),dates:['2026-11-11']});
function dispatcher(fail=false) {
  const jobs=new Map<string,{workId:string}>();
  const queue={add:async(_name:string,payload:{workId:string},options:{jobId:string})=>{
    if(fail) throw new Error('Redis unavailable');
    if(!jobs.has(options.jobId)) jobs.set(options.jobId,payload);
  }};
  const {RecurringWorkDispatcherService}=require('../src/modules/trips/services/recurring/recurring-work-dispatcher.service');
  return {service:new RecurringWorkDispatcherService(db,queue,queue),jobs};
}
it('keeps work intent atomic with its caller and rejects conflicting key reuse',async()=>{
  const outbox=workOutbox(),intent=workIntent();
  let rolledBackId:string;
  await expect(db.transaction(async m=>{rolledBackId=await outbox.persist(m,intent);throw new Error('rollback');})).rejects.toThrow('rollback');
  const queue=dispatcher();
  await queue.service.enqueue([rolledBackId]);
  expect(queue.jobs.size).toBe(0);
  const id=await db.transaction(m=>outbox.persist(m,intent));
  expect(await db.transaction(m=>outbox.persist(m,intent))).toBe(id);
  await expect(db.transaction(m=>outbox.persist(m,{...intent,templateVersion:2}))).rejects.toThrow();
});
it('fences expired worker leases and rolls back business writes on stale completion',async()=>{
  const outbox=workOutbox(),id=await db.transaction(m=>outbox.persist(m,workIntent()));
  const first=await outbox.claim(id);
  expect(first).not.toBeNull();
  expect(await outbox.claim(id)).toBeNull();
  await db.query("UPDATE recurring_work_outbox SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1",[id]);
  const second=await outbox.claim(id);
  expect(second.leaseToken).not.toBe(first.leaseToken);
  expect(await outbox.renew(id,first.leaseToken)).toBe(false);
  await expect(db.transaction(async m=>{
    await m.query("UPDATE trips SET departure_time='2026-11-12 00:00:00+00' WHERE id=$1",[trip]);
    await outbox.complete(m,id,first.leaseToken,{created:0});
  })).rejects.toThrow();
  expect((await db.query('SELECT departure_time FROM trips WHERE id=$1',[trip]))[0].departure_time.toISOString()).toBe('2026-11-11T00:00:00.000Z');
  await db.transaction(m=>outbox.complete(m,id,second.leaseToken,{created:0}));
  expect((await db.query('SELECT state,lease_token,result FROM recurring_work_outbox WHERE id=$1',[id]))[0]).toEqual({state:'DONE',lease_token:null,result:{created:0}});
});
it('recovers failed enqueue and lost Redis without waiting for another daily run',async()=>{
  const id=await db.transaction(m=>workOutbox().persist(m,workIntent()));
  await dispatcher(true).service.enqueue([id]);
  expect((await db.query('SELECT state FROM recurring_work_outbox WHERE id=$1',[id]))[0].state).toBe('PENDING');
  const recovered=dispatcher();
  await recovered.service.recover();
  expect([...recovered.jobs.values()]).toEqual([{workId:id}]);
  const originalJobId=[...recovered.jobs.keys()][0];
  // Redis may retain a completed job while the database still has unfinished work.
  await db.query("UPDATE recurring_work_outbox SET dispatched_at=clock_timestamp()-interval '31 seconds' WHERE id=$1",[id]);
  await recovered.service.recover();
  expect(recovered.jobs.size).toBe(2);
  expect([...recovered.jobs.keys()][1]).not.toBe(originalJobId);
  recovered.jobs.clear();
  await db.query("UPDATE recurring_work_outbox SET dispatched_at=clock_timestamp()-interval '31 seconds' WHERE id=$1",[id]);
  await recovered.service.recover();
  expect(recovered.jobs.size).toBe(1);
  expect((await db.query('SELECT state FROM recurring_work_outbox WHERE id=$1',[id]))[0].state).toBe('PENDING');
});
