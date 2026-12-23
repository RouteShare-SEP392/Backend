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
function fixture(instant = false, rate = 0, availableVnd = '90000', resolvedDropoffFraction = '1', pickupSurcharge = 0) {
  let saved: Record<string,unknown> | null = null;
  const trip = {departureTime:new Date('2029-12-31T16:55:00Z'),id:'trip',driverId:'driver',status:'PUBLISHED',totalSeatsOffered:3,isInstantBooking:instant,journeyFarePolicyVersion:pickupSurcharge ? 2 : undefined};
  const manager = {
    getRepository: (type: unknown) => ({
      findOne: async () => type === Trip ? trip : saved,
      find: async () => [], create: (v) => v,
      save: async (v) => { if (type === Booking) {Object.assign(v,{id:'booking'});saved = v;return v;} return v; },
    }),
    query: async (sql: string) => sql.includes('SELECT available_vnd FROM driver_wallets') ? [{available_vnd:availableVnd}] :
      sql.includes('driver_passenger_preferences') ? [{discount_percent:rate}] :
      sql.includes('FROM conduct_decisions') ? [{delta:0}] :
      sql.includes('clock_timestamp') ? [{now:new Date('2029-12-31T17:01:00Z')}] :
      sql.includes('cost_per_km') ? [{id:'leg',distance_meters:1000,cost_per_km:'1200'}] :
      sql.includes('ST_LineSubstring') ? [{distance_meters:1000}] : [],
  };
  const routes = {resolve: async () => ({
    pickup:{...input.pickup,tripLegId:'leg',fraction:'0',plannedAt:at},
    dropoff:{...input.dropoff,tripLegId:'leg',fraction:resolvedDropoffFraction,plannedAt:new Date('2030-01-01T02:00:00Z')},
    spans:[{tripLegId:'leg',startFraction:'0',endFraction:'1'}],
  })};
  const notices = {persistForBoth: async (_m,work) => [{id:'notice',recipientId:'passenger',bookingId:work.bookingId,title:'Đặt chỗ',body:'Chặng A → B'}]};
  const reserve = jest.fn();
  const quote = jest.fn().mockResolvedValue({ reference: 'quote', maximumVnd: '90000' });
  return {manager,notices,reserve,quote,writer:new BookingWriterService(routes as never,notices as never,{rejectUnfillable:async()=>[]} as never,{getAppSettings:async()=>({repeatPassengerDiscountMaxPercent:30,bookingPickupSurchargeVnd:pickupSurcharge})} as never,{quote} as never,{reserve} as never)};
}
it.each([false, true])('blocks booking at the accepted deadline despite 1 ms projection tolerance (instant=%s)', async instant => {
  const { writer, manager, reserve } = fixture(instant);
  const acceptedPickupTime = new Date(at.getTime() - 1);
  const query = manager.query;
  manager.query = async sql => sql.includes('clock_timestamp') ? [{now:acceptedPickupTime}] : query(sql);
  await expect(writer.create(manager as never, 'passenger', {...input, acceptedPickupTime}, {kind:'ORDINARY'}))
    .rejects.toThrow('Đã qua thời gian đón dự kiến.');
  expect(reserve).not.toHaveBeenCalled();
});

it('reserves the consented wallet maximum when creating a manual request and replays once', async () => {
  const { writer, manager, reserve } = fixture();
  const accepted = { ...input, walletQuoteReference: 'quote' };
  const first = await writer.create(manager as never, 'passenger', accepted, { kind: 'ORDINARY' });
  expect(first.booking.status).toBe('PENDING');
  expect(reserve).toHaveBeenCalledWith(manager, 'booking', 'passenger', 90000n);
  await writer.create(manager as never, 'passenger', accepted, { kind: 'ORDINARY' });
  expect(reserve).toHaveBeenCalledTimes(1);
});

it('returns the shortfall without reserving when available funds have changed', async () => {
  const { writer, manager, reserve } = fixture(true, 0, '70000');
  await expect(writer.create(manager as never, 'passenger', {
    ...input, walletQuoteReference: 'quote',
  }, { kind: 'ORDINARY' })).rejects.toMatchObject({
    response: { code: 'BOOKING_WALLET_INSUFFICIENT_FUNDS', shortfallVnd: '20000' },
  });
  expect(reserve).not.toHaveBeenCalled();
});
it('requires the current discount to be accepted and preserves it on replay', async () => {
  const {writer,manager} = fixture(false, 15);
  await expect(writer.create(manager as never,'passenger',input as never,{kind:'ORDINARY'}))
    .rejects.toThrow('Ưu đãi đã thay đổi');
  const accepted = {...input,acceptedRepeatPassengerDiscountPercent:15};
  const first = await writer.create(manager as never,'passenger',accepted as never,{kind:'ORDINARY'});
  expect(first.booking).toMatchObject({
    discountPercent: '15',
    discountSource: 'WISHLIST',
    estimatedTotalAmount: '1122.00',
    roundPayableToUnits: true,
    estimatedFareDetails: { baseAmount: '1200.00', platformFee: '120.00', discountAmount: '198.00' },
  });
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

it('requires confirmation again if the resolved dropoff moved', async () => {
  const { writer, manager, reserve } = fixture(false, 0, '90000', '0.99');
  await expect(writer.create(manager as never, 'passenger', {
    ...input, walletQuoteReference: 'quote',
  }, { kind: 'ORDINARY' })).rejects.toThrow('Điểm hẹn đã thay đổi');
  expect(reserve).not.toHaveBeenCalled();
});

it('records meeting labels separately from the requested address labels', async () => {
  const { writer, manager } = fixture();
  const { booking } = await writer.create(manager as never, 'passenger', input as never,
    { kind: 'ORDINARY' }, { pickupMeetingLabel: 'Điểm hẹn A', dropoffMeetingLabel: 'Điểm hẹn B' });
  expect(booking).toMatchObject({
    pickupLabel: 'A', dropoffLabel: 'B',
    pickupMeetingLabel: 'Điểm hẹn A', dropoffMeetingLabel: 'Điểm hẹn B',
  });
});

it('requires an accepted pickup surcharge and snapshots it once for a multi-seat booking', async () => {
  const { writer, manager, quote } = fixture(false, 0, '90000', '1', 2000);
  await expect(writer.create(manager as never, 'passenger', input, { kind: 'ORDINARY' }))
    .rejects.toThrow('Phụ phí đón khách đã thay đổi');
  const accepted = {...input, acceptedPickupSurchargeVnd: 2000, walletQuoteReference: 'quote'};
  const { booking } = await writer.create(manager as never, 'passenger', accepted, { kind: 'ORDINARY' });
  expect(booking).toMatchObject({
    pickupSurchargeVnd: 2000,
    estimatedTotalAmount: '3320.00',
    estimatedFareDetails: { pickupSurchargeVnd: 2000, platformFee: '120.00' },
  });
  expect(quote).toHaveBeenCalledWith(manager, expect.objectContaining({ pickupSurchargeVnd: 2000 }));
});

it('rejects a stale accepted total before wallet work and distinguishes a changed retry', async () => {
  const { writer, manager, quote, reserve } = fixture();
  const create = (amount?: number) => writer.create(manager as never, 'passenger',
    {...input, walletQuoteReference:'quote', acceptedEstimatedTotalVnd:amount}, {kind:'ORDINARY'});
  await expect(create(1)).rejects.toThrow('Tổng dự kiến đã thay đổi');
  expect(quote).not.toHaveBeenCalled();
  expect(reserve).not.toHaveBeenCalled();
  const fresh = await create(1320);
  await expect(create(1320)).resolves.toBeDefined();
  await expect(create(2)).rejects.toThrow();
  expect(fresh.booking).toBeDefined();
});
