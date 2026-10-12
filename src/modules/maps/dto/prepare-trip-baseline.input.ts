import { Field, InputType } from '@nestjs/graphql';
import { Type } from 'class-transformer';
import { ValidateNested } from 'class-validator';
import { LatLngInput } from './lat-lng.input';
@InputType()
export class PrepareTripBaselineInput {
  @Field(() => LatLngInput) @ValidateNested() @Type(() => LatLngInput) origin: LatLngInput;
  @Field(() => LatLngInput) @ValidateNested() @Type(() => LatLngInput) destination: LatLngInput;
}
