import { Inject, Injectable, Optional } from '@nestjs/common';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

export const TTS_ENGINE = Symbol('TTS_ENGINE');

export interface DubbingVoice {
  id: string;
  label: string;
  gender: 'female' | 'male';
  locale: string;
}

export const VIETNAMESE_VOICES: DubbingVoice[] = [
  {
    id: 'vi-VN-HoaiMyNeural',
    label: 'Hoài My (Nữ — Tự nhiên)',
    gender: 'female',
    locale: 'vi-VN',
  },
  {
    id: 'vi-VN-NamMinhNeural',
    label: 'Nam Minh (Nam — Trầm ấm)',
    gender: 'male',
    locale: 'vi-VN',
  },
];

export interface TtsEngine {
  synthesizeMp3(text: string, voice: string, rate: string): Promise<Buffer>;
}

const defaultEdgeTtsEngine: TtsEngine = {
  synthesizeMp3: async (text, voice, rate) => {
    const tts = new MsEdgeTTS({ connectionTimeoutMs: 10_000, synthesisTimeoutMs: 30_000 });
    try {
      await tts.setMetadata(
        voice,
        OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
      );
      const { audioStream } = tts.toStream(text, { rate });
      const chunks: Buffer[] = [];

      await new Promise<void>((resolve, reject) => {
        audioStream.on('data', (chunk: Buffer | Uint8Array) => {
          chunks.push(Buffer.from(chunk));
        });
        audioStream.on('end', () => resolve());
        audioStream.on('error', (err: Error) => reject(err));
      });

      return Buffer.concat(chunks);
    } finally {
      tts.close();
    }
  },
};

function normalizeRate(ratePercent?: number): string {
  const safe = Math.min(50, Math.max(-50, Math.round(ratePercent ?? 0)));
  return safe >= 0 ? `+${safe}%` : `${safe}%`;
}

@Injectable()
export class DubbingService {
  private readonly engine: TtsEngine;

  constructor(@Optional() @Inject(TTS_ENGINE) engine?: TtsEngine) {
    this.engine = engine ?? defaultEdgeTtsEngine;
  }

  listVoices(): DubbingVoice[] {
    return VIETNAMESE_VOICES;
  }

  async synthesizeText(params: {
    text: string;
    voice?: string;
    ratePercent?: number;
  }): Promise<{ buffer: Buffer; mimeType: string; voice: string }> {
    const cleanText = params.text.replace(/\*([^*]+)\*/g, '$1').trim();
    if (!cleanText) {
      throw new Error('Text for AI dubbing cannot be empty.');
    }

    const voice = VIETNAMESE_VOICES.some((v) => v.id === params.voice)
      ? params.voice!
      : VIETNAMESE_VOICES[0]!.id;
    const rate = normalizeRate(params.ratePercent);

    const buffer = await this.engine.synthesizeMp3(cleanText, voice, rate);
    return {
      buffer,
      mimeType: 'audio/mpeg',
      voice,
    };
  }
}
