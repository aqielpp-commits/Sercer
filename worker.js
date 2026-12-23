// worker.js — VOXA HTTPS Proxy untuk Tracker + BugSender
// Deploy: otomatis via GitHub → Cloudflare Workers Builds
// URL publik: https://lok.aqielpp.workers.dev

// Default backend kalau env BACKEND_URL tidak di-set
const DEFAULT_BACKEND = 'http://node-free-sgp-6.hostkita.xyz:20907';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const backend = (env?.BACKEND_URL || DEFAULT_BACKEND).replace(/\/+$/, '');

    // ─── 1. CORS preflight ───
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: CORS_HEADERS,
      });
    }

    // ─── 2. Health check di root ───
    if (url.pathname === '/' && request.method === 'GET') {
      return json({
        ok: true,
        service: 'voxa-worker',
        backend,
        publicUrl: url.origin,
        features: ['tracker', 'bugsender'],
        time: new Date().toISOString(),
      });
    }

    // ─── 3. Debug endpoint ───
    if (url.pathname === '/__debug' && request.method === 'GET') {
      return json({
        backend,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: Object.fromEntries(request.headers),
      });
    }

    // ─── 4. Proxy semua request lain ke backend ───
    const targetUrl = backend + url.pathname + url.search;

    const proxyHeaders = new Headers(request.headers);
    proxyHeaders.set('X-Forwarded-Proto', 'https');
    proxyHeaders.set('X-Forwarded-Host', url.host);
    proxyHeaders.set('X-Forwarded-For', request.headers.get('cf-connecting-ip') || '');
    proxyHeaders.delete('cf-connecting-ip');
    proxyHeaders.delete('cf-ray');
    proxyHeaders.delete('cf-visitor');
    proxyHeaders.delete('host');

    const init = {
      method: request.method,
      headers: proxyHeaders,
      body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
      redirect: 'manual',
    };

    try {
      const upstream = await fetch(targetUrl, init);

      const out = new Headers(upstream.headers);
      out.set('Access-Control-Allow-Origin', '*');
      out.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, PUT, OPTIONS');
      out.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');

      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: out,
      });
    } catch (err) {
      console.error(`[WORKER] upstream error: ${err.message}`);
      return json(
        {
          error: 'worker_proxy_error',
          message: err.message,
          backend,
          target: targetUrl,
        },
        502
      );
    }
  },
};

// Helper: return JSON response dengan CORS
function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...CORS_HEADERS,
    },
  });
}
