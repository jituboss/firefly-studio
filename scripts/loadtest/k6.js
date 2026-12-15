// Load test for Firefly Studio against a ledger of ~50,000 transactions.
//
//   docker run --rm -i -e BASE_URL=http://host.docker.internal:3000 \
//     -e SESSION_COOKIE='fs_session=...' grafana/k6 run - < scripts/loadtest/k6.js
//
// It signs in as ONE existing user (pass that user's session cookie), so it
// measures the app and its Firefly, not the sign-in limiter. See
// docs/LOADTEST.md for how to seed the ledger and read the result.
import http from 'k6/http';
import { check, group, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:3000';
const COOKIE = __ENV.SESSION_COOKIE || '';
const PEAK = Number.parseInt(__ENV.VUS || '30', 10);

export const options = {
  scenarios: {
    browsing: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: Math.ceil(PEAK / 3) },
        { duration: '90s', target: PEAK },
        { duration: '30s', target: 0 },
      ],
      gracefulRampDown: '10s',
    },
  },
  thresholds: {
    // Pages are rendered on the server from live Firefly reads.
    'http_req_duration{kind:page}': ['p(95)<2500'],
    // The proxy forwards to Firefly, so it is only as fast as a 50,000-row
    // listing is there when the answer is not cached.
    'http_req_duration{kind:proxy}': ['p(95)<2500'],
    'http_req_duration{kind:health}': ['p(95)<200'],
    'http_req_failed{kind:page}': ['rate<0.01'],
    'http_req_failed{kind:proxy}': ['rate<0.01'],
    'http_req_failed{kind:health}': ['rate<0.01'],
  },
};

const params = (kind) => ({
  headers: { cookie: COOKIE, accept: kind === 'page' ? 'text/html' : 'application/json' },
  tags: { kind },
  redirects: 0,
});

export default function browse() {
  group('pages', () => {
    for (const path of [
      '/dashboard',
      '/transactions',
      '/transactions?page=7',
      '/accounts',
      '/budgets',
      '/reports',
    ]) {
      const response = http.get(`${BASE}${path}`, params('page'));
      check(response, { [`${path} is 200`]: (r) => r.status === 200 });
      sleep(1 + Math.random() * 2);
    }
  });
  // One in ten iterations also exercises the browser-facing proxy, which is
  // limited to 600 requests a minute per user.
  if (Math.random() < 0.1) {
    const response = http.get(`${BASE}/api/ff/v1/transactions?limit=50&page=3`, params('proxy'));
    check(response, { 'proxy is 200': (r) => r.status === 200 });
  }
  const ready = http.get(`${BASE}/api/ready`, params('health'));
  check(ready, { 'ready is 200': (r) => r.status === 200 });
  sleep(1);
}
