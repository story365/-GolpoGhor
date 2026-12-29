import {
  getRecommendedPitch,
  isFemaleVoiceName,
  isNaturalVoiceName,
  rankVoicesForLanguage,
  selectBestVoice,
  splitStoryChunks,
  type StoryChunk,
} from './ttsVoice';

export type TTSState = 'stopped' | 'playing' | 'paused';

export interface TTSSnapshot {
  state: TTSState;
  currentChunk: number;
  totalChunks: number;
  percent: number;
  activeVoiceName: string;
  isFemaleVoice: boolean;
  isNaturalVoice: boolean;
}

export interface TTSPlayOptions {
  rate?: number;
  voiceURI?: string;
  preferFemale?: boolean;
}

interface WindowWithBridges extends Window {
  Capacitor?: {
    Plugins?: {
      TextToSpeech?: {
        speak: (opts: {
          text: string;
          lang: string;
          rate: number;
          pitch: number;
          volume: number;
        }) => Promise<void>;
        stop: () => Promise<void>;
      };
    };
  };
  AndroidTTS?: {
    speak?: (text: string, lang: string, rate: number) => void;
    stop?: () => void;
  };
  __onAndroidTTSEnd?: () => void;
}

class AudioReaderController {
  private state: TTSState = 'stopped';
  private chunks: StoryChunk[] = [];
  private index = 0;
  private langCode = 'bn-BD';
  private rate = 1;
  private voiceURI: string | undefined;
  private preferFemale = true;
  private activeVoiceName = '';
  private isFemaleVoice = false;
  private isNaturalVoice = false;
  private generation = 0;
  private pauseTimer: number | null = null;
  private onSnapshot?: (snap: TTSSnapshot) => void;
  private onStateChange?: (s: TTSState) => void;
  private voiceListeners = new Set<() => void>();
  private voicesBound = false;

  private ensureVoicesListener(): void {
    if (this.voicesBound || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    this.voicesBound = true;
    const notify = () => {
      this.voiceListeners.forEach((cb) => {
        try {
          cb();
        } catch {
          // ignore listener errors
        }
      });
    };
    try {
      window.speechSynthesis.addEventListener('voiceschanged', notify);
    } catch {
      window.speechSynthesis.onvoiceschanged = notify;
    }
  }

  public isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as WindowWithBridges;
    return !!(
      w.Capacitor?.Plugins?.TextToSpeech ||
      w.AndroidTTS?.speak ||
      'speechSynthesis' in window
    );
  }

  public hasNativeSpeechSynthesis(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  public getVoicesForLang(langCode: string, preferFemale = true): SpeechSynthesisVoice[] {
    if (!this.hasNativeSpeechSynthesis()) return [];
    this.ensureVoicesListener();
    const raw = window.speechSynthesis.getVoices() || [];
    return rankVoicesForLanguage(raw, langCode, preferFemale);
  }

  public subscribeVoices(cb: () => void): () => void {
    this.ensureVoicesListener();
    this.voiceListeners.add(cb);
    return () => {
      this.voiceListeners.delete(cb);
    };
  }

  public setListener(fn?: (s: TTSState) => void): void {
    this.onStateChange = fn;
  }

  public setSnapshotListener(fn?: (snap: TTSSnapshot) => void): void {
    this.onSnapshot = fn;
    if (fn) fn(this.getSnapshot());
  }

  public getSnapshot(): TTSSnapshot {
    const totalChunks = this.chunks.length;
    const currentChunk = totalChunks > 0 && this.state !== 'stopped' ? Math.min(this.index + 1, totalChunks) : 0;
    const percent = totalChunks > 0 && this.state !== 'stopped'
      ? Math.min(100, Math.round(((this.index + (this.state === 'playing' ? 0.5 : 0)) / totalChunks) * 100))
      : 0;
    return {
      state: this.state,
      currentChunk,
      totalChunks,
      percent,
      activeVoiceName: this.activeVoiceName,
      isFemaleVoice: this.isFemaleVoice,
      isNaturalVoice: this.isNaturalVoice,
    };
  }

  private emit(): void {
    this.onStateChange?.(this.state);
    this.onSnapshot?.(this.getSnapshot());
  }

  private clearPauseTimer(): void {
    if (this.pauseTimer !== null) {
      window.clearTimeout(this.pauseTimer);
      this.pauseTimer = null;
    }
  }

  private cancelHardware(): void {
    if (typeof window === 'undefined') return;
    const w = window as WindowWithBridges;
    w.Capacitor?.Plugins?.TextToSpeech?.stop?.().catch(() => {});
    try {
      w.AndroidTTS?.stop?.();
    } catch {
      // ignore bridge error
    }
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore synthesis cancel error
      }
    }
  }

  public stop(): void {
    this.generation += 1;
    this.clearPauseTimer();
    this.chunks = [];
    this.index = 0;
    this.state = 'stopped';
    this.activeVoiceName = '';
    this.isFemaleVoice = false;
    this.isNaturalVoice = false;
    this.cancelHardware();
    this.emit();
  }

  public pause(): void {
    if (this.state !== 'playing') return;
    this.generation += 1;
    this.clearPauseTimer();
    this.state = 'paused';
    this.cancelHardware();
    this.emit();
  }

  public resume(): void {
    if (this.state !== 'paused' || this.chunks.length === 0) return;
    this.state = 'playing';
    this.emit();
    void this.speakCurrent(this.generation);
  }

  public setRate(nextRate: number): void {
    const safeRate = Math.max(0.7, Math.min(1.5, Number(nextRate) || 1));
    this.rate = safeRate;
    if (this.state === 'playing') {
      this.generation += 1;
      this.clearPauseTimer();
      this.cancelHardware();
      void this.speakCurrent(this.generation);
    }
  }

  public setVoice(voiceURI?: string): void {
    this.voiceURI = voiceURI || undefined;
    if (this.state === 'playing') {
      this.generation += 1;
      this.clearPauseTimer();
      this.cancelHardware();
      void this.speakCurrent(this.generation);
    }
  }

  public skipPrev(): void {
    if (!this.chunks.length || this.state === 'stopped') return;
    this.generation += 1;
    this.clearPauseTimer();
    this.index = Math.max(0, this.index - 1);
    this.cancelHardware();
    if (this.state === 'playing') {
      this.emit();
      void this.speakCurrent(this.generation);
    } else {
      this.emit();
    }
  }

  public skipNext(): void {
    if (!this.chunks.length || this.state === 'stopped') return;
    this.generation += 1;
    this.clearPauseTimer();
    if (this.index + 1 >= this.chunks.length) {
      this.stop();
      return;
    }
    this.index += 1;
    this.cancelHardware();
    if (this.state === 'playing') {
      this.emit();
      void this.speakCurrent(this.generation);
    } else {
      this.emit();
    }
  }

  public play(text: string, langCode: string, rateOrOpts: number | TTSPlayOptions = 1): void {
    if (!this.isSupported()) return;

    const opts: TTSPlayOptions =
      typeof rateOrOpts === 'number' ? { rate: rateOrOpts } : rateOrOpts;

    const nextRate = Math.max(0.7, Math.min(1.5, Number(opts.rate ?? this.rate) || 1));
    this.preferFemale = opts.preferFemale ?? true;
    this.voiceURI = opts.voiceURI || undefined;

    if (this.state === 'paused' && this.chunks.length > 0 && this.langCode === langCode) {
      this.rate = nextRate;
      this.resume();
      return;
    }

    this.stop();
    this.langCode = langCode;
    this.rate = nextRate;
    this.chunks = splitStoryChunks(text, 180);
    this.index = 0;
    if (!this.chunks.length) return;

    this.state = 'playing';
    this.emit();
    void this.speakCurrent(this.generation);
  }

  private scheduleNext(gen: number, pauseMs: number): void {
    if (gen !== this.generation || this.state !== 'playing') return;
    this.index += 1;
    if (this.index >= this.chunks.length) {
      this.stop();
      return;
    }
    this.emit();
    this.pauseTimer = window.setTimeout(() => {
      this.pauseTimer = null;
      if (gen === this.generation && this.state === 'playing') {
        void this.speakCurrent(gen);
      }
    }, Math.max(40, pauseMs));
  }

  private async speakCurrent(gen: number): Promise<void> {
    if (gen !== this.generation || this.state !== 'playing') return;
    const chunk = this.chunks[this.index];
    if (!chunk) {
      this.stop();
      return;
    }

    const w = window as WindowWithBridges;

    if (w.Capacitor?.Plugins?.TextToSpeech) {
      try {
        this.activeVoiceName = '';
        this.isFemaleVoice = this.preferFemale;
        this.isNaturalVoice = false;
        this.emit();
        await w.Capacitor.Plugins.TextToSpeech.speak({
          text: chunk.text,
          lang: this.langCode,
          rate: this.rate,
          pitch: this.preferFemale ? 1.06 : 1.0,
          volume: 1,
        });
        this.scheduleNext(gen, chunk.pauseMs);
      } catch {
        if (gen === this.generation) this.stop();
      }
      return;
    }

    if (w.AndroidTTS?.speak) {
      this.activeVoiceName = '';
      this.isFemaleVoice = this.preferFemale;
      this.isNaturalVoice = false;
      this.emit();
      w.__onAndroidTTSEnd = () => {
        this.scheduleNext(gen, chunk.pauseMs);
      };
      w.AndroidTTS.speak(chunk.text, this.langCode, this.rate);
      return;
    }

    if ('speechSynthesis' in window) {
      this.ensureVoicesListener();
      const voices = window.speechSynthesis.getVoices() || [];
      const matched = selectBestVoice(
        voices,
        this.langCode,
        this.voiceURI,
        this.preferFemale
      );

      this.activeVoiceName = matched?.name || '';
      this.isFemaleVoice = matched ? isFemaleVoiceName(matched.name) : false;
      this.isNaturalVoice = matched ? isNaturalVoiceName(matched.name) : false;
      this.emit();

      const utter = new SpeechSynthesisUtterance(chunk.text);
      if (matched) {
        utter.voice = matched;
        utter.lang = matched.lang || this.langCode;
      } else {
        utter.lang = this.langCode;
      }
      // Slight calming factor makes long-form literary narration feel more natural
      utter.rate = this.rate;
      utter.pitch = getRecommendedPitch(matched, this.preferFemale);
      utter.volume = 1;

      utter.onend = () => {
        this.scheduleNext(gen, chunk.pauseMs);
      };
      utter.onerror = (event) => {
        // Ignore intentional cancel/interrupted events during skip/pause/stop
        const err = (event as SpeechSynthesisErrorEvent)?.error;
        if (gen !== this.generation || err === 'canceled' || err === 'interrupted') return;
        this.stop();
      };

      try {
        window.speechSynthesis.speak(utter);
      } catch {
        if (gen === this.generation) this.stop();
      }
    }
  }
}

export const audioReader = new AudioReaderController();
