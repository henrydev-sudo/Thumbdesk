import type { AiGatewayStatus } from '@thumbdesk/shared';
import { useEffect, useRef, useState } from 'react';
import { useAiStatus } from '@/data/use-ai-status';
import { formatDateTime } from '@/lib/format';
import { StatusDot, type Tone } from '@/components/ui/status';

type Shown = { tone: Tone; label: string; isPulsing?: boolean; help: string };

/** The label names the state; the helper line says what the user can do about it. */
export function describeAiStatus(status: AiGatewayStatus): Shown {
  if (status.provider === 'none') {
    return { tone: 'muted', label: 'AI simulated', help: 'Các agent đang chạy giả lập, kết quả không phải của AI thật. Người cài ThumbDesk cho bạn có thể bật AI thật.' };
  }
  if (status.provider === 'claude-api') return { tone: 'success', label: 'AI ready', help: 'Các agent gọi Claude bằng khóa API đã cài trên máy chủ.' };
  const session = status.clients.find((c) => c.isListening);
  switch (status.state) {
    case 'working':
      return { tone: 'accent', label: 'AI working', isPulsing: true, help: 'AI đang trả lời một agent. Thường mất dưới một phút.' };
    case 'waiting':
      return { tone: 'warning', label: 'AI starting', isPulsing: true, help: 'Agent đang chờ AI nhận việc. Thường mất vài giây.' };
    case 'ready':
      return {
        tone: 'success',
        label: 'AI ready',
        help: session
          ? `Đang kết nối với ${session.name}. Agent hỏi là AI trả lời, không cần khóa API.`
          : 'Khi agent cần, ThumbDesk tự gọi Claude Code trên máy này bằng tài khoản Claude của bạn. Không cần khóa API, không cần mở cửa sổ nào.',
      };
    default:
      if (status.worker.state === 'error') {
        return { tone: 'danger', label: 'AI not connected', help: `Lần gọi Claude Code gần nhất không được: ${status.worker.lastError ?? 'lỗi chưa rõ'}. Bạn mở Terminal, gõ claude và đăng nhập, rồi chạy lại agent.` };
      }
      if (status.worker.state === 'off') {
        return { tone: 'danger', label: 'AI not connected', help: 'Phần tự gọi Claude Code đang tắt. Bạn mở một phiên Claude có kết nối ThumbDesk để agent có người trả lời.' };
      }
      return { tone: 'danger', label: 'AI not connected', help: 'Máy này chưa có Claude Code nên agent chưa có AI trả lời. Bạn cài Claude Code, đăng nhập bằng tài khoản Claude, rồi mở lại ThumbDesk.' };
  }
}

/** App bar: a dot plus a label for the AI connection, with the details one click away. */
export function AiStatus() {
  const status = useAiStatus();
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setIsOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setIsOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [isOpen]);

  if (!status.data) {
    return status.isError ? <StatusDot tone="danger" label="AI status unknown" className="px-2 text-text-2" /> : <span className="h-4 w-20 animate-pulse rounded bg-surface-2" aria-label="Loading AI status" />;
  }
  const data = status.data;
  const shown = describeAiStatus(data);
  return (
    <div ref={ref} className="relative">
      <button type="button" className="flex h-8 items-center rounded px-2 hover:bg-surface-2" aria-haspopup="dialog" aria-expanded={isOpen} title={shown.help} onClick={() => setIsOpen((v) => !v)}>
        <StatusDot tone={shown.tone} label={shown.label} isPulsing={shown.isPulsing} className="whitespace-nowrap text-text-2" />
      </button>
      {isOpen && (
        <div role="dialog" aria-label="AI connection" className="absolute right-0 top-9 z-50 w-80 space-y-2 rounded-card border border-border bg-surface p-3">
          <StatusDot tone={shown.tone} label={shown.label} isPulsing={shown.isPulsing} className="text-sm font-medium" />
          <p className="text-xs text-text-2">{shown.help}</p>
          {data.provider === 'mcp-bridge' && (
            <dl className="space-y-1 border-t border-border pt-2 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-text-3">Connected through</dt>
                <dd>MCP gateway · no API key</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-text-3">Answering</dt>
                <dd className="truncate">{data.clients.find((c) => c.isListening)?.name ?? (data.worker.state === 'ready' || data.worker.state === 'working' ? 'Claude Code (automatic)' : 'Nothing yet')}</dd>
              </div>
              {data.waitingCount > 0 && (
                <div className="flex justify-between gap-3">
                  <dt className="text-text-3">Requests waiting</dt>
                  <dd className="num">{data.waitingCount}</dd>
                </div>
              )}
              {data.lastAnswer && (
                <div className="flex justify-between gap-3">
                  <dt className="text-text-3">Last answer</dt>
                  <dd className="truncate">
                    {data.lastAnswer.by} · {formatDateTime(data.lastAnswer.at)}
                  </dd>
                </div>
              )}
            </dl>
          )}
        </div>
      )}
    </div>
  );
}
