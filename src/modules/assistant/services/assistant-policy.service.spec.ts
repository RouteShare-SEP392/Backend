import { AssistantPolicyService } from './assistant-policy.service';
import { SETTINGS_REGISTRY } from '../../settings/settings.registry';

it('reads the current fee and formats the update time of that setting in Vietnam time', async () => {
  const key = SETTINGS_REGISTRY.platformFeePercent.key;
  const snapshot = jest.fn()
    .mockResolvedValueOnce({ values: { platformFeePercent: 10 }, updatedAt: new Map() })
    .mockResolvedValueOnce({
      values: { platformFeePercent: 12 },
      updatedAt: new Map([[key, new Date('2026-11-26T07:30:00Z')]]),
    });
  const service = new AssistantPolicyService({ getAppSettingsSnapshot: snapshot } as never);
  expect(await service.answerTopic('PLATFORM_FEE')).toContain('cấu hình mặc định');
  expect(await service.answer('còn phí nền tảng ?')).toMatch(/12%.*14:30, 26 Th11 2026/);
  expect(snapshot).toHaveBeenCalledTimes(2);
});
