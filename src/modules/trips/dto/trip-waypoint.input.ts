import { Field, InputType } from "@nestjs/graphql";
import { Type } from "class-transformer";
import { IsBoolean, IsDate, IsOptional, ValidateIf } from "class-validator";
import { TripStopInput } from "./trip-stop.input";
@InputType()
export class TripWaypointInput extends TripStopInput {
  @Field(() => Date, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @Type(() => Date)
  @IsDate({ message: "Giờ rời điểm dừng không hợp lệ." })
  plannedDepartureTime?: Date;

  @Field(() => Boolean, { nullable: true })
  @IsOptional()
  @IsBoolean()
  allowsPickup?: boolean;

  @Field(() => Boolean, { nullable: true })
  @IsOptional()
  @IsBoolean()
  allowsDropoff?: boolean;
}
