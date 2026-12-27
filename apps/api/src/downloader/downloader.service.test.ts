import { describe, expect, it, vi } from 'vitest';
import {
  DownloaderService,
  assertAllowedMediaUrl,
  buildDouyinLineUrl,
  buildDouyinRatioUrl,
  detectSocialPlatform,
  extractDouyinVideoId,
  extractShareUrl,
  parseContentRangeTotal,
  parseDouyinRouterDataFromHtml,
  sanitizeFilename,
} from './downloader.service';

describe('DownloaderService', () => {
  it('extracts URLs cleanly from messy Douyin and TikTok mobile share paragraphs', () => {
    const douyinShare =
      '5.69 u@s.EU 02/15 foo:/ 看看这个视频 https://v.douyin.com/iRNBho6u/ 复制此链接，打开Dou音搜索';
    expect(extractShareUrl(douyinShare)).toBe('https://v.douyin.com/iRNBho6u/');
    expect(detectSocialPlatform('https://v.douyin.com/iRNBho6u/')).toBe('douyin');
    expect(
      detectSocialPlatform('https://vt.tiktok.com/ZS8abc123/'),
    ).toBe('tiktok');
  });

  it('rejects unsupported platforms and blocks SSRF hosts', () => {
    expect(() => detectSocialPlatform('https://example.com/video.mp4')).toThrow();
    expect(() => assertAllowedMediaUrl('http://127.0.0.1:4000/health')).toThrow();
    expect(() =>
      assertAllowedMediaUrl('http://169.254.169.254/latest/meta-data'),
    ).toThrow();
    expect(
      assertAllowedMediaUrl('https://v26-web.douyinvod.com/abc/video.mp4').hostname,
    ).toBe('v26-web.douyinvod.com');
  });

  it('resolves TikTok video metadata and prefers HD no-watermark stream', async () => {
    const mockFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        code: 0,
        data: {
          id: '7106594312292453675',
          title: 'Funny clip #tiktok',
          duration: 18,
          cover: '/video/cover.jpg',
          play: '/video/sd.mp4',
          hdplay: 'https://v16m.tiktokcdn.com/hd-no-wm.mp4',
          author: { nickname: 'Creator A' },
        },
      }),
    })) as unknown as typeof fetch;

    const service = new DownloaderService();
    const res = await service.resolveVideo(
      'https://www.tiktok.com/@tiktok/video/7106594312292453675',
      mockFetch,
    );

    expect(res.platform).toBe('tiktok');
    expect(res.downloadUrl).toBe('https://v16m.tiktokcdn.com/hd-no-wm.mp4');
    expect(res.coverUrl).toBe('https://www.tikwm.com/video/cover.jpg');
    expect(res.author).toBe('Creator A');
    expect(res.filename).toBe('BuSub_Funny_clip.mp4');
  });

  it('resolves Douyin short link via SSR _ROUTER_DATA and strips playwm watermark', async () => {
    const routerJson = JSON.stringify({
      loaderData: {
        'video_(id)/page': {
          videoInfoRes: {
            item_list: [
              {
                aweme_id: '7345678901234567890',
                desc: 'Món ngon Thượng Hải #douyin',
                author: { nickname: 'Chef Chen' },
                video: {
                  duration: 24500,
                  play_addr: {
                    url_list: [
                      'http://aweme.snssdk.com/aweme/v1/playwm/?video_id=abc123',
                    ],
                  },
                  origin_cover: {
                    url_list: ['https://p3-pc-sign.douyinpic.com/cover.jpeg'],
                  },
                },
              },
            ],
          },
        },
      },
    });

    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        url: 'https://www.iesdouyin.com/share/video/7345678901234567890/',
        text: async () => '',
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          `<html><script>window._ROUTER_DATA = ${routerJson}</script></html>`,
      }) as unknown as typeof fetch;

    const service = new DownloaderService();
    const res = await service.resolveVideo(
      'Xem ngay https://v.douyin.com/abcXYZ/',
      mockFetch,
    );

    expect(extractDouyinVideoId('https://www.douyin.com/video/7345678901234567890')).toBe(
      '7345678901234567890',
    );
    expect(
      parseDouyinRouterDataFromHtml(
        `<script>window._ROUTER_DATA = ${routerJson}</script>`,
      ).loaderData,
    ).toBeDefined();
    expect(res.platform).toBe('douyin');
    expect(res.downloadUrl).toBe(
      'https://aweme.snssdk.com/aweme/v1/play/?video_id=abc123&ratio=1080p&line=0',
    );
    expect(res.defaultQualityId).toBe('1080p');
    expect(res.qualities.map((q) => q.id)).toEqual(['1080p', '720p']);
    expect(res.durationSec).toBe(25);
    expect(res.author).toBe('Chef Chen');
    expect(res.filename).toBe('BuSub_Món_ngon_Thượng_Hải.mp4');
    // Idempotent & concise filename formatting
    expect(sanitizeFilename('BuSub_Món_ngon_Thượng_Hải.mp4', '123456')).toBe(
      'BuSub_Món_ngon_Thượng_Hải.mp4',
    );
    const longName = sanitizeFilename(
      '第五次忍界大战！当1000名挑战者随机觉醒成为火影忍者角色 #火影忍者 #精选APP',
      '7722827516381089033',
    );
    expect(longName.startsWith('BuSub_')).toBe(true);
    expect(longName.endsWith('.mp4')).toBe(true);
    expect(longName.length).toBeLessThanOrEqual(38);
  });

  it('probes Douyin 720p/1080p/original tiers, deduplicates sizes, and auto-selects balanced default', async () => {
    const routerJson = JSON.stringify({
      loaderData: {
        'video_(id)/page': {
          videoInfoRes: {
            item_list: [
              {
                aweme_id: '7722827516381089033',
                desc: 'Test HD Video',
                author: { nickname: 'Creator' },
                video: {
                  duration: 400000,
                  play_addr: {
                    url_list: [
                      'https://aweme.snssdk.com/aweme/v1/playwm/?video_id=vid999&ratio=720p&line=0',
                    ],
                  },
                },
              },
            ],
          },
        },
      },
    });

    const mockFetch = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes('iesdouyin.com/share/video/')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            `<html><script>window._ROUTER_DATA = ${routerJson}</script></html>`,
        };
      }
      const size = url.includes('ratio=default')
        ? 497_683_948
        : url.includes('ratio=1080p')
          ? 134_856_156
          : 97_874_199;
      return {
        ok: true,
        status: 206,
        url: 'https://v5-dy-ov-experiment.zjcdn.com/video.mp4',
        headers: new Headers({ 'content-range': `bytes 0-0/${size}` }),
        body: null,
      };
    }) as unknown as typeof fetch;

    const service = new DownloaderService();
    const res = await service.resolveVideo(
      'https://www.douyin.com/video/7722827516381089033',
      mockFetch,
    );

    expect(res.qualities.map((q) => q.id)).toEqual(['original', '1080p', '720p']);
    // Original is 474 MB (> 180 MB threshold), so 1080p Full HD is auto-selected by default
    expect(res.defaultQualityId).toBe('1080p');
    expect(res.downloadUrl).toContain('ratio=1080p');
    expect(
      buildDouyinRatioUrl(
        'https://aweme.snssdk.com/aweme/v1/play/?video_id=abc&ratio=720p&line=0',
        'default',
      ),
    ).toBe(
      'https://aweme.snssdk.com/aweme/v1/play/?video_id=abc&ratio=default&line=0',
    );
  });

  it('rotates Douyin CDN line parameter and parses Content-Range totals for Turbo streaming', () => {
    expect(
      buildDouyinLineUrl(
        'https://aweme.snssdk.com/aweme/v1/play/?video_id=abc&ratio=720p&line=0',
        1,
      ),
    ).toBe('https://aweme.snssdk.com/aweme/v1/play/?video_id=abc&ratio=720p&line=1');
    expect(
      buildDouyinLineUrl('https://v16m.tiktokcdn.com/hd-no-wm.mp4', 1),
    ).toBe('https://v16m.tiktokcdn.com/hd-no-wm.mp4');
    expect(parseContentRangeTotal('bytes 0-1023/97874199')).toBe(97874199);
    expect(parseContentRangeTotal(null)).toBeNull();
  });
});
