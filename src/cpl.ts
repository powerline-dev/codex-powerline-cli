#!/usr/bin/env node
import { fileURLToPath } from 'node:url';

const entrypoint = new URL(
    import.meta.url.endsWith('.ts') ? './codex-powerline.ts' : './codex-powerline.js',
    import.meta.url
);
// Internal workers use argv[1] to start the full CLI, not this shortcut.
process.argv[1] = fileURLToPath(entrypoint);
process.argv.splice(2, 0, 'run');
await import(entrypoint.href);
