import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { SystemSetting } from "./entities/system-setting.entity";
import { SettingsService } from "./services/settings.service";
import { SettingsResolver } from "./settings.resolver";
@Module({
  imports: [TypeOrmModule.forFeature([SystemSetting])],
  providers: [SettingsService, SettingsResolver],
  exports: [SettingsService],
})
export class SettingsModule {}
