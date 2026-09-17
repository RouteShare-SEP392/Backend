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

  async findByClerkId(clerkId: string): Promise<User | null> {
    return this.userRepository.findOne({
      where: { clerkId },
      relations: ['profile'],
    });
  }

  async upsertClerkUser(data: {
    clerkId: string;
    email?: string;
    fullName: string;
    avatarUrl?: string;
    shouldClearAvatar?: boolean;
    phoneNumber?: string;
    passwordHash?: string;
    gender?: string;
    dateOfBirth?: Date;
    bio?: string;
  }): Promise<User> {
    // 1. Find by clerkId
    let user = await this.findByClerkId(data.clerkId);

    // 2. If not found by clerkId, try finding by email to link account
    if (!user && data.email) {
      user = await this.findByEmail(data.email);
      if (user) {
        user.clerkId = data.clerkId;
        if (data.phoneNumber && !user.phoneNumber) {
          user.phoneNumber = data.phoneNumber;
        }
        if (data.passwordHash) {
          user.passwordHash = data.passwordHash;
        }
        await this.userRepository.save(user);
      }
    }

    // 3. If still not found, create new user and profile
    if (!user) {
      const newUser = this.userRepository.create({
        clerkId: data.clerkId,
        email: data.email,
        phoneNumber: data.phoneNumber,
        passwordHash: data.passwordHash,
        role: UserRole.PASSENGER,
        status: UserStatus.ACTIVE,
      });
      user = await this.userRepository.save(newUser);

      const newProfile = this.profileRepository.create({
        userId: user.id,
        fullName: data.fullName || 'Người dùng RouteShare',
        avatarUrl: data.avatarUrl,
        gender: data.gender,
        dateOfBirth: data.dateOfBirth,
        bio: data.bio,
      });
      await this.profileRepository.save(newProfile);
    } else {
      let needsSave = false;
      if (data.passwordHash && user.passwordHash !== data.passwordHash) {
        user.passwordHash = data.passwordHash;
        needsSave = true;
      }
      if (data.phoneNumber && !user.phoneNumber) {
        user.phoneNumber = data.phoneNumber;
        needsSave = true;
      }
      if (needsSave) {
        await this.userRepository.save(user);
      }

      // Update existing profile details if changed
      let profile = user.profile;
      if (!profile) {
        profile = this.profileRepository.create({
          userId: user.id,
          fullName: data.fullName || 'Người dùng RouteShare',
          avatarUrl: data.avatarUrl,
          gender: data.gender,
          dateOfBirth: data.dateOfBirth,
          bio: data.bio,
        });
      } else {
        if (data.fullName && profile.fullName !== data.fullName) {
          profile.fullName = data.fullName;
        }
        if (data.avatarUrl && profile.avatarUrl !== data.avatarUrl) {
          profile.avatarUrl = data.avatarUrl;
        } else if (data.shouldClearAvatar && profile.avatarUrl && profile.avatarUrl.includes('img.clerk.com')) {
          // Clean up old placeholder Clerk avatar URL
          profile.avatarUrl = undefined;
        }
        if (data.gender && profile.gender !== data.gender) {
          profile.gender = data.gender;
        }
        if (data.dateOfBirth && profile.dateOfBirth !== data.dateOfBirth) {
          profile.dateOfBirth = data.dateOfBirth;
        }
        if (data.bio && profile.bio !== data.bio) {
          profile.bio = data.bio;
        }
      }
      await this.profileRepository.save(profile);
    }

    return this.findById(user.id);
  }
}
