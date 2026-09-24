import { registerEnumType } from '@nestjs/graphql';

export enum StopType {
  ORIGIN = 'ORIGIN',
  INTERMEDIATE_STOP = 'INTERMEDIATE_STOP',
  DESTINATION = 'DESTINATION',
}

registerEnumType(StopType, {
  name: 'StopType',
  description: 'Loại điểm dừng',
});
