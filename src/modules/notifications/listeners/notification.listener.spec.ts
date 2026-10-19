import { Test, TestingModule } from '@nestjs/testing';
import { NotificationListener } from './notification.listener';
import { FirebaseNotificationService } from '../services/firebase-notification.service';
import { TripDepartureReminderEvent } from '../../trips/events/trip-departure-reminder.event';
import { TripNoShowDetectedEvent } from '../../trips/events/trip-no-show.event';
import { TripExpiredEvent } from '../../trips/events/trip-expired.event';

describe('NotificationListener', () => {
  let listener: NotificationListener;
  let notificationService: jest.Mocked<FirebaseNotificationService>;

  beforeEach(async () => {
    notificationService = {
      sendToUsers: jest.fn().mockResolvedValue(undefined),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationListener,
        {
          provide: FirebaseNotificationService,
          useValue: notificationService,
        },
      ],
    }).compile();

    listener = module.get<NotificationListener>(NotificationListener);
  });

  it('should send departure reminder to driver', async () => {
    const event = new TripDepartureReminderEvent('trip-1', 'driver-1', new Date());

    await listener.handleTripDepartureReminder(event);

    expect(notificationService.sendToUsers).toHaveBeenCalledWith(
      ['driver-1'],
      expect.objectContaining({
        title: expect.stringContaining('khởi hành'),
        data: expect.objectContaining({ tripId: 'trip-1', type: 'TRIP_DEPARTURE_REMINDER' }),
      }),
    );
  });

  it('should send no-show warning to driver and cancellation to passengers', async () => {
    const event = new TripNoShowDetectedEvent(
      'trip-1',
      'driver-1',
      ['booking-1', 'booking-2'],
      ['passenger-1', 'passenger-2'],
    );

    await listener.handleTripNoShow(event);

    // Should call twice: once for driver, once for passengers
    expect(notificationService.sendToUsers).toHaveBeenCalledTimes(2);

    expect(notificationService.sendToUsers).toHaveBeenNthCalledWith(
      1,
      ['driver-1'],
      expect.objectContaining({
        title: expect.stringContaining('quá giờ khởi hành'),
        data: expect.objectContaining({ type: 'TRIP_NO_SHOW_DRIVER' }),
      }),
    );

    expect(notificationService.sendToUsers).toHaveBeenNthCalledWith(
      2,
      ['passenger-1', 'passenger-2'],
      expect.objectContaining({
        title: expect.stringContaining('đã bị hủy'),
        data: expect.objectContaining({ type: 'TRIP_NO_SHOW_PASSENGER' }),
      }),
    );
  });

  it('should send expired notification to driver when trip has no passengers', async () => {
    const event = new TripExpiredEvent('trip-1', 'driver-1', new Date());

    await listener.handleTripExpired(event);

    expect(notificationService.sendToUsers).toHaveBeenCalledWith(
      ['driver-1'],
      expect.objectContaining({
        title: expect.stringContaining('hết hạn'),
        data: expect.objectContaining({ tripId: 'trip-1', type: 'TRIP_EXPIRED' }),
      }),
    );
  });
});
