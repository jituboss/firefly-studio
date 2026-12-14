import { describe, expect, it } from 'vitest';
import { readTextCapped } from '@/lib/read-body';

const post = (body: BodyInit, headers?: HeadersInit) =>
  new Request('http://x.test', { method: 'POST', body, headers, duplex: 'half' } as RequestInit);

describe('readTextCapped', () => {
  it('returns a body within the limit, including multi-byte text split across chunks', async () => {
    const bytes = new TextEncoder().encode('৳500');
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.slice(0, 1));
        controller.enqueue(bytes.slice(1));
        controller.close();
      },
    });
    expect(await readTextCapped(post(stream), 100)).toBe('৳500');
  });

  it('refuses a declared length over the limit', async () => {
    expect(await readTextCapped(post('x'.repeat(11)), 10)).toBeNull();
  });

  it('stops reading a stream that lies about its size', async () => {
    let pulled = 0;
    const stream = new ReadableStream({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(8));
      },
    });
    expect(await readTextCapped(post(stream), 20)).toBeNull();
    expect(pulled).toBeLessThan(10);
  });
});
