import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './entities/user.entity';
import { DriverProfile } from '../drivers/entities/driver-profile.entity';
import { UsersService } from './services/users.service';
import { UsersResolver } from './users.resolver';
import { DriversModule } from '../drivers/drivers.module';
import { UserReviewCountsService } from './services/user-review-counts.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, DriverProfile]),
    forwardRef(() => DriversModule),
  ],
  providers: [UsersService, UsersResolver, UserReviewCountsService],
  exports: [UsersService, UserReviewCountsService, TypeOrmModule],
})
export class UsersModule {}
