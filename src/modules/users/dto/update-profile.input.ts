import { InputType, Field } from '@nestjs/graphql';
import { IsOptional, IsString, MinLength, MaxLength, IsDate, IsEnum } from 'class-validator';
import { Type } from 'class-transformer';
import { Gender } from '../enums/gender.enum';

@InputType({ description: 'Dữ liệu cập nhật thông tin cá nhân của người dùng' })
export class UpdateProfileInput {
  @Field({ nullable: true, description: 'Họ và tên đầy đủ' })
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Họ và tên phải có ít nhất 2 ký tự' })
  @MaxLength(100, { message: 'Họ và tên không vượt quá 100 ký tự' })
  fullName?: string;

  @Field({ nullable: true, description: 'Đường dẫn ảnh đại diện (Azure Blob URL)' })
  @IsOptional()
  @IsString()
  avatarUrl?: string;

  @Field({ nullable: true, description: 'Tiểu sử / giới thiệu ngắn gọn' })
  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Tiểu sử không vượt quá 500 ký tự' })
  bio?: string;

  @Field({ nullable: true, description: 'Ngày tháng năm sinh (YYYY-MM-DD)' })
  @IsOptional()
  @IsString()
  dateOfBirth?: string;

  @Field(() => Gender, { nullable: true, description: 'Giới tính' })
  @IsOptional()
  @IsEnum(Gender, { message: 'Giới tính không hợp lệ' })
  gender?: Gender;
}
