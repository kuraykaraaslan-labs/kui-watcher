import { NextResponse, type NextRequest } from 'next/server';
import { serverEnv } from '@/libs/env.server';
import CommonMessages from '@/modules/common/common.messages';

type SlugContext = { params: Promise<{ slug: string[] }> };

// Headers that describe one connection and must not be copied to another. fetch() also unpacks the body, so its
// original encoding and length no longer apply.
const CONNECTION_HEADERS = ['connection', 'content-encoding', 'content-length', 'host', 'keep-alive', 'transfer-encoding'];

function forwardable(headers: Headers): Headers {
  const copy = new Headers(headers);
  for (const name of CONNECTION_HEADERS) copy.delete(name);
  return copy;
}

/** /api/v1/system/<rest> -> /system/api/<rest> */
async function rewrite(request: NextRequest, { params }: SlugContext): Promise<Response> {
  const [scope, ...rest] = (await params).slug;
  if (scope !== 'system' || rest.length === 0 || rest.some((part) => part === '.' || part === '..')) {
    return NextResponse.json({ message: CommonMessages.NOT_FOUND }, { status: 404 });
  }
  // A fixed address: building it from the Host header would let a caller choose where this server connects to.
  const url = new URL(`/system/api/${rest.map(encodeURIComponent).join('/')}`, `http://127.0.0.1:${serverEnv().PORT}`);
  url.search = request.nextUrl.search;
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const response = await fetch(url, {
    method: request.method,
    headers: forwardable(request.headers),
    body: hasBody ? request.body : null,
    redirect: 'manual',
    cache: 'no-store',
    duplex: 'half',
  } as RequestInit);
  return new Response(response.body, { status: response.status, headers: forwardable(response.headers) });
}

export { rewrite as GET, rewrite as POST, rewrite as PUT, rewrite as PATCH, rewrite as DELETE };
