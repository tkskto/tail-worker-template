import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockMimeMessage = {
    setSender: vi.fn(),
    setRecipient: vi.fn(),
    setSubject: vi.fn(),
    addMessage: vi.fn(),
    asRaw: vi.fn(() => "Mock MIME Content"),
};

vi.mock('mimetext/browser', () => ({
    createMimeMessage: vi.fn(() => mockMimeMessage),
}));

const MockEmailMessage = vi.fn();

vi.mock('cloudflare:email', () => ({
    EmailMessage: vi.fn((...args) => {
        MockEmailMessage(...args);
    }),
}));

import EmailWorker from '../src/index';

describe('Tail Worker Email Notification Test', () => {

    // 各テストで利用するモック環境変数のセットアップ
    const mockEnv: Env = {
        SENDER_NAME: "Contact Mail Sender",
        SENDER_ADDR: "your-sender@example.com",
        RECIPIENT_NAME: "Contact Mail Recipient",
        RECIPIENT_ADDR: "your-recipient@example.com",
        send_email_bindings: {
            send: vi.fn(() => Promise.resolve()), // sendメソッドをモック
        },
    };

    // ctx モックのセットアップ
    const mockCtx = {
        waitUntil: vi.fn((promise: Promise<any>) => promise), // waitUntilメソッドをモック（Promiseをそのまま返す）
    };

    beforeEach(() => {
        // 各テスト前にモックの呼び出し履歴をクリア
        vi.clearAllMocks();
        mockMimeMessage.asRaw.mockReturnValue("Mock MIME Content");
    });

    it('エラーがない場合、メールは送信されない', async () => {
        const successfulEvents: Partial<TraceItem>[] = [
            { scriptName: 'Worker A', outcome: 'ok', exceptions: [] },
            { scriptName: 'Worker B', outcome: 'ok', exceptions: [] },
        ];

        await EmailWorker.tail(successfulEvents as TraceItem[], mockEnv, mockCtx as any);

        expect(mockCtx.waitUntil).not.toHaveBeenCalled();
        expect(mockEnv.send_email_bindings.send).not.toHaveBeenCalled();
    });

    it('例外が発生した場合、メールが生成されwaitUntil経由で送信される', async () => {
        const errorEvents: Partial<TraceItem>[] = [
            { scriptName: 'Worker A', outcome: 'ok', exceptions: [] },
            {
                scriptName: 'Worker B (Email Sender)',
                outcome: 'exception',
                exceptions: [
                    { name: 'FetchError', message: 'External API connection failed', stack: 'stack trace line 1\nstack trace line 2', timestamp: Date.now() }
                ]
            },
        ];

        await EmailWorker.tail(errorEvents as TraceItem[], mockEnv, mockCtx as any);

        // waitUntilに渡されたPromiseを取得して待機
        expect(mockCtx.waitUntil).toHaveBeenCalledTimes(1);
		expect(mockMimeMessage.setSubject).toHaveBeenCalledWith('CRITICAL ALERT: 1 Worker Error(s) Detected');

        const bodyContent = mockMimeMessage.addMessage.mock.calls[0][0].data;
        expect(bodyContent).toContain('[WORKER ERROR] Script: Worker B (Email Sender), Outcome: exception');
        expect(bodyContent).toContain('Exception: FetchError: External API connection failed');
        expect(bodyContent).toContain('stack trace line 1'); // スタックトレースの確認

        expect(MockEmailMessage).toHaveBeenCalledWith(
            'your-sender@example.com',
            'your-recipient@example.com',
            'Mock MIME Content'
        );
    });

    it('リソース超過が発生した場合、メールが送信される', async () => {
        const exceededEvents: Partial<TraceItem>[] = [
            { scriptName: 'Worker C', outcome: 'exceededCpu', exceptions: [] },
        ];

        await EmailWorker.tail(exceededEvents as TraceItem[], mockEnv, mockCtx as any);

        // waitUntilに渡されたPromiseを取得して待機
        expect(mockCtx.waitUntil).toHaveBeenCalledTimes(1);

        const bodyContent = mockMimeMessage.addMessage.mock.calls[0][0].data;
        expect(bodyContent).toContain('[WORKER ERROR] Script: Worker C, Outcome: exceededCpu');
    });
});
