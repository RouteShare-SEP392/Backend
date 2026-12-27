import { SetMetadata } from '@nestjs/common';

export const ALLOW_LOCKED_ACCOUNT_KEY = 'allowLockedAccount';

/** Opens an operation to accounts locked by an admin. Everything else is denied by GqlJwtGuard. */
export const AllowLockedAccount = () => SetMetadata(ALLOW_LOCKED_ACCOUNT_KEY, true);
