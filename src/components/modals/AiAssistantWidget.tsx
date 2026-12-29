import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { buildAiCatalog, callAiViaWorker, type AiChatTurn } from '../../firebase/aiApi';

interface AiAssistantWidgetProps {
  suppressed?: boolean;
}

export const AiAssistantWidget: React.FC<AiAssistantWidgetProps> = ({ suppressed }) => {
  const { user, settings, stories, openAuthModal, notify, uiLang, tr } = useApp();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<AiChatTurn[]>([]);
  const endRef = useRef<HTMLDivElement | null>(null);

  const starterPrompts = useMemo(
    () => [tr('aiWidgetStarter1'), tr('aiWidgetStarter2'), tr('aiWidgetStarter3')],
    [tr]
  );

  const greetingText = tr('aiWidgetGreeting');
  const displayMessages = useMemo<AiChatTurn[]>(
    () => [{ role: 'assistant', text: greetingText }, ...messages],
    [greetingText, messages]
  );

  const catalog = useMemo(() => buildAiCatalog(stories, 20), [stories]);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [displayMessages, open, busy]);

  if (suppressed) return null;

  const sendMessage = async (rawText: string) => {
    const prompt = rawText.trim();
    if (!prompt || busy) return;
    if (!user) {
      openAuthModal('login');
      notify(tr('aiWidgetLoginPlaceholder'), 'info');
      return;
    }

    const nextHistory: AiChatTurn[] = [...messages, { role: 'user', text: prompt }];
    setMessages(nextHistory);
    setInput('');
    setBusy(true);

    try {
      const res = await callAiViaWorker(settings.paymentWorkerUrl, {
        task: 'chat',
        prompt,
        lang: uiLang,
        history: displayMessages.slice(-6),
        catalog,
      });
      if (res.ok && res.reply) {
        setMessages((prev) => [...prev, { role: 'assistant', text: res.reply! }]);
      } else {
        setMessages((prev) => [
          ...prev,
          { role: 'assistant', text: res.error || tr('aiWidgetThinking') },
        ]);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed end-4 bottom-20 md:bottom-6 z-40">
      {open ? (
        <section
          aria-label={tr('aiWidgetTitle')}
          className="w-[min(92vw,360px)] max-h-[min(72vh,500px)] flex flex-col rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] shadow-xl overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[var(--gg-line)] bg-[var(--gg-brand)] text-white">
            <div className="min-w-0">
              <p className="text-sm font-semibold leading-tight truncate">{tr('aiWidgetTitle')}</p>
              <p className="text-[11px] opacity-85 truncate">{tr('aiWidgetSubtitle')}</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1.5 rounded-lg hover:bg-white/15 shrink-0"
              aria-label={tr('closeBtn')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 bg-[var(--gg-paper)]">
            {displayMessages.map((m, idx) => (
              <div
                key={idx}
                className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'ms-auto bg-[var(--gg-brand)] text-white'
                    : 'me-auto bg-[var(--gg-surface)] border border-[var(--gg-line)] text-[var(--gg-ink)]'
                }`}
              >
                {m.text}
              </div>
            ))}
            {messages.length === 0 && !busy && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {starterPrompts.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => void sendMessage(p)}
                    className="text-start text-xs px-3 py-1.5 rounded-lg border border-[var(--gg-line)] bg-[var(--gg-surface)] text-[var(--gg-brand)] hover:border-[var(--gg-brand)] transition-colors"
                  >
                    {p}
                  </button>
                ))}
              </div>
            )}
            {busy && (
              <div className="me-auto max-w-[75%] rounded-xl px-3.5 py-2 text-xs text-[var(--gg-muted)] bg-[var(--gg-surface)] border border-[var(--gg-line)]">
                {tr('aiWidgetThinking')}
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input);
            }}
            className="flex items-center gap-2 p-2.5 border-t border-[var(--gg-line)] bg-[var(--gg-surface)]"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={user ? tr('aiWidgetInputPlaceholder') : tr('aiWidgetLoginPlaceholder')}
              aria-label={tr('aiWidgetTitle')}
              className="flex-1 min-w-0 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm text-[var(--gg-ink)]"
            />
            <button
              type="submit"
              disabled={busy || (Boolean(user) && !input.trim())}
              className="p-2.5 rounded-xl bg-[var(--gg-brand)] text-white disabled:opacity-45 shrink-0"
              aria-label={tr('commSendBtn')}
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold shadow-lg hover:opacity-95 transition-opacity whitespace-nowrap"
          aria-label={tr('aiWidgetTitle')}
        >
          <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{tr('aiWidgetLabel')}</span>
        </button>
      )}
    </div>
  );
};
