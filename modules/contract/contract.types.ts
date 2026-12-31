import { z } from 'zod';

const isCurrency = (code: string): boolean => /^[A-Z]{3}$/.test(code) && Intl.supportedValuesOf('currency').includes(code);
export const EVERY = { '': 'Once', 1: 'A month', 3: 'Three months', 6: 'Half a year', 12: 'A year', 24: 'Two years', 36: 'Three years' } as const;

export const ContractDTO = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(100),
  provider: z.string().trim().max(100).default(''),
  price: z.union([z.literal('').transform(() => null), z.null(), z.string().trim().transform((text) => text.replace(',', '.')).pipe(z.string().regex(/^\d{1,9}(\.\d{1,2})?$/, 'Write it like 12.50'))]).default(null),
  currency: z.string().trim().toUpperCase().refine(isCurrency, 'Use three letters, like EUR').default('EUR'),
  everyMonths: z.union([z.literal('').transform(() => null), z.null(), z.coerce.number<number | string>().int().min(1).max(120)]).default(null),
  endsAt: z.union([z.literal('').transform(() => null), z.null(), z.iso.date('Enter a day')]).default(null),
  isRenewed: z.boolean().default(true),
  remindDays: z.coerce.number<number | string>().int().min(1, 'At least one day').max(365, 'At most 365 days').default(30),
  note: z.string().trim().max(2_000, 'Use at most 2000 letters').default(''),
}).superRefine(({ isRenewed, everyMonths, endsAt }, context) => {
  if (isRenewed && endsAt && !everyMonths) context.addIssue({ code: 'custom', path: ['everyMonths'], message: 'For how long is it renewed?' });
});
export type ContractForm = z.input<typeof ContractDTO>;
export type ContractInput = z.output<typeof ContractDTO>;
export const ContractParamsDTO = z.object({ contractId: z.uuid() });

export type ContractRow = ContractInput & { contractId: string; daysLeft: number | null };
/** `perYear`: of what is paid again and again. */
export type ContractList = { items: ContractRow[]; perYear: { currency: string; amount: number }[] };
