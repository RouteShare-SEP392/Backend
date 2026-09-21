import { InputType, Field, Int } from '@nestjs/graphql';
import { IsOptional, IsString, IsInt, Min } from 'class-validator';

@InputType()
export class RegisterDriverProfileInput {
  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  bio?: string;

  @Field(() => Int, { defaultValue: 0 })
  @IsInt()
  @Min(0, { message: 'Số năm kinh nghiệm lái xe không thể âm' })
  experienceYears: number;
}
