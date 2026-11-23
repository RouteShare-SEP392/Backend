import type { MigrationInterface, QueryRunner } from "typeorm";
import { formatNotificationMoney } from "../../../modules/notifications/services/notification-money";

export class RoundStoredNotificationMoney1795161601000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    let cursor: string | null = null;
    for (;;) {
      const rows: { id: string; body: string }[] = await queryRunner.query(
        "SELECT id,body FROM notifications WHERE ($1::uuid IS NULL OR id > $1::uuid) AND notification_type NOT IN ('booking.chat.message','enrollment.chat.message') AND body ~ '[0-9][[:blank:]]*[đ₫]' ORDER BY id LIMIT 500",
        [cursor],
      );
      if (!rows.length) return;
      for (const { id, body } of rows) {
        const rounded = formatNotificationMoney(body);
        if (rounded !== body) {
          await queryRunner.query(
            "UPDATE notifications SET body=$2 WHERE id=$1 AND body=$3",
            [id, rounded, body],
          );
        }
      }
      cursor = rows[rows.length - 1].id;
    }
  }

  async down(): Promise<void> {
    // The original text cannot be recovered from a rounded amount.
  }
}
