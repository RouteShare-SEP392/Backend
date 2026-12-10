import { DriverTripSummaryService } from './driver-trip-summary.service';

it('rejects non-owners before reading passenger intervals', async () => {
  const query = jest.fn(async () => []);
  await expect(new DriverTripSummaryService({query} as never).get('other', 'trip')).rejects.toThrow('Không tìm thấy chuyến đi.');
  expect(query).toHaveBeenCalledTimes(1);
});

it('projects confirmed partial intervals and independent request totals without writing stops', async () => {
  const query = jest.fn(async (sql: string, _params?: unknown[]) => {
    if (sql.startsWith('SELECT total_seats_offered')) return [{total_seats_offered: 3}];
    if (sql.includes('FROM trip_legs')) return [{id: 'leg', fromLabel: 'A', toLabel: 'C'}];
    if (sql.includes('FROM booking_segments')) return [{
      tripLegId: 'leg', startFraction: '0.3', endFraction: '0.8', seatsBooked: 1,
      pickupLabel: 'Điểm hẹn đón', dropoffLabel: 'Điểm hẹn trả',
    }];
    if (sql.includes('FROM bookings b JOIN users')) return [{id: 'booking', pickupLatitude: 10, pickupLongitude: 106}];
    return [{pendingCount: 2, nextPendingPickup: null, confirmedCount: 1, passengerJourneys: 1}];
  });
  const result = await new DriverTripSummaryService({query} as never).get('driver', 'trip');
  expect(result.mapBookings).toEqual([{id: 'booking', pickupLatitude: 10, pickupLongitude: 106}]);
  const mapSql = query.mock.calls.find(([sql]) => sql.includes('FROM bookings b JOIN users'))?.[0];
  expect(mapSql).toContain("b.status='CONFIRMED'");
  expect(mapSql).not.toContain('LIMIT');
  expect(result.intervals.map(row => row.availableSeats)).toEqual([3, 2, 3]);
  expect(result.intervals.map(({fromLabel, toLabel}) => [fromLabel, toLabel]))
    .toEqual([['A', 'Điểm hẹn đón'], ['Điểm hẹn đón', 'Điểm hẹn trả'], ['Điểm hẹn trả', 'C']]);
  expect(result).toMatchObject({pendingCount: 2, confirmedCount: 1, passengerJourneys: 1});
  expect(query.mock.calls[0][1]).toEqual(['trip', 'driver']);
  const intervalSql = query.mock.calls.find(([sql]) => sql.includes('FROM booking_segments'))?.[0];
  expect(intervalSql).toContain("b.status='CONFIRMED'");
  expect(intervalSql).toContain("COALESCE(NULLIF(BTRIM(b.pickup_meeting_label), ''), 'Điểm đón trên tuyến')");
  expect(intervalSql).toContain("COALESCE(NULLIF(BTRIM(b.dropoff_meeting_label), ''), 'Điểm trả trên tuyến')");
  expect(intervalSql).not.toMatch(/b\.(pickup|dropoff)_label\b/);
  expect(query.mock.calls.every(([sql]) => sql.trim().startsWith('SELECT'))).toBe(true);
});
