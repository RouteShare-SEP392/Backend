import { Injectable, ConflictException, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../entities/user.entity';
import { DriverProfile } from '../../drivers/entities/driver-profile.entity';
import { UserRole } from '../enums/user-role.enum';
import { StorageService } from '../../../core/storage/storage.service';
import { UpdateProfileInput } from '../dto/update-profile.input';
import { validateSync } from 'class-validator';
import { UserStatus } from '../enums/user-status.enum';

export interface CreateUserData {
  phone?: string;
  email?: string;
  passwordHash: string;
  fullName: string;
  avatarUrl?: string;
  role?: UserRole;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(DriverProfile)
    private readonly driverProfileRepository: Repository<DriverProfile>,
    private readonly storageService: StorageService,
  ) {}

  async create(data: CreateUserData): Promise<User> {
    if (data.phone) {
      const existingPhone = await this.userRepository.findOne({
        where: { phone: data.phone },
      });
      if (existingPhone) {
        throw new ConflictException('Số điện thoại này đã được đăng ký.');
      }
    }

    if (data.email) {
      const existingEmail = await this.userRepository.findOne({
        where: { email: data.email },
      });
      if (existingEmail) {
        throw new ConflictException('Email này đã được sử dụng.');
      }
    }

    const user = this.userRepository.create({
      phone: data.phone,
      email: data.email,
      passwordHash: data.passwordHash,
      fullName: data.fullName,
      avatarUrl: data.avatarUrl,
      role: data.role || UserRole.USER,
      status: UserStatus.ACTIVE,
      isPhoneVerified: !!data.phone,
      ratingAsDriver: 5.0,
      ratingAsPassenger: 5.0,
      totalRidesAsDriver: 0,
      totalRidesAsPassenger: 0,
    });

    return this.userRepository.save(user);
  }

  async findById(id: string): Promise<User> {
    const user = await this.userRepository.findOne({
      where: { id },
      relations: ['driverProfile'],
    });
    if (!user) {
      throw new NotFoundException('Không tìm thấy người dùng.');
    }
    return user;
  }

  async findByPhone(phone: string): Promise<User | null> {
    return this.userRepository.findOne({
      where: { phone },
      relations: ['driverProfile'],
    });
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.userRepository.findOne({
      where: { email },
      relations: ['driverProfile'],
    });
  }

  async findByEmailOrPhone(identifier: string): Promise<User | null> {
    const cleanId = identifier.trim();
    return this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.driverProfile', 'driverProfile')
      .where('user.phone = :identifier OR user.email = :identifier', {
        identifier: cleanId,
      })
      .getOne();
  }

  async updatePassword(id: string, passwordHash: string): Promise<void> {
    await this.userRepository.update(id, { passwordHash });
  }

  async updateProfile(id: string, data: UpdateProfileInput): Promise<User> {
    const allowed = ['fullName', 'avatarUrl', 'bio', 'dateOfBirth', 'gender'];
    if (Object.keys(data).some((key) => !allowed.includes(key))) {
      throw new BadRequestException('Thông tin cập nhật không hợp lệ.');
    }
    const input = Object.assign(new UpdateProfileInput(), data);
    if (typeof input.fullName === 'string') input.fullName = input.fullName.trim();
    if (validateSync(input).length)
      throw new BadRequestException('Thông tin hồ sơ không hợp lệ. Vui lòng kiểm tra lại.');
    if (input.dateOfBirth != null) {
      const date = new Date(input.dateOfBirth);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(input.dateOfBirth) ||
        !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== input.dateOfBirth ||
        input.dateOfBirth > new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10)
      ) {
        throw new BadRequestException('Ngày sinh phải là ngày hợp lệ và không nằm trong tương lai.');
      }
    }
    const changes: Partial<User> = {};
    for (const key of allowed) if (input[key] !== undefined) changes[key] = input[key];
    if (input.avatarUrl != null)
      changes.avatarUrl = this.storageService.normalizeOwnedKey(input.avatarUrl, id, 'AVATAR');
    await this.findById(id);
    if (Object.keys(changes).length) await this.userRepository.update(id, changes);
    return this.findById(id);
  }

  async updateVerifiedPhone(id: string, phone: string): Promise<User> {
    await this.userRepository.update(id, { phone, isPhoneVerified: true });
    return this.findById(id);
  }

  async syncGoogleAvatar(id: string, avatarUrl: string): Promise<void> {
    if (this.storageService.isGoogleAvatar(avatarUrl)) await this.userRepository.update(id, { avatarUrl });
  }

  async createDriverProfile(userId: string): Promise<DriverProfile> {
    const existing = await this.driverProfileRepository.findOne({
      where: { userId },
    });
    if (existing) {
      return existing;
    }
    const driverProfile = this.driverProfileRepository.create({ userId });
    return this.driverProfileRepository.save(driverProfile);
  }
}
