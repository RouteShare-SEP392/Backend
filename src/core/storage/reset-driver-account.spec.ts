const { resetDriverAccount, parseOptions } = require('../../../scripts/reset-driver-account');

describe('Driver reset safety', () => {
  let client: any;
  beforeEach(() => {
    client = {
      query: jest.fn(async (sql: string) => {
        if (sql.startsWith('SELECT id, email')) return { rows: [{ id: 'owner', email: 'test@example.com' }] };
        if (sql.startsWith('SELECT id FROM driver_profiles')) return { rows: [{ id: 'profile' }] };
        if (sql.startsWith('SELECT id FROM vehicles')) return { rows: [{ id: 'vehicle' }] };
        if (sql.startsWith('SELECT EXISTS')) return { rows: [{ present: false }] };
        return { rows: [] };
      }),
    };
  });
  it.each(['production', undefined, 'staging'])('blocks environment %s', (env) => {
    expect(() => parseOptions(['--email', 'test@example.com', '--apply'], env)).toThrow();
  });
  it('requires explicit target and previews by default', () => {
    expect(() => parseOptions([], 'development')).toThrow();
    expect(parseOptions(['--email', 'test@example.com'], 'test').apply).toBe(false);
  });
  it('preview never deletes or commits', async () => {
    await resetDriverAccount(client, 'test@example.com');
    expect(client.query.mock.calls.some(([sql]) => /^(DELETE|UPDATE|COMMIT)/.test(sql))).toBe(false);
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  });
  it('rolls back on intermediate failure and stops subsequent deletion', async () => {
    const original = client.query.getMockImplementation();
    client.query.mockImplementation(async (sql, ...args) => {
      if (sql.startsWith('DELETE FROM vehicles')) throw new Error('FK failure');
      return original(sql, ...args);
    });
    await expect(resetDriverAccount(client, 'test@example.com', true)).rejects.toThrow('FK failure');
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(
      client.query.mock.calls.some(([sql]) => sql === 'COMMIT' || sql.startsWith('DELETE FROM driver_profiles')),
    ).toBe(false);
  });
  it('refuses trip or violation history without deleting anything', async () => {
    const original = client.query.getMockImplementation();
    client.query.mockImplementation(async (sql, ...args) =>
      sql.startsWith('SELECT EXISTS') ? { rows: [{ present: true }] } : original(sql, ...args),
    );
    await expect(resetDriverAccount(client, 'test@example.com', true)).rejects.toThrow();
    expect(client.query.mock.calls.some(([sql]) => sql.startsWith('DELETE'))).toBe(false);
  });
  it('applies transaction to one explicitly selected user', async () => {
    await resetDriverAccount(client, 'test@example.com', true);
    expect(client.query).toHaveBeenCalledWith('SELECT id, email FROM users WHERE LOWER(email) = LOWER($1) FOR UPDATE', [
      'test@example.com',
    ]);
    expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  });
});
