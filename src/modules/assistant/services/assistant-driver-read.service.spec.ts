import { AssistantDriverReadService } from './assistant-driver-read.service';

it('reads only the signed-in owner and distinguishes approved vehicles from publishing eligibility', async () => {
  const getProfileByUserId = jest.fn().mockResolvedValue({
    verificationStatus: 'APPROVED',
    vehicles: [{ model: 'Vios', verificationStatus: 'APPROVED', isActive: false }],
  });
  const service = new AssistantDriverReadService({ getProfileByUserId } as never, {} as never, {} as never);
  expect((await service.answer('owner', 'SUMMARY')).reply).toContain('1 xe đã được duyệt');
  expect(await service.answer('owner', 'PUBLISH')).toMatchObject({ destination: 'DRIVER_PROFILE' });
  expect(getProfileByUserId.mock.calls).toEqual([['owner'], ['owner']]);
  expect((await service.answer('owner', 'VEHICLES')).reply).toContain('Vios — không hoạt động');
  getProfileByUserId.mockResolvedValueOnce(null);
  expect((await service.answer('owner', 'SUMMARY')).reply).toContain('0 xe đã được duyệt');
  getProfileByUserId.mockRejectedValueOnce(new Error('offline'));
  expect((await service.answer('owner', 'SUMMARY')).reply).toContain('chưa tải được');
});

it('uses owner ratings with real review counts and excludes sensitive profile fields', async () => {
  const findById = jest.fn().mockResolvedValue({
    fullName: 'Nguyễn An', phone: '0900000000', passwordHash: 'hidden',
    isPhoneVerified: true, ratingAsDriver: '4.50', ratingAsPassenger: '5.00',
  });
  const load = jest.fn().mockResolvedValue({ driver: 2, passenger: 0 });
  const service = new AssistantDriverReadService(
    {} as never, { findById } as never, { createLoader: () => load } as never,
  );
  const reply = await service.account('owner', true, true);
  expect(findById).toHaveBeenCalledWith('owner');
  expect(load).toHaveBeenCalledWith('owner');
  expect(reply).toContain('Nguyễn An');
  expect(reply).toContain('4,5/5 từ 2 lượt đánh giá');
  expect(reply).toContain('Hành khách: Chưa có đánh giá');
  expect(reply).not.toMatch(/0900000000|hidden/);
});
