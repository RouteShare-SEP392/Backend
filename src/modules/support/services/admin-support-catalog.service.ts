import { BadRequestException, Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";
import {
  SaveSupportIssueInput,
  SaveSupportTopicInput,
} from "../dto/admin-support-catalog.dto";

const TOPIC_FIELDS = 'key, label, sort_order AS "sortOrder", enabled';
const ISSUE_FIELDS = `${TOPIC_FIELDS}, topic_key AS "topicKey", prompt, audience,
  booking_requirement AS "bookingRequirement", answer_required AS "answerRequired", trip_wide AS "tripWide", priority`;

@Injectable()
export class AdminSupportCatalogService {
  constructor(private readonly db: DataSource) {}

  async list() {
    const [topics, issues] = await Promise.all([
      this.db.query(
        `SELECT ${TOPIC_FIELDS} FROM support_topics ORDER BY sort_order, key`,
      ),
      this.db.query(
        `SELECT ${ISSUE_FIELDS} FROM support_issues ORDER BY topic_key, sort_order, key`,
      ),
    ]);
    return { topics, issues };
  }

  async saveSupportTopic(input: SaveSupportTopicInput) {
    const label = this.label(input.label);
    const [topic] = await this.db.query(
      `INSERT INTO support_topics (key,label,sort_order,enabled) VALUES ($1,$2,$3,$4)
       ON CONFLICT (key) DO UPDATE SET label=excluded.label,sort_order=excluded.sort_order,enabled=excluded.enabled
       RETURNING ${TOPIC_FIELDS}`,
      [input.key, label, input.sortOrder, input.enabled],
    );
    return topic;
  }

  async saveSupportIssue(input: SaveSupportIssueInput) {
    const label = this.label(input.label);
    const prompt = input.prompt.trim();
    const safety = input.topicKey === "safety";
    if (
      prompt.includes("\0") ||
      (input.answerRequired && !prompt) ||
      (safety && input.answerRequired) ||
      (input.tripWide &&
        (!safety ||
          input.audience === "PASSENGER" ||
          input.bookingRequirement !== "CONFIRMED_HISTORY"))
    ) {
      throw new BadRequestException("Cấu hình vấn đề không hợp lệ.");
    }
    const [issue] = await this.db.query(
      `INSERT INTO support_issues
         (key,topic_key,label,prompt,audience,booking_requirement,answer_required,trip_wide,priority,sort_order,enabled)
       SELECT $1,t.key,$3,$4,$5,$6,$7,$8,$9,$10,$11 FROM support_topics t WHERE t.key=$2
       ON CONFLICT (key) DO UPDATE SET topic_key=excluded.topic_key,label=excluded.label,prompt=excluded.prompt,
         audience=excluded.audience,booking_requirement=excluded.booking_requirement,answer_required=excluded.answer_required,
         trip_wide=excluded.trip_wide,priority=excluded.priority,sort_order=excluded.sort_order,enabled=excluded.enabled
       RETURNING ${ISSUE_FIELDS}`,
      [
        input.key,
        input.topicKey,
        label,
        prompt,
        input.audience,
        input.bookingRequirement,
        input.answerRequired,
        input.tripWide,
        safety ? 1 : (input.priority ?? 0),
        input.sortOrder,
        input.enabled,
      ],
    );
    if (!issue) throw new BadRequestException("Không tìm thấy chủ đề hỗ trợ.");
    return issue;
  }

  private label(value: string) {
    const label = value.trim();
    if (!label || label.includes("\0"))
      throw new BadRequestException("Vui lòng nhập tên hợp lệ.");
    return label;
  }
}
