import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { AdPlacement } from '../../types';
import {
  buildSandboxedAdSrcDoc,
  extractAtOptionsDimensions,
  isCrossOriginHttpUrl,
  isSafeHttpUrl,
} from '../../utils/storyUtils';

interface AdSlotProps {
  ad: AdPlacement;
  variant: 'banner' | 'sidebar' | 'inline';
}

export const AdSlot: React.FC<AdSlotProps> = ({ ad, variant }) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const isCodeAd = (ad.adType === 'script' || ad.adType === 'html') && (ad.scriptSrc || ad.adHtml);
  const isSafeFrameAd = ad.adType === 'iframe' && !!ad.iframeSrc;
  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const safeCrossOriginFrameUrl =
    isSafeFrameAd && isCrossOriginHttpUrl(ad.iframeSrc, currentOrigin) ? ad.iframeSrc! : '';

  const srcDoc = useMemo(() => {
    if (!isCodeAd) return '';
    return buildSandboxedAdSrcDoc({
      scriptSrc: ad.scriptSrc,
      containerId: ad.containerId,
      atOptions: ad.atOptions,
      adHtml: ad.adHtml,
    });
  }, [isCodeAd, ad.scriptSrc, ad.containerId, ad.atOptions, ad.adHtml]);

  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null);
  const [adState, setAdState] = useState<'loading' | 'filled' | 'empty'>('loading');

  useEffect(() => {
    if (!isCodeAd || !srcDoc) return;
    setMeasuredHeight(null);
    setAdState('loading');

    let settled = false;
    const onMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
      const data = event.data as { type?: unknown; height?: unknown; hasContent?: unknown } | null;
      if (!data || data.type !== 'gg-ad-height') return;

      const rawHeight = Number(data.height);
      const hasContent = Boolean(data.hasContent) && Number.isFinite(rawHeight) && rawHeight > 8;
      if (hasContent) {
        settled = true;
        setMeasuredHeight(Math.min(600, Math.max(60, Math.round(rawHeight))));
        setAdState('filled');
      }
    };

    window.addEventListener('message', onMessage);
    const emptyTimer = window.setTimeout(() => {
      if (!settled) setAdState('empty');
    }, 4500);

    return () => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(emptyTimer);
    };
  }, [isCodeAd, srcDoc, ad.id]);

  // Cross-origin SafeFrame host: safe to grant allow-same-origin ONLY because origin !== parent origin
  if (safeCrossOriginFrameUrl) {
    const defaultHeight = variant === 'sidebar' ? 250 : variant === 'inline' ? 120 : 100;
    const frameHeight = Math.min(600, Math.max(60, Number(ad.height) || defaultHeight));
    const widthVal = Number(ad.width);
    const frameMaxWidth = widthVal ? `${Math.min(1200, Math.max(120, widthVal))}px` : '100%';

    return (
      <div
        className={`rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface-alt)] overflow-hidden ${
          variant === 'inline' ? 'mt-8 p-3' : variant === 'sidebar' ? 'mt-5 p-3' : 'p-3'
        }`}
      >
        <p className="text-[11px] text-[var(--gg-muted)] font-medium mb-2 px-1">
          বিজ্ঞাপন · Sponsored
        </p>
        <div className="flex justify-center w-full overflow-hidden">
          <iframe
            title={ad.title || 'Sponsored advertisement'}
            src={safeCrossOriginFrameUrl}
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="strict-origin-when-cross-origin"
            style={{ width: '100%', maxWidth: frameMaxWidth, height: `${frameHeight}px`, border: 0 }}
          />
        </div>
      </div>
    );
  }

  // Opaque-origin sandboxed srcDoc frame: NO allow-same-origin; collapses cleanly if ad returns empty
  if (isCodeAd && srcDoc) {
    if (adState === 'empty') {
      return null;
    }

    const inferredDims = ad.adHtml ? extractAtOptionsDimensions(ad.adHtml) : {};
    const defaultHeight = variant === 'sidebar' ? 250 : variant === 'inline' ? 120 : 100;
    const declaredHeight = Number(ad.height || inferredDims.height) || defaultHeight;
    const frameHeight = Math.min(600, Math.max(60, measuredHeight ?? declaredHeight));
    const widthVal = Number(ad.width || inferredDims.width);
    const frameMaxWidth = widthVal ? `${Math.min(1200, Math.max(120, widthVal))}px` : '100%';

    return (
      <div
        className={
          adState === 'loading'
            ? 'h-0 overflow-hidden opacity-0 pointer-events-none'
            : `rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface-alt)] overflow-hidden ${
                variant === 'inline' ? 'mt-8 p-3' : variant === 'sidebar' ? 'mt-5 p-3' : 'p-3'
              }`
        }
        aria-hidden={adState === 'loading'}
      >
        <p className="text-[11px] text-[var(--gg-muted)] font-medium mb-2 px-1">
          বিজ্ঞাপন · Sponsored
        </p>
        <div className="flex justify-center w-full overflow-hidden">
          <iframe
            ref={iframeRef}
            title={ad.title || 'Sponsored advertisement'}
            srcDoc={srcDoc}
            sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="strict-origin-when-cross-origin"
            style={{ width: '100%', maxWidth: frameMaxWidth, height: `${frameHeight}px`, border: 0 }}
          />
        </div>
      </div>
    );
  }

  if (!ad.targetUrl || !isSafeHttpUrl(ad.targetUrl)) {
    return null;
  }

  if (variant === 'sidebar') {
    return (
      <a
        href={ad.targetUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-5 block rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface-alt)] p-4 hover:border-[var(--gg-gold)] transition-colors space-y-2.5"
      >
        {ad.imageUrl && isSafeHttpUrl(ad.imageUrl) && (
          <img
            src={ad.imageUrl}
            alt={ad.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-full aspect-[16/9] object-cover rounded-xl"
          />
        )}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] text-[var(--gg-muted)] font-medium">বিজ্ঞাপন · Sponsored</p>
            <p className="font-semibold text-sm text-[var(--gg-ink)] truncate">{ad.title}</p>
          </div>
          <ExternalLink className="w-4 h-4 text-[var(--gg-muted)] shrink-0" aria-hidden="true" />
        </div>
      </a>
    );
  }

  if (variant === 'inline') {
    return (
      <a
        href={ad.targetUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="block mt-8 p-4 rounded-xl border border-current/15 text-xs opacity-90 hover:opacity-100"
      >
        <span className="font-semibold text-[var(--gg-gold)] mr-2">Sponsored:</span>
        {ad.title}
      </a>
    );
  }

  return (
    <a
      href={ad.targetUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center justify-between gap-4 rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface-alt)] px-5 py-4 hover:border-[var(--gg-gold)] transition-colors overflow-hidden"
    >
      <div className="flex items-center gap-4 min-w-0">
        {ad.imageUrl && isSafeHttpUrl(ad.imageUrl) && (
          <img
            src={ad.imageUrl}
            alt={ad.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-20 h-14 object-cover rounded-lg shrink-0"
          />
        )}
        <div className="min-w-0">
          <p className="text-[11px] text-[var(--gg-muted)] font-medium">বিজ্ঞাপন · Sponsored</p>
          <p className="font-semibold text-[var(--gg-ink)] mt-0.5 truncate">{ad.title}</p>
        </div>
      </div>
      <ExternalLink className="w-4 h-4 text-[var(--gg-muted)] shrink-0" aria-hidden="true" />
    </a>
  );
};
