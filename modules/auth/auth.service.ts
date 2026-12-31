import 'server-only';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import UserSessionService, { type TokenPair } from '@/modules/user_session/user_session.service';

/** Signing in is the work of SsoService: there are no passwords here. */
export default class AuthService {
  static async logout(tokens: Partial<TokenPair>): Promise<void> {
    const userId = await UserSessionService.revoke(tokens);
    if (userId) await AuditLogService.record({ userId, action: 'SIGN_OUT', target: userId });
  }
}
