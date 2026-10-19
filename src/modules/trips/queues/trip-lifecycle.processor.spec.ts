jest.mock('@nestjs/bullmq', () => ({
  Processor: () => () => {},
  WorkerHost: class {
    process() {}
  },
  InjectQueue: () => () => {},
}));

import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { TripLifecycleProcessor } from './trip-lifecycle.processor';
import {
  JOB_TRIP_DEPARTURE_REMINDER,
  JOB_TRIP_NO_SHOW_CHECK,
} from './trip-lifecycle.constants';
import { Trip } from '../entities/trip.entity';
import { TripStatus } from '../enums/trip-status.enum';
import { EVENT_BUS_TOKEN } from '../../../core/events/constants/events.constants';
import { IEventBus } from '../../../core/events/interfaces/event-bus.interface';
import { TripExpiredEvent } from '../events/trip-expired.event';
import { DriverViolationService } from '../../drivers/services/driver-violation.service';
import { TripDepartureReminderEvent } from '../events/trip-departure-reminder.event';

describe('TripLifecycleProcessor', () => {
  let processor: TripLifecycleProcessor;
  let eventBus: jest.Mocked<IEventBus>;
  let dataSource: any;
  let mockManager: any;

  beforeEach(async () => {
    eventBus = {
      publish: jest.fn().mockResolvedValue(undefined),
      publishAll: jest.fn().mockResolvedValue(undefined),
    };

    mockManager = {
      findOne: jest.fn(),
      save: jest.fn().mockImplementation((entityClass, entity) => Promise.resolve(entity)),
    };

    dataSource = {
      getRepository: jest.fn().mockReturnValue({
        findOne: jest.fn(),
      }),
      transaction: jest.fn().mockImplementation(async (cb) => cb(mockManager)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TripLifecycleProcessor,
        { provide: DriverViolationService, useValue: { recordExpiry: jest.fn().mockResolvedValue(undefined) } },
        { provide: DataSource, useValue: dataSource },
        { provide: EVENT_BUS_TOKEN, useValue: eventBus },
      ],
    }).compile();

    processor = module.get<TripLifecycleProcessor>(TripLifecycleProcessor);
  });

  describe('handleDepartureReminder', () => {
    it('should emit TripDepartureReminderEvent if trip is still PUBLISHED', async () => {
      const mockTrip = {
        id: 'trip-1',
        driverId: 'driver-1',
        departureTime: new Date(),
        status: TripStatus.PUBLISHED,
      } as Trip;

      dataSource.getRepository().findOne.mockResolvedValue(mockTrip);

      await processor.process({
        name: JOB_TRIP_DEPARTURE_REMINDER,
        data: { tripId: 'trip-1', driverId: 'driver-1' },
      } as any);

      expect(eventBus.publish).toHaveBeenCalledWith(
        expect.any(TripDepartureReminderEvent),
      );
    });

    it('should ignore if trip is not PUBLISHED (e.g. IN_PROGRESS)', async () => {
      const mockTrip = {
        id: 'trip-1',
        driverId: 'driver-1',
        departureTime: new Date(),
        status: TripStatus.IN_PROGRESS,
      } as Trip;

      dataSource.getRepository().findOne.mockResolvedValue(mockTrip);

      await processor.process({
        name: JOB_TRIP_DEPARTURE_REMINDER,
        data: { tripId: 'trip-1', driverId: 'driver-1' },
      } as any);

      expect(eventBus.publish).not.toHaveBeenCalled();
    });
  });

  describe('handleNoShowCheck', () => {
    it('should transition trip to EXPIRED when 0 seats booked and emit TripExpiredEvent', async () => {
      const mockTrip = {
        id: 'trip-empty',
        driverId: 'driver-1',
        departureTime: new Date(),
        status: TripStatus.PUBLISHED,
        totalSeatsOffered: 3,
        availableSeats: 3, // 0 booked
      } as Trip;

      mockManager.findOne.mockResolvedValue(mockTrip);

      await processor.process({
        name: JOB_TRIP_NO_SHOW_CHECK,
        data: { tripId: 'trip-empty' },
      } as any);

      expect(mockTrip.status).toBe(TripStatus.EXPIRED);
      expect(mockManager.save).toHaveBeenCalledWith(Trip, mockTrip);
      expect(eventBus.publish).toHaveBeenCalledWith(
        expect.any(TripExpiredEvent),
      );
    });

    it('refuses to cancel booked trips until booking integration is available', async () => {
      const trip = { id: 'trip-booked', status: TripStatus.PUBLISHED, totalSeatsOffered: 3, availableSeats: 1 };
      mockManager.findOne.mockResolvedValue(trip);
      await expect(processor.handleNoShowCheck({ tripId: trip.id })).rejects.toThrow('nghiệp vụ đặt chỗ');
      expect(trip.status).toBe(TripStatus.PUBLISHED);
      expect(mockManager.save).not.toHaveBeenCalled();
      expect(eventBus.publish).not.toHaveBeenCalled();
    });
    it('rolls back expiry when the violation write fails', async () => {
      mockManager.findOne.mockResolvedValue({ id: 'trip', driverId: 'driver', departureTime: new Date(), status: TripStatus.PUBLISHED, totalSeatsOffered: 3, availableSeats: 3 });
      (processor as any).violations.recordExpiry.mockRejectedValue(new Error('violation failed'));
      await expect(processor.handleNoShowCheck({ tripId: 'trip' })).rejects.toThrow('violation failed');
      expect(mockManager.save).not.toHaveBeenCalled();
      expect(eventBus.publish).not.toHaveBeenCalled();
    });
    it('publishes only after transaction commit', async () => {
      mockManager.findOne.mockResolvedValue({ id: 'trip', driverId: 'driver', departureTime: new Date(), status: TripStatus.PUBLISHED, totalSeatsOffered: 3, availableSeats: 3 });
      let committed = false;
      dataSource.transaction.mockImplementation(async (cb: any) => {
        const result = await cb(mockManager);
        expect(eventBus.publish).not.toHaveBeenCalled();
        committed = true;
        return result;
      });
      eventBus.publish.mockImplementation(async () => { expect(committed).toBe(true); });
      await processor.handleNoShowCheck({ tripId: 'trip' });
      expect(eventBus.publish).toHaveBeenCalledTimes(1);
    });
    it('redelivers expiry on a post-commit retry without another state write', async () => {
      mockManager.findOne.mockResolvedValue({ id: 'trip', driverId: 'driver', departureTime: new Date(), status: TripStatus.EXPIRED });
      await processor.handleNoShowCheck({ tripId: 'trip' });
      expect(mockManager.save).not.toHaveBeenCalled();
      expect(eventBus.publish).toHaveBeenCalledWith(expect.any(TripExpiredEvent));
    });
    it('does not publish if commit fails', async () => {
      mockManager.findOne.mockResolvedValue({ id: 'trip', driverId: 'driver', departureTime: new Date(), status: TripStatus.PUBLISHED, totalSeatsOffered: 3, availableSeats: 3 });
      dataSource.transaction.mockImplementation(async (cb: any) => { await cb(mockManager); throw new Error('commit failed'); });
      await expect(processor.handleNoShowCheck({ tripId: 'trip' })).rejects.toThrow('commit failed');
      expect(eventBus.publish).not.toHaveBeenCalled();
    });

    it('should skip if trip has already transitioned away from PUBLISHED', async () => {
      const mockTrip = {
        id: 'trip-done',
        driverId: 'driver-1',
        status: TripStatus.IN_PROGRESS,
        totalSeatsOffered: 3,
        availableSeats: 1,
      } as Trip;

      mockManager.findOne.mockResolvedValue(mockTrip);

      await processor.process({
        name: JOB_TRIP_NO_SHOW_CHECK,
        data: { tripId: 'trip-done' },
      } as any);

      expect(mockManager.save).not.toHaveBeenCalled();
      expect(eventBus.publish).not.toHaveBeenCalled();
    });
  });
});
