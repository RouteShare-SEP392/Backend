import { DataSource } from 'typeorm';
import { AdminConductService } from './admin-conduct.service';

describe('AdminConductService', () => {
  const query = jest.fn();
  const transaction = jest.fn((_isolation, run) => run({ query }));
  const service = new AdminConductService({ transaction } as unknown as DataSource);
  beforeEach(() => jest.clearAllMocks());
  it.each([0, -1, 1.5, NaN, 10001])('rejects invalid page %s before querying', async (page) => {
    await expect(service.history(page)).rejects.toThrow('Trang lịch sử không hợp lệ.');
    expect(transaction).not.toHaveBeenCalled();
  });
  it.each([1, 2, 10000])('reads bounded consistent page %s without changing legacy violations', async (page) => {
    query.mockResolvedValueOnce([{ total: 21 }]).mockResolvedValueOnce([{ id: 'existing' }]);
    await expect(service.history(page)).resolves.toEqual({ total: 21, items: [{ id: 'existing' }] });
    expect(transaction).toHaveBeenCalledWith('REPEATABLE READ', expect.any(Function));
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining('LIMIT 20 OFFSET $1'), [(page - 1) * 20]);
    expect(query.mock.calls.every(([sql]) => !/UPDATE|DELETE|INSERT/.test(sql))).toBe(true);
  });
});
