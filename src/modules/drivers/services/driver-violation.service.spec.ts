import { DriverViolationService } from './driver-violation.service';
import { DriverProfile } from '../entities/driver-profile.entity';
import { DriverViolation } from '../entities/driver-violation.entity';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';
import { PenaltyAction } from '../enums/penalty-action.enum';
import { TripNoShowDetectedEvent } from '../../trips/events/trip-no-show.event';
import { TripExpiredEvent } from '../../trips/events/trip-expired.event';

describe('DriverViolationService transaction integrity', () => {
  let manager: any;
  let profile: any;
  let service: DriverViolationService;
  beforeEach(() => {
    profile = { noShowStrikeCount: 0, verificationStatus: VerificationStatus.APPROVED };
    manager = {
      findOne: jest.fn(async entity => entity === DriverProfile ? profile : null),
      create: jest.fn((entity, data) => data), save: jest.fn().mockResolvedValue({}),
    };
    service = new DriverViolationService({ transaction: (cb: any) => cb(manager) } as any);
  });
  it.each([[0, PenaltyAction.SUSPENDED_24H, 24], [1, PenaltyAction.SUSPENDED_72H, 72]])('applies strike %i atomically', async (count, action, hours) => {
    profile.noShowStrikeCount = count;
    const before = Date.now();
    await service.handleTripNoShow(new TripNoShowDetectedEvent('trip', 'driver', ['b'], ['p']));
    expect(manager.findOne).toHaveBeenCalledWith(DriverProfile, expect.objectContaining({ lock: { mode: 'pessimistic_write' } }));
    expect(profile.noShowStrikeCount).toBe(count + 1);
    expect(profile.suspendedUntil.getTime()).toBeGreaterThanOrEqual(before + hours * 3600000);
    expect(manager.save).toHaveBeenCalledWith(DriverViolation, expect.objectContaining({ penaltyAction: action }));
  });
  it('revokes approval at strike three rather than restoring it after 30 days', async () => {
    profile.noShowStrikeCount = 2;
    await service.handleTripNoShow(new TripNoShowDetectedEvent('trip', 'driver', ['b'], ['p']));
    expect(profile.verificationStatus).toBe(VerificationStatus.REJECTED);
    expect(profile.noShowStrikeCount).toBe(3);
  });
  it('does not count the same trip twice', async () => {
    manager.findOne.mockImplementation(async (entity: any) => entity === DriverProfile ? profile : { id: 'existing' });
    await service.handleTripNoShow(new TripNoShowDetectedEvent('trip', 'driver', ['b'], ['p']));
    expect(profile.noShowStrikeCount).toBe(0);
    expect(manager.save).not.toHaveBeenCalled();
  });
  it('logs an empty expiry without penalty', async () => {
    await service.handleTripExpired(new TripExpiredEvent('trip', 'driver', new Date()));
    expect(manager.save).toHaveBeenCalledWith(DriverViolation, expect.objectContaining({ penaltyAction: PenaltyAction.NONE }));
    expect(profile.noShowStrikeCount).toBe(0);
  });
  it('propagates failed writes to roll back the caller transaction', async () => {
    manager.save.mockRejectedValue(new Error('db unavailable'));
    await expect(service.handleTripNoShow(new TripNoShowDetectedEvent('trip', 'driver', ['b'], ['p']))).rejects.toThrow('db unavailable');
  });
});
