import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

export const TTS_ENGINE = Symbol('TTS_ENGINE');
export const GOOGLE_TTS_ENGINE = Symbol('GOOGLE_TTS_ENGINE');
export const AZURE_TTS_ENGINE = Symbol('AZURE_TTS_ENGINE');

export type DubbingProvider = 'azure' | 'edge' | 'google' | 'google-fallback';

export interface DubbingVoice {
  id: string;
  provider: 'edge' | 'google';
  edgeVoice: string;
  label: string;
  description: string;
  gender: 'female' | 'male';
  locale: string;
  defaultRatePercent: number;
  defaultPitchHz: number;
}

export const VIETNAMESE_VOICES: DubbingVoice[] = [
  {
    id: 'hoaimy_natural',
    provider: 'edge',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    label: 'Hoài My — Nữ tự nhiên',
    description: 'Mềm mại, tự nhiên cho vlog & đời sống (Edge-TTS)',
    gender: 'female',
    locale: 'vi-VN',
    defaultRatePercent: 0,
    defaultPitchHz: 0,
  },
  {
    id: 'hoaimy_review',
    provider: 'edge',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    label: 'Hoài My — Nữ review nhanh',
    description: 'Giọng sáng, nhịp nhanh cho Douyin & TikTok (Edge-TTS)',
    gender: 'female',
    locale: 'vi-VN',
    defaultRatePercent: 10,
    defaultPitchHz: 6,
  },
  {
    id: 'namminh_warm',
    provider: 'edge',
    edgeVoice: 'vi-VN-NamMinhNeural',
    label: 'Nam Minh — Nam trầm ấm',
    description: 'Chuẩn review phim, phân tích & tài liệu (Edge-TTS)',
    gender: 'male',
    locale: 'vi-VN',
    defaultRatePercent: 0,
    defaultPitchHz: 0,
  },
  {
    id: 'namminh_drama',
    provider: 'edge',
    edgeVoice: 'vi-VN-NamMinhNeural',
    label: 'Nam Minh — Nam kể chuyện',
    description: 'Giọng trầm sâu cho cổ trang & kịch tính (Edge-TTS)',
    gender: 'male',
    locale: 'vi-VN',
    defaultRatePercent: 5,
    defaultPitchHz: -8,
  },
  {
    id: 'google_vi_female',
    provider: 'google',
    edgeVoice: 'google-vi-female',
    label: 'Chị Google — Nữ ổn định (Siêu nhanh)',
    description: 'Miễn phí 100%, không bị giới hạn tốc độ, ổn định cho video dài',
    gender: 'female',
    locale: 'vi-VN',
    defaultRatePercent: 5,
    defaultPitchHz: 0,
  },
];

export const ENGLISH_US_VOICES: DubbingVoice[] = [
  {
    id: 'en_us_jenny',
    provider: 'edge',
    edgeVoice: 'en-US-JennyNeural',
    label: 'Jenny (US) — Nữ tự nhiên',
    description: 'Giọng Mỹ mềm mại, chuẩn vlog & đời sống (Azure / Edge-TTS)',
    gender: 'female',
    locale: 'en-US',
    defaultRatePercent: 0,
    defaultPitchHz: 0,
  },
  {
    id: 'en_us_aria',
    provider: 'edge',
    edgeVoice: 'en-US-AriaNeural',
    label: 'Aria (US) — Nữ review năng động',
    description: 'Giọng Mỹ sáng, cuốn hút cho TikTok & YouTube Shorts',
    gender: 'female',
    locale: 'en-US',
    defaultRatePercent: 8,
    defaultPitchHz: 4,
  },
  {
    id: 'en_us_guy',
    provider: 'edge',
    edgeVoice: 'en-US-GuyNeural',
    label: 'Guy (US) — Nam kể chuyện / Review',
    description: 'Giọng nam Mỹ trầm ấm, cực hợp review phim & giải thích',
    gender: 'male',
    locale: 'en-US',
    defaultRatePercent: 0,
    defaultPitchHz: 0,
  },
  {
    id: 'en_us_davis',
    provider: 'edge',
    edgeVoice: 'en-US-DavisNeural',
    label: 'Davis (US) — Nam trầm điện ảnh',
    description: 'Giọng nam Mỹ sâu lắng, phù hợp phim kịch tính & tài liệu',
    gender: 'male',
    locale: 'en-US',
    defaultRatePercent: 0,
    defaultPitchHz: -4,
  },
  {
    id: 'google_en_female',
    provider: 'google',
    edgeVoice: 'google-en-female',
    label: 'Google (US) — Nữ ổn định (Siêu nhanh)',
    description: 'Miễn phí 100%, không bị giới hạn tốc độ, ổn định cho video dài',
    gender: 'female',
    locale: 'en-US',
    defaultRatePercent: 5,
    defaultPitchHz: 0,
  },
];

export const ALL_DUBBING_VOICES: DubbingVoice[] = [
  ...VIETNAMESE_VOICES,
  ...ENGLISH_US_VOICES,
];

export interface TtsSynthesizeOptions {
  voice: string;
  rate: string;
  pitch: string;
  locale?: string;
}

export interface TtsEngine {
  synthesizeMp3(text: string, options: TtsSynthesizeOptions): Promise<Buffer>;
}

export interface GoogleTtsEngine {
  synthesizeMp3(text: string, lang?: string): Promise<Buffer>;
}

export interface AzureTtsCredentials {
  key: string;
  region: string;
}

export interface AzureTtsEngine {
  synthesizeMp3(
    text: string,
    options: TtsSynthesizeOptions,
    credentials: AzureTtsCredentials,
  ): Promise<Buffer>;
}

class AzureHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly retryAfterMs: number | null,
    message: string,
  ) {
    super(message);
    this.name = 'AzureHttpError';
  }
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildAzureSsml(
  text: string,
  options: TtsSynthesizeOptions,
): string {
  const safeText = escapeXml(text);
  const safeVoice = escapeXml(options.voice);
  const safeRate = escapeXml(options.rate);
  const safePitch = escapeXml(options.pitch);
  const inferredLocale =
    options.locale ||
    (options.voice.startsWith('en-US') ? 'en-US' : 'vi-VN');
  const safeLocale = escapeXml(inferredLocale);
  return `<speak version='1.0' xml:lang='${safeLocale}'><voice xml:lang='${safeLocale}' name='${safeVoice}'><prosody rate='${safeRate}' pitch='${safePitch}'>${safeText}</prosody></voice></speak>`;
}

const defaultAzureTtsEngine: AzureTtsEngine = {
  synthesizeMp3: async (text, options, credentials) => {
    const region = credentials.region
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '');
    if (!region) {
      throw new AzureHttpError(400, null, 'Azure Speech region is invalid.');
    }
    const endpoint = `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`;
    const ssml = buildAzureSsml(text, options);

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': credentials.key.trim(),
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
        'User-Agent': 'BuSub-Studio/1.0',
      },
      body: ssml,
      signal: AbortSignal.timeout(20_000),
    });

    if (!response.ok) {
      const retryHeader = response.headers.get('retry-after');
      const retrySec = retryHeader ? Number(retryHeader) : Number.NaN;
      const retryAfterMs =
        Number.isFinite(retrySec) && retrySec > 0
          ? Math.min(10_000, Math.round(retrySec * 1000))
          : null;
      throw new AzureHttpError(
        response.status,
        retryAfterMs,
        `Azure Speech HTTP ${response.status}`,
      );
    }

    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.length === 0) {
      throw new Error('Azure Speech returned empty audio buffer.');
    }
    return buf;
  },
};

/**
 * Splits long Vietnamese text into <=180-character chunks at punctuation or
 * word boundaries to stay safely under Google Translate TTS URL limits.
 */
export function splitGoogleTtsChunks(text: string, maxChars: number = 180): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  const words = cleaned.split(/\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && candidate.length > maxChars) {
      chunks.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

const defaultGoogleTtsEngine: GoogleTtsEngine = {
  synthesizeMp3: async (text: string, lang: string = 'vi') => {
    const parts = splitGoogleTtsChunks(text, 180);
    const buffers: Buffer[] = [];
    const tl = lang.toLowerCase().startsWith('en') ? 'en' : 'vi';

    for (const part of parts) {
      const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${tl}&q=${encodeURIComponent(part)}`;
      const response = await fetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Referer: 'https://translate.google.com/',
        },
      });
      if (!response.ok) {
        throw new Error(`Google TTS HTTP ${response.status}`);
      }
      const buf = Buffer.from(await response.arrayBuffer());
      if (buf.length === 0) {
        throw new Error('Google TTS returned empty audio buffer.');
      }
      buffers.push(buf);
    }

    return Buffer.concat(buffers);
  },
};

const defaultEdgeTtsEngine: TtsEngine = {
  synthesizeMp3: async (text, options) => {
    const tts = new MsEdgeTTS({
      connectionTimeoutMs: 12_000,
      synthesisTimeoutMs: 25_000,
    });
    try {
      await tts.setMetadata(
        options.voice,
        OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
      );
      const { audioStream } = tts.toStream(text, {
        rate: options.rate,
        pitch: options.pitch,
      });
      const chunks: Buffer[] = [];

      await new Promise<void>((resolve, reject) => {
        audioStream.on('data', (chunk: Buffer | Uint8Array) => {
          chunks.push(Buffer.from(chunk));
        });
        audioStream.on('end', () => resolve());
        audioStream.on('error', (err: Error) => reject(err));
      });

      const buffer = Buffer.concat(chunks);
      if (buffer.length === 0) {
        throw new Error('Edge-TTS returned empty audio stream.');
      }
      return buffer;
    } finally {
      tts.close();
    }
  },
};

export function sanitizeTtsText(raw: string): string {
  return raw
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/[<>&]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeRate(ratePercent?: number): string {
  const safe = Math.min(50, Math.max(-50, Math.round(ratePercent ?? 0)));
  return safe >= 0 ? `+${safe}%` : `${safe}%`;
}

function normalizePitch(pitchHz?: number): string {
  const safe = Math.min(25, Math.max(-25, Math.round(pitchHz ?? 0)));
  return safe >= 0 ? `+${safe}Hz` : `${safe}Hz`;
}

function resolveVoicePreset(requested?: string): DubbingVoice {
  const byPreset = ALL_DUBBING_VOICES.find((v) => v.id === requested);
  if (byPreset) return byPreset;

  const byRawEdgeVoice = ALL_DUBBING_VOICES.find(
    (v) => v.edgeVoice === requested,
  );
  if (byRawEdgeVoice) return byRawEdgeVoice;

  return ALL_DUBBING_VOICES[0]!;
}

@Injectable()
export class DubbingService {
  private readonly edgeEngine: TtsEngine;
  private readonly googleEngine: GoogleTtsEngine;
  private readonly azureEngine: AzureTtsEngine;
  private readonly configService?: ConfigService;
  private readonly isCustomEdgeEngine: boolean;
  private readonly isCustomAzureEngine: boolean;
  private edgeQueueTail: Promise<unknown> = Promise.resolve();
  private lastEdgeCallAt = 0;
  private edgeConsecutiveFailures = 0;
  private edgeCooldownUntil = 0;
  private azureQuotaBlockedUntil = 0;

  constructor(
    @Optional() @Inject(TTS_ENGINE) edgeEngine?: TtsEngine,
    @Optional() @Inject(GOOGLE_TTS_ENGINE) googleEngine?: GoogleTtsEngine,
    @Optional() @Inject(AZURE_TTS_ENGINE) azureEngine?: AzureTtsEngine,
    @Optional() configService?: ConfigService,
  ) {
    this.isCustomEdgeEngine = Boolean(edgeEngine);
    this.isCustomAzureEngine = Boolean(azureEngine);
    this.edgeEngine = edgeEngine ?? defaultEdgeTtsEngine;
    this.googleEngine = googleEngine ?? defaultGoogleTtsEngine;
    this.azureEngine = azureEngine ?? defaultAzureTtsEngine;
    this.configService = configService;
  }

  private resolveAzureCredentials(overrides?: {
    azureKey?: string;
    azureRegion?: string;
  }): AzureTtsCredentials | null {
    const byokKey = overrides?.azureKey?.trim();
    const envKey =
      this.configService?.get<string>('AZURE_SPEECH_KEY')?.trim() ||
      (this.isCustomEdgeEngine && !this.isCustomAzureEngine
        ? ''
        : process.env.AZURE_SPEECH_KEY?.trim() || '');
    const key = byokKey || envKey;
    if (!key) return null;

    const region =
      overrides?.azureRegion?.trim() ||
      this.configService?.get<string>('AZURE_SPEECH_REGION')?.trim() ||
      process.env.AZURE_SPEECH_REGION?.trim() ||
      'southeastasia';
    return { key, region };
  }

  listVoices(): DubbingVoice[] {
    return ALL_DUBBING_VOICES;
  }

  /**
   * Serializes Edge-TTS WebSocket handshakes with polite pacing to avoid
   * Microsoft Bing per-IP throttling drops (`no turn.end received`).
   */
  private enqueueEdgeCall<T>(task: () => Promise<T>): Promise<T> {
    if (this.isCustomEdgeEngine) {
      return task();
    }
    const run = this.edgeQueueTail.then(async () => {
      const elapsed = Date.now() - this.lastEdgeCallAt;
      const minGapMs = 350;
      if (elapsed < minGapMs) {
        await new Promise((r) => setTimeout(r, minGapMs - elapsed));
      }
      try {
        return await task();
      } finally {
        this.lastEdgeCallAt = Date.now();
      }
    });
    this.edgeQueueTail = run.catch(() => undefined);
    return run;
  }

  async synthesizeText(params: {
    text: string;
    voice?: string;
    ratePercent?: number;
    pitchHz?: number;
    allowFallback?: boolean;
    azureKey?: string;
    azureRegion?: string;
  }): Promise<{
    buffer: Buffer;
    mimeType: string;
    voice: string;
    presetId: string;
    provider: DubbingProvider;
  }> {
    const cleanText = sanitizeTtsText(params.text);
    if (!cleanText) {
      throw new Error('Text for AI dubbing cannot be empty.');
    }

    const preset = resolveVoicePreset(params.voice);
    const googleLang = preset.locale.toLowerCase().startsWith('en') ? 'en' : undefined;

    // Direct Google TTS preset (free, zero Gemini tokens, immune to Edge throttling)
    if (preset.provider === 'google') {
      const buffer = googleLang
        ? await this.googleEngine.synthesizeMp3(cleanText, googleLang)
        : await this.googleEngine.synthesizeMp3(cleanText);
      return {
        buffer,
        mimeType: 'audio/mpeg',
        voice: preset.edgeVoice,
        presetId: preset.id,
        provider: 'google',
      };
    }

    const effectiveRate =
      params.ratePercent !== undefined
        ? params.ratePercent
        : preset.defaultRatePercent;
    const effectivePitch =
      params.pitchHz !== undefined ? params.pitchHz : preset.defaultPitchHz;

    const options: TtsSynthesizeOptions = {
      voice: preset.edgeVoice,
      rate: normalizeRate(effectiveRate),
      pitch: normalizePitch(effectivePitch),
      ...(preset.locale !== 'vi-VN' ? { locale: preset.locale } : {}),
    };

    // Official Microsoft Azure Speech REST API (same vi-VN-HoaiMyNeural / NamMinhNeural voice,
    // 500k free chars/month on Free F0 tier, dramatically more reliable than Edge WebSocket)
    const azureCreds = this.resolveAzureCredentials({
      azureKey: params.azureKey,
      azureRegion: params.azureRegion,
    });
    const canTryAzure =
      Boolean(azureCreds) &&
      (Boolean(params.azureKey?.trim()) ||
        Date.now() >= this.azureQuotaBlockedUntil);

    if (azureCreds && canTryAzure) {
      const azureRetryDelays = this.isCustomAzureEngine
        ? [10, 10, 10]
        : [1_200, 2_500, 4_500];

      for (let attempt = 0; attempt <= azureRetryDelays.length; attempt++) {
        try {
          const buffer = await this.azureEngine.synthesizeMp3(
            cleanText,
            options,
            azureCreds,
          );
          this.azureQuotaBlockedUntil = 0;
          return {
            buffer,
            mimeType: 'audio/mpeg',
            voice: preset.edgeVoice,
            presetId: preset.id,
            provider: 'azure',
          };
        } catch (err: unknown) {
          const status = err instanceof AzureHttpError ? err.status : null;
          // 401/403 means invalid key or 500k Free F0 monthly quota reached -> fall through to Edge-TTS (same voice)
          if (status === 401 || status === 403) {
            if (!params.azureKey?.trim()) {
              this.azureQuotaBlockedUntil = Date.now() + 5 * 60_000;
            }
            break;
          }
          const delay =
            (err instanceof AzureHttpError && err.retryAfterMs) ||
            azureRetryDelays[attempt];
          if (delay !== undefined && attempt < azureRetryDelays.length) {
            await new Promise((r) => setTimeout(r, delay));
            continue;
          }
          // Transient Azure failure -> gracefully fall through to Edge-TTS (identical Microsoft neural voice)
          break;
        }
      }
    }

    const allowFallback = params.allowFallback !== false;

    // Circuit-breaker applies ONLY when caller explicitly allows Google fallback.
    // Strict single-voice requests (allowFallback: false) MUST always hit Edge-TTS
    // and never silently substitute Chị Google even right after an earlier failure.
    if (
      !this.isCustomEdgeEngine &&
      allowFallback &&
      Date.now() < this.edgeCooldownUntil
    ) {
      const fallbackBuffer = googleLang
        ? await this.googleEngine.synthesizeMp3(cleanText, googleLang)
        : await this.googleEngine.synthesizeMp3(cleanText);
      return {
        buffer: fallbackBuffer,
        mimeType: 'audio/mpeg',
        voice: preset.edgeVoice,
        presetId: preset.id,
        provider: 'google-fallback',
      };
    }

    // Microsoft Edge-TTS frequently drops individual vi-VN WebSocket turns after ~3s
    // ("no turn.end received") while succeeding on a fresh retry socket. Use progressive
    // backoff with up to 5 total attempts so Hoài My / Nam Minh complete reliably.
    const retryDelays = this.isCustomEdgeEngine
      ? [10, 10, 10, 10]
      : [650, 1_300, 2_200, 3_200];
    let lastError: unknown;

    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      try {
        const buffer = await this.enqueueEdgeCall(() =>
          this.edgeEngine.synthesizeMp3(cleanText, options),
        );
        this.edgeConsecutiveFailures = 0;
        this.edgeCooldownUntil = 0;
        return {
          buffer,
          mimeType: 'audio/mpeg',
          voice: preset.edgeVoice,
          presetId: preset.id,
          provider: 'edge',
        };
      } catch (err: unknown) {
        lastError = err;
        const delay = retryDelays[attempt];
        if (delay !== undefined) {
          await new Promise((r) => setTimeout(r, delay));
        }
      }
    }

    if (allowFallback) {
      this.edgeConsecutiveFailures += 1;
      if (!this.isCustomEdgeEngine && this.edgeConsecutiveFailures >= 2) {
        this.edgeCooldownUntil = Date.now() + 60_000;
      }

      // Automatic free fallback to Google TTS only when caller allows fallback
      try {
        const fallbackBuffer = await this.googleEngine.synthesizeMp3(cleanText);
        return {
          buffer: fallbackBuffer,
          mimeType: 'audio/mpeg',
          voice: preset.edgeVoice,
          presetId: preset.id,
          provider: 'google-fallback',
        };
      } catch {
        // Surface original Edge-TTS error if fallback also fails
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error('Edge-TTS synthesis failed after retries.');
  }
}
