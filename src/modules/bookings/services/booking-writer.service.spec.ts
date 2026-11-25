jest.mock('@nestjs/bullmq', () => ({InjectQueue: () => () => {}}));
import { BookingWriterService } from './booking-writer.service';
import { Booking } from '../entities/booking.entity';
import { Trip } from '../../trips/entities/trip.entity';

const at = new Date('2030-01-01T01:00:00Z');
const input = {
  clientRequestId:'request',tripId:'trip',pickup:{latitude:10,longitude:106},dropoff:{latitude:11,longitude:107},
  pickupLabel:'A',dropoffLabel:'B',pickupTripLegId:'leg',dropoffTripLegId:'leg',pickupFraction:'0',dropoffFraction:'1',
  seatsBooked:2,acceptedPickupTime:at,
};
function fixture(instant = false, rate = 0) {
  let saved: Record<string,unknown> | null = null;
  const trip = {id:'trip',driverId:'driver',status:'PUBLISHED',totalSeatsOffered:3,isInstantBooking:instant};
  const manager = {
    getRepository: (type: unknown) => ({
      findOne: async () => type === Trip ? trip : saved,
      find: async () => [], create: (v) => v,
      save: async (v) => { if (type === Booking) {Object.assign(v,{id:'booking'});saved = v;return v;} return v; },
    }),
    query: async (sql: string) => sql.includes('driver_passenger_preferences') ? [{discount_percent:rate}] :
      sql.includes('FROM conduct_decisions') ? [{delta:0}] :
      sql.includes('clock_timestamp') ? [{now:new Date('2029-12-31')}] :
      sql.includes('cost_per_km') ? [{id:'leg',distance_meters:1000,cost_per_km:'1200'}] :
      sql.includes('ST_LineSubstring') ? [{distance_meters:1000}] : [],
  };
  const routes = {resolve: async () => ({
    pickup:{...input.pickup,tripLegId:'leg',fraction:'0',plannedAt:at},
    dropoff:{...input.dropoff,tripLegId:'leg',fraction:'1',plannedAt:new Date('2030-01-01T02:00:00Z')},
    spans:[{tripLegId:'leg',startFraction:'0',endFraction:'1'}],
  })};
  const notices = {persistForBoth: async (_m,work) => [{id:'notice',recipientId:'passenger',bookingId:work.bookingId,title:'Đặt chỗ',body:'Chặng A → B'}]};
  return {manager,notices,writer:new BookingWriterService(routes as never,notices as never,{rejectUnfillable:async()=>[]} as never,{getAppSettings:async()=>({repeatPassengerDiscountMaxPercent:30})} as never)};
}
it('requires the current discount to be accepted and preserves it on replay', async () => {
  const {writer,manager} = fixture(false, 15);
  await expect(writer.create(manager as never,'passenger',input as never,{kind:'ORDINARY'}))
    .rejects.toThrow('Ưu đãi đã thay đổi');
  const accepted = {...input,acceptedRepeatPassengerDiscountPercent:15};
  const first = await writer.create(manager as never,'passenger',accepted as never,{kind:'ORDINARY'});
  expect(first.booking).toMatchObject({discountPercent:'15',discountSource:'WISHLIST',estimatedTotalAmount:'1100.00'});
  const replay = await writer.create(manager as never,'passenger',accepted as never,{kind:'ORDINARY'});
  expect(replay.booking.id).toBe(first.booking.id);
  expect(replay.notices).toEqual([]);
});
it.each([[false,'PENDING'],[true,'CONFIRMED']])('preserves ordinary approval mode when instant=%s', async (instant,expected) => {
  const {writer,manager} = fixture(instant as boolean);
  const {booking,notices} = await writer.create(manager as never,'passenger',input as never,{kind:'ORDINARY'});
  expect(booking).toMatchObject({status:expected,seatsBooked:2,plannedPickupTime:at,originalAcceptedPickupTime:at});
  expect(booking.expiresAt).toEqual(instant ? null : at);
  expect(notices[0]).toMatchObject({bookingId:'booking',recipientId:'passenger'});
});
it('replays a committed identity without a second booking or notices', async () => {
  const {writer,manager} = fixture();
  const first = await writer.create(manager as never,'passenger',input as never,{kind:'ORDINARY'});
  const replay = await writer.create(manager as never,'passenger',input as never,{kind:'ORDINARY'});
  expect(replay.booking.id).toBe(first.booking.id);
  expect(replay.notices).toEqual([]);
  await expect(writer.create(manager as never,'passenger',{...input,seatsBooked:1} as never,{kind:'ORDINARY'})).rejects.toThrow();
});
it('propagates notice persistence failure to the caller transaction', async () => {
  const {writer,manager,notices} = fixture();
  notices.persistForBoth = async () => {throw new Error('outbox unavailable');};
  await expect(writer.create(manager as never,'passenger',input as never,{kind:'ORDINARY'})).rejects.toThrow('outbox unavailable');
});
it('does not accept an arbitrary recurring ID as approval authority', async () => {
  const {writer,manager} = fixture();
  await expect(writer.create(manager as never,'passenger',input as never,{kind:'RECURRING',enrollmentOccurrenceId:'forged'})).rejects.toThrow();
});
