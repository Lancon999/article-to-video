import dns from 'node:dns/promises';
import net from 'node:net';

const blockedHosts = new Set(['localhost', 'localhost.localdomain', '0.0.0.0']);

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    return normalized === '::1' || normalized === '::' || normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb');
  }
  return true;
}

export async function validatePublicUrl(input) {
  let url;
  try { url = new URL(input); } catch { throw new Error('Please enter a valid article URL.'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only HTTP and HTTPS URLs are supported.');
  if (url.username || url.password) throw new Error('URLs containing credentials are not supported.');
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (blockedHosts.has(hostname) || hostname.endsWith('.localhost') || hostname.endsWith('.local')) throw new Error('Local and private network URLs are not allowed.');
  let addresses;
  try { addresses = await dns.lookup(hostname, {all: true, verbatim: true}); } catch { throw new Error('The website address could not be resolved.'); }
  if (!addresses.length || addresses.some(({address}) => isPrivateIp(address))) throw new Error('Local and private network URLs are not allowed.');
  return url;
}

export async function safeFetch(input, options = {}) {
  let url = await validatePublicUrl(input);
  for (let redirect = 0; redirect <= 5; redirect += 1) {
    let response; let lastError;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        response = await fetch(url, {...options, redirect: 'manual', signal: options.signal || AbortSignal.timeout(20_000)});
        if (response.status < 500 || attempt === 2) break;
      } catch (error) { lastError = error; if (attempt === 2) throw error; }
      await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
    }
    if (!response) throw lastError || new Error('Could not fetch the requested URL.');
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get('location');
    if (!location) return response;
    url = await validatePublicUrl(new URL(location, url).href);
  }
  throw new Error('The website redirected too many times.');
}
