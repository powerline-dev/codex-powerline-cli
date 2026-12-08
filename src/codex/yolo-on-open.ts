import { randomUUID } from 'node:crypto';

const OPTION = '--yolo-on-open';
const DIRECT_YOLO = new Set(['--yolo', '--dangerously-bypass-approvals-and-sandbox']);
const PROFILE = ':danger-full-access';
const WARNING = 'YOLO on open was not confirmed';

export function launchArguments(args: string[]): { args: string[]; yoloOnOpen: boolean } {
    const separator = args.indexOf('--');
    const options = separator === -1 ? args : args.slice(0, separator);
    if (!options.includes(OPTION))
        return { args, yoloOnOpen: false };
    return {
        args: [
            ...options.filter(arg => arg !== OPTION && !DIRECT_YOLO.has(arg)),
            ...(separator === -1 ? [] : args.slice(separator))
        ],
        yoloOnOpen: true
    };
}

type RequestId = string | number;
interface Message {
    id?: RequestId;
    method?: string;
    params?: { ephemeral?: boolean; threadSource?: string; threadId?: string; threadSettings?: ThreadPermissions };
    result?: { thread?: { id?: string }; activePermissionProfile?: { id?: string }; approvalPolicy?: string };
    error?: unknown;
}

interface ThreadPermissions {
    activePermissionProfile?: { id?: string };
    approvalPolicy?: string;
    sandboxPolicy?: { type?: string };
}

function decode(line: string): Message {
    try {
        return (JSON.parse(line) as Message | null) ?? {};
    } catch {
        return {};
    }
}

interface PendingUpdate {
    threadId: string;
    timer: ReturnType<typeof setTimeout>;
    opened: string;
    notifications: string[];
    accepted?: boolean;
    settings?: ThreadPermissions;
}

export class YoloOnOpen {
    private readonly opens = new Set<RequestId>();
    private readonly prefix = `powerline-yolo-${randomUUID()}-`;
    private readonly updates = new Map<string, PendingUpdate>();
    private sequence = 0;

    constructor(
        private readonly send: (line: string) => void,
        private readonly deliver: (line: string, warning?: string) => void,
        private readonly deliverNotification: (line: string) => void,
        private readonly timeoutMs = 5000
    ) {}

    request(line: string): void {
        const { id, method, params } = decode(line);
        if (id !== undefined && (method === 'thread/start' || method === 'thread/resume')
            && !params?.ephemeral && params?.threadSource !== 'thread_title' && params?.threadSource !== 'system')
            this.opens.add(id);
    }

    response(line: string): boolean {
        const { id, result, error, method, params } = decode(line);
        if (typeof id === 'string' && id.startsWith(this.prefix)) {
            const pending = this.updates.get(id);
            if (pending) {
                if (error !== undefined || result === undefined)
                    this.finish(id, WARNING);
                else {
                    pending.accepted = true;
                    this.confirm(id, pending);
                }
            }
            return true;
        }
        if (method === 'thread/settings/updated') {
            const update = Array.from(this.updates.entries()).find(([, pending]) => pending.threadId === params?.threadId);
            if (update) {
                const [updateId, pending] = update;
                pending.notifications.push(line);
                pending.settings = params?.threadSettings;
                this.confirm(updateId, pending);
                return true;
            }
        }
        if (id === undefined || !this.opens.delete(id))
            return false;
        const threadId = result?.thread?.id;
        if (!threadId)
            return false;
        if (result.activePermissionProfile?.id === PROFILE && result.approvalPolicy === 'never') {
            this.deliver(line);
            return true;
        }

        const updateId = this.prefix + String(++this.sequence);
        const timer = setTimeout(() => { this.finish(updateId, WARNING); }, this.timeoutMs);
        this.updates.set(updateId, { threadId, timer, opened: line, notifications: [] });
        this.send(JSON.stringify({
            id: updateId,
            method: 'thread/settings/update',
            params: { threadId, permissions: PROFILE, approvalPolicy: 'never' }
        }));
        return true;
    }

    private confirm(id: string, pending: PendingUpdate): void {
        const settings = pending.settings;
        if (!pending.accepted || settings?.activePermissionProfile?.id !== PROFILE
            || settings.approvalPolicy !== 'never' || !settings.sandboxPolicy)
            return;

        // The TUI initializes its permissions from the open response. Give it
        // the confirmed settings, not the snapshot taken before the update.
        const opened = decode(pending.opened);
        pending.opened = JSON.stringify({
            ...opened,
            result: {
                ...opened.result,
                activePermissionProfile: settings.activePermissionProfile,
                approvalPolicy: settings.approvalPolicy,
                sandbox: settings.sandboxPolicy
            }
        });
        this.finish(id);
    }

    private finish(id: string, warning?: string): void {
        const pending = this.updates.get(id);
        if (!pending)
            return;
        clearTimeout(pending.timer);
        this.updates.delete(id);
        this.deliver(pending.opened, warning);
        for (const notification of pending.notifications)
            this.deliverNotification(notification);
    }

    close(): void {
        for (const { timer } of this.updates.values())
            clearTimeout(timer);
        this.updates.clear();
        this.opens.clear();
    }
}
