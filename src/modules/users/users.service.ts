import { Injectable, ConflictException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { Profile } from './entities/profile.entity';
import { UserRole } from './enums/user-role.enum';
import { UserStatus } from './enums/user-status.enum';

export interface CreateUserData {
  phoneNumber: string;
  email?: string;
  passwordHash: string;
  fullName: string;
  role?: UserRole;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Profile)
    private readonly profileRepository: Repository<Profile>,
  ) {}

  async create(data: CreateUserData): Promise<User> {
    const existingPhone = await this.userRepository.findOne({
      where: { phoneNumber: data.phoneNumber },
    });
    if (existingPhone) {
      throw new ConflictException('Số điện thoại này đã được đăng ký.');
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
      phoneNumber: data.phoneNumber,
      email: data.email,
      passwordHash: data.passwordHash,
      role: data.role || UserRole.PASSENGER,
      status: UserStatus.ACTIVE,
    });

    const savedUser = await this.userRepository.save(user);

    const profile = this.profileRepository.create({
      userId: savedUser.id,
      fullName: data.fullName,
    });

    await this.profileRepository.save(profile);

    return this.findById(savedUser.id);
  }

  async findById(id: string): Promise<User> {
    const user = await this.userRepository.findOne({
      where: { id },
      relations: ['profile'],
    });
    if (!user) {
      throw new NotFoundException('Không tìm thấy người dùng.');
    }
    return user;
  }

  async findByPhone(phoneNumber: string): Promise<User | null> {
    return this.userRepository.findOne({
      where: { phoneNumber },
      relations: ['profile'],
    });
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.userRepository.findOne({
      where: { email },
      relations: ['profile'],
    });
  }

  async findByEmailOrPhone(identifier: string): Promise<User | null> {
    return this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.profile', 'profile')
      .where('user.phoneNumber = :identifier OR user.email = :identifier', {
        identifier,
      })
      .getOne();
  }
}
