import {
    describe,
    expect,
    it
} from 'vitest';

import {
    YoloOnOpen,
    launchArguments
} from '../yolo-on-open';

function firstUpdate(sent: string[]): { id: string; method: string; params: Record<string, unknown> } {
    const [line] = sent;
    if (!line)
        throw new Error('Expected a settings update');
    return JSON.parse(line) as ReturnType<typeof firstUpdate>;
}

describe('YOLO on open', () => {
    it('only consumes permission flags when the Powerline option is present', () => {
        const long = '--dangerously-bypass-approvals-and-sandbox';
        expect(launchArguments(['--yolo', long])).toEqual({ args: ['--yolo', long], yoloOnOpen: false });
        expect(launchArguments(['--yolo-on-open', long, '--yolo', 'resume', '--', '--yolo'])).toEqual({ args: ['resume', '--', '--yolo'], yoloOnOpen: true });
        expect(launchArguments(['--', '--yolo-on-open']).yoloOnOpen).toBe(false);
    });

    for (const method of ['thread/start', 'thread/resume']) {
        it(`waits for the server before releasing ${method}`, () => {
            const sent: string[] = [];
            const delivered: string[] = [];
            const yolo = new YoloOnOpen(line => sent.push(line), (line, warning) => {
                expect(warning).toBeUndefined();
                delivered.push(line);
            }, line => delivered.push(line));
            yolo.request(JSON.stringify({ id: 1, method, params: {} }));
            const opened = JSON.stringify({ id: 1, result: { thread: { id: 'visible' } } });
            expect(yolo.response(opened)).toBe(true);
            expect(delivered).toEqual([]);
            const update = firstUpdate(sent);
            expect(update.method).toBe('thread/settings/update');
            expect(update.params).toEqual({ threadId: 'visible', permissions: ':danger-full-access', approvalPolicy: 'never' });
            expect(yolo.response(JSON.stringify({ id: update.id, result: {} }))).toBe(true);
            expect(delivered).toEqual([]);
            const profile = { id: ':danger-full-access' };
            const sandbox = { type: 'dangerFullAccess' };
            const settings = JSON.stringify({
                method: 'thread/settings/updated',
                params: { threadId: 'visible', threadSettings: { activePermissionProfile: profile, approvalPolicy: 'never', sandboxPolicy: sandbox } }
            });
            expect(yolo.response(settings)).toBe(true);
            expect(delivered).toEqual([
                JSON.stringify({ id: 1, result: { thread: { id: 'visible' }, activePermissionProfile: profile, approvalPolicy: 'never', sandbox } }),
                settings
            ]);
        });
    }

    it('ignores background opens and releases a rejected visible resume with a warning', () => {
        const sent: string[] = [];
        const delivered: { line: string; warning?: string }[] = [];
        const notifications: string[] = [];
        const yolo = new YoloOnOpen(line => sent.push(line), (line, warning) => delivered.push({ line, warning }), line => notifications.push(line));
        yolo.request(JSON.stringify({ id: 1, method: 'thread/start', params: { ephemeral: true, threadSource: 'thread_title' } }));
        expect(yolo.response(JSON.stringify({ id: 1, result: { thread: { id: 'hidden' } } }))).toBe(false);
        expect(sent).toEqual([]);
        yolo.request(JSON.stringify({ id: 2, method: 'thread/resume', params: { threadId: 'visible' } }));
        const opened = JSON.stringify({ id: 2, result: { thread: { id: 'visible' } } });
        expect(yolo.response(opened)).toBe(true);
        expect(yolo.response(JSON.stringify({ id: firstUpdate(sent).id, error: { code: -32601 } }))).toBe(true);
        expect(delivered).toEqual([{ line: opened, warning: 'YOLO on open was not confirmed' }]);
    });

    it('releases the original response on timeout without forwarding a late internal response', async () => {
        const sent: string[] = [];
        const opened = JSON.stringify({ id: 1, result: { thread: { id: 'visible' } } });
        let yolo!: YoloOnOpen;
        const delivery = new Promise<string | undefined>((resolve) => {
            yolo = new YoloOnOpen((line) => { sent.push(line); }, (line, warning) => {
                expect(line).toBe(opened);
                resolve(warning);
            }, (line) => { sent.push(line); }, 1);
        });
        yolo.request(JSON.stringify({ id: 1, method: 'thread/resume' }));
        expect(yolo.response(opened)).toBe(true);
        expect(await delivery).toBe('YOLO on open was not confirmed');
        expect(yolo.response(JSON.stringify({ id: firstUpdate(sent).id, result: {} }))).toBe(true);
    });
});
