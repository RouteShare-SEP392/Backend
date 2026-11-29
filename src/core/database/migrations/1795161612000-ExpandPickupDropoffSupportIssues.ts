import { MigrationInterface, QueryRunner } from "typeorm";

const issues = [
  [
    "wrong_pickup",
    "Không gặp nhau đúng điểm đón",
    "Điểm đón đã hẹn và nơi bạn chờ thực tế ở đâu?",
  ],
  [
    "pickup_delay",
    "Phải chờ lâu tại điểm đón",
    "Bạn đến điểm đón lúc nào và đã đợi bao lâu?",
  ],
  [
    "pickup_contact_failed",
    "Không liên lạc được tại điểm đón",
    "Bạn đã thử liên lạc bằng cách nào và lúc mấy giờ?",
  ],
] as const;

export class ExpandPickupDropoffSupportIssues1795161612000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    for (const [index, [key, label, prompt]] of issues.entries()) {
      await queryRunner.query(
        `INSERT INTO support_issues
          (key, topic_key, label, prompt, audience, booking_requirement,
           answer_required, trip_wide, priority, sort_order)
         VALUES ($1, 'pickup_dropoff', $2, $3, 'BOTH', 'CONFIRMED_HISTORY', true, false, 0, $4)`,
        [key, label, prompt, 10 + index],
      );
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "DELETE FROM support_issues WHERE key = ANY($1::text[])",
      [issues.map(([key]) => key)],
    );
  }
}
