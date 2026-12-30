/**
 * Splits story text into translation-friendly chunks without cutting paragraphs
 * or sentences mid-thought. Short stories stay in a single chunk; long chapters
 * are broken on paragraph, newline, sentence, or space boundaries so AI output
 * limits and worker timeouts never truncate a translation.
 */
export function splitTextForTranslation(text: string, maxChars = 6000): string[] {
  const normalized = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  const limit = Math.max(500, Math.floor(maxChars));
  if (normalized.length <= limit) return [normalized];

  const paragraphs = normalized.split(/\n{2,}/);
  const chunks: string[] = [];
  let buffer = '';

  const flush = () => {
    const clean = buffer.trim();
    if (clean) chunks.push(clean);
    buffer = '';
  };

  const pushLargeBlock = (block: string) => {
    const lines = block.split('\n');
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line.length <= limit) {
        const candidate = buffer ? `${buffer}\n${line}` : line;
        if (candidate.length <= limit) {
          buffer = candidate;
        } else {
          flush();
          buffer = line;
        }
        continue;
      }

      // Single very long line/paragraph: split at sentence or word boundaries
      const sentences = line.match(/[^।॥.?!؟。！？；]+[।॥.?!؟。！？；"”’')\]]*/g) || [line];
      for (const rawSentence of sentences) {
        const sentence = rawSentence.trim();
        if (!sentence) continue;
        if (sentence.length <= limit) {
          const candidate = buffer ? `${buffer} ${sentence}` : sentence;
          if (candidate.length <= limit) {
            buffer = candidate;
          } else {
            flush();
            buffer = sentence;
          }
          continue;
        }

        // Fallback hard split at nearest whitespace for unbroken giant text
        let start = 0;
        while (start < sentence.length) {
          let end = Math.min(start + limit, sentence.length);
          if (end < sentence.length) {
            const lastSpace = sentence.lastIndexOf(' ', end);
            if (lastSpace > start + Math.floor(limit * 0.5)) {
              end = lastSpace;
            }
          }
          const piece = sentence.slice(start, end).trim();
          if (piece) {
            flush();
            chunks.push(piece);
          }
          start = end;
        }
      }
    }
  };

  for (const rawPara of paragraphs) {
    const para = rawPara.trim();
    if (!para) continue;
    const candidate = buffer ? `${buffer}\n\n${para}` : para;
    if (candidate.length <= limit) {
      buffer = candidate;
    } else if (para.length <= limit) {
      flush();
      buffer = para;
    } else {
      flush();
      pushLargeBlock(para);
    }
  }

  flush();
  return chunks;
}
