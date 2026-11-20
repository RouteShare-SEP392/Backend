import { MigrationInterface, QueryRunner } from 'typeorm';

export class HideChatForParticipant1795161602000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE booking_chat_hidden_participants (
        conversation_id uuid NOT NULL REFERENCES booking_chat_conversations(id) ON DELETE CASCADE,
        account_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY (conversation_id, account_id)
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE booking_chat_hidden_participants');
  }
}
