import { NotFoundException } from '@nestjs/common';
import { BookingQueryService } from './booking-query.service';

describe('BookingQueryService', () => {
  it('does not reveal another passenger booking to a third party', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const service = new BookingQueryService({query} as never);
    await expect(service.findForActor('other', 'booking')).rejects.toBeInstanceOf(NotFoundException);
    expect(query.mock.calls[0][1]).toEqual(['booking', 'other']);
  });
});
