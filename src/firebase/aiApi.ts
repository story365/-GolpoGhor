import { auth } from './config';
import { resolvePushWorkerBase } from './pushApi';
import type { Story } from '../types';

export type AiTask =
  | 'proofread'
  | 'suggest_titles'
  | 'summarize_and_tags'
  | 'plot_ideas'
  | 'recap'
  | 'recommend'
  | 'chat'
  | 'translate_story'
  | 'moderate_story';

export interface AiCatalogItem {
  id: string;
  title: string;
  author: string;
  category: string;
  summary: string;
  seriesTitle: string;
  isPremium: boolean;
}

export interface AiChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AiPlotIdea {
  heading: string;
  detail: string;
}

export interface AiRecommendPick {
  storyId: string;
  reason: string;
}

export interface AiModerationResult {
  riskLevel: 'safe' | 'caution' | 'high';
  verdictLabel: string;
  summary: string;
  flags: string[];
}

export interface AiResponsePayload {
  ok: boolean;
  task?: AiTask;
  error?: string;
  correctedText?: string;
  titles?: string[];
  summary?: string;
  tags?: string[];
  ideas?: AiPlotIdea[];
  recap?: string;
  message?: string;
  picks?: AiRecommendPick[];
  reply?: string;
  targetLang?: string;
  translatedTitle?: string;
  translatedSummary?: string;
  translatedText?: string;
  riskLevel?: 'safe' | 'caution' | 'high';
  verdictLabel?: string;
  flags?: string[];
}

export function buildAiCatalog(stories: Story[], maxItems = 35): AiCatalogItem[] {
  return stories
    .filter((s) => !s.hiddenByAdmin)
    .slice(0, maxItems)
    .map((s) => ({
      id: s.id,
      title: String(s.title || '').slice(0, 120),
      author: String(s.author || '').slice(0, 80),
      category: String(s.category || '').slice(0, 40),
      summary: String(s.summary || s.previewText || '').slice(0, 220),
      seriesTitle: String(s.seriesTitle || '').slice(0, 100),
      isPremium: Boolean(s.isPremium),
    }));
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 28000): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function callAiViaWorker(
  workerUrl: string | undefined | null,
  body: {
    task: AiTask;
    title?: string;
    summary?: string;
    text?: string;
    category?: string;
    lang?: string;
    targetLang?: string;
    isPreviousEpisode?: boolean;
    mood?: string;
    prompt?: string;
    catalog?: AiCatalogItem[];
    history?: AiChatTurn[];
  }
): Promise<AiResponsePayload> {
  const base = resolvePushWorkerBase(workerUrl);
  if (!base) {
    return { ok: false, error: 'Cloudflare Worker URL পাওয়া যায়নি।' };
  }

  const currentUser = auth.currentUser;
  if (!currentUser) {
    return { ok: false, error: 'AI ফিচার ব্যবহার করতে অনুগ্রহ করে লগইন করুন।' };
  }

  try {
    const idToken = await currentUser.getIdToken();
    const res = await fetchWithTimeout(`${base}/ai`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as AiResponsePayload;
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error: data.error || `AI সেবা পাওয়া যায়নি (${res.status})।`,
      };
    }
    return { ...data, ok: true };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      error: isAbort
        ? 'AI উত্তর আসতে বেশি সময় নিচ্ছে। একটু পরে আবার চেষ্টা করুন।'
        : 'Cloudflare Worker-এ সংযোগ করা যায়নি। নতুন worker.js Deploy করা হয়েছে কিনা দেখুন।',
    };
  }
}
