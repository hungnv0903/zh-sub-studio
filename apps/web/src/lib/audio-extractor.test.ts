import { describe, expect, it } from 'vitest';
import {
  buildAudioExtractArgs,
  SPEECH_ENHANCE_FILTER,
  VOCAL_BOOST_FILTER,
} from './audio-extractor';

describe('buildAudioExtractArgs', () => {
  it('adds gentle speech enhancement filter for full audio extraction', () => {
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
      '-af',
      SPEECH_ENHANCE_FILTER,
      '-b:a',
      '32k',
      'out.mp3',
    ]);
  });

  it('places -ss before -i with -t and aggressive vocal boost for range rescue clips', () => {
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
  });

  it('omits -af when useFilter is false for safe stream fallback', () => {
    const args = buildAudioExtractArgs({
      inputName: 'in.mp4',
      outputName: 'out.mp3',
      useFilter: false,
    });

    expect(args).not.toContain('-af');
    expect(args).toContain('32k');
  });
});
