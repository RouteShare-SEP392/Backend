import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DriverViolationListener } from './driver-violation.listener';
import { DriverProfile } from '../entities/driver-profile.entity';
import { DriverViolation } from '../entities/driver-violation.entity';
import { ViolationType } from '../enums/violation-type.enum';
import { PenaltyAction } from '../enums/penalty-action.enum';
import { TripNoShowDetectedEvent } from '../../trips/events/trip-no-show.event';
import { TripExpiredEvent } from '../../trips/events/trip-expired.event';

describe('DriverViolationListener', () => {
  let listener: DriverViolationListener;
  let driverProfileRepo: any;
  let driverViolationRepo: any;

  beforeEach(async () => {
    driverProfileRepo = {
      findOne: jest.fn(),
      save: jest.fn().mockImplementation((profile) => Promise.resolve(profile)),
    };

    driverViolationRepo = {
      create: jest.fn().mockImplementation((dto) => dto),
      save: jest.fn().mockImplementation((violation) => Promise.resolve(violation)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DriverViolationListener,
        {
          provide: getRepositoryToken(DriverProfile),
          useValue: driverProfileRepo,
        },
        {
          provide: getRepositoryToken(DriverViolation),
          useValue: driverViolationRepo,
        },
      ],
    }).compile();

    listener = module.get<DriverViolationListener>(DriverViolationListener);
  });

  describe('handleTripNoShow', () => {
    it('Strike 1: should suspend driver for 24h and log violation', async () => {
      const mockProfile = {
        id: 'p-1',
        userId: 'driver-1',
        noShowStrikeCount: 0,
        suspendedUntil: null,
      } as unknown as DriverProfile;

      driverProfileRepo.findOne.mockResolvedValue(mockProfile);

      const event = new TripNoShowDetectedEvent(
        'trip-1',
        'driver-1',
        ['booking-1', 'booking-2'],
        ['pass-1', 'pass-2'],
      );

      await listener.handleTripNoShow(event);

      expect(mockProfile.noShowStrikeCount).toBe(1);
      expect(mockProfile.suspendedUntil).toBeDefined();
      expect(driverProfileRepo.save).toHaveBeenCalledWith(mockProfile);

      expect(driverViolationRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          driverId: 'driver-1',
          tripId: 'trip-1',
          violationType: ViolationType.NO_SHOW_WITH_PASSENGERS,
          penaltyAction: PenaltyAction.SUSPENDED_24H,
          affectedPassengersCount: 2,
        }),
      );
    });

    it('Strike 2: should suspend driver for 72h', async () => {
      const mockProfile = {
        id: 'p-1',
        userId: 'driver-1',
        noShowStrikeCount: 1,
      } as unknown as DriverProfile;

      driverProfileRepo.findOne.mockResolvedValue(mockProfile);

      const event = new TripNoShowDetectedEvent('trip-2', 'driver-1', ['b-1'], ['p-1']);
      await listener.handleTripNoShow(event);

      expect(mockProfile.noShowStrikeCount).toBe(2);
      expect(driverViolationRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          penaltyAction: PenaltyAction.SUSPENDED_72H,
        }),
      );
    });

    it('Strike 3+: should revoke / suspend indefinitely (30 days)', async () => {
      const mockProfile = {
        id: 'p-1',
        userId: 'driver-1',
        noShowStrikeCount: 2,
      } as unknown as DriverProfile;

      driverProfileRepo.findOne.mockResolvedValue(mockProfile);

      const event = new TripNoShowDetectedEvent('trip-3', 'driver-1', ['b-1'], ['p-1']);
      await listener.handleTripNoShow(event);

      expect(mockProfile.noShowStrikeCount).toBe(3);
      expect(driverViolationRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          penaltyAction: PenaltyAction.REVOKED_DRIVER_LICENSE,
        }),
      );
    });
  });

  describe('handleTripExpired', () => {
    it('should log EXPIRED_WITHOUT_PASSENGERS without penalty', async () => {
      const event = new TripExpiredEvent('trip-empty', 'driver-1', new Date());

      await listener.handleTripExpired(event);

      expect(driverViolationRepo.create).toHaveBeenCalledWith({
        driverId: 'driver-1',
        tripId: 'trip-empty',
        violationType: ViolationType.EXPIRED_WITHOUT_PASSENGERS,
        penaltyAction: PenaltyAction.NONE,
        affectedPassengersCount: 0,
      });
      expect(driverViolationRepo.save).toHaveBeenCalled();
    });
  });
});
