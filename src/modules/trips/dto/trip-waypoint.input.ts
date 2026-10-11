import { Field, InputType } from "@nestjs/graphql";
import { Type } from "class-transformer";
import { IsDate, ValidateIf } from "class-validator";
import { TripStopInput } from "./trip-stop.input";
@InputType()
export class TripWaypointInput extends TripStopInput {
  @Field(() => Date, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @Type(() => Date)
  @IsDate({ message: "Giờ rời điểm dừng không hợp lệ." })
  plannedDepartureTime?: Date;
}
