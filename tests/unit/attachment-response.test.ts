import { describe, expect, it } from 'vitest';
import { attachmentHeaders, isAttachmentId } from '@/lib/attachment-response';

describe('isAttachmentId', () => {
  it('accepts a Firefly integer id', () => {
    for (const id of ['1', '42', '1234567']) expect(isAttachmentId(id)).toBe(true);
  });

  it('refuses anything that could change the upstream path', () => {
    // Next percent-decodes route params, so the encoded forms arrive as these.
    for (const id of [
      '../../users',
      '..',
      '1/../../x',
      '1?x=y',
      '1#',
      '',
      ' 1',
      '1 ',
      'abc',
      '1e3',
    ]) {
      expect(isAttachmentId(id)).toBe(false);
    }
  });

  it('refuses an absurdly long id', () => {
    expect(isAttachmentId('9'.repeat(40))).toBe(false);
  });
});

describe('attachmentHeaders', () => {
  it('forces a download even when Firefly said inline', () => {
    const headers = attachmentHeaders('7', 'text/html', 'inline; filename="x.html"');
    expect(headers['content-disposition']).toBe('attachment; filename="x.html"');
  });

  it('forces a download when Firefly sent no disposition at all', () => {
    expect(attachmentHeaders('7', 'image/png', null)['content-disposition']).toBe(
      'attachment; filename="attachment-7"',
    );
  });

  it('passes the content type through, because the preview needs it', () => {
    expect(attachmentHeaders('7', 'application/pdf', null)['content-type']).toBe('application/pdf');
    expect(attachmentHeaders('7', null, null)['content-type']).toBe('application/octet-stream');
  });

  it('sandboxes anything that does get rendered', () => {
    const headers = attachmentHeaders('7', 'image/svg+xml', null);
    expect(headers['content-security-policy']).toContain('sandbox');
    expect(headers['x-content-type-options']).toBe('nosniff');
  });

  it('keeps the filename Firefly supplied', () => {
    expect(
      attachmentHeaders('7', 'application/pdf', 'attachment; filename="Receipt 2026.pdf"')[
        'content-disposition'
      ],
    ).toBe('attachment; filename="Receipt 2026.pdf"');
  });

  it('cannot be made to inject a header through the filename', () => {
    const headers = attachmentHeaders(
      '7',
      'text/plain',
      'attachment; filename="a\r\nSet-Cookie: x=1"',
    );
    expect(headers['content-disposition']).not.toMatch(/[\r\n]/);
  });

  it('is never cached', () => {
    expect(attachmentHeaders('7', null, null)['cache-control']).toBe('private, no-store');
  });
});
