import { BadRequestException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { DataSource } from 'typeorm';
import { AdminReadService } from './admin-read.service';
import { AdminResolver } from '../admin.resolver';
import { GqlJwtGuard } from '../../../common/guards/gql-jwt.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';

describe('Admin read boundary', () => {
  const query = jest.fn();
  const transaction = jest.fn(async (_level, callback) => callback({ query }));
  const service = new AdminReadService({ transaction } as unknown as DataSource);
  beforeEach(() => jest.clearAllMocks());

  it('authenticates before checking ADMIN role on every resolver method', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AdminResolver)).toEqual([GqlJwtGuard, RolesGuard]);
    expect(Reflect.getMetadata('roles', AdminResolver)).toEqual(['ADMIN']);
  });
  it.each([{ page: 0, pageSize: 10 }, { page: 1, pageSize: 101 }, { page: 1.5, pageSize: 10 }])('rejects invalid paging before database access', async (input) => {
    await expect(service.records('bookings', input)).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('rejects unknown data sources before executing SQL', async () => {
    await expect(service.records('users; DELETE FROM users', { page: 1, pageSize: 10 })).rejects.toBeInstanceOf(BadRequestException);
    expect(query).not.toHaveBeenCalled();
  });
  it('parameterizes search and uses bounded, consistent reads', async () => {
    query.mockResolvedValueOnce([{ total: 1 }]).mockResolvedValueOnce([{ id: 'record' }]);
    const search = "'; DROP TABLE users; --";
    const result = await service.records('bookings', { page: 2, pageSize: 10, search });
    expect(transaction).toHaveBeenCalledWith('REPEATABLE READ', expect.any(Function));
    expect(query.mock.calls[1][0]).not.toContain(search);
    expect(query.mock.calls[1][1]).toEqual([search, 10, 10]);
    expect(result).toEqual({ total: 1, items: [{ id: 'record' }], page: 2, pageSize: 10 });
  });
});

describe('AdminReadService verification counts', () => {
  it('returns a count-only projection without loading verification entities', async () => {
    const query = jest.fn().mockResolvedValue([{ drivers: 12, vehicles: 3 }]);
    const service = new AdminReadService({ query } as unknown as DataSource);

    await expect(service.verificationCounts()).resolves.toEqual({ drivers: 12, vehicles: 3 });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0]).toContain('count(*)');
    expect(query.mock.calls[0][0]).not.toContain('document_number');
  });
});
