import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, EntityManager, In, Repository } from "typeorm";
import { SystemSetting } from "../entities/system-setting.entity";
import {
  SETTING_FIELDS,
  SETTINGS_REGISTRY,
  resolveSettings,
} from "../settings.registry";
import { UpdateSystemSettingsInput } from "../dto/update-system-settings.input";
@Injectable()
export class SettingsService {
  constructor(
    @InjectRepository(SystemSetting)
    private readonly repository: Repository<SystemSetting>,
    private readonly dataSource: DataSource,
  ) {}
  async getAppSettings(manager?: EntityManager) {
    return (await this.getAppSettingsSnapshot(manager)).values;
  }

  async getAppSettingsSnapshot(manager?: EntityManager) {
    try {
      const rows = await (
          manager ? manager.getRepository(SystemSetting) : this.repository
        ).find({
          where: {
            settingKey: In(SETTING_FIELDS.map((f) => SETTINGS_REGISTRY[f].key)),
          },
        });
      return {
        values: resolveSettings(rows),
        updatedAt: new Map(rows.map(row => [row.settingKey, row.updatedAt])),
      };
    } catch {
      throw new ServiceUnavailableException(
        "Không thể tải cấu hình hệ thống. Vui lòng thử lại sau.",
      );
    }
  }
  async updateSettings(adminId: string, input: UpdateSystemSettingsInput, expected?: UpdateSystemSettingsInput) {
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw new BadRequestException("Cấu hình cập nhật không hợp lệ.");
    const fields = SETTING_FIELDS.filter((f) => input[f] !== undefined);
    if (
      !fields.length ||
      Object.keys(input).some((f) => !SETTING_FIELDS.includes(f as never)) ||
      fields.some(
        (f) => f === 'recurringDriverCheckLocalTime'
          ? typeof input[f] !== 'string'
          : typeof input[f] !== "number" || !Number.isFinite(input[f]),
      )
    )
      throw new BadRequestException(
        "Vui lòng cung cấp các giá trị cấu hình hợp lệ.",
      );
    try {
      return await this.dataSource.transaction(async (manager) => {
        // Khóa chung cho các cập nhật admin trước khi đọc cấu hình hiện tại.
        // Tránh hai request kiểm tra riêng lẻ rồi ghi cặp giá sàn/trần sai.
        // Advisory lock tự giải phóng khi transaction commit hoặc rollback.
        await manager.query(
          "SELECT pg_advisory_xact_lock($1, $2)",
          [1791676800, 1],
        );
        const repo = manager.getRepository(SystemSetting);
        const rows = await repo.find({
          where: {
            settingKey: In(SETTING_FIELDS.map((f) => SETTINGS_REGISTRY[f].key)),
          },
        });
        if (expected) {
          const current = resolveSettings(rows);
          if (fields.some((field) => expected[field] !== current[field])) {
            throw new ConflictException("Cấu hình đã thay đổi. Vui lòng tải lại và xem xét giá trị mới.");
          }
        }
        const stored = new Map(rows.map((r) => [r.settingKey, r.settingValue]));
        const merged = new Map(stored);
        for (const field of fields)
          merged.set(SETTINGS_REGISTRY[field].key, String(input[field]));
        const result = resolveSettings(
          [...merged].map(([settingKey, settingValue]) => ({
            settingKey,
            settingValue,
          })),
        );
        for (const field of fields) {
          const { key, defaultValue } = SETTINGS_REGISTRY[field];
          const previous = stored.get(key) ?? String(defaultValue);
          const next = String(input[field]);
          if (previous === next && stored.has(key)) continue;
          await repo.upsert(
            {
              settingKey: key,
              settingValue: next,
              description: field,
              updatedById: adminId,
              updatedAt: new Date(),
            },
            ["settingKey"],
          );
          if (previous !== next) {
            await manager.query(
              "INSERT INTO admin_setting_changes(actor_id, setting_key, previous_value, next_value) VALUES ($1, $2, $3, $4)",
              [adminId, key, /^[0-9eE+.:\-]+$/.test(previous) ? previous : null, next],
            );
          }
        }
        return result;
      });
    } catch (error) {
      if (error instanceof BadRequestException || error instanceof ConflictException) throw error;
      throw new ServiceUnavailableException(
        "Không thể cập nhật cấu hình hệ thống. Vui lòng thử lại sau.",
      );
    }
  }
}
