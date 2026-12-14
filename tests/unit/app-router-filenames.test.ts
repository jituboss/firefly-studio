import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Next.js gives these names a meaning wherever they sit under app/. A helper
 * called one of them is rendered as a page part and takes the route down at run
 * time, which neither the type check nor the build notices.
 */
const RESERVED =
  /(^|\/)(page|layout|template|default|loading|error|not-found|forbidden|unauthorized)\.ts$/;

describe('app router file names', () => {
  it('has no plain module using a reserved name', () => {
    const files = readdirSync('app', { recursive: true, encoding: 'utf8' });
    expect(files.filter((file) => RESERVED.test(file))).toEqual([]);
  });
});
