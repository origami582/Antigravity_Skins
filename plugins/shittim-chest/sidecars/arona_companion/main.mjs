/**
 * Shittim Chest (Arona) Official Antigravity Sidecar Backend
 *
 * Serves the interactive Blue Archive Arona Companion web UI and exposes:
 *   GET  /api/models        Live available models from Antigravity Language Server (read-only)
 *   POST /api/sync          Proxies Sidecar open/close heartbeat & bond updates to the Rust Daemon
 *   GET  /api/daemon-state  Reads shared bond/mood/theme state from the Rust Daemon
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SidecarApp, Response } from 'sidecar_sdk';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DAEMON_BASE = (process.env.SHITTIM_DAEMON_URL || 'http://127.0.0.1:47890').replace(/\/+$/, '');

const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'application/javascript; charset=utf-8'],
  '/assets/arona-full.png': ['assets/arona-full.png', 'image/png'],
  '/assets/shittim-classroom.jpg': ['assets/shittim-classroom.jpg', 'image/jpeg']
};

function lsBase() {
  const addr = process.env.ANTIGRAVITY_LS_ADDRESS || 'localhost:5387';
  return /^https?:\/\//.test(addr) ? addr.replace(/\/$/, '') : `http://${addr}`;
}

async function fetchLiveModels() {
  try {
    const res = await fetch(`${lsBase()}/exa.language_server_pb.LanguageServerService/GetCascadeModelConfigData`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-codeium-csrf-token': process.env.ANTIGRAVITY_CSRF_TOKEN || ''
      },
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) return { models: [], source: 'offline' };
    const data = await res.json();
    const raw = data.clientModelConfigs || data.models || [];
    const models = raw.map((m) => ({
      id: m.modelOrAlias?.model || m.model || m.id || '',
      label: m.label || m.displayName || m.modelOrAlias?.model || 'Gemini Model',
      description: m.description || '',
      recommended: Boolean(m.isRecommended)
    })).filter((m) => m.label);
    return { models, source: 'live' };
  } catch {
    return { models: [], source: 'unavailable' };
  }
}

async function proxyDaemon(path, method = 'GET', bodyObj = null) {
  try {
    const res = await fetch(`${DAEMON_BASE}${path}`, {
      method,
      headers: bodyObj ? { 'Content-Type': 'application/json' } : undefined,
      body: bodyObj ? JSON.stringify(bodyObj) : undefined,
      signal: AbortSignal.timeout(1500)
    });
    const text = await res.text();
    return new Response(text || '{}', {
      status: res.status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  } catch {
    return new Response(JSON.stringify({ ok: false, offline: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }
}

const app = new SidecarApp();

app.route(async (req) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;

  if (req.method === 'GET' && STATIC[pathname]) {
    const [rel, mime] = STATIC[pathname];
    const full = join(__dirname, rel);
    if (existsSync(full)) {
      return new Response(readFileSync(full), {
        status: 200,
        headers: { 'Content-Type': mime, 'Cache-Control': 'no-cache' }
      });
    }
  }

  if (req.method === 'GET' && pathname === '/api/models') {
    const out = await fetchLiveModels();
    return new Response(JSON.stringify(out), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  if (req.method === 'GET' && pathname === '/api/daemon-state') {
    return proxyDaemon('/api/sidecar/state', 'GET');
  }

  if (req.method === 'POST' && pathname === '/api/sync') {
    let payload = {};
    try { payload = await req.json(); } catch {}
    return proxyDaemon('/api/sidecar/state', 'POST', payload);
  }

  if (req.method === 'POST' && pathname === '/api/theme-switch') {
    let payload = {};
    try { payload = await req.json(); } catch {}
    return proxyDaemon('/api/config', 'POST', payload);
  }

  return new Response('Not Found', { status: 404 });
});

app.start();
