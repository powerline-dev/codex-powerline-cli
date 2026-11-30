import { spawn } from 'node:child_process';
import {
    chmodSync,
    mkdtempSync,
    realpathSync,
    rmSync,
    writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import {
    join,
    resolve
} from 'node:path';
import {
    afterAll,
    beforeAll,
    describe,
    expect,
    it
} from 'vitest';

import { shouldWrapCodex } from '../compatible';

describe('Codex-compatible invocation routing', () => {
    for (const args of [
        [], ['Explain this repository'], ['resume'], ['resume', '--last'],
        ['fork', 'thread-id'], ['-m', 'model', '-c', 'key="exec"', 'hello'],
        ['--model=example', '--approve-for-me', 'resume', '--all'],
        ['--', 'exec'], ['--', '--help'], ['-c', 'key="--help"', 'hello'],
        ['resume', '--', '--help'], ['-C', '/tmp/project', 'resume', '--last']
    ]) {
        it(`wraps interactive ${JSON.stringify(args)}`, () => {
            expect(shouldWrapCodex(args, true)).toBe(true);
        });
    }

    for (const args of [
        ['app-server', '--listen', 'stdio://'], ['exec', 'hello'], ['e', 'hello'],
        ['login'], ['login', 'status'], ['logout'], ['completion', 'zsh'],
        ['review'], ['mcp', 'list'], ['features', 'list'], ['doctor'], ['agents'],
        ['-c', 'key=value', 'app-server'], ['--config=key=value', 'exec'],
        ['--help'], ['-h'], ['--version'], ['-V'], ['resume', '--help'],
        ['--remote', 'ws://localhost:1234'], ['--remote=ws://localhost:1234'],
        ['--remote-auth-token-env', 'TOKEN'], ['--new-option', 'value'],
        ['-m'], ['--image', 'one.png', 'two.png'], ['-mexample'],
        ['--', '--remote'], ['resume', '--', '--remote'], ['--no-alt-screen'],
        ['-m', '--help'], ['--config', '--version']
    ]) {
        it(`delegates ${JSON.stringify(args)}`, () => {
            expect(shouldWrapCodex(args, true)).toBe(false);
        });
    }

    it('delegates every non-TTY invocation', () => {
        expect(shouldWrapCodex([], false)).toBe(false);
        expect(shouldWrapCodex(['resume', '--last'], false)).toBe(false);
    });
});

describe.skipIf(process.platform === 'win32')('Codex-compatible forwarding', () => {
    let root: string;
    let fixture: string;
    // Also run against the actual package build with CODEX_POWERLINE_TEST_ENTRY.
    const entry = resolve(process.env.CODEX_POWERLINE_TEST_ENTRY ?? 'src/codex-powerline.ts');
    const runtime = entry.endsWith('.ts') ? process.execPath : 'node';

    beforeAll(() => {
        root = realpathSync(mkdtempSync(join(tmpdir(), 'powerline-compatible-')));
        fixture = join(root, 'codex-fixture');
        writeFileSync(fixture, `#!/usr/bin/env node
            const args = process.argv.slice(2);
            if (args[0] === 'wait') {
                process.on('SIGTERM', () => { console.error('terminated'); process.exit(23); });
                console.log('ready');
                setInterval(() => {}, 1000);
            } else {
                let input = '';
                process.stdin.setEncoding('utf8');
                process.stdin.on('data', chunk => input += chunk);
                process.stdin.on('end', () => {
                    console.log(JSON.stringify({args, input, cwd: process.cwd(), home: process.env.CODEX_HOME}));
                    console.error('fixture-stderr');
                    process.exit(17);
                });
            }
        `);
        chmodSync(fixture, 0o755);
    });

    afterAll(() => { rmSync(root, { recursive: true, force: true }); });

    it('preserves arguments, protocol stdout, stdin, stderr, cwd, environment and exit code', async () => {
        const args = ['--config', 'key="a b"', 'app-server', '--listen', 'stdio://', '$HOME; `literal`'];
        const child = spawn(runtime, [entry, '--config', join(root, 'layout.json'), 'codex', ...args], {
            cwd: root,
            env: { ...process.env, CODEX_POWERLINE_CODEX: fixture, CODEX_HOME: root },
            stdio: 'pipe'
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk) => { stdout += String(chunk); });
        child.stderr.on('data', (chunk) => { stderr += String(chunk); });
        child.stdin.end('{"id":1}\n');
        const code = await new Promise(resolveExit => child.on('close', resolveExit));
        expect(code).toBe(17);
        expect(JSON.parse(stdout)).toEqual({ args, input: '{"id":1}\n', cwd: root, home: root });
        expect(stderr).toBe('fixture-stderr\n');
    });

    it('forwards termination and waits for the child exit code', async () => {
        const child = spawn(runtime, [entry, 'codex', 'wait'], {
            env: { ...process.env, CODEX_POWERLINE_CODEX: fixture, CODEX_HOME: root },
            stdio: 'pipe'
        });
        let stderr = '';
        child.stderr.on('data', (chunk) => { stderr += String(chunk); });
        const closed = new Promise(resolveExit => child.on('close', resolveExit));
        const ready = await new Promise<string>((resolveReady) => {
            child.stdout.once('data', (chunk) => { resolveReady(String(chunk)); });
            child.once('close', () => { resolveReady('exited before ready'); });
        });
        try {
            expect(ready).toBe('ready\n');
            child.kill('SIGTERM');
            expect(await closed).toBe(23);
            expect(stderr).toBe('terminated\n');
        } finally {
            child.kill('SIGKILL');
        }
    });
});
