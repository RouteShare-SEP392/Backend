import { RedisService } from '../../../core/redis/redis.service';
import { AssistantSessionService } from './assistant-session.service';

describe('AssistantSessionService', () => {
  it('rejects unavailable Redis instead of creating an in-memory session', async () => {
    const redis = { setJsonStrict: jest.fn().mockRejectedValue(new Error('unavailable')) };
    const service = new AssistantSessionService(redis as unknown as RedisService);
    await expect(service.open('owner')).rejects.toThrow('Trợ lý AI hiện chưa khả dụng.');
  });

  it('hides a conversation replaced by another conversation of the same owner', async () => {
    const redis = { getJsonStrict: jest.fn().mockResolvedValue({ id: 'new-id' }) };
    const service = new AssistantSessionService(redis as unknown as RedisService);
    await expect(service.get('owner', 'old-id')).rejects.toThrow('Phiên trò chuyện đã kết thúc.');
    expect(redis.getJsonStrict).toHaveBeenCalledWith('assistant:v2:{owner}:session');
  });
});
