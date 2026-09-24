import { Field, Float, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class PlaceResult {
  @Field()
  placeId: string;

  @Field()
  label: string;

  @Field({ nullable: true })
  shortLabel?: string;

  @Field(() => Float)
  latitude: number;

  @Field(() => Float)
  longitude: number;

  @Field({ nullable: true })
  city?: string;

  @Field({ nullable: true })
  district?: string;
}
