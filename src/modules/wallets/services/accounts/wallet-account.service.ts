import { ForbiddenException, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { VerificationStatus } from '../../../../common/enums/verification-status.enum';
import { DriverVerificationType } from '../../../drivers/enums/driver-verification-type.enum';
import { DriverWallet } from '../../dto/driver-wallet.dto';

@Injectable()
export class WalletAccountService {
  constructor(private readonly db: DataSource) {}

  async open(driverId: string): Promise<DriverWallet> {
    return this.db.transaction(async (manager) => {
      const [eligible] = await manager.query(
        `SELECT profile.id
         FROM driver_profiles profile
         JOIN driver_verifications verification ON verification.driver_profile_id = profile.id
         WHERE profile.user_id = $1 AND profile.verification_status = $2
           AND verification.type = $3 AND verification.status = $4
         LIMIT 1 FOR SHARE OF profile, verification`,
        [
          driverId,
          VerificationStatus.APPROVED,
          DriverVerificationType.IDENTITY_CARD,
          VerificationStatus.APPROVED,
        ],
      );
      if (!eligible) {
        throw new ForbiddenException(
          'Cần hồ sơ tài xế và căn cước đã duyệt để mở ví.',
        );
      }
      await manager.query(
        'INSERT INTO driver_wallets (driver_id) VALUES ($1) ON CONFLICT (driver_id) DO NOTHING',
        [driverId],
      );
      const wallet = await this.read(manager, driverId);
      if (!wallet) throw new Error('Wallet missing after creation');
      return wallet;
    });
  }

  myWallet(driverId: string): Promise<DriverWallet | null> {
    return this.read(this.db.manager, driverId);
  }

  private async read(
    manager: EntityManager,
    driverId: string,
  ): Promise<DriverWallet | null> {
    const [wallet] = await manager.query(
      `SELECT available_vnd::text AS "availableVnd", held_vnd::text AS "heldVnd",
         (SELECT COALESCE(SUM(amount_vnd), 0)::text FROM driver_wallet_withdrawals
          WHERE driver_id = $1 AND status = 'SUCCEEDED') AS "withdrawnVnd",
         (SELECT COALESCE(SUM(amount_vnd), 0)::text FROM driver_wallet_topups
          WHERE driver_id = $1 AND credited_at IS NOT NULL) AS "depositedVnd"
       FROM driver_wallets WHERE driver_id = $1`,
      [driverId],
    );
    return wallet ?? null;
  }
}
