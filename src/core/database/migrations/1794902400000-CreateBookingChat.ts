import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateBookingChat1794902400000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE booking_chat_conversations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        booking_id uuid NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
        send_cutoff_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE booking_chat_messages (
        position bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
        conversation_id uuid NOT NULL REFERENCES booking_chat_conversations(id) ON DELETE CASCADE,
        sender_id uuid REFERENCES users(id),
        client_request_id uuid,
        body text,
        milestone varchar(32),
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        CONSTRAINT booking_chat_message_content CHECK (
          (sender_id IS NOT NULL AND client_request_id IS NOT NULL AND body IS NOT NULL AND milestone IS NULL)
          OR
          (sender_id IS NULL AND client_request_id IS NULL AND body IS NULL AND milestone IS NOT NULL)
        ),
        UNIQUE (conversation_id, sender_id, client_request_id),
        UNIQUE (conversation_id, milestone)
      )
    `);

    await queryRunner.query(`
      CREATE INDEX booking_chat_messages_history_idx
      ON booking_chat_messages (conversation_id, position)
    `);
    await queryRunner.query(`
      CREATE INDEX booking_chat_messages_expiry_idx
      ON booking_chat_messages (expires_at, position)
    `);

    await queryRunner.query(`
      CREATE INDEX booking_chat_messages_sender_time_idx
      ON booking_chat_messages (sender_id, created_at)
      WHERE sender_id IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE TABLE booking_chat_read_positions (
        conversation_id uuid NOT NULL REFERENCES booking_chat_conversations(id) ON DELETE CASCADE,
        account_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        through_position bigint NOT NULL,
        PRIMARY KEY (conversation_id, account_id)
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE booking_chat_read_positions');
    await queryRunner.query('DROP TABLE booking_chat_messages');
    await queryRunner.query('DROP TABLE booking_chat_conversations');
  }
}
