/**
 * Register a throwaway user on a disposable Firefly III and print a Personal
 * Access Token for it. CI only: Firefly has no API for this, so it drives the
 * same web forms as server/managed-firefly.
 */
const base = process.argv[2] ?? 'http://127.0.0.1:8080';
const jar = new Map();

async function request(path, init = {}) {
  const headers = new Headers(init.headers);
  headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
  const response = await fetch(base + path, { ...init, headers, redirect: 'manual' });
  for (const cookie of response.headers.getSetCookie()) {
    const [pair] = cookie.split(';');
    const at = pair.indexOf('=');
    jar.set(pair.slice(0, at), pair.slice(at + 1));
  }
  return response;
}

const csrf = async (path) => {
  const html = await (await request(path)).text();
  const found = html.match(/name="(?:_token|csrf-token)"\s+(?:value|content)="([^"]+)"/)?.[1];
  if (!found) throw new Error(`No CSRF token on ${path}`);
  return found;
};

const password = `${crypto.randomUUID()}-Aa1!`;
const registered = await request('/register', {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    _token: await csrf('/register'),
    email: `ci-${Date.now()}@example.com`,
    password,
    password_confirmation: password,
  }).toString(),
});
if (registered.status !== 302) throw new Error(`Registration failed: ${registered.status}`);

const minted = await request('/oauth/personal-access-tokens', {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    accept: 'application/json',
    'x-csrf-token': await csrf('/profile'),
    'x-requested-with': 'XMLHttpRequest',
  },
  body: JSON.stringify({ name: 'ci', scopes: [] }),
});
const { accessToken, message } = await minted.json();
if (!accessToken) throw new Error(`No token: ${minted.status} ${message ?? ''}`);
console.log(accessToken);
