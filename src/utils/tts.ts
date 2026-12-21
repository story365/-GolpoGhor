export type TTSState = 'stopped' | 'playing' | 'paused';

interface WindowWithBridges extends Window {
  Capacitor?: {
    Plugins?: {
      TextToSpeech?: {
        speak: (opts: { text: string; lang: string; rate: number; pitch: number; volume: number }) => Promise<void>;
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
  private chunks: string[] = [];
  private index = 0;
  private onStateChange?: (s: TTSState) => void;

  public isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as WindowWithBridges;
    return !!(w.Capacitor?.Plugins?.TextToSpeech || w.AndroidTTS?.speak || 'speechSynthesis' in window);
  }

  public setListener(fn?: (s: TTSState) => void) {
    this.onStateChange = fn;
  }

  private setState(next: TTSState) {
    this.state = next;
    this.onStateChange?.(next);
  }

  private splitChunks(text: string): string[] {
    const parts = String(text || '').match(/[^।.?!\n]+[।.?!\n]*/g) || [];
    return parts.map((p) => p.trim()).filter(Boolean);
  }

  public stop(): void {
    this.chunks = [];
    this.index = 0;
    this.setState('stopped');
    if (typeof window === 'undefined') return;
    const w = window as WindowWithBridges;
    w.Capacitor?.Plugins?.TextToSpeech?.stop?.().catch(() => {});
    try { w.AndroidTTS?.stop?.(); } catch {}
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
  }

  public pause(): void {
    if (this.state !== 'playing') return;
    this.setState('paused');
    if (typeof window === 'undefined') return;
    const w = window as WindowWithBridges;
    w.Capacitor?.Plugins?.TextToSpeech?.stop?.().catch(() => {});
    try { w.AndroidTTS?.stop?.(); } catch {}
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
  }

  public play(text: string, langCode: string, rate = 1): void {
    if (!this.isSupported()) return;
    if (this.state === 'paused' && this.chunks.length > 0) {
      this.setState('playing');
      this.speakNext(langCode, rate);
      return;
    }
    this.stop();
    this.chunks = this.splitChunks(text);
    this.index = 0;
    if (!this.chunks.length) return;
    this.setState('playing');
    this.speakNext(langCode, rate);
  }

  private async speakNext(langCode: string, rate: number): Promise<void> {
    if (this.state !== 'playing') return;
    if (this.index >= this.chunks.length) {
      this.index = 0;
      this.setState('stopped');
      return;
    }

    const chunk = this.chunks[this.index];
    const w = window as WindowWithBridges;

    if (w.Capacitor?.Plugins?.TextToSpeech) {
      try {
        await w.Capacitor.Plugins.TextToSpeech.speak({
          text: chunk,
          lang: langCode,
          rate,
          pitch: 1,
          volume: 1,
        });
        if (this.state === 'playing') {
          this.index += 1;
          void this.speakNext(langCode, rate);
        }
      } catch {
        this.setState('stopped');
      }
      return;
    }

    if (w.AndroidTTS?.speak) {
      w.__onAndroidTTSEnd = () => {
        if (this.state === 'playing') {
          this.index += 1;
          void this.speakNext(langCode, rate);
        }
      };
      w.AndroidTTS.speak(chunk, langCode, rate);
      return;
    }

    if ('speechSynthesis' in window) {
      const voices = window.speechSynthesis.getVoices() || [];
      const utter = new SpeechSynthesisUtterance(chunk);
      const matched = voices.find((v) =>
        (v.lang || '').toLowerCase().startsWith(langCode.slice(0, 2).toLowerCase())
      );
      if (matched) utter.voice = matched;
      utter.lang = langCode;
      utter.rate = rate;
      utter.onend = () => {
        if (this.state === 'playing') {
          this.index += 1;
          void this.speakNext(langCode, rate);
        }
      };
      utter.onerror = () => this.setState('stopped');
      window.speechSynthesis.speak(utter);
    }
  }
}

export const audioReader = new AudioReaderController();
