/**
 * The key-derivation context of every sealed column. The writers and the
 * rotation job (E23-05) both read these: a context that differed between them
 * would make the value unreadable. Never change an existing string.
 */
export const sealContext = {
  mfaSecret: 'mfa:totp',
  webhookSecret: (connectionId: string) => `connection:${connectionId}:webhook`,
  connectionToken: (connectionId: string) => `connection:${connectionId}:token`,
  managedPassword: (rowId: string) => `managed-firefly:${rowId}:password`,
  ingestMessage: (messageId: string) => `ingest-message:${messageId}:raw`,
  aiKey: (userId: string) => `ai-settings:${userId}:key`,
} as const;
