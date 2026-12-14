/**
 * Why the browser did not make a passkey. The causes need different fixes, so
 * one message for all of them sends people after the wrong one.
 */
export function passkeyFailure(error: unknown, rpId: string | undefined, secure: boolean): string {
  const address = rpId ? `https://${rpId}` : 'its HTTPS address';
  if (!secure) return `Passkeys need HTTPS. Open Studio at ${address} and try again.`;
  switch (error instanceof Error ? error.name : '') {
    case 'InvalidStateError':
      return 'This device already has a passkey for this account, perhaps synced from another of your devices. You can sign in with it.';
    case 'SecurityError':
      return `This address does not match the one Studio is set up with. Open it at ${address} and try again.`;
    case 'NotAllowedError':
    case 'AbortError':
      return 'Cancelled or timed out. No passkey was added.';
    default:
      return 'No passkey was created. This device or browser may not offer passkeys.';
  }
}
