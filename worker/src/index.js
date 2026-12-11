const BOT_UA_PATTERN =
  /bot|crawler|spider|headless|lighthouse|pagespeed|curl|wget|python-requests|go-http-client|ahrefs|semrush|bingpreview|facebookexternalhit|twitterbot|slackbot|whatsapp|discordbot|telegrambot|googlebot|applebot|yandex|baiduspider|uptimerobot|pingdom/i;

const ALLOWED_EVENTS = new Set(['visit', 'resume_click']);

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function summarizeDevice(ua) {
  if (!ua) return 'Unknown';
  const os = /Windows/i.test(ua)
    ? 'Windows'
    : /Mac OS X|Macintosh/i.test(ua)
      ? 'macOS'
      : /Android/i.test(ua)
        ? 'Android'
        : /iPhone|iPad|iPod/i.test(ua)
          ? 'iOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'Other OS';

  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua) && !/Chromium/i.test(ua)
      ? 'Chrome'
      : /Firefox\//i.test(ua)
        ? 'Firefox'
        : /Safari\//i.test(ua) && !/Chrome\//i.test(ua)
          ? 'Safari'
          : 'Browser';

  return `${os} · ${browser}`;
}

function corsHeaders(origin, allowedOrigin) {
  const allow = origin && origin === allowedOrigin ? origin : allowedOrigin;
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function formatMessage(event, payload, request) {
  const cf = request.cf || {};
  const locationParts = [cf.city, cf.region, cf.country].filter(Boolean);
  const location = locationParts.length > 0 ? locationParts.join(', ') : 'Unknown';
  const ua = request.headers.get('User-Agent') || '';
  const device = summarizeDevice(ua);

  const headerText =
    event === 'resume_click'
      ? '📄 <b>Resume Clicked</b>'
      : '👀 <b>Portfolio Visit</b>';

  const lines = [
    headerText,
    `📍 <b>Location:</b> ${escapeHtml(location)}`,
    `💻 <b>Device:</b> ${escapeHtml(device)}`,
  ];

  if (payload.referrer) {
    lines.push(`🔗 <b>Referrer:</b> ${escapeHtml(String(payload.referrer).slice(0, 200))}`);
  }
  if (payload.screen) {
    lines.push(`🖥 <b>Screen:</b> ${escapeHtml(String(payload.screen).slice(0, 32))}`);
  }
  if (payload.tz) {
    lines.push(`🕒 <b>Visitor TZ:</b> ${escapeHtml(String(payload.tz).slice(0, 64))}`);
  }

  return lines.join('\n');
}

export default {
  async fetch(request, env) {
    const allowedOrigin = env.ALLOWED_ORIGIN || 'https://raftywate.github.io';
    const origin = request.headers.get('Origin') || '';
    const headers = corsHeaders(origin, allowedOrigin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405, headers });
    }

    if (origin && origin !== allowedOrigin) {
      return new Response('Forbidden', { status: 403, headers });
    }

    const ua = request.headers.get('User-Agent') || '';
    if (BOT_UA_PATTERN.test(ua)) {
      return new Response(null, { status: 204, headers });
    }

    let payload;
    try {
      const raw = await request.text();
      if (!raw || raw.length > 2048) {
        return new Response('Invalid payload', { status: 400, headers });
      }
      payload = JSON.parse(raw);
    } catch {
      return new Response('Invalid JSON', { status: 400, headers });
    }

    if (!payload || !ALLOWED_EVENTS.has(payload.event)) {
      return new Response('Unsupported event', { status: 400, headers });
    }

    if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
      return new Response('Worker secrets not configured', { status: 500, headers });
    }

    const text = formatMessage(payload.event, payload, request);
    const tgUrl = `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`;

    const tgResp = await fetch(tgUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });

    if (!tgResp.ok) {
      return new Response('Upstream notification failed', { status: 502, headers });
    }

    return new Response(null, { status: 204, headers });
  },
};
