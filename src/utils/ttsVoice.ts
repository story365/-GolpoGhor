export interface VoiceLike {
  name: string;
  lang: string;
  voiceURI?: string;
  localService?: boolean;
  default?: boolean;
}

export interface StoryChunk {
  text: string;
  pauseMs: number;
}

const FEMALE_NAME_HINTS: readonly RegExp[] = [
  // Explicit English/global gender hints
  /\bfemale\b/i,
  /\bwoman\b/i,
  /\bgirl\b/i,
  /\blady\b/i,
  // Popular Edge / Windows Neural & Natural female voices (multilingual)
  /\bnabanita\b/i,
  /\btanisha\b/i,
  /\baxia\b|\bxiaoxiao\b|\bxiaoyi\b|\bxiaochen\b|\bxiaohan\b|\bxiaomeng\b|\bxiaomo\b|\bxiaorui\b|\bxiaoshuang\b|\bxiaoxuan\b|\bxiaoyan\b|\bxiaoyou\b|\bxiaozhen\b/i,
  /\bhsiaochen\b|\bhsiaoyu\b|\bhiugaai\b|\bhiumaan\b/i,
  /\baria\b|\bjenny\b|\bava\b|\bemma\b|\bmichelle\b|\bana\b|\bmonica\b|\bclara\b|\bsonya\b|\bsonia\b|\blibby\b|\bmaisie\b|\bnatasha\b|\bsara\b|\bsarah\b|\bemily\b|\bgrace\b|\bmolly\b|\bchloe\b|\bolivia\b|\bsophia\b|\bsamantha\b|\bvictoria\b|\bkaren\b|\bmoira\b|\btessa\b|\ballison\b|\bserena\b|\bveena\b|\blekha\b|\bpriya\b|\bneerja\b|\bswara\b|\bananya\b|\bkavya\b|\bnandini\b|\bzariyah\b|\bfatima\b|\bamina\b|\bsalma\b|\bhoda\b|\blaila\b|\bnoura\b|\bjamila\b|\belvira\b|\bpaloma\b|\bhelena\b|\bdalia\b|\bpaulina\b|\bmonica\b|\blucia\b|\bcatalina\b|\bsabina\b|\bmarisol\b|\bconchita\b|\bpenelope\b|\bting-?ting\b|\bmei-?jia\b|\bsin-?ji\b|\byaqi\b|\bshasha\b|\bmeilin\b|\bli-?li\b|\bnana\b|\bamélie\b|\bamelie\b|\bdenise\b|\bceline\b|\blouise\b|\baundrey\b|\baurelie\b|\bkyoko\b|\bnanami\b|\bharuka\b|\bmayu\b/i,
  // Common Bengali/Hindi/Arabic/Chinese female indicators in voice labels
  /महिला|নারী|মহিলা|女|普通话|國語|粵語/i,
];

const MALE_NAME_HINTS: readonly RegExp[] = [
  /\bmale\b/i,
  /\bman\b/i,
  /\bboy\b/i,
  /\bguy\b/i,
  /\bpradeep\b|\bbashkar\b|\byunxi\b|\byunjian\b|\byunyang\b|\byunfeng\b|\byunhao\b|\byunxia\b|\byunzhe\b|\bdavid\b|\bmark\b|\bgeorge\b|\bdaniel\b|\boliver\b|\bryan\b|\bthomas\b|\bbrian\b|\bandrew\b|\bchristopher\b|\beric\b|\bwilliam\b|\bjames\b|\bmadhur\b|\bprabhat\b|\bhamza\b|\bshakir\b|\bhamed\b|\btariq\b|\baamir\b|\balvaro\b|\bjorge\b|\bcarlos\b|\bdiego\b|\bpablo\b|\benrique\b|\bhenri\b|\bkeita\b|\bdaichi\b|\bnaoki\b|\bkaito\b|\bkangkang\b|\bwantong\b|\bmale\b/i,
  /पुरुष|পুরুষ|男/i,
];

const NATURAL_NAME_HINTS: readonly RegExp[] = [
  /\bnatural\b/i,
  /\bneural\b/i,
  /\bonline\b/i,
  /\benhanced\b/i,
  /\bpremium\b/i,
  /\bsiri\b/i,
  /\bwavenet\b/i,
  /\bgoogle\b/i,
  /\bmultilingual\b/i,
  /\bstudio\b/i,
];

const HIGH_PRIORITY_ENGINES: readonly RegExp[] = [
  /\bmicrosoft\b.*\bonline\b.*\bnatural\b/i,
  /\bmicrosoft\b.*\bnatural\b/i,
  /\bgoogle\b/i,
  /\benhanced\b|\bpremium\b/i,
];

export function isFemaleVoiceName(name: string): boolean {
  const clean = String(name || '');
  if (!clean) return false;
  if (/\bfemale\b/i.test(clean)) return true;
  if (/\bmale\b/i.test(clean)) return false;
  if (FEMALE_NAME_HINTS.some((re) => re.test(clean))) {
    // Avoid flagging e.g. "Google 粤语（香港）" as false negative while rejecting explicit male hints
    if (/\b(?:male|pradeep|bashkar|yunxi|yunjian|david|mark|daniel|ryan|madhur|hamed|alvaro)\b/i.test(clean)) {
      return false;
    }
    return true;
  }
  return false;
}

export function isLikelyMaleVoiceName(name: string): boolean {
  const clean = String(name || '');
  if (!clean || /\bfemale\b/i.test(clean)) return false;
  return MALE_NAME_HINTS.some((re) => re.test(clean));
}

export function isNaturalVoiceName(name: string): boolean {
  const clean = String(name || '');
  if (!clean) return false;
  return NATURAL_NAME_HINTS.some((re) => re.test(clean));
}

function normalizeLangTag(tag: string): string {
  return String(tag || '').trim().replace(/_/g, '-').toLowerCase();
}

export function matchesLanguage(voiceLang: string, targetLang: string): boolean {
  const v = normalizeLangTag(voiceLang);
  const t = normalizeLangTag(targetLang);
  if (!v || !t) return false;
  if (v === t) return true;
  const vBase = v.split('-')[0];
  const tBase = t.split('-')[0];
  if (vBase === tBase) return true;
  // Treat Chinese variants (zh, zh-cn, cmn-hans-cn) as matching Chinese target
  if (tBase === 'zh' && (vBase === 'cmn' || vBase === 'yue' || v.startsWith('zh'))) {
    return true;
  }
  return false;
}

export function scoreVoiceForLanguage(
  voice: VoiceLike,
  targetLang: string,
  preferFemale = true
): number {
  const vLang = normalizeLangTag(voice.lang);
  const tLang = normalizeLangTag(targetLang);
  if (!matchesLanguage(vLang, tLang)) return -1;

  let score = 0;

  // Exact locale vs base language match
  if (vLang === tLang) {
    score += 40;
  } else if (tLang.startsWith('zh') && (vLang.startsWith('zh-cn') || vLang.startsWith('cmn-hans'))) {
    score += 36;
  } else if (tLang.startsWith('zh') && vLang.startsWith('zh-tw')) {
    score += 28;
  } else {
    score += 20;
  }

  const name = voice.name || '';

  // Natural / Neural / Cloud voices sound dramatically more lifelike
  if (isNaturalVoiceName(name)) score += 35;
  if (/\bmicrosoft\b.*\bonline\b.*\bnatural\b/i.test(name)) score += 26;
  else if (/\bmicrosoft\b.*\bnatural\b/i.test(name)) score += 22;
  else if (HIGH_PRIORITY_ENGINES.some((re) => re.test(name))) score += 18;

  // Strongly prefer female voices when requested
  if (preferFemale) {
    if (isFemaleVoiceName(name)) score += 45;
    else if (isLikelyMaleVoiceName(name)) score -= 30;
  }

  // Prefer Bengali Bangladesh / India, standard Mandarin, etc. slightly
  if (tLang === 'bn-bd' && vLang === 'bn-in') score += 5;
  if (tLang.startsWith('en') && /aria|jenny|sonia|uk english female/i.test(name)) score += 10;
  if (tLang.startsWith('zh') && /xiaoxiao|xiaoyi|ting-?ting/i.test(name)) score += 12;
  else if (tLang.startsWith('zh') && /普通话/.test(name)) score += 6;

  // Remote neural voices beat robotic local fallback on desktop browsers
  if (voice.localService === false) score += 8;
  if (voice.default) score += 2;

  return score;
}

export function rankVoicesForLanguage<T extends VoiceLike>(
  voices: readonly T[],
  targetLang: string,
  preferFemale = true
): T[] {
  return voices
    .map((voice) => ({ voice, score: scoreVoiceForLanguage(voice, targetLang, preferFemale) }))
    .filter((entry) => entry.score >= 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.voice.name.localeCompare(b.voice.name);
    })
    .map((entry) => entry.voice);
}

export function selectBestVoice<T extends VoiceLike>(
  voices: readonly T[],
  targetLang: string,
  preferredVoiceUri?: string,
  preferFemale = true
): T | null {
  if (!voices.length) return null;
  if (preferredVoiceUri) {
    const exact = voices.find((v) => (v.voiceURI || v.name) === preferredVoiceUri);
    if (exact && matchesLanguage(exact.lang, targetLang)) return exact;
  }
  const ranked = rankVoicesForLanguage(voices, targetLang, preferFemale);
  return ranked[0] || null;
}

/**
 * Keep pitch neutral (1.0) on Neural/Natural/Google voices so prosody remains realistic.
 * Apply a gentle warmth lift only for older non-neural fallback voices when female is preferred.
 */
export function getRecommendedPitch(voice: VoiceLike | null, preferFemale = true): number {
  if (!voice) return preferFemale ? 1.06 : 1.0;
  if (isNaturalVoiceName(voice.name)) return 1.0;
  if (preferFemale && !isFemaleVoiceName(voice.name) && isLikelyMaleVoiceName(voice.name)) {
    return 1.1;
  }
  if (preferFemale && !isFemaleVoiceName(voice.name)) {
    return 1.08;
  }
  return 1.0;
}

function splitLongSentence(sentence: string, maxChars: number): string[] {
  const clean = sentence.trim();
  if (clean.length <= maxChars) return clean ? [clean] : [];

  const result: string[] = [];
  // Split at natural clause punctuation across Bengali, English, Arabic, Hindi, and Chinese
  const clauses = clean.match(/[^,，、;；:：—–]+[,，、;；:：—–]*/g) || [clean];
  let buffer = '';

  for (const rawClause of clauses) {
    const clause = rawClause.trim();
    if (!clause) continue;
    if ((buffer + ' ' + clause).trim().length <= maxChars) {
      buffer = buffer ? `${buffer} ${clause}` : clause;
      continue;
    }
    if (buffer) {
      result.push(buffer);
      buffer = '';
    }
    if (clause.length <= maxChars) {
      buffer = clause;
    } else {
      // Hard-wrap very long unbroken clauses (including CJK without spaces)
      let start = 0;
      while (start < clause.length) {
        let end = Math.min(start + maxChars, clause.length);
        if (end < clause.length) {
          const lastSpace = clause.lastIndexOf(' ', end);
          if (lastSpace > start + Math.floor(maxChars * 0.45)) {
            end = lastSpace;
          }
        }
        const piece = clause.slice(start, end).trim();
        if (piece) result.push(piece);
        start = end;
      }
    }
  }

  if (buffer) result.push(buffer);
  return result;
}

export function splitStoryChunks(text: string, maxChars = 180): StoryChunk[] {
  const normalized = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const paragraphs = normalized
    .split(/\n{1,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: StoryChunk[] = [];

  for (const para of paragraphs) {
    // Supports Bengali/Hindi (। ॥), English/Spanish (.?!), Arabic (؟), and Chinese/Japanese (。！？；)
    const sentences = para.match(/[^।॥.?!؟。！？；]+[।॥.?!؟。！？；"”’')\]]*/g) || [para];
    const trimmedSentences = sentences.map((s) => s.trim()).filter(Boolean);

    trimmedSentences.forEach((sentence, sIdx) => {
      const pieces = splitLongSentence(sentence, maxChars);
      pieces.forEach((piece, pIdx) => {
        const isLastPiece = pIdx === pieces.length - 1;
        const isLastInPara = isLastPiece && sIdx === trimmedSentences.length - 1;
        chunks.push({
          text: piece,
          pauseMs: isLastInPara ? 320 : isLastPiece ? 160 : 90,
        });
      });
    });
  }

  return chunks;
}
