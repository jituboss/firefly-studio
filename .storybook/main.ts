import { fileURLToPath } from 'node:url';
import type { StorybookConfig } from '@storybook/react-vite';

/**
 * E1-12 — the design-system primitives on their own. A development tool: it is
 * not part of the app's build or its image.
 */
const config: StorybookConfig = {
  stories: ['../stories/**/*.stories.tsx'],
  framework: '@storybook/react-vite',
  core: { disableTelemetry: true },
  viteFinal: (vite) => ({
    ...vite,
    esbuild: { jsx: 'automatic' },
    resolve: {
      ...vite.resolve,
      alias: { '@': fileURLToPath(new URL('..', import.meta.url)) },
    },
  }),
};

export default config;
