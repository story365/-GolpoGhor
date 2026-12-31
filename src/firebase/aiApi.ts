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
  | 'generate_cover_poster'
  | 'moderate_story'
  | 'admin_support_reply'
  | 'admin_report_triage'
  | 'admin_daily_summary'
  | 'admin_broadcast_writer'
  | 'admin_featured_picker'
  | 'admin_story_seo'
  | 'admin_quality_score'
  | 'admin_rejection_feedback'
  | 'admin_risk_analysis'
  | 'admin_ad_copy';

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
  qualityScore?: number;
  originalityNote?: string;
}

export interface AiReportTriageResult {
  verdict: 'genuine_violation' | 'needs_review' | 'likely_false';
  verdictLabel: string;
  summary: string;
  recommendedAction: string;
  draftReply: string;
}

export interface AiFeaturedSuggestion {
  storyId: string;
  title: string;
  reason: string;
  seoTitle: string;
  metaDescription: string;
  tags: string[];
}

export interface AiAdCopySuggestion {
  headline: string;
  cta: string;
  placementTip: string;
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
  posterUrl?: string;
  mimeType?: string;
  riskLevel?: 'safe' | 'caution' | 'high';
  verdictLabel?: string;
  flags?: string[];
  // Admin AI fields
  draftReply?: string;
  verdict?: 'genuine_violation' | 'needs_review' | 'likely_false';
  recommendedAction?: string;
  priorities?: string[];
  broadcastTitle?: string;
  broadcastBody?: string;
  featuredPicks?: AiFeaturedSuggestion[];
  seoTitle?: string;
  metaDescription?: string;
  qualityScore?: number;
  originalityNote?: string;
  strengths?: string[];
  issues?: string[];
  recommendation?: 'approve' | 'review' | 'reject';
  riskSummary?: string;
  recommendedChecks?: string[];
  adIdeas?: AiAdCopySuggestion[];
  feedbackNote?: string;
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
    posterStyle?: string;
    isPreviousEpisode?: boolean;
    mood?: string;
    prompt?: string;
    catalog?: AiCatalogItem[];
    history?: AiChatTurn[];
    // Admin AI payload fields
    userName?: string;
    reportTargetType?: string;
    reportReason?: string;
    reportDetails?: string;
    metrics?: Record<string, unknown>;
    topic?: string;
    audience?: string;
    placementLabel?: string;
    placementSize?: string;
    candidates?: Array<Record<string, unknown>>;
    riskSignals?: Array<Record<string, unknown>>;
    localQualityHint?: Record<string, unknown>;
    reasonHint?: string;
    focus?: 'dashboard' | 'audit';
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
    const timeoutMs =
      body.task === 'generate_cover_poster'
        ? 65000
        : body.task === 'translate_story' || body.task === 'proofread'
          ? 60000
          : 45000;
    const res = await fetchWithTimeout(`${base}/ai`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(body),
    }, timeoutMs);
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
