/**
 * What an attachment download may say about itself.
 *
 * The download route streams whatever Firefly stored, and what is stored is
 * whatever a user uploaded: an `.html` or an `.svg` is a valid attachment. The
 * route lives under `/api`, which the middleware (and so the nonce CSP) does not
 * cover, so a browser that navigated straight to the URL would be handed that
 * file with the app's own origin — a script in it could read the page's
 * cookies and call the proxy as the user. The route therefore passes along the
 * type, which the preview needs, but never lets the file be shown in place.
 */

/** Firefly's ids are integers; anything else in the path is not an attachment. */
export const isAttachmentId = (id: string): boolean => /^\d{1,18}$/.test(id);

/** Keep a filename Firefly supplied, minus anything that could end the header. */
function filenameFrom(disposition: string | null): string | null {
  const match = disposition ? /filename\*?=(?:UTF-8'')?"?([^";\r\n]+)"?/i.exec(disposition) : null;
  if (!match?.[1]) return null;
  const name = match[1].replace(/[\\"\r\n]/g, '_').trim();
  return name === '' ? null : name;
}

export function attachmentHeaders(
  id: string,
  contentType: string | null,
  disposition: string | null,
): Record<string, string> {
  const filename = filenameFrom(disposition) ?? `attachment-${id}`;
  return {
    'content-type': contentType ?? 'application/octet-stream',
    // Always a download, whatever Firefly said. The preview fetches the bytes
    // and renders a blob itself, so this does not touch it.
    'content-disposition': `attachment; filename="${filename}"`,
    // Belt and braces: if something does render it, it renders with no
    // script, no network and no origin.
    'content-security-policy': "sandbox; default-src 'none'",
    'x-content-type-options': 'nosniff',
    'cache-control': 'private, no-store',
  };
}
