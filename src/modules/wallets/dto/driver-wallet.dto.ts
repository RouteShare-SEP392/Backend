import { Field, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class DriverWallet {
  @Field()
  availableVnd: string;

  @Field()
  heldVnd: string;
}
