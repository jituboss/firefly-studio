/** The address the caller used, so the documents print URLs that work for them (LAN or public). */
export function originOf(request: Request): string {
  const url = new URL(request.url);
  const proto =
    request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ||
    url.protocol.replace(':', '');
  const host =
    request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    request.headers.get('host') ||
    url.host;
  return /^[a-z0-9.\-:\[\]]+$/i.test(host) ? `${proto}://${host}` : url.origin;
}
