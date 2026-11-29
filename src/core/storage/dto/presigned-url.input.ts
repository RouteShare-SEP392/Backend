import { InputType, Field } from "@nestjs/graphql";
import { IsNotEmpty, IsString, IsIn } from "class-validator";

@InputType()
export class PresignedUrlInput {
  @Field()
  @IsNotEmpty({ message: "Mục đích tải ảnh không được để trống" })
  @IsIn(
    [
      "IDENTITY_CARD",
      "DRIVER_LICENSE",
      "VEHICLE_REGISTRATION",
      "AVATAR",
      "VEHICLE_PHOTO",
      "SUPPORT_PHOTO",
    ],
    {
      message: "Mục đích tải ảnh không hợp lệ",
    },
  )
  purpose: string;

  @Field()
  @IsNotEmpty({ message: "Tên file không được để trống" })
  @IsString()
  fileName: string;

  @Field()
  @IsNotEmpty({ message: "Định dạng file (mimeType) không được để trống" })
  @IsIn(["image/jpeg", "image/png", "image/webp"], {
    message: "Chỉ hỗ trợ định dạng ảnh JPEG, PNG, WEBP",
  })
  mimeType: string;
}
