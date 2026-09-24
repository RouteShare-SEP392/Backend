import { registerEnumType } from '@nestjs/graphql';

export enum LuggageCapacity {
  NO_LUGGAGE = 'NO_LUGGAGE',
  SMALL = 'SMALL',
  MEDIUM = 'MEDIUM',
  LARGE = 'LARGE',
}

registerEnumType(LuggageCapacity, {
  name: 'LuggageCapacity',
  description: 'Khả năng chứa hành lý',
});
