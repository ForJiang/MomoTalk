'use strict';

const ALLOWED_PROXY_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const DEFAULT_MAX_RESP_BYTES = 32 * 1024 * 1024;

function isBlockedSsrfHost(rawHost) {
  const h = String(rawHost || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h) return true;
  if (
    h === '0.0.0.0' ||
    h === '::' ||
    h === '0:0:0:0:0:0:0:0' ||
    h === 'metadata.google.internal' ||
    h === 'metadata.goog' ||
    h.endsWith('.metadata.google.internal') ||
    h === '169.254.169.254' ||
    h.startsWith('169.254.') ||
    h === 'fd00:ec2::254' ||
    /^fe[89ab][0-9a-f]:/.test(h)
  ) {
    return true;
  }
  if (h.startsWith('::ffff:')) {
    const tail = h.slice(7);
    if (tail === '0.0.0.0' || tail === '0:0' || tail.startsWith('169.254.') || tail.startsWith('a9fe:')) {
      return true;
    }
  }
  return false;
}

function validateProxyRequest(rawUrl, opts = {}) {
  let u;
  try {
    u = new URL(String(rawUrl || ''));
  } catch {
    return 'invalid URL';
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return 'blocked protocol: ' + u.protocol;
  }
  if (isBlockedSsrfHost(u.hostname)) {
    return 'blocked host: ' + (u.hostname || '').toLowerCase();
  }
  const method = String(opts.method || 'GET').toUpperCase();
  if (!ALLOWED_PROXY_METHODS.has(method)) {
    return 'blocked method: ' + method;
  }
  return null;
}

async function readResponseBufferCapped(res, maxBytes = DEFAULT_MAX_RESP_BYTES) {
  if (res && res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch {}
          throw new Error('response too large');
        }
        chunks.push(Buffer.from(value));
      }
    }
    return Buffer.concat(chunks, total);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error('response too large');
  return buf;
}

function sanitizeOutgoingHeaders(rawHeaders) {
  const out = {};
  if (rawHeaders && typeof rawHeaders === 'object') {
    for (const [k, v] of Object.entries(rawHeaders)) {
      if (v === undefined || v === null) continue;
      const lower = String(k).toLowerCase();
      if (lower === 'host' || lower === 'content-length' || lower === 'connection') continue;
      out[k] = String(v);
    }
  }
  return out;
}

function isBinaryMime(mime) {
  if (!mime) return false;
  return /^(audio\/|image\/|video\/|font\/|model\/|application\/(octet-stream|pdf|zip|gzip|wasm))/i.test(mime);
}

async function executeProxiedFetch(fetchImpl, rawUrl, opts = {}, maxBytes = DEFAULT_MAX_RESP_BYTES) {
  const errMsg = validateProxyRequest(rawUrl, opts);
  if (errMsg) return { status: 0, error: errMsg, validationError: true };

  const timeoutMs = Math.max(500, Math.min(300000, Number(opts.timeoutMs) || 30000));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let currentUrl = String(rawUrl);
    let method = String(opts.method || 'GET').toUpperCase();
    const headers = sanitizeOutgoingHeaders(opts.headers);
    let body;
    if (method !== 'GET' && method !== 'HEAD') {
      if (typeof opts.bodyB64 === 'string' && opts.bodyB64.length > 0) {
        body = Buffer.from(opts.bodyB64, 'base64');
      } else if (opts.body !== undefined && opts.body !== null) {
        body = opts.body;
      }
    }

    let r = null;
    for (let hop = 0; hop <= 5; hop++) {
      r = await fetchImpl(currentUrl, {
        method,
        headers,
        body,
        redirect: 'manual',
        signal: controller.signal,
      });
      if ([301, 302, 303, 307, 308].includes(r.status)) {
        const loc = r.headers && r.headers.get('location');
        if (!loc) break;
        if (hop === 5) return { status: 0, error: 'blocked redirect: too many hops' };
        let nextUrl;
        try {
          nextUrl = new URL(loc, currentUrl).href;
        } catch {
          return { status: 0, error: 'blocked redirect URL' };
        }
        const redirErr = validateProxyRequest(nextUrl, { method });
        if (redirErr) return { status: 0, error: 'blocked redirect: ' + redirErr };
        currentUrl = nextUrl;
        if (r.status === 303 || ((r.status === 301 || r.status === 302) && method === 'POST')) {
          method = 'GET';
          body = undefined;
        }
        continue;
      }
      break;
    }

    const mime = (r.headers && r.headers.get('content-type')) || '';
    const lenHdr = Number((r.headers && r.headers.get('content-length')) || 0);
    if (lenHdr > maxBytes) {
      return { status: 0, error: 'response too large', tooLarge: true };
    }
    const buf = await readResponseBufferCapped(r, maxBytes);
    if (isBinaryMime(mime)) {
      return { status: r.status, mime, text: '', b64: buf.toString('base64') };
    }
    return { status: r.status, mime, text: buf.toString('utf8'), b64: '' };
  } catch (e) {
    const isTooLarge = e && /response too large/i.test(String(e.message || e));
    const isAbort = e && e.name === 'AbortError';
    return {
      status: 0,
      tooLarge: isTooLarge,
      error: isAbort ? `Request timeout (${timeoutMs}ms)` : String((e && e.message) || e),
    };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  ALLOWED_PROXY_METHODS,
  DEFAULT_MAX_RESP_BYTES,
  isBlockedSsrfHost,
  validateProxyRequest,
  readResponseBufferCapped,
  executeProxiedFetch,
};
