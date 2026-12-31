import { z } from 'zod';

export const FETCH_SECONDS = 20;
export const MAX_REDIRECTS = 5;
/** After unpacking. What comes later is not looked at. */
export const MAX_BODY_BYTES = 5 * 1024 * 1024;
/** Only for files and sitemaps, which are asked for rarely. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

export const FetchMethodEnum = z.enum(['GET', 'HEAD', 'POST']);
export type FetchMethod = z.infer<typeof FetchMethodEnum>;

/** The parts of a check, in their order. */
export const FetchStepEnum = z.enum(['NAME', 'CONNECT', 'TLS', 'FIRST_BYTE', 'BODY']);
export type FetchStep = z.infer<typeof FetchStepEnum>;

export const FetchFailureEnum = z.enum([
  'ADDRESS_REFUSED', 'NAME_NOT_FOUND', 'NAME_FAILED', 'CONNECTION_REFUSED', 'UNREACHABLE', 'CONNECTION_LOST', 'TIMEOUT', 'CERTIFICATE', 'CERT_EXPIRED', 'CERT_NAME', 'CERT_INCOMPLETE',
  'TOO_MANY_REDIRECTS', 'BAD_REDIRECT', 'BAD_ANSWER',
]);
export type FetchFailure = z.infer<typeof FetchFailureEnum>;

/** Reads an HTML page as lines of text. */
export const ReadOrderSchema = z.object({
  /** CSS selectors. Empty: everything but the frame of the page. */
  parts: z.array(z.string().max(500)).max(20).default([]),
  leaveOut: z.array(z.string().max(500)).max(50).default([]),
  /** Also names the parts that could be chosen. */
  outline: z.boolean().default(false),
});
export type ReadOrder = z.output<typeof ReadOrderSchema>;
export const PagePartSchema = z.object({ selector: z.string(), chars: z.number().int(), sample: z.string() });
export type PagePart = z.infer<typeof PagePartSchema>;
export const PageTextSchema = z.object({
  title: z.string(),
  lines: z.array(z.string()),
  /** None of the chosen parts is there any more. */
  isMissing: z.boolean(),
  hasCaptcha: z.boolean(),
  hasPassword: z.boolean(),
  feeds: z.array(z.object({ url: z.string(), title: z.string() })),
  outline: z.array(PagePartSchema).default([]),
});
export type PageText = z.infer<typeof PageTextSchema>;

/** Exact facts instead of the text of a page. `path`: where the value stands in JSON. */
export const ExtractOrderSchema = z.discriminatedUnion('kind', [z.object({ kind: z.enum(['FEED', 'SITEMAP', 'FILE']) }), z.object({ kind: z.literal('VALUE'), path: z.string().max(500) })]);
export type ExtractOrder = z.infer<typeof ExtractOrderSchema>;
export const FeedEntrySchema = z.object({ id: z.string(), url: z.string(), title: z.string(), text: z.string() });
export type FeedEntry = z.infer<typeof FeedEntrySchema>;
export const ExtractSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('FEED'), title: z.string(), entries: z.array(FeedEntrySchema) }),
  /** Either pages, or other sitemaps. */
  z.object({ kind: z.literal('SITEMAP'), urls: z.array(z.string()), maps: z.array(z.string()) }),
  /** Null: there is nothing at this path. */
  z.object({ kind: z.literal('VALUE'), value: z.string().nullable(), isNumber: z.boolean() }),
  /** `lines`: its text, if it has any. */
  z.object({ kind: z.literal('FILE'), sha256: z.string(), size: z.number().int(), lines: z.array(z.string()).nullable() }),
]);
export type Extract = z.infer<typeof ExtractSchema>;

export const CertificateSchema = z.object({ startsAt: z.iso.datetime(), endsAt: z.iso.datetime(), issuer: z.string(), name: z.string() });
export type Certificate = z.infer<typeof CertificateSchema>;

export const RecordTypeEnum = z.enum(['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'CAA']);
export type RecordType = z.infer<typeof RecordTypeEnum>;
const host = z.string().min(1).max(253);
const port = z.number().int().min(1).max(65535);
/** Questions that are no web page: a certificate, a port, a record. */
export const ProbeOrderSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('TLS'), host, port }),
  z.object({ kind: z.literal('TCP'), host, port, isGreeted: z.boolean() }),
  z.object({ kind: z.literal('DNS'), host, type: RecordTypeEnum }),
]);
export type ProbeOrder = z.infer<typeof ProbeOrderSchema>;

/** Which ports of an own server are open. */
export const PortsOrderSchema = z.object({ address: z.union([z.ipv4(), z.ipv6()]), ports: z.array(port).min(1).max(1_000), tries: z.number().int().min(1).max(2) });
export type PortsOrder = z.infer<typeof PortsOrderSchema>;
/** `isReachable`: false if there is no way to this address at all. */
export const PortsAnswerSchema = z.object({ open: z.array(port), isReachable: z.boolean() });
export type PortsAnswer = z.infer<typeof PortsAnswerSchema>;

/** What the worker asks for. */
export const FetchOrderSchema = z.object({
  url: z.string().max(4_000),
  method: FetchMethodEnum.default('GET'),
  /** Only with POST. */
  body: z.string().max(100_000).optional(),
  /** Sent to this host only, never to another one after a redirect. */
  headers: z.record(z.string(), z.string()).default({}),
  followRedirects: z.boolean().default(true),
  /** Looked for in the answer here, so that whole pages need not leave this process. */
  find: z.array(z.string().max(1_000)).max(10).default([]),
  read: ReadOrderSchema.optional(),
  extract: ExtractOrderSchema.optional(),
  maxBytes: z.number().int().min(1).max(MAX_FILE_BYTES).default(MAX_BODY_BYTES),
  keepBytes: z.number().int().min(0).max(MAX_BODY_BYTES).default(2_048),
});
export type FetchOrder = z.input<typeof FetchOrderSchema>;

const ms = z.number().int().nonnegative();
export const FetchAnswerSchema = z.object({
  /** After redirects. */
  url: z.string(),
  redirects: z.number().int(),
  /** The address of the server that was asked last. */
  address: z.string().nullable(),
  status: z.number().int().nullable(),
  headers: z.record(z.string(), z.string()),
  /** The beginning of the answer, as text. It comes from strangers: show it as text only. */
  text: z.string(),
  size: ms,
  isCut: z.boolean(),
  found: z.array(z.boolean()),
  /** Milliseconds, over all redirects together. Null: this step was not reached, or not needed. */
  steps: z.object({ name: ms.nullable(), connect: ms.nullable(), tls: ms.nullable(), firstByte: ms.nullable(), total: ms }),
  /** Only if it was asked for, and is a text. */
  page: PageTextSchema.nullable().default(null),
  extract: ExtractSchema.nullable().default(null),
  /** Why there is none although the answer came. */
  extractProblem: z.string().nullable().default(null),
  /** Of the server that was asked last. */
  certificate: CertificateSchema.nullable().default(null),
  /** Only from the browser: a picture of the page (JPEG), and the colours of the part that is compared; both base64. */
  shot: z.string().nullable().default(null),
  print: z.string().nullable().default(null),
  failure: z.object({ reason: FetchFailureEnum, step: FetchStepEnum, detail: z.string() }).nullable(),
});
export type FetchAnswer = z.infer<typeof FetchAnswerSchema>;

export const ProbeAnswerSchema = z.object({
  address: z.string().nullable(),
  ms,
  certificate: CertificateSchema.nullable(),
  /** The first line that the server says by itself. Text of strangers. */
  greeting: z.string().nullable(),
  records: z.array(z.string()).nullable(),
  failure: FetchAnswerSchema.shape.failure,
});
export type ProbeAnswer = z.infer<typeof ProbeAnswerSchema>;
