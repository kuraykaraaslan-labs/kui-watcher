import { z } from 'zod';

export const UserRoleEnum = z.enum(['GUEST', 'USER', 'ADMIN']);
export const UserStatusEnum = z.enum(['ACTIVE', 'DISABLED']);

export const SafeUserSchema = z.object({
  userId: z.uuid(),
  name: z.string(),
  userRole: UserRoleEnum,
  userStatus: UserStatusEnum,
});

export type SafeUser = z.infer<typeof SafeUserSchema>;
export type UserRole = z.infer<typeof UserRoleEnum>;
export type UserStatus = z.infer<typeof UserStatusEnum>;
