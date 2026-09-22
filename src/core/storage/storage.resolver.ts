import { Resolver, Query, Args } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { StorageService } from './storage.service';
import { PresignedUrlInput } from './dto/presigned-url.input';
import { PresignedUrlResponse } from './dto/presigned-url.response';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@Resolver()
export class StorageResolver {
  constructor(private readonly storageService: StorageService) {}

  @Query(() => PresignedUrlResponse, {
    description: 'Lấy pre-signed SAS URL để upload trực tiếp ảnh giấy tờ (CCCD, GPLX, Đăng ký xe) lên Azure Blob Storage',
  })
  @UseGuards(GqlJwtGuard)
  async getPresignedUploadUrl(
    @CurrentUser() user: { userId: string },
    @Args('input') input: PresignedUrlInput,
  ): Promise<PresignedUrlResponse> {
    return this.storageService.getPresignedUploadUrl(user.userId, input);
  }
}
