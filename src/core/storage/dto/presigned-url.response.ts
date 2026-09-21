import { ObjectType, Field, Int } from '@nestjs/graphql';

@ObjectType()
export class PresignedUrlResponse {
  @Field({ description: 'URL có chữ ký để client trực tiếp upload file (phương thức PUT)' })
  uploadUrl: string;

  @Field({ description: 'URL truy cập công khai của file sau khi upload thành công' })
  fileUrl: string;

  @Field({ description: 'Đường dẫn định danh file trên storage bucket' })
  key: string;

  @Field(() => Int, { description: 'Thời gian hiệu lực của upload URL (giây)' })
  expiresInSeconds: number;
}
