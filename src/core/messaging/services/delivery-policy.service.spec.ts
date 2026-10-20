import { retryDestination } from './delivery-policy.service';
import { PermanentMessageError } from '../contracts/event-envelope';
describe('bounded retry policy', () => {
    it('delays transient errors three times then parks them', () => {
        const error = new Error('timeout');
        expect([0, 1, 2, 3].map(a => retryDestination('q', a, error))).toEqual(['q.retry.10000', 'q.retry.60000', 'q.retry.300000', 'q.dlq']);
    });
    it('parks invalid envelopes without retry', () => expect(retryDestination('q', 0, new PermanentMessageError())).toBe('q.dlq'));
});
