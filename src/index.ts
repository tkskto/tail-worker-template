import { EmailMessage } from 'cloudflare:email';
import { createMimeMessage } from 'mimetext/browser';

export default {
    async tail(events: TraceItem[], env: Env, ctx: ExecutionContext): Promise<void> {
        const criticalErrors: string[] = [];

        for (const event of events) {
            const isError = event.outcome !== 'ok' && event.outcome !== 'canceled';

            if (isError) {
                let errorSummary = `[WORKER ERROR] Script: ${event.scriptName}, Outcome: ${event.outcome}`;

                if (event.exceptions && event.exceptions.length > 0) {
                    event.exceptions.forEach(e => {
                        errorSummary += `\nException: ${e.name}: ${e.message}`;
                        if (e.stack) {
                            // TODO: スタックトレースは長すぎる可能性があるため、適宜省略や整形を検討
						    errorSummary += `\nStack:\n${e.stack}`;
                        }
                    });
                }

                criticalErrors.push(errorSummary);
            }
        }

        if (criticalErrors.length > 0) {
            const subject = `CRITICAL ALERT: ${criticalErrors.length} Worker Error(s) Detected`;
            const body = criticalErrors.join('\n---\n');
			const textContent = `Worker 実行中に以下のエラーが検出されました:\n\n${body}`;
            const mimeMessage = createMimeMessage();

            mimeMessage.setSender({
				name: env.SENDER_NAME,
				addr: env.SENDER_ADDR,
			});
            mimeMessage.setRecipient({
				name: env.RECIPIENT_NAME,
				addr: env.RECIPIENT_ADDR,
			});
            mimeMessage.setSubject(subject);
            mimeMessage.addMessage({
                contentType: 'text/plain',
                data: textContent
            });

            ctx.waitUntil(
                env.send_email_bindings.send(new EmailMessage(
					env.SENDER_ADDR,
					env.RECIPIENT_ADDR,
					mimeMessage.asRaw()
				)).catch((err: Error) => console.error('External mail service fetch failed:', err))
            );
        }
    }
} satisfies ExportedHandler<Env>;
