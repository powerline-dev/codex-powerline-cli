import { spawn } from 'node:child_process';
import { constants } from 'node:os';

import { codexCommand } from './command';

// Codex CLI 0.172.0. Only wrap argument forms we understand; everything
// else remains Codex's responsibility, including new flags and services.
const commands = new Set([
    'agents', 'exec', 'e', 'review', 'login', 'logout', 'mcp', 'plugin',
    'app-server', 'remote-control', 'app', 'completion', 'update', 'doctor',
    'sandbox', 'debug', 'apply', 'a', 'resume', 'queue', 'archive', 'delete',
    'migrate-rollouts', 'migrate-nfs-db', 'unarchive', 'fork', 'cloud',
    'exec-server', 'features', 'help', 'version', 'mcp-server', 'execpolicy',
    'cloud-tasks', 'responses-api-proxy', 'stdio-to-uds'
]);
const valueOptions = new Set([
    '-c', '--config', '--enable', '--disable', '-m', '--model',
    '--local-provider', '-p', '--profile', '-s', '--sandbox', '-C', '--cd',
    '--add-dir', '-a', '--ask-for-approval'
]);
const booleanOptions = new Set([
    '--oss', '--approve-for-me', '--dangerously-bypass-approvals-and-sandbox',
    '--dangerously-bypass-hook-trust', '--search',
    '--no-daemon', '--strict-config', '--worktree'
]);

export function shouldWrapCodex(args: string[], interactive: boolean): boolean {
    if (!interactive)
        return false;
    // The existing terminal launcher rejects these even after a literal `--`.
    // Delegate rather than change the established `run` command's behavior.
    if (args.some(arg => /^--remote(?:=|-auth-token-env|$)/.test(arg)))
        return false;
    let firstPositional: string | undefined;
    for (let index = 0; index < args.length; index++) {
        const arg = args[index] ?? '';
        if (arg === '--')
            break;
        if (!arg.startsWith('-')) {
            firstPositional ??= arg;
            continue;
        }
        const option = arg.split('=', 1)[0] ?? arg;
        if (valueOptions.has(option)) {
            if (!arg.includes('=')) {
                const value = args[index + 1];
                if (value === undefined || value.startsWith('-'))
                    return false;
                index++;
            }
        } else if (!booleanOptions.has(arg)
            && !((firstPositional === 'resume' || firstPositional === 'fork') && ['--last', '--all'].includes(arg))) {
            return false;
        }
    }
    return !firstPositional || !commands.has(firstPositional) || ['resume', 'fork'].includes(firstPositional);
}

export async function forwardCodex(args: string[]): Promise<number> {
    const command = codexCommand();
    const child = spawn(command.file, [...command.args, ...args], { stdio: 'inherit' });
    const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
    const handlers = signals.map((signal) => {
        const handler = () => { child.kill(signal); };
        process.on(signal, handler);
        return { signal, handler };
    });
    const cleanup = () => {
        handlers.forEach(({ signal, handler }) => { process.off(signal, handler); });
    };
    return await new Promise<number>((resolve, reject) => {
        child.once('error', (error) => {
            cleanup();
            reject(error);
        });
        child.once('exit', (code, signal) => {
            cleanup();
            if (signal) {
                process.kill(process.pid, signal);
                resolve(128 + constants.signals[signal]);
            } else {
                resolve(code ?? 1);
            }
        });
    });
}
