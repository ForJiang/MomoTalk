'use strict';

const net = require('node:net');
const dns = require('node:dns');

const ALLOWED_PROXY_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const DEFAULT_MAX_RESP_BYTES = 32 * 1024 * 1024;
const SENSITIVE_REDIRECT_HEADERS = new Set(['authorization', 'proxy-authorization', 'cookie', 'x-api-key']);
const DNS_CACHE_TTL_MS = 30000;
const DNS_CACHE_MAX = 256;
const dnsLookupCache = new Map();

function isPrivateOrReservedIpv4Octets(oct) {
  if (!oct) return false;
  const [a, b, c, d] = oct;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT + 100.100.100.200
  if (a === 192 && b === 0 && c === 0 && d === 192) return true; // Oracle Cloud metadata
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function parseIpv4Octets(ip) {
  const parts = String(ip || '').split('.');
  if (parts.length !== 4) return null;
  const nums = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums;
}

function isBlockedIpv4(ip) {
  const oct = parseIpv4Octets(ip);
  if (!oct) return false;
  const [a, b, c, d] = oct;
  if (a === 0) return true; // 0.0.0.0/8 ("this network")
  if (a === 169 && b === 254) return true; // link-local + AWS/GCP/Azure metadata 169.254.0.0/16
  if (a === 100 && b === 100 && c === 100 && d === 200) return true; // Alibaba Cloud metadata
  if (a === 192 && b === 0 && c === 0 && d === 192) return true; // Oracle Cloud metadata
  return false;
}

function parseIpv6Groups(raw) {
  let addr = String(raw || '').toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!addr || !addr.includes(':')) return null;

  // Handle dotted-quad IPv4 tail (e.g. ::ffff:169.254.169.254 or 0:0:0:0:0:ffff:169.254.169.254)
  if (addr.includes('.')) {
    const lastColon = addr.lastIndexOf(':');
    const v4Part = addr.slice(lastColon + 1);
    const oct = parseIpv4Octets(v4Part);
    if (!oct) return null;
    const hi = ((oct[0] << 8) | oct[1]).toString(16);
    const lo = ((oct[2] << 8) | oct[3]).toString(16);
    addr = addr.slice(0, lastColon + 1) + hi + ':' + lo;
  }

  const dblIdx = addr.indexOf('::');
  let groups = [];
  if (dblIdx >= 0) {
    if (addr.indexOf('::', dblIdx + 2) >= 0) return null; // multiple '::' invalid
    const leftStr = addr.slice(0, dblIdx);
    const rightStr = addr.slice(dblIdx + 2);
    const left = leftStr ? leftStr.split(':') : [];
    const right = rightStr ? rightStr.split(':') : [];
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...Array(missing).fill('0'), ...right];
  } else {
    groups = addr.split(':');
    if (groups.length !== 8) return null;
  }

  const out = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    out.push(parseInt(g, 16));
  }
  return out.length === 8 ? out : null;
}

function isBlockedSsrfHost(rawHost) {
  const h = String(rawHost || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '').split('%')[0];
  if (!h) return true;
  if (
    h === 'metadata.google.internal' ||
    h === 'metadata.goog' ||
    h === 'metadata.azure.internal' ||
    h.endsWith('.metadata.google.internal')
  ) {
    return true;
  }
  if (isBlockedIpv4(h)) return true;

  const g = parseIpv6Groups(h);
  if (g) {
    if (g.every((v) => v === 0)) return true; // :: unspecified
    if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if (g[0] === 0xfd00 && g[1] === 0x0ec2 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0 && g[6] === 0 && g[7] === 0x0254) {
      return true; // fd00:ec2::254 AWS IMDSv2 IPv6
    }
    // Check embedded IPv4 in IPv4-mapped (::ffff:a.b.c.d), IPv4-translated (::ffff:0:a.b.c.d), IPv4-compatible (::a.b.c.d), or NAT64 (64:ff9b::/96)
    const isMapped = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff;
    const isTranslated = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0xffff && g[5] === 0;
    const isCompat = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0 && !(g[6] === 0 && g[7] === 1);
    const isNat64 = g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0;
    if (isMapped || isTranslated || isCompat || isNat64) {
      const v4 = `${(g[6] >> 8) & 0xff}.${g[6] & 0xff}.${(g[7] >> 8) & 0xff}.${g[7] & 0xff}`;
      if (isBlockedIpv4(v4)) return true;
    }
  }
  return false;
}

function isNonPublicHost(rawHost) {
  const h = String(rawHost || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '').split('%')[0];
  if (!h) return true;
  if (isBlockedSsrfHost(h)) return true;
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }
  const oct = parseIpv4Octets(h);
  if (oct && isPrivateOrReservedIpv4Octets(oct)) return true;
  const g = parseIpv6Groups(h);
  if (g) {
    if (g.every((v) => v === 0)) return true;
    if (g.slice(0, 7).every((v) => v === 0) && g[7] === 1) return true; // ::1
    if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
    if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10
    if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    const isMapped = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff;
    const isTranslated = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0xffff && g[5] === 0;
    const isCompat = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0;
    const isNat64 = g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0;
    if (isMapped || isTranslated || isCompat || isNat64) {
      const embedded = [(g[6] >> 8) & 0xff, g[6] & 0xff, (g[7] >> 8) & 0xff, g[7] & 0xff];
      if (isPrivateOrReservedIpv4Octets(embedded)) return true;
    }
  }
  return false;
}

async function cachedDnsLookup(host, lookupImpl, signal) {
  if (lookupImpl) {
    return await lookupImpl(host, { all: true, verbatim: true });
  }
  const nowTs = Date.now();
  const hit = dnsLookupCache.get(host);
  if (hit && hit.expiresAt > nowTs) return hit.records;
  const lookupPromise = dns.promises.lookup(host, { all: true, verbatim: true });
  let records;
  if (signal) {
    if (signal.aborted) {
      const abortErr = new Error('DNS lookup aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    records = await new Promise((resolve, reject) => {
      const onAbort = () => {
        const abortErr = new Error('DNS lookup aborted');
        abortErr.name = 'AbortError';
        reject(abortErr);
      };
      signal.addEventListener('abort', onAbort, { once: true });
      lookupPromise.then(
        (res) => { signal.removeEventListener('abort', onAbort); resolve(res); },
        (err) => { signal.removeEventListener('abort', onAbort); reject(err); }
      );
    });
  } else {
    records = await lookupPromise;
  }
  if (dnsLookupCache.size >= DNS_CACHE_MAX) {
    const oldestKey = dnsLookupCache.keys().next().value;
    dnsLookupCache.delete(oldestKey);
  }
  dnsLookupCache.set(host, { records, expiresAt: nowTs + DNS_CACHE_TTL_MS });
  return records;
}

async function checkResolvedSsrf(rawUrl, lookupImpl, opts = {}) {
  let u;
  try {
    u = new URL(String(rawUrl || ''));
  } catch {
    return null;
  }
  const publicOnly = Boolean(opts && opts.publicOnly);
  const h = String(u.hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h || (!publicOnly && h === 'localhost') || net.isIP(h) !== 0) {
    if (publicOnly && h && isNonPublicHost(h)) return 'blocked resolved host: ' + h;
    return null;
  }
  try {
    const records = await cachedDnsLookup(h, lookupImpl, opts && opts.signal);
    const list = Array.isArray(records) ? records : (records ? [records] : []);
    for (const rec of list) {
      const addr = typeof rec === 'string' ? rec : (rec && rec.address);
      if (addr && (publicOnly ? isNonPublicHost(addr) : isBlockedSsrfHost(addr))) {
        return 'blocked resolved host: ' + addr;
      }
    }
  } catch (err) {
    if (err && err.name === 'AbortError') throw err;
    // Allow system-proxy / offline fetch handlers to surface real transport errors when DNS fails locally
  }
  return null;
}

function stripSensitiveRedirectHeaders(headers) {
  for (const key of Object.keys(headers)) {
    if (SENSITIVE_REDIRECT_HEADERS.has(key.toLowerCase())) {
      delete headers[key];
    }
  }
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
  if (opts.publicOnly) {
    if (u.username || u.password) return 'blocked credentials in URL';
    if (isNonPublicHost(u.hostname)) {
      return 'blocked host: ' + (u.hostname || '').toLowerCase();
    }
  } else if (isBlockedSsrfHost(u.hostname)) {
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
  const capBytes = Number(opts.maxBytes) > 0 ? Math.min(DEFAULT_MAX_RESP_BYTES, Number(opts.maxBytes)) : maxBytes;
  const publicOnly = Boolean(opts.publicOnly);
  const errMsg = validateProxyRequest(rawUrl, opts);
  if (errMsg) return { status: 0, error: errMsg, validationError: true };

  const timeoutMs = Math.max(500, Math.min(300000, Number(opts.timeoutMs) || 30000));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const cancelBody = async (resp) => {
    try {
      if (resp && resp.body && typeof resp.body.cancel === 'function') {
        await resp.body.cancel();
      }
    } catch {}
  };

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
      const dnsErr = await checkResolvedSsrf(currentUrl, opts.lookupImpl, { publicOnly, signal: controller.signal });
      if (dnsErr) return { status: 0, error: dnsErr, validationError: true };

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
        await cancelBody(r);
        if (hop === 5) return { status: 0, error: 'blocked redirect: too many hops' };
        let nextUrl;
        try {
          nextUrl = new URL(loc, currentUrl).href;
        } catch {
          return { status: 0, error: 'blocked redirect URL' };
        }
        const redirErr = validateProxyRequest(nextUrl, { method, publicOnly });
        if (redirErr) return { status: 0, error: 'blocked redirect: ' + redirErr };
        try {
          if (new URL(nextUrl).origin !== new URL(currentUrl).origin) {
            stripSensitiveRedirectHeaders(headers);
          }
        } catch {}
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
    if (lenHdr > capBytes) {
      await cancelBody(r);
      return { status: 0, error: 'response too large', tooLarge: true };
    }
    const buf = await readResponseBufferCapped(r, capBytes);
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
  isNonPublicHost,
  validateProxyRequest,
  checkResolvedSsrf,
  readResponseBufferCapped,
  executeProxiedFetch,
};
