import { Injectable, ConflictException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { DriverProfile } from '../drivers/entities/driver-profile.entity';
import { UserRole } from './enums/user-role.enum';
import { StorageService } from '../../core/storage/storage.service';
import { UserStatus } from './enums/user-status.enum';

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

  async updateProfile(id: string, data: Partial<User>): Promise<User> {
    const user = await this.findById(id);
    const changes = { ...data };
    if (changes.avatarUrl != null) changes.avatarUrl = this.storageService.normalizeOwnedKey(changes.avatarUrl, id, 'AVATAR');
    Object.assign(user, changes);
    return this.userRepository.save(user);
  }

  async createDriverProfile(userId: string): Promise<DriverProfile> {
    const existing = await this.driverProfileRepository.findOne({ where: { userId } });
    if (existing) {
      return existing;
    }
    const driverProfile = this.driverProfileRepository.create({ userId });
    return this.driverProfileRepository.save(driverProfile);
  }
}
