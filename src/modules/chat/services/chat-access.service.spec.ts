import { ChatAccessService } from './chat-access.service';

describe('ChatAccessService', () => {
  const service = new ChatAccessService();
  const cutoff = new Date('2026-11-17T10:00:00.000Z');

  it('allows only participants to access an open conversation', () => {
    expect(service.resolve(['driver', 'passenger'], 'driver', null, cutoff)).toBe('SEND');
    expect(service.resolve(['driver', 'passenger'], 'other', null, cutoff)).toBe('NONE');
  });

  it('switches to read-only at the cutoff and revokes access exactly 24 hours later', () => {
    const day = 24 * 60 * 60 * 1000;
    const state = (time: number) =>
      service.resolve(['driver', 'passenger'], 'passenger', cutoff, new Date(time));
    expect(state(cutoff.getTime() - 1)).toBe('SEND');
    expect(state(cutoff.getTime())).toBe('READ');
    expect(state(cutoff.getTime() + day - 1)).toBe('READ');
    expect(state(cutoff.getTime() + day)).toBe('NONE');
  });

  it('calculates the persisted send cutoff from event time and grace minutes', () => {
    expect(service.sendCutoff(cutoff, 0)).toEqual(cutoff);
    expect(service.sendCutoff(cutoff, 120)).toEqual(new Date('2026-11-17T12:00:00.000Z'));
  });
});
