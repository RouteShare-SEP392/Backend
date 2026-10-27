import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';
import { RequireApprovedDriverGuard } from './require-approved-driver.guard';
import { VerificationStatus } from '../enums/verification-status.enum';

jest.mock('@nestjs/graphql', () => {
  const original = jest.requireActual('@nestjs/graphql');
  return {
    ...original,
    GqlExecutionContext: {
      create: jest.fn(),
    },
  };
});

describe('RequireApprovedDriverGuard', () => {
  let guard: RequireApprovedDriverGuard;
  let driverProfileRepo: any;
  let vehicleRepo: any;
  let mockContext: ExecutionContext;
  let mockRequest: any;

  beforeEach(() => {
    mockRequest = {
      user: { userId: 'uuid-user-1' },
    };

    (GqlExecutionContext.create as jest.Mock).mockReturnValue({
      getContext: () => ({ req: mockRequest }),
    });

    driverProfileRepo = {
      findOne: jest.fn(),
    };

    vehicleRepo = {
      findOne: jest.fn(),
    };

    guard = new RequireApprovedDriverGuard(driverProfileRepo, vehicleRepo);
    mockContext = {} as ExecutionContext;
  });

  it('should throw ForbiddenException if user is not in request context', async () => {
    mockRequest.user = null;

    await expect(guard.canActivate(mockContext)).rejects.toThrow(
      new ForbiddenException('Yêu cầu đăng nhập để thực hiện hành động này.'),
    );
  });

  it('should throw ForbiddenException if driver profile does not exist', async () => {
    driverProfileRepo.findOne.mockResolvedValue(null);

    await expect(guard.canActivate(mockContext)).rejects.toThrow(
      new ForbiddenException('Bạn chưa hoàn tất xác thực hồ sơ tài xế (CCCD & GPLX) để thực hiện hành động này.'),
    );
  });

  it('should throw ForbiddenException if driver profile is PENDING', async () => {
    driverProfileRepo.findOne.mockResolvedValue({
      id: 'uuid-driver-1',
      verificationStatus: VerificationStatus.PENDING,
    });

    await expect(guard.canActivate(mockContext)).rejects.toThrow(
      new ForbiddenException('Bạn chưa hoàn tất xác thực hồ sơ tài xế (CCCD & GPLX) để thực hiện hành động này.'),
    );
  });

  it('should throw ForbiddenException if driver profile is APPROVED but has no approved active vehicle', async () => {
    driverProfileRepo.findOne.mockResolvedValue({
      id: 'uuid-driver-1',
      verificationStatus: VerificationStatus.APPROVED,
    });
    vehicleRepo.findOne.mockResolvedValue(null);

    await expect(guard.canActivate(mockContext)).rejects.toThrow(
      new ForbiddenException('Bạn cần có ít nhất một phương tiện đã được duyệt (APPROVED) và đang hoạt động để đăng chuyến.'),
    );
  });

  it('should throw ForbiddenException if driver is currently suspended', async () => {
    const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
    driverProfileRepo.findOne.mockResolvedValue({
      id: 'uuid-driver-1',
      verificationStatus: VerificationStatus.APPROVED,
      suspendedUntil: futureDate,
    });

    await expect(guard.canActivate(mockContext)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('formats suspension rejection in Vietnam time regardless of server timezone', async () => {
    driverProfileRepo.findOne.mockResolvedValue({
      verificationStatus: VerificationStatus.APPROVED,
      suspendedUntil: new Date('2099-10-27T13:32:42Z'),
    });
    await expect(guard.canActivate(mockContext)).rejects.toThrow('20:32:42 27/10/2099');
  });

  it('should return true and attach driverProfile and primaryVehicle when all checks pass', async () => {
    const mockProfile = {
      id: 'uuid-driver-1',
      verificationStatus: VerificationStatus.APPROVED,
    };
    const mockVehicle = {
      id: 'uuid-vehicle-1',
      verificationStatus: VerificationStatus.APPROVED,
      isActive: true,
    };

    driverProfileRepo.findOne.mockResolvedValue(mockProfile);
    vehicleRepo.findOne.mockResolvedValue(mockVehicle);

    const result = await guard.canActivate(mockContext);
    expect(result).toBe(true);
    expect(mockRequest.driverProfile).toEqual(mockProfile);
    expect(mockRequest.primaryVehicle).toEqual(mockVehicle);
  });
});
