import React, { useState } from 'react';
import { Sparkles, Copy, Check, AlertTriangle, ShieldAlert, Star } from 'lucide-react';
import {
  callAiViaWorker,
  type AiAdCopySuggestion,
  type AiFeaturedSuggestion,
  type AiReportTriageResult,
} from '../../firebase/aiApi';
import type { LocalQualitySignals, RiskAlertItem } from '../../utils/adminAiUtils';

const AI_COPY_LANGS = ['বাংলা', 'English', 'हिन्दी', 'العربية', 'Español', '中文'] as const;

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

interface DailyBriefProps {
  workerUrl?: string;
  focus: 'dashboard' | 'audit';
  metrics: Record<string, unknown>;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export const AdminDailyBriefCard: React.FC<DailyBriefProps> = ({ workerUrl, focus, metrics, onNotify }) => {
  const [busy, setBusy] = useState(false);
  const [brief, setBrief] = useState<{ summary: string; priorities: string[] } | null>(null);

  const runBrief = async () => {
    setBusy(true);
    try {
      const res = await callAiViaWorker(workerUrl, {
        task: 'admin_daily_summary',
        focus,
        metrics,
      });
      if (!res.ok) {
        onNotify(res.error || 'AI সামারি তৈরি করা যায়নি।', 'error');
        return;
      }
      setBrief({
        summary: res.summary || '',
        priorities: res.priorities || [],
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[var(--gg-gold)] flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            {focus === 'audit' ? 'AI অডিট বিশ্লেষণ' : 'AI ডেইলি ব্রিফিং'}
          </p>
          <h2 className="font-literary text-lg font-bold">
            {focus === 'audit' ? 'সাম্প্রতিক অ্যাডমিন কার্যক্রমের সারসংক্ষেপ' : 'আজকের প্ল্যাটফর্ম সারসংক্ষেপ ও অগ্রাধিকার'}
          </h2>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void runBrief()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-xs font-semibold disabled:opacity-60 shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
          {busy ? 'বিশ্লেষণ হচ্ছে…' : brief ? 'আবার বিশ্লেষণ করুন' : 'AI সামারি তৈরি করুন'}
        </button>
      </div>

      {!brief && !busy && (
        <p className="text-xs text-[var(--gg-muted)] leading-relaxed">
          {focus === 'audit'
            ? 'বাটনে ক্লিক করলে সাম্প্রতিক অ্যাডমিন অ্যাকশনগুলো ৩–৪ লাইনে বাংলায় সারসংক্ষেপ করে দেখাবে।'
            : 'এক ক্লিকে পেন্ডিং গল্প, রিপোর্ট, সাপোর্ট, পেমেন্ট ও রেভিনিউ দেখে আজ কোন কাজটি আগে করা জরুরি তা বাংলায় জানাবে।'}
        </p>
      )}

      {brief && (
        <div className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] p-4 space-y-2.5">
          {brief.summary && (
            <p className="text-sm text-[var(--gg-ink)] leading-relaxed">{brief.summary}</p>
          )}
          {brief.priorities.length > 0 && (
            <ul className="space-y-1 text-xs text-[var(--gg-ink-soft)] list-disc pl-5">
              {brief.priorities.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
};

interface RiskAlertsCardProps {
  workerUrl?: string;
  alerts: RiskAlertItem[];
  scopeLabel: string;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export const AdminRiskAlertsCard: React.FC<RiskAlertsCardProps> = ({ workerUrl, alerts, scopeLabel, onNotify }) => {
  const [busy, setBusy] = useState(false);
  const [analysis, setAnalysis] = useState<{ riskSummary: string; recommendedChecks: string[] } | null>(null);

  const highCount = alerts.filter((a) => a.severity === 'high').length;

  const runAnalysis = async () => {
    setBusy(true);
    try {
      const res = await callAiViaWorker(workerUrl, {
        task: 'admin_risk_analysis',
        riskSignals: alerts.map((a) => ({
          severity: a.severity,
          category: a.category,
          title: a.title,
          detail: a.detail,
        })),
      });
      if (!res.ok) {
        onNotify(res.error || 'AI ঝুঁকি বিশ্লেষণ করা যায়নি।', 'error');
        return;
      }
      setAnalysis({
        riskSummary: res.riskSummary || '',
        recommendedChecks: res.recommendedChecks || [],
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[var(--gg-danger)] flex items-center gap-1">
            <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
            AI ঝুঁকি ও অসঙ্গতি অ্যালার্ট ({scopeLabel})
          </p>
          <p className="text-xs text-[var(--gg-muted)] mt-0.5 tabular-nums">
            {alerts.length === 0
              ? 'কোনো সন্দেহজনক প্যাটার্ন শনাক্ত হয়নি।'
              : `${alerts.length}টি সতর্কতা পাওয়া গেছে${highCount > 0 ? ` (${highCount}টি উচ্চ ঝুঁকি)` : ''}।`}
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void runAnalysis()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] text-[var(--gg-ink)] text-xs font-semibold hover:border-[var(--gg-brand)] disabled:opacity-60 shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5 text-[var(--gg-brand)]" aria-hidden="true" />
          {busy ? 'বিশ্লেষণ হচ্ছে…' : 'AI ঝুঁকি বিশ্লেষণ'}
        </button>
      </div>

      {alerts.length > 0 && (
        <ul className="divide-y divide-[var(--gg-line)] rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5">
          {alerts.slice(0, 6).map((alert) => (
            <li key={alert.id} className="py-2.5 flex items-start gap-2.5 text-xs">
              <AlertTriangle
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  alert.severity === 'high'
                    ? 'text-[var(--gg-danger)]'
                    : alert.severity === 'medium'
                      ? 'text-[var(--gg-gold)]'
                      : 'text-[var(--gg-muted)]'
                }`}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="font-semibold text-[var(--gg-ink)]">{alert.title}</p>
                <p className="text-[var(--gg-muted)] mt-0.5">{alert.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      )}

      {analysis && (
        <div className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] p-4 space-y-2">
          {analysis.riskSummary && (
            <p className="text-sm text-[var(--gg-ink)] leading-relaxed">{analysis.riskSummary}</p>
          )}
          {analysis.recommendedChecks.length > 0 && (
            <ul className="space-y-1 text-xs text-[var(--gg-ink-soft)] list-disc pl-5">
              {analysis.recommendedChecks.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
};

interface BroadcastAiWriterProps {
  workerUrl?: string;
  audience: 'all' | 'writers';
  onApply: (title: string, body: string) => void;
  onApplyBanner?: (text: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export const AdminBroadcastAiWriter: React.FC<BroadcastAiWriterProps> = ({
  workerUrl,
  audience,
  onApply,
  onApplyBanner,
  onNotify,
}) => {
  const [topic, setTopic] = useState('');
  const [lang, setLang] = useState<(typeof AI_COPY_LANGS)[number]>('বাংলা');
  const [busy, setBusy] = useState(false);

  const handleGenerate = async () => {
    if (topic.trim().length < 3) {
      onNotify('এক লাইনে নোটিফিকেশনের বিষয় লিখুন।', 'warning');
      return;
    }
    setBusy(true);
    try {
      const res = await callAiViaWorker(workerUrl, {
        task: 'admin_broadcast_writer',
        topic: topic.trim(),
        audience,
        targetLang: lang,
      });
      if (!res.ok) {
        onNotify(res.error || 'AI বার্তা তৈরি করা যায়নি।', 'error');
        return;
      }
      if (res.broadcastTitle || res.broadcastBody) {
        onApply(res.broadcastTitle || '', res.broadcastBody || '');
        if (onApplyBanner && res.broadcastTitle) {
          onApplyBanner(res.broadcastTitle);
        }
        onNotify(`AI ${lang} ভাষায় নোটিফিকেশন ড্রাফট বসিয়ে দিয়েছে।`, 'success');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] p-3.5 space-y-2.5">
      <p className="text-xs font-semibold text-[var(--gg-ink-soft)] flex items-center gap-1">
        <Sparkles className="w-3.5 h-3.5 text-[var(--gg-brand)]" aria-hidden="true" />
        AI নোটিফিকেশন রাইটার (৬টি ভাষায়)
      </p>
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="বিষয় লিখুন (যেমন: নতুন হরর সিরিজ প্রকাশ / ঈদ অফার)…"
          className="flex-1 min-w-0 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-surface)] px-3 py-2 text-xs"
        />
        <select
          aria-label="নোটিফিকেশনের ভাষা"
          value={lang}
          onChange={(e) => setLang(e.target.value as (typeof AI_COPY_LANGS)[number])}
          className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-surface)] px-3 py-2 text-xs"
        >
          {AI_COPY_LANGS.map((l) => (
            <option key={l} value={l}>{l}</option>
          ))}
        </select>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleGenerate()}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold shrink-0 disabled:opacity-60"
        >
          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
          {busy ? 'লিখছে…' : 'AI লিখুন'}
        </button>
      </div>
    </div>
  );
};

interface AdCopyAiHelperProps {
  workerUrl?: string;
  placementLabel: string;
  placementSize: string;
  onUseHeadline: (headline: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export const AdminAdCopyAiHelper: React.FC<AdCopyAiHelperProps> = ({
  workerUrl,
  placementLabel,
  placementSize,
  onUseHeadline,
  onNotify,
}) => {
  const [topic, setTopic] = useState('');
  const [lang, setLang] = useState<(typeof AI_COPY_LANGS)[number]>('বাংলা');
  const [busy, setBusy] = useState(false);
  const [ideas, setIdeas] = useState<AiAdCopySuggestion[]>([]);

  const handleGenerate = async () => {
    if (topic.trim().length < 3) {
      onNotify('বিজ্ঞাপনের বিষয় বা অফার সংক্ষেপে লিখুন।', 'warning');
      return;
    }
    setBusy(true);
    try {
      const res = await callAiViaWorker(workerUrl, {
        task: 'admin_ad_copy',
        topic: topic.trim(),
        placementLabel,
        placementSize,
        targetLang: lang,
      });
      if (!res.ok) {
        onNotify(res.error || 'AI বিজ্ঞাপন কপি তৈরি করা যায়নি।', 'error');
        return;
      }
      setIdeas(res.adIdeas || []);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] p-3.5 space-y-3">
      <p className="text-xs font-semibold text-[var(--gg-ink-soft)] flex items-center gap-1">
        <Sparkles className="w-3.5 h-3.5 text-[var(--gg-brand)]" aria-hidden="true" />
        AI বিজ্ঞাপন কপি ও প্লেসমেন্ট আইডিয়া
      </p>
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="কী প্রচার করবেন? (যেমন: প্রিমিয়াম ২০% ছাড় / নতুন বই মেলা)…"
          className="flex-1 min-w-0 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-surface)] px-3 py-2 text-xs"
        />
        <select
          aria-label="বিজ্ঞাপনের ভাষা"
          value={lang}
          onChange={(e) => setLang(e.target.value as (typeof AI_COPY_LANGS)[number])}
          className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-surface)] px-3 py-2 text-xs"
        >
          {AI_COPY_LANGS.map((l) => (
            <option key={l} value={l}>{l}</option>
          ))}
        </select>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleGenerate()}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold shrink-0 disabled:opacity-60"
        >
          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
          {busy ? 'তৈরি হচ্ছে…' : 'AI কপি আইডিয়া'}
        </button>
      </div>
      {ideas.length > 0 && (
        <div className="grid sm:grid-cols-3 gap-2.5">
          {ideas.map((idea, idx) => (
            <div key={idx} className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-3 space-y-1.5">
              <p className="text-xs font-bold text-[var(--gg-ink)]">{idea.headline}</p>
              <p className="text-[11px] font-semibold text-[var(--gg-brand)]">CTA: {idea.cta}</p>
              <p className="text-[11px] text-[var(--gg-muted)] leading-snug">{idea.placementTip}</p>
              <button
                type="button"
                onClick={() => onUseHeadline(idea.headline)}
                className="text-[11px] font-semibold text-[var(--gg-brand)] hover:underline pt-1"
              >
                শিরোনামে বসান
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

interface FeaturedModalProps {
  picks: AiFeaturedSuggestion[];
  onClose: () => void;
  onFeatureStory: (storyId: string, tags: string[]) => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export const AdminFeaturedAiModal: React.FC<FeaturedModalProps> = ({
  picks,
  onClose,
  onFeatureStory,
  onNotify,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [doneIds, setDoneIds] = useState<Set<string>>(new Set());

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="AI ফিচার্ড ও SEO সাজেশন"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-4 shadow-xl">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-[var(--gg-gold)] flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> AI ফিচার্ড ও SEO সিলেক্টর
            </p>
            <h3 className="font-literary text-xl font-bold">হোমপেজে ফিচার্ড করার সেরা গল্প</h3>
          </div>
          <button type="button" onClick={onClose} className="text-xs text-[var(--gg-muted)] hover:text-[var(--gg-ink)]">
            বন্ধ
          </button>
        </div>

        {picks.length === 0 ? (
          <p className="text-sm text-[var(--gg-muted)] py-6 text-center">কোনো সাজেশন পাওয়া যায়নি।</p>
        ) : (
          <div className="space-y-3">
            {picks.map((pick) => (
              <div key={pick.storyId} className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] p-4 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="font-literary font-bold text-base">{pick.title}</h4>
                    <p className="text-xs text-[var(--gg-ink-soft)] mt-0.5">{pick.reason}</p>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === pick.storyId || doneIds.has(pick.storyId)}
                    onClick={async () => {
                      setBusyId(pick.storyId);
                      try {
                        await onFeatureStory(pick.storyId, pick.tags);
                        setDoneIds((prev) => new Set(prev).add(pick.storyId));
                      } finally {
                        setBusyId(null);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold disabled:opacity-60 shrink-0"
                  >
                    <Star className="w-3.5 h-3.5" aria-hidden="true" />
                    {doneIds.has(pick.storyId) ? 'Featured হয়েছে' : busyId === pick.storyId ? 'আপডেট হচ্ছে…' : 'Featured + ট্যাগ'}
                  </button>
                </div>
                <div className="text-[11px] text-[var(--gg-muted)] space-y-1 border-t border-[var(--gg-line)] pt-2">
                  <p><strong className="text-[var(--gg-ink-soft)]">SEO শিরোনাম:</strong> {pick.seoTitle}</p>
                  <p><strong className="text-[var(--gg-ink-soft)]">মেটা বিবরণ:</strong> {pick.metaDescription}</p>
                  {pick.tags.length > 0 && (
                    <p><strong className="text-[var(--gg-ink-soft)]">ট্যাগ:</strong> {pick.tags.join(', ')}</p>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyTextSafe(`${pick.seoTitle}\n${pick.metaDescription}\nTags: ${pick.tags.join(', ')}`);
                      onNotify(ok ? 'SEO তথ্য কপি হয়েছে।' : 'কপি করা যায়নি।', ok ? 'success' : 'warning');
                    }}
                    className="inline-flex items-center gap-1 text-[var(--gg-brand)] font-semibold hover:underline"
                  >
                    <Copy className="w-3 h-3" aria-hidden="true" /> SEO কপি
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

interface StorySeoModalProps {
  storyId: string;
  storyTitle: string;
  seoTitle: string;
  metaDescription: string;
  tags: string[];
  onApplyTags: (storyId: string, tags: string[], summary: string) => Promise<void>;
  onClose: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export const AdminStorySeoModal: React.FC<StorySeoModalProps> = ({
  storyId,
  storyTitle,
  seoTitle,
  metaDescription,
  tags,
  onApplyTags,
  onClose,
  onNotify,
}) => {
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="AI SEO সাজেশন"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-3 shadow-xl">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[var(--gg-gold)]">AI SEO সহায়তা</p>
            <h3 className="font-literary text-lg font-bold truncate">{storyTitle}</h3>
          </div>
          <button type="button" onClick={onClose} className="text-xs text-[var(--gg-muted)] hover:text-[var(--gg-ink)]">
            বন্ধ
          </button>
        </div>
        <div className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] p-3.5 space-y-2 text-xs">
          <div>
            <p className="text-[var(--gg-muted)]">SEO শিরোনাম</p>
            <p className="font-semibold text-[var(--gg-ink)] mt-0.5">{seoTitle}</p>
          </div>
          <div>
            <p className="text-[var(--gg-muted)]">মেটা ডেসক্রিপশন</p>
            <p className="text-[var(--gg-ink-soft)] mt-0.5 leading-relaxed">{metaDescription}</p>
          </div>
          {tags.length > 0 && (
            <div>
              <p className="text-[var(--gg-muted)]">প্রস্তাবিত ট্যাগ</p>
              <p className="text-[var(--gg-ink-soft)] mt-0.5">{tags.join(', ')}</p>
            </div>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={async () => {
              const ok = await copyTextSafe(`${seoTitle}\n${metaDescription}\nTags: ${tags.join(', ')}`);
              setCopied(ok);
              onNotify(ok ? 'SEO তথ্য কপি হয়েছে।' : 'কপি করা যায়নি।', ok ? 'success' : 'warning');
            }}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--gg-line)] text-xs font-semibold"
          >
            {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
            {copied ? 'কপি হয়েছে' : 'কপি'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onApplyTags(storyId, tags, metaDescription);
                onClose();
              } finally {
                setSaving(false);
              }
            }}
            className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-xs font-semibold disabled:opacity-60"
          >
            {saving ? 'সেভ হচ্ছে…' : 'ট্যাগ ও সারাংশ সেভ করুন'}
          </button>
        </div>
      </div>
    </div>
  );
};

export interface AdminQualityModalData {
  storyTitle: string;
  qualityScore: number;
  originalityNote: string;
  strengths: string[];
  issues: string[];
  recommendation: 'approve' | 'review' | 'reject';
  localSignals: LocalQualitySignals;
}

export const AdminQualityModal: React.FC<{ data: AdminQualityModalData; onClose: () => void }> = ({ data, onClose }) => {
  const scoreColor =
    data.qualityScore >= 7
      ? 'text-[var(--gg-brand)]'
      : data.qualityScore >= 4
        ? 'text-[var(--gg-gold)]'
        : 'text-[var(--gg-danger)]';
  const recLabel =
    data.recommendation === 'approve'
      ? 'প্রকাশের উপযোগী'
      : data.recommendation === 'reject'
        ? 'বাতিল করার পরামর্শ'
        : 'ম্যানুয়াল রিভিউ প্রয়োজন';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="AI কোয়ালিটি স্কোর"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-3 shadow-xl">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[var(--gg-muted)]">AI কপি-পেস্ট ও কোয়ালিটি স্কোর</p>
            <h3 className="font-literary text-lg font-bold truncate">{data.storyTitle}</h3>
          </div>
          <button type="button" onClick={onClose} className="text-xs text-[var(--gg-muted)] hover:text-[var(--gg-ink)]">
            বন্ধ
          </button>
        </div>

        <div className="flex items-baseline justify-between rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-4 py-3 tabular-nums">
          <div>
            <p className="text-xs text-[var(--gg-muted)]">মোট স্কোর</p>
            <p className={`text-3xl font-bold ${scoreColor}`}>{data.qualityScore} / 10</p>
          </div>
          <div className="text-right text-xs">
            <p className="font-semibold text-[var(--gg-ink)]">{recLabel}</p>
            <p className="text-[var(--gg-muted)] mt-0.5">
              {data.localSignals.wordCount} শব্দ · ডুপ্লিকেট {Math.round(data.localSignals.duplicateLineRatio * 100)}%
            </p>
          </div>
        </div>

        {data.originalityNote && (
          <p className="text-sm text-[var(--gg-ink-soft)] leading-relaxed">{data.originalityNote}</p>
        )}

        {data.strengths.length > 0 && (
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[var(--gg-brand)]">ভালো দিক</p>
            <ul className="list-disc pl-5 text-xs text-[var(--gg-ink-soft)] space-y-0.5">
              {data.strengths.map((s, i) => <li key={i}>{s}</li>)}
            </ul>
          </div>
        )}

        {(data.issues.length > 0 || data.localSignals.warnings.length > 0) && (
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[var(--gg-danger)]">সতর্কতা / ত্রুটি</p>
            <ul className="list-disc pl-5 text-xs text-[var(--gg-ink-soft)] space-y-0.5">
              {[...data.issues, ...data.localSignals.warnings].slice(0, 6).map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          </div>
        )}

        <div className="pt-2 flex justify-end">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-xs font-semibold">
            বুঝেছি
          </button>
        </div>
      </div>
    </div>
  );
};

export const AdminReportTriageModal: React.FC<{
  reason: string;
  result: AiReportTriageResult;
  onClose: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}> = ({ reason, result, onClose, onNotify }) => {
  const color =
    result.verdict === 'genuine_violation'
      ? 'text-[var(--gg-danger)]'
      : result.verdict === 'likely_false'
        ? 'text-[var(--gg-brand)]'
        : 'text-[var(--gg-gold)]';
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="AI রিপোর্ট বিশ্লেষণ"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-3 shadow-xl">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[var(--gg-muted)]">AI রিপোর্ট ট্রায়াজ</p>
            <h3 className="font-literary text-lg font-bold truncate">{reason}</h3>
          </div>
          <button type="button" onClick={onClose} className="text-xs text-[var(--gg-muted)] hover:text-[var(--gg-ink)]">
            বন্ধ
          </button>
        </div>
        <p className={`text-xs font-bold ${color}`}>সিদ্ধান্ত: {result.verdictLabel}</p>
        <p className="text-sm text-[var(--gg-ink-soft)] leading-relaxed">{result.summary}</p>
        <div className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] p-3 text-xs space-y-1.5">
          <p><strong className="text-[var(--gg-ink)]">প্রস্তাবিত পদক্ষেপ:</strong> {result.recommendedAction}</p>
          <p><strong className="text-[var(--gg-ink)]">ড্রাফট রিপ্লাই:</strong> {result.draftReply}</p>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={async () => {
              const ok = await copyTextSafe(result.draftReply);
              onNotify(ok ? 'ড্রাফট রিপ্লাই কপি হয়েছে।' : 'কপি করা যায়নি।', ok ? 'success' : 'warning');
            }}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--gg-line)] text-xs font-semibold"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" /> রিপ্লাই কপি
          </button>
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-xs font-semibold">
            বুঝেছি
          </button>
        </div>
      </div>
    </div>
  );
};

interface RejectFeedbackModalProps {
  workerUrl?: string;
  story: { id: string; title: string; body: string; category: string; lang: string; authorId?: string };
  localQualityHint: { wordCount: number; duplicateLineRatio: number };
  onClose: () => void;
  onConfirmReject: (note: string) => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export const AdminRejectFeedbackModal: React.FC<RejectFeedbackModalProps> = ({
  workerUrl,
  story,
  localQualityHint,
  onClose,
  onConfirmReject,
  onNotify,
}) => {
  const [reasonHint, setReasonHint] = useState('');
  const [note, setNote] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleGenerateAi = async () => {
    setAiBusy(true);
    try {
      const res = await callAiViaWorker(workerUrl, {
        task: 'admin_rejection_feedback',
        title: story.title,
        text: story.body,
        category: story.category,
        lang: story.lang,
        reasonHint: reasonHint.trim(),
        localQualityHint,
      });
      if (!res.ok) {
        onNotify(res.error || 'AI ফিডব্যাক নোট তৈরি করা যায়নি।', 'error');
        return;
      }
      if (res.feedbackNote) {
        setNote(res.feedbackNote);
        onNotify('AI রিজেকশন ফিডব্যাক নোট তৈরি হয়েছে—চাইলে এডিট করে পাঠান।', 'success');
      }
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="AI রিজেকশন ফিডব্যাক নোট"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-3.5 shadow-xl">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[var(--gg-danger)] flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> AI রিজেকশন ফিডব্যাক নোট
            </p>
            <h3 className="font-literary text-lg font-bold truncate">{story.title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-[var(--gg-muted)] hover:text-[var(--gg-ink)] shrink-0"
          >
            বন্ধ
          </button>
        </div>

        <p className="text-xs text-[var(--gg-muted)] leading-relaxed">
          সংক্ষেপে কারণ লিখুন (ঐচ্ছিক) এবং <strong>AI নোট লিখুন</strong> বাটনে চাপুন—লেখকের জন্য ভদ্র ও গঠনমূলক ফিডব্যাক তৈরি হয়ে যাবে।
        </p>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={reasonHint}
            onChange={(e) => setReasonHint(e.target.value)}
            placeholder="সংক্ষিপ্ত কারণ (যেমন: বানান ভুল / অসম্পূর্ণ / কপি-পেস্ট)…"
            className="flex-1 min-w-0 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={aiBusy || submitting}
            onClick={() => void handleGenerateAi()}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold shrink-0 disabled:opacity-60"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            {aiBusy ? 'লিখছে…' : 'AI নোট লিখুন'}
          </button>
        </div>

        <div className="space-y-1">
          <label htmlFor="gg-reject-note-box" className="text-xs font-semibold text-[var(--gg-ink-soft)]">
            লেখকের জন্য নোট (পাঠানোর আগে এডিট করতে পারবেন)
          </label>
          <textarea
            id="gg-reject-note-box"
            rows={4}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="ম্যানুয়ালি নোট লিখুন অথবা উপরের AI নোট লিখুন বাটনে চাপুন…"
            className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm leading-relaxed"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={!note.trim()}
            onClick={async () => {
              const ok = await copyTextSafe(note.trim());
              setCopied(ok);
              onNotify(ok ? 'ফিডব্যাক নোট কপি হয়েছে।' : 'কপি করা যায়নি।', ok ? 'success' : 'warning');
            }}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--gg-line)] text-xs font-semibold disabled:opacity-40"
          >
            {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
            {copied ? 'কপি হয়েছে' : 'কপি'}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-[var(--gg-line)] text-xs font-semibold"
            >
              বাতিল
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={async () => {
                setSubmitting(true);
                try {
                  await onConfirmReject(note.trim());
                  onClose();
                } finally {
                  setSubmitting(false);
                }
              }}
              className="px-4 py-2 rounded-xl bg-[var(--gg-danger)] text-white text-xs font-semibold disabled:opacity-60"
            >
              {submitting ? 'প্রক্রিয়াকরণ…' : 'Reject ও নোট পাঠান'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

