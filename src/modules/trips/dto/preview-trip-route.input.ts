import { ID } from '@nestjs/graphql';
import { IsUUID } from 'class-validator';
import { Field, InputType } from '@nestjs/graphql';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDate,
  Validate,
  ValidateIf,
  ValidateNested,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { LatLngInput } from '../../maps/dto/lat-lng.input';
@ValidatorConstraint({ name: 'nullableDateArray', async: false })
class NullableDateArray implements ValidatorConstraintInterface {
  validate(value: unknown) {
    return (
      Array.isArray(value) &&
      value.every((d) => d === null || (d instanceof Date && Number.isFinite(d.getTime())))
    );
  }
  defaultMessage() {
    return 'Giờ rời điểm dừng không hợp lệ.';
  }
}
@InputType()
export class PreviewTripRouteInput {
  @Field(() => ID, { nullable: true })
  @ValidateIf((_, value) => value !== undefined)
  @IsUUID('4', { message: 'Tuyến tham chiếu không hợp lệ.' })
  baselineRouteId?: string;

  @Field(() => LatLngInput)
  @ValidateNested()
  @Type(() => LatLngInput)
  origin: LatLngInput;
  @Field(() => LatLngInput)
  @ValidateNested()
  @Type(() => LatLngInput)
  destination: LatLngInput;
  @Field(() => Date)
  @Type(() => Date)
  @IsDate({ message: 'Giờ khởi hành không hợp lệ.' })
  departureTime: Date;
  @Field(() => [LatLngInput], { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsArray({ message: 'Danh sách điểm dừng không hợp lệ.' })
  @ArrayMaxSize(5, { message: 'Tối đa 5 điểm dừng nghỉ.' })
  @ValidateNested({ each: true })
  @Type(() => LatLngInput)
  waypoints?: LatLngInput[];
  @Field(() => [Date], { nullable: 'itemsAndList' })
  @ValidateIf((_, v) => v !== undefined)
  @IsArray()
  @ArrayMaxSize(5)
  @Type(() => Date)
  @Validate(NullableDateArray)
  waypointDepartures?: (Date | null)[];
}
