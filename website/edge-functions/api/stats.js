const UMAMI_ENDPOINT = 'https://api.welain.com/ciallo';
const UMAMI_WEBSITE_ID = '02ee29ca-b04e-4ddb-8361-9a061ea8818c';
const UMAMI_HOSTNAME = 'orahako.welain.com';

const CORS_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
};

function resolveLanguage(request) {
  const header = request.headers.get('accept-language') || '';
  const primary = header.split(',')[0]?.split(';')[0]?.trim();
  return primary || 'zh-CN';
}

export async function onRequestPost({ request }) {
  let body = {};
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      body = parsed;
    }
  } catch {
    // ignore invalid JSON from legacy clients
  }

  const version = String(body.version || '').slice(0, 32);
  const viewport = String(body.viewport || '').slice(0, 32);
  const screen = String(body.screen || '').slice(0, 32) || '0x0';
  const platform = String(body.platform || '').slice(0, 16);
  const ua =
    String(body.ua || '').slice(0, 512) ||
    request.headers.get('user-agent') ||
    '';

  const umamiPayload = {
    type: 'event',
    payload: {
      website: UMAMI_WEBSITE_ID,
      hostname: UMAMI_HOSTNAME,
      screen,
      language: resolveLanguage(request),
      url: '/',
      name: 'app-launch',
      data: {
        version,
        platform,
        viewport,
      },
    },
  };

  const forwardHeaders = {
    'Content-Type': 'application/json',
  };
  if (ua) forwardHeaders['User-Agent'] = ua;
  const clientIp =
    request.headers.get('eo-connecting-ip') ||
    request.headers.get('x-forwarded-for');
  if (clientIp) forwardHeaders['X-Forwarded-For'] = clientIp;

  try {
    const upstream = await fetch(UMAMI_ENDPOINT, {
      method: 'POST',
      headers: forwardHeaders,
      body: JSON.stringify(umamiPayload),
    });
    return new Response(JSON.stringify({ success: upstream.ok }), {
      status: upstream.ok ? 200 : 502,
      headers: CORS_HEADERS,
    });
  } catch {
    return new Response(JSON.stringify({ error: 'upstream failed' }), {
      status: 502,
      headers: CORS_HEADERS,
    });
  }
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
    },
  });
}
