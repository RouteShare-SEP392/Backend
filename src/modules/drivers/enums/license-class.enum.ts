import { registerEnumType } from '@nestjs/graphql';

export enum LicenseClass {
  A1 = 'A1',
  A2 = 'A2',
  A = 'A',
  B1 = 'B1',
  B2 = 'B2',
  B = 'B',
  C = 'C',
  D = 'D',
  E = 'E',
}

registerEnumType(LicenseClass, {
  name: 'LicenseClass',
  description: 'Hạng giấy phép lái xe theo quy định giao thông Việt Nam',
});
