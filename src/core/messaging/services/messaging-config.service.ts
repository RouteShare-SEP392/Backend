export function readMessagingConfig(env: Record<string, string | undefined>) {
    const role = env.APP_ROLE ?? 'api';
    if (!['api', 'worker'].includes(role))
        throw new Error('APP_ROLE không hợp lệ.');
    const prefetch = Number(env.AMQP_PREFETCH ?? 10);
    if (!Number.isInteger(prefetch) || prefetch < 1 || prefetch > 100)
        throw new Error('AMQP_PREFETCH không hợp lệ.');
    let url: URL | undefined;
    if (env.AMQP_URL) {
        try {
            url = new URL(env.AMQP_URL);
        }
        catch {
            throw new Error('AMQP_URL không hợp lệ.');
        }
        if (!['amqp:', 'amqps:'].includes(url.protocol))
            throw new Error('AMQP_URL không hợp lệ.');
        if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.protocol !== 'amqps:')
            throw new Error('Kết nối broker từ xa phải dùng TLS.');
    }
    if (role === 'worker' && !url)
        throw new Error('Thiếu AMQP_URL.');
    return { role, amqpUrl: env.AMQP_URL, prefetch, batchSize: 50, leaseSeconds: 30, pollMs: 1000 };
}
