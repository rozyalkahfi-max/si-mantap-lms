import {
  CfPagesContext,
  clearSessionCookieHeader,
  jsonResponse,
} from '../../../cloudflare/cfAuth';

export const onRequestPost = async (context: CfPagesContext): Promise<Response> => {
  const { request } = context;
  return jsonResponse({ ok: true }, 200, {
    'Set-Cookie': clearSessionCookieHeader(request),
  });
};
