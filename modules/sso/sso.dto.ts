import { z } from 'zod';
import { SsoRoleNameSchema } from './sso.types';

const text = z.string().max(4_000);
export const StartSsoDTO = z.object({ next: text.optional() });
export const FinishSsoDTO = z.object({ state: text, iss: text, code: text.optional(), error: text.optional() });
export const SsoLogoutDTO = z.object({ logout_token: z.string().min(1).max(20_000) });
export type FinishSsoInput = z.infer<typeof FinishSsoDTO>;

export const SsoRoleDTO = z.object({ name: SsoRoleNameSchema });
export const SetSsoRoleDTO = z.object({ isAccepted: z.boolean() });
