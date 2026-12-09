'use client';

import * as React from 'react';
import { CopyButton, CopyField } from '@/components/capture/copy-button';

/**
 * What an agent needs to connect: the MCP endpoint and the token. Nothing else is offered here —
 * MCP clients (Claude, Cursor and others) discover the tools themselves. The token is only ever
 * the one just made, or a placeholder.
 */
export function ConnectionDetails({ origin, token }: { origin: string; token: string | null }) {
  const url = `${origin}/api/mcp`;
  const shown = token ?? 'YOUR_TOKEN';
  const config = JSON.stringify(
    {
      mcpServers: {
        'firefly-studio': { url, headers: { Authorization: `Bearer ${shown}` } },
      },
    },
    null,
    2,
  );
  return (
    <div className="space-y-4">
      <CopyField label="MCP endpoint" value={url} />
      <CopyField label="Authorization header" value={`Authorization: Bearer ${shown}`} secret />
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <p className="text-muted-foreground text-xs font-medium">
            Or paste this into your MCP client’s settings
          </p>
          <CopyButton value={config} />
        </div>
        <pre
          tabIndex={0}
          className="bg-muted/60 focus-visible:outline-ring overflow-x-auto rounded-lg border p-3 font-mono text-xs leading-relaxed focus-visible:outline-2"
        >
          {config}
        </pre>
      </div>
      <p className="text-muted-foreground text-xs">
        The address above is the one you opened this page from. Use your public address instead if
        the agent runs somewhere else.
      </p>
    </div>
  );
}
