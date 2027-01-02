import { ConfigService } from '@nestjs/config';
import { AssistantPublicationService, PublicationDraft } from './assistant-publication.service';

jest.mock('../../trips/services/trips.service', () => ({ TripsService: class {} }));

it('requires an owner-bound preview for confirmation and recovers the persisted trip after expiry', async () => {
  const date = new Date('2026-11-30T01:00:00Z');
  const input = {
    origin: { stopName: 'Điểm đi' }, destination: { stopName: 'Điểm đến' },
    totalSeatsOffered: 2, costPerKm: 1000,
  };
  const prepared = {
    departureDate: date, arrivalDate: date, route: { polyline: 'route' },
    vehicle: { model: 'Xe 4 chỗ' },
    schedule: { stops: [{ plannedArrivalTime: date, plannedDepartureTime: date }] },
  };
  const previews = new Map<string, string>();
  const redis = {
    setJsonStrict: jest.fn(async (key, value) => { previews.set(key, JSON.stringify(value)); }),
    getJsonStrict: jest.fn(async (key) => JSON.parse(previews.get(key) ?? 'null')),
  };
  const trips = {
    prepareTripForConfirmation: jest.fn().mockResolvedValue(prepared),
    findConfirmedTrip: jest.fn().mockResolvedValue(null),
    confirmPreparedTrip: jest.fn().mockImplementation(async (_, id) => ({ id })),
  };
  const service = new AssistantPublicationService(
    new ConfigService({ ASSISTANT_CHAT_ENABLED: true }), redis as never, trips as never, {} as never, {} as never,
  );
  const preview = await service.preview('owner', input as never);
  expect(preview).toMatchObject({ route: { polyline: 'route' }, vehicle: 'Xe 4 chỗ', seats: 2 });
  await expect(service.confirm('different-user', preview.id)).rejects.toThrow('hết hạn');
  expect(trips.confirmPreparedTrip).not.toHaveBeenCalled();
  const trip = await service.confirm('owner', preview.id);
  expect(trips.confirmPreparedTrip).toHaveBeenCalledWith('owner', trip.id, prepared);
  previews.clear();
  trips.findConfirmedTrip.mockResolvedValueOnce(trip);
  await expect(service.confirm('owner', preview.id)).resolves.toEqual(trip);
  expect(trips.findConfirmedTrip).toHaveBeenLastCalledWith('owner', trip.id);
  expect(trips.confirmPreparedTrip).toHaveBeenCalledTimes(1);
});

it('collects a single-trip draft in one message and requires selection of both real places', async () => {
  const place = (label: string) => ({ label, placeId: label, latitude: 10.8, longitude: 106.7 });
  const searchPlaces = jest.fn(async (label) => [place(label)]);
  const prepare = jest.fn().mockResolvedValue({ baselineRouteId: 'owner-baseline' });
  const prepareTripForConfirmation = jest.fn().mockResolvedValue({
    departureDate: new Date(), arrivalDate: new Date(), route: { polyline: 'route' },
    vehicle: { model: 'Xe A' }, schedule: { stops: [] },
  });
  const service = new AssistantPublicationService(
    new ConfigService({ ASSISTANT_CHAT_ENABLED: true }),
    { setJsonStrict: jest.fn() } as never,
    { prepareTripForConfirmation } as never,
    { getProfileByUserId: async () => ({
      vehicles: [{ id: 'owned-vehicle', model: 'Xe A', plateNumber: '123', isActive: true, verificationStatus: 'APPROVED' }],
    }) } as never,
    { searchPlaces } as never,
    { prepare } as never,
  );
  const draft: PublicationDraft = { values: {} };
  const first = await service.collect('owner', draft, {
    origin: 'FPT', destination: 'Biên Hòa', departure: '30/11/2026 07:00',
    vehicle: 'Xe A', seats: 2, rate: 1000, approval: 'MANUAL', meetingPolicy: 'ENDPOINTS_ONLY_V1', luggage: 'SMALL',
    notes: 'Nhờ khách đến điểm hẹn trước 10 phút nhé',
  });
  expect(first.reply).toContain('chọn điểm đi');
  draft.places = { 'diem di': draft.choices.options[0] };
  delete draft.choices;
  expect((await service.collect('owner', draft, {})).reply).toContain('chọn điểm đến');
  expect(prepareTripForConfirmation).not.toHaveBeenCalled();
  draft.places['diem den'] = draft.choices.options[0];
  delete draft.choices;
  expect((await service.collect('owner', draft, {})).preview.id).toBeDefined();
  expect(prepareTripForConfirmation).toHaveBeenCalledWith('owner', expect.objectContaining({
    vehicleId: 'owned-vehicle', totalSeatsOffered: 2, departureTime: new Date('2026-11-30T00:00:00Z'),
    costPerKm: 1000, isInstantBooking: false, bookingPointPolicy: 'ENDPOINTS_ONLY_V1', luggageAllowed: 'SMALL',
    driverNotes: 'Nhờ khách đến điểm hẹn trước 10 phút nhé',
    origin: expect.objectContaining({ stopName: 'FPT' }),
    destination: expect.objectContaining({ stopName: 'Biên Hòa' }),
  }));
  draft.waypoints = [{ stopName: 'Điểm dừng', stopAddress: 'Điểm dừng', latitude: 10.9, longitude: 106.8 }];
  const updated = await service.collect('owner', draft, {});
  expect(prepare).toHaveBeenCalledWith('owner', expect.objectContaining({ origin: { latitude: 10.8, longitude: 106.7 } }));
  expect(prepareTripForConfirmation).toHaveBeenLastCalledWith('owner', expect.objectContaining({
    baselineRouteId: 'owner-baseline', waypoints: draft.waypoints,
  }));
  expect(updated.preview.waypoints).toEqual([{ label: 'Điểm dừng', latitude: 10.9, longitude: 106.8 }]);
});

it('rejects draft collection without active approved vehicles and guards disabled assistant config', async () => {
  const inactiveService = new AssistantPublicationService(
    new ConfigService({ ASSISTANT_CHAT_ENABLED: false }),
    {} as never, {} as never,
    { getProfileByUserId: async () => ({ vehicles: [] }) } as never,
    {} as never,
  );
  await expect(inactiveService.collect('owner', { values: {} }, {})).resolves.toEqual({
    reply: 'Bạn cần phương tiện đang hoạt động và đã được duyệt.',
  });
  await expect(inactiveService.confirm('owner', 'preview-id')).rejects.toThrow('chưa khả dụng');
});
