import { Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { connect, ChannelModel, ConfirmChannel, Channel } from 'amqplib';
import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import { readMessagingConfig } from '../services/messaging-config.service';
import { declareTopology } from '../services/rabbit-topology.service';
import { MessagePublisher } from '../interfaces/message-publisher.interface';
import { RabbitPublisherChannel } from '../adapters/rabbit-publisher-channel';
import { OutboxRelay } from '../services/outbox-relay.service';
import { DeliveryDispatcher } from './delivery-dispatcher';
import { QUEUES } from '../contracts/messaging.constants';
import { BookingNotificationService } from '../../../modules/notifications/services/booking-notification.service';
import { PushDeliveryService } from '../../../modules/notifications/services/push-delivery.service';
import { MessagingHealth } from '../services/messaging-health.service';
export class MessagingWorker implements OnModuleInit, OnModuleDestroy {
    private stopping = false;
    private running: Promise<void>;
    private connection: ChannelModel;
    private publisherChannel: ConfirmChannel;
    private consumerChannel: Channel;
    private tags: string[] = [];
    private active = new Set<Promise<void>>();
    private readonly logger = new Logger(MessagingWorker.name);
    constructor(private readonly db: DataSource, private readonly push: PushDeliveryService, private readonly health: MessagingHealth,
        private readonly publisher: MessagePublisher, private readonly publisherChannels: RabbitPublisherChannel) { }
    onModuleInit() { readMessagingConfig({ ...process.env, APP_ROLE: 'worker' }); this.running = this.run(); }
    private async run() {
        let failures = 0;
        while (!this.stopping) {
            try {
                const cfg = readMessagingConfig({ ...process.env, APP_ROLE: 'worker' });
                this.connection = await connect(cfg.amqpUrl, { timeout: 10000 });
                let disconnected = false;
                this.connection.on('error', () => { disconnected = true; this.health.ready = false; });
                this.connection.on('close', () => { disconnected = true; this.health.ready = false; });
                this.publisherChannel = await this.connection.createConfirmChannel();
                this.publisherChannel.setMaxListeners(cfg.prefetch * 2 + 10);
                this.publisherChannel.on('error', () => { disconnected = true; });
                await declareTopology(this.publisherChannel);
                this.publisherChannels.bind(this.publisherChannel);
                this.consumerChannel = await this.connection.createChannel();
                this.consumerChannel.on('error', () => { disconnected = true; });
                this.consumerChannel.on('close', () => { disconnected = true; });
                await this.consumerChannel.prefetch(cfg.prefetch);
                const publisher = this.publisher, dispatch = new DeliveryDispatcher(this.consumerChannel, publisher);
                const inbox = new BookingNotificationService(this.db), relay = new OutboxRelay(this.db, publisher);
                this.tags = [];
                for (const queue of QUEUES) {
                    const { consumerTag } = await this.consumerChannel.consume(queue, msg => {
                        if (!msg) {
                            disconnected = true;
                            return;
                        }
                        const work = dispatch.handle(queue, msg, event => queue === QUEUES[0] ? inbox.handle(event) : this.push.handle(event))
                            .catch(() => { disconnected = true; this.logger.warn('MESSAGE_HANDOFF_FAILED'); })
                            .finally(() => this.active.delete(work));
                        this.active.add(work);
                    }, { noAck: false });
                    this.tags.push(consumerTag);
                }
                this.health.ready = true;
                failures = 0;
                const owner = randomUUID();
                let tick = 0;
                while (!this.stopping && !disconnected) {
                    await relay.flushBatch(owner);
                    if (tick++ % 30 === 0)
                        this.logger.log(JSON.stringify(await this.health.snapshot()));
                    await new Promise(r => setTimeout(r, 1000));
                }
            }
            catch {
                this.logger.warn('BROKER_OR_WORKER_UNAVAILABLE');
            }
            finally {
                this.health.ready = false;
                await this.close();
            }
            if (!this.stopping)
                await new Promise(r => setTimeout(r, Math.min(30000, 1000 * 2 ** Math.min(failures++, 5))));
        }
    }
    private async close() {
        for (const tag of this.tags)
            await this.consumerChannel?.cancel(tag).catch(() => { });
        this.tags = [];
        // Bound drain time: remaining unacknowledged deliveries recover on channel close.
        let timer: ReturnType<typeof setTimeout>;
        await Promise.race([Promise.allSettled([...this.active]), new Promise(r => { timer = setTimeout(r, 10000); })]);
        clearTimeout(timer);
        this.publisherChannels.unbind(this.publisherChannel);
        await this.consumerChannel?.close().catch(() => { });
        await this.publisherChannel?.close().catch(() => { });
        await this.connection?.close().catch(() => { });
    }
    async onModuleDestroy() { this.stopping = true; await this.running; }
}
