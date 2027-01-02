import { describe, expect, it } from 'vitest';
import {
  buildAudioExtractArgs,
  VOCAL_BOOST_FILTER,
} from './audio-extractor';

describe('buildAudioExtractArgs', () => {
  it('keeps default full-video audio extraction clean (no dynaudnorm) to preserve Whisper silence accuracy', () => {
    const args = buildAudioExtractArgs({
      inputName: 'in.mp4',
      outputName: 'out.mp3',
    });

    expect(args).toEqual([
      '-i',
      'in.mp4',
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-b:a',
      '32k',
      'out.mp3',
    ]);
    expect(args).not.toContain('-af');
  });

  it('places -ss before -i with -t and capped-gain vocal boost when vocalBoost is enabled', () => {
    const args = buildAudioExtractArgs({
      inputName: 'in.mp4',
      outputName: 'range.mp3',
      startSec: 12.5,
      durationSec: 25,
      vocalBoost: true,
    });

    expect(args.slice(0, 6)).toEqual([
      '-ss',
      '12.500',
      '-i',
      'in.mp4',
      '-t',
      '25.000',
    ]);
    expect(args).toContain(VOCAL_BOOST_FILTER);
    expect(VOCAL_BOOST_FILTER).toContain('m=2.5');
  });

  it('omits -af when useFilter is false even if vocalBoost is requested', () => {
    const args = buildAudioExtractArgs({
      inputName: 'in.mp4',
      outputName: 'out.mp3',
      vocalBoost: true,
      useFilter: false,
    });

    expect(args).not.toContain('-af');
    expect(args).toContain('32k');
  });
});
