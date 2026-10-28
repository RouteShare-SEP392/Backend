import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { UsersModule } from '../users/users.module';
import { AuthService } from './services/auth.service';
import { AuthResolver } from './auth.resolver';
import { JwtStrategy } from './strategies/jwt.strategy';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { OptionalGqlJwtGuard } from '../../common/guards/optional-gql-jwt.guard';

@Module({
  imports: [
    UsersModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        secret: configService.get<string>('JWT_SECRET', 'routeshare-super-secret-jwt-key-2026'),
        signOptions: {
          expiresIn: (configService.get<string>('JWT_EXPIRES_IN', '7d') as any),
        },
      }),
    }),
  ],
  providers: [AuthService, AuthResolver, JwtStrategy, GqlJwtGuard, OptionalGqlJwtGuard],
  exports: [AuthService, JwtModule, PassportModule, GqlJwtGuard, OptionalGqlJwtGuard],
})
export class AuthModule {}
