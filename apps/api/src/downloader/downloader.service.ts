import { BadRequestException, Injectable } from '@nestjs/common';

export type SocialVideoPlatform = 'tiktok' | 'douyin';

export interface SocialVideoQualityOption {
  id: string;
  label: string;
  resolution?: string;
  sizeBytes?: number;
  downloadUrl: string;
}

export interface ResolvedSocialVideo {
  platform: SocialVideoPlatform;
  videoId: string;
  title: string;
  author: string;
  durationSec: number;
  coverUrl: string;
  downloadUrl: string;
  defaultQualityId?: string;
  qualities: SocialVideoQualityOption[];
  filename: string;
}

export const MAX_SOCIAL_VIDEO_BYTES = 600 * 1024 * 1024; // 600 MB cap (streamed with constant ~120 MB RAM)
const DOUYIN_ORIGINAL_AUTO_SELECT_MAX_BYTES = 180 * 1024 * 1024; // Auto-pick Original master when <= 180 MB
const TURBO_MIN_BYTES = 6 * 1024 * 1024; // Use parallel Range chunks for files > 6 MB
const TURBO_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB fresh-session chunks bypass ByteDance's 42 MB throttle
const TURBO_CONCURRENCY = 4; // 4 concurrent workers (~16-24 MB max RAM)

export function parseContentRangeTotal(header: string | null): number | null {
  if (!header) return null;
  const match = header.match(/bytes\s+\d+-\d+\/(\d+)/i);
  if (!match?.[1]) return null;
  const total = Number(match[1]);
  return Number.isFinite(total) && total > 0 ? total : null;
}

export function buildDouyinLineUrl(downloadUrl: string, line: 0 | 1): string {
  try {
    const parsed = new URL(downloadUrl);
    if (
      parsed.hostname.includes('snssdk.com') &&
      parsed.pathname.includes('/aweme/v1/play')
    ) {
      parsed.searchParams.set('line', String(line));
      return parsed.toString();
    }
  } catch {
    // Keep original URL
  }
  return downloadUrl;
}

export function buildDouyinRatioUrl(
  downloadUrl: string,
  ratio: 'default' | '1080p' | '720p',
): string {
  try {
    const parsed = new URL(downloadUrl);
    if (
      parsed.hostname.includes('snssdk.com') &&
      parsed.pathname.includes('/aweme/v1/play')
    ) {
      parsed.searchParams.set('ratio', ratio);
      if (!parsed.searchParams.has('line')) {
        parsed.searchParams.set('line', '0');
      }
      return parsed.toString();
    }
  } catch {
    // Keep original URL
  }
  return downloadUrl;
}

const MOBILE_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';

const DESKTOP_CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const ALLOWED_SOURCE_HOST_SUFFIXES = [
  'tiktok.com',
  'douyin.com',
  'iesdouyin.com',
];

const ALLOWED_CDN_HOST_SUFFIXES = [
  'tikwm.com',
  'tiktok.com',
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokcdn-eu.com',
  'tiktokv.com',
  'douyin.com',
  'iesdouyin.com',
  'douyinvod.com',
  'douyinpic.com',
  'bytedance.com',
  'byteimg.com',
  'bytecdn.cn',
  'bytevcloudapi.com',
  'snssdk.com',
  'amemv.com',
  'zjcdn.com',
  'ibytedtos.com',
  'ibyteimg.com',
  'musical.ly',
  'akamaized.net',
  'byteoversea.com',
  'pstatp.com',
];

function hostMatchesSuffixes(hostname: string, suffixes: string[]): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, '');
  return suffixes.some(
    (suffix) => lower === suffix || lower.endsWith(`.${suffix}`),
  );
}

/**
 * Extracts the first HTTP(S) URL from raw pasted text. Supports messy mobile
 * share strings copied directly from Douyin/TikTok apps (e.g. "5.69 复制打开抖音 https://v.douyin.com/xxx/").
 */
export function extractShareUrl(rawInput: string): string {
  const trimmed = rawInput.trim();
  const match = trimmed.match(/https?:\/\/[^\s"'<>]+/i);
  if (!match) {
    throw new BadRequestException(
      'Không tìm thấy đường link hợp lệ. Hãy dán link video TikTok hoặc Douyin.',
    );
  }
  return match[0].replace(/[),.;!?]+$/, '');
}

/**
 * Detects platform and validates host against strict allowlist (prevents SSRF).
 */
export function detectSocialPlatform(urlStr: string): SocialVideoPlatform {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new BadRequestException('Đường link video không đúng định dạng URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BadRequestException('Chỉ hỗ trợ đường link HTTP/HTTPS.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!hostMatchesSuffixes(host, ALLOWED_SOURCE_HOST_SUFFIXES)) {
    throw new BadRequestException(
      'Hiện chỉ hỗ trợ tải video từ TikTok và Douyin (tiktok.com, vm/vt.tiktok.com, douyin.com, v.douyin.com).',
    );
  }
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
    return 'tiktok';
  }
  return 'douyin';
}

/**
 * Strict SSRF guard for upstream media streaming URLs.
 */
export function assertAllowedMediaUrl(urlStr: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new BadRequestException('URL video nguồn không hợp lệ.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new BadRequestException('Giao thức tải video không được hỗ trợ.');
  }
  if (!hostMatchesSuffixes(parsed.hostname, ALLOWED_CDN_HOST_SUFFIXES)) {
    throw new BadRequestException(
      `Máy chủ nguồn "${parsed.hostname}" không nằm trong danh sách CDN TikTok/Douyin được phép.`,
    );
  }
  return parsed;
}

export function sanitizeFilename(rawTitle: string, fallbackId: string): string {
  const withoutExt = rawTitle.replace(/\.mp4$/i, '').replace(/^busub[\s_-]+/i, '');
  const base = withoutExt
    .replace(/#[^\s#]+/g, '')
    .replace(/[^\p{L}\p{N}\s\-_]/gu, ' ')
    .replace(/[\s_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28)
    .replace(/_+$/g, '');
  const shortId = fallbackId.replace(/\D/g, '').slice(-6) || fallbackId.slice(0, 6);
  const safe = base || `video_${shortId}`;
  return `BuSub_${safe}.mp4`;
}

export function extractDouyinVideoId(urlStr: string): string | null {
  const patterns = [
    /\/video\/(\d{15,22})/,
    /\/note\/(\d{15,22})/,
    /[?&]modal_id=(\d{15,22})/,
    /[?&]aweme_id=(\d{15,22})/,
    /\/share\/video\/(\d{15,22})/,
  ];
  for (const regex of patterns) {
    const match = urlStr.match(regex);
    if (match?.[1]) return match[1];
  }
  return null;
}

interface TikWmResponse {
  code?: number;
  msg?: string;
  data?: {
    id?: string;
    title?: string;
    cover?: string;
    origin_cover?: string;
    duration?: number;
    play?: string;
    hdplay?: string;
    wmplay?: string;
    size?: number;
    hd_size?: number;
    author?: {
      nickname?: string;
      unique_id?: string;
    };
  };
}

interface DouyinRouterData {
  loaderData?: Record<
    string,
    {
      videoInfoRes?: {
        item_list?: Array<{
          aweme_id?: string;
          desc?: string;
          duration?: number;
          author?: {
            nickname?: string;
          };
          video?: {
            duration?: number;
            play_addr?: {
              url_list?: string[];
            };
            cover?: {
              url_list?: string[];
            };
            origin_cover?: {
              url_list?: string[];
            };
          };
        }>;
        filter_list?: Array<{
          filter_reason?: string;
          notice?: string;
          detail_msg?: string;
        }>;
      };
    }
  >;
}

function prefixTikWmUrl(raw?: string): string {
  if (!raw) return '';
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  return `https://www.tikwm.com${raw.startsWith('/') ? '' : '/'}${raw}`;
}

export function parseDouyinRouterDataFromHtml(html: string): DouyinRouterData {
  const match = html.match(
    /window\._ROUTER_DATA\s*=\s*(\{[\s\S]*?\})\s*<\/script>/,
  );
  if (!match?.[1]) {
    throw new BadRequestException(
      'Không đọc được dữ liệu video từ trang chia sẻ Douyin. Hãy thử lại hoặc kiểm tra link.',
    );
  }
  try {
    return JSON.parse(match[1]) as DouyinRouterData;
  } catch {
    throw new BadRequestException('Dữ liệu JSON từ Douyin không hợp lệ.');
  }
}

@Injectable()
export class DownloaderService {
  private readonly fetchFn: typeof fetch;

  constructor() {
    this.fetchFn = globalThis.fetch.bind(globalThis);
  }

  async resolveVideo(
    rawInput: string,
    customFetch?: typeof fetch,
  ): Promise<ResolvedSocialVideo> {
    const fetcher = customFetch ?? this.fetchFn;
    const url = extractShareUrl(rawInput);
    const platform = detectSocialPlatform(url);

    if (platform === 'tiktok') {
      return this.resolveTikTok(url, fetcher);
    }
    return this.resolveDouyin(url, fetcher);
  }

  private async resolveTikTok(
    url: string,
    fetcher: typeof fetch,
  ): Promise<ResolvedSocialVideo> {
    const response = await fetcher('https://www.tikwm.com/api/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'User-Agent': DESKTOP_CHROME_UA,
        Accept: 'application/json',
      },
      body: `url=${encodeURIComponent(url)}&hd=1`,
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      throw new BadRequestException(
        `Không kết nối được máy chủ bóc link TikTok (HTTP ${response.status}).`,
      );
    }

    const payload = (await response.json()) as TikWmResponse;
    if (payload.code !== 0 || !payload.data) {
      throw new BadRequestException(
        payload.msg || 'Không lấy được video TikTok (video có thể ở chế độ riêng tư hoặc đã bị xóa).',
      );
    }

    const data = payload.data;
    const hdUrl = prefixTikWmUrl(data.hdplay);
    const sdUrl = prefixTikWmUrl(data.play);
    const qualities: SocialVideoQualityOption[] = [];

    if (hdUrl) {
      assertAllowedMediaUrl(hdUrl);
      qualities.push({
        id: 'hd',
        label: 'HD Không logo',
        resolution: 'HD',
        sizeBytes:
          typeof data.hd_size === 'number' && data.hd_size > 0
            ? data.hd_size
            : undefined,
        downloadUrl: hdUrl,
      });
    }
    if (sdUrl && sdUrl !== hdUrl) {
      assertAllowedMediaUrl(sdUrl);
      qualities.push({
        id: 'sd',
        label: 'Tiêu chuẩn (Nhẹ)',
        resolution: 'SD',
        sizeBytes:
          typeof data.size === 'number' && data.size > 0 ? data.size : undefined,
        downloadUrl: sdUrl,
      });
    }

    const defaultQuality = qualities[0];
    if (!defaultQuality) {
      throw new BadRequestException(
        'Link này không chứa luồng video MP4 (có thể là bài đăng ảnh slideshow).',
      );
    }

    const videoId = data.id || String(Date.now());
    const title = (data.title || '').trim() || `TikTok ${videoId}`;
    const author =
      data.author?.nickname || data.author?.unique_id || 'TikTok Creator';

    return {
      platform: 'tiktok',
      videoId,
      title,
      author,
      durationSec: Math.max(0, Math.round(data.duration ?? 0)),
      coverUrl: prefixTikWmUrl(data.origin_cover || data.cover),
      downloadUrl: defaultQuality.downloadUrl,
      defaultQualityId: defaultQuality.id,
      qualities,
      filename: sanitizeFilename(title, videoId),
    };
  }

  private async resolveDouyin(
    url: string,
    fetcher: typeof fetch,
  ): Promise<ResolvedSocialVideo> {
    let videoId = extractDouyinVideoId(url);
    let html: string | null = null;

    // Follow short redirect link (e.g. https://v.douyin.com/xxxxx/)
    if (!videoId) {
      const redirectRes = await fetcher(url, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent': MOBILE_SAFARI_UA,
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        },
        signal: AbortSignal.timeout(15_000),
      });
      videoId = extractDouyinVideoId(redirectRes.url || '');
      const bodyText = await redirectRes.text();
      if (!videoId) {
        videoId = extractDouyinVideoId(bodyText.slice(0, 6000));
      }
      if (
        redirectRes.ok &&
        bodyText.includes('window._ROUTER_DATA')
      ) {
        html = bodyText;
      }
    }

    if (!videoId) {
      throw new BadRequestException(
        'Không nhận diện được mã video từ link Douyin. Hãy copy link chia sẻ trực tiếp của video.',
      );
    }

    if (!html) {
      const sharePageUrl = `https://www.iesdouyin.com/share/video/${videoId}/`;
      const shareRes = await fetcher(sharePageUrl, {
        method: 'GET',
        headers: {
          'User-Agent': MOBILE_SAFARI_UA,
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        },
        signal: AbortSignal.timeout(15_000),
      });

      if (!shareRes.ok) {
        throw new BadRequestException(
          `Không tải được trang chia sẻ Douyin (HTTP ${shareRes.status}).`,
        );
      }
      html = await shareRes.text();
    }
    const routerData = parseDouyinRouterDataFromHtml(html);
    const loaderData = routerData.loaderData ?? {};
    const pageKey = Object.keys(loaderData).find(
      (k) => k.endsWith('/page') && loaderData[k]?.videoInfoRes,
    );
    const videoInfoRes = pageKey ? loaderData[pageKey]?.videoInfoRes : undefined;
    const item = videoInfoRes?.item_list?.[0];

    if (!item) {
      const reason =
        videoInfoRes?.filter_list?.[0]?.notice ||
        videoInfoRes?.filter_list?.[0]?.filter_reason;
      throw new BadRequestException(
        reason
          ? `Douyin không trả về video (${reason}).`
          : 'Không tìm thấy video Douyin này (có thể đã bị xóa, đặt riêng tư hoặc là bài đăng ảnh).',
      );
    }

    const rawPlayUrl = item.video?.play_addr?.url_list?.[0];
    if (!rawPlayUrl) {
      throw new BadRequestException(
        'Bài đăng Douyin này không có luồng video MP4 (có thể là dạng ảnh).',
      );
    }

    // Standard Douyin no-watermark transformation
    const baseNoWmUrl = rawPlayUrl
      .replace('/playwm/', '/play/')
      .replace('playwm', 'play')
      .replace(/^http:\/\//i, 'https://');

    assertAllowedMediaUrl(baseNoWmUrl);

    const { qualities, defaultQuality } = await this.resolveDouyinQualities(
      baseNoWmUrl,
      fetcher,
    );

    const coverUrl = (
      item.video?.origin_cover?.url_list?.[0] ||
      item.video?.cover?.url_list?.[0] ||
      ''
    ).replace(/^http:\/\//i, 'https://');

    const title = (item.desc || '').trim() || `Douyin ${videoId}`;
    const author = item.author?.nickname || 'Douyin Creator';
    const rawDuration = item.video?.duration ?? item.duration ?? 0;
    const durationSec =
      rawDuration > 1000 ? Math.round(rawDuration / 1000) : Math.round(rawDuration);

    return {
      platform: 'douyin',
      videoId,
      title,
      author,
      durationSec: Math.max(0, durationSec),
      coverUrl,
      downloadUrl: defaultQuality.downloadUrl,
      defaultQualityId: defaultQuality.id,
      qualities,
      filename: sanitizeFilename(title, videoId),
    };
  }

  private async probeVariantSize(
    url: string,
    fetcher: typeof fetch,
  ): Promise<number | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6_000);
    try {
      const res = await fetcher(url, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent': MOBILE_SAFARI_UA,
          Referer: 'https://www.iesdouyin.com/',
          Range: 'bytes=0-0',
          Connection: 'close',
          Accept: '*/*',
        },
        signal: controller.signal,
      });
      if (res.url) {
        assertAllowedMediaUrl(res.url);
      }
      if (!res.ok && res.status !== 206) {
        return null;
      }
      const total =
        parseContentRangeTotal(res.headers.get('content-range')) ??
        (() => {
          const cl = Number(res.headers.get('content-length'));
          return Number.isFinite(cl) && cl > 1 ? cl : null;
        })();
      if (res.body) {
        void res.body.cancel().catch(() => {});
      }
      return total;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Probes Douyin's `720p`, `1080p` (Full HD), and `default` (Original creator master)
   * streams in parallel via 1-byte Range requests, deduplicates identical sizes, and
   * automatically upgrades the default away from mobile share's blurry 720p stream.
   */
  private async resolveDouyinQualities(
    baseNoWmUrl: string,
    fetcher: typeof fetch,
  ): Promise<{
    qualities: SocialVideoQualityOption[];
    defaultQuality: SocialVideoQualityOption;
  }> {
    let isSnssdkPlay = false;
    try {
      const u = new URL(baseNoWmUrl);
      isSnssdkPlay =
        u.hostname.includes('snssdk.com') && u.pathname.includes('/aweme/v1/play');
    } catch {
      isSnssdkPlay = false;
    }

    if (!isSnssdkPlay) {
      const single: SocialVideoQualityOption = {
        id: 'original',
        label: 'HD Không logo',
        downloadUrl: baseNoWmUrl,
      };
      return { qualities: [single], defaultQuality: single };
    }

    const url720 = buildDouyinRatioUrl(baseNoWmUrl, '720p');
    const url1080 = buildDouyinRatioUrl(baseNoWmUrl, '1080p');
    const urlOrig = buildDouyinRatioUrl(baseNoWmUrl, 'default');

    const [size720, size1080, sizeOrig] = await Promise.all([
      this.probeVariantSize(url720, fetcher),
      this.probeVariantSize(url1080, fetcher),
      this.probeVariantSize(urlOrig, fetcher),
    ]);

    // If all probes failed (e.g. offline mock or transient error), default safely to 1080p
    if (size720 === null && size1080 === null && sizeOrig === null) {
      const opt1080: SocialVideoQualityOption = {
        id: '1080p',
        label: '1080p Full HD',
        resolution: '1080p',
        downloadUrl: url1080,
      };
      const opt720: SocialVideoQualityOption = {
        id: '720p',
        label: '720p Nhanh',
        resolution: '720p',
        downloadUrl: url720,
      };
      return { qualities: [opt1080, opt720], defaultQuality: opt1080 };
    }

    // Deduplicate from lowest tier upward so we never mislabel a 720p file as 1080p
    const seenSizes = new Set<number>();
    const ascending: SocialVideoQualityOption[] = [];

    const tryPush = (
      opt: Omit<SocialVideoQualityOption, 'sizeBytes'>,
      size: number | null,
    ) => {
      if (size === null || size > MAX_SOCIAL_VIDEO_BYTES) return;
      if (seenSizes.has(size)) return;
      seenSizes.add(size);
      ascending.push({ ...opt, sizeBytes: size });
    };

    tryPush(
      { id: '720p', label: '720p Nhanh', resolution: '720p', downloadUrl: url720 },
      size720,
    );
    tryPush(
      {
        id: '1080p',
        label: '1080p Full HD',
        resolution: '1080p',
        downloadUrl: url1080,
      },
      size1080,
    );
    tryPush(
      {
        id: 'original',
        label: 'Gốc (Siêu nét)',
        resolution: 'Gốc',
        downloadUrl: urlOrig,
      },
      sizeOrig,
    );

    if (ascending.length === 0) {
      const fallback: SocialVideoQualityOption = {
        id: '1080p',
        label: '1080p Full HD',
        resolution: '1080p',
        downloadUrl: url1080,
      };
      return { qualities: [fallback], defaultQuality: fallback };
    }

    // Present highest quality first
    const qualities = [...ascending].reverse();
    const firstQuality = qualities[0];
    if (!firstQuality) {
      const fallback: SocialVideoQualityOption = {
        id: '1080p',
        label: '1080p Full HD',
        resolution: '1080p',
        downloadUrl: url1080,
      };
      return { qualities: [fallback], defaultQuality: fallback };
    }
    const optOrig = qualities.find((q) => q.id === 'original');
    const opt1080 = qualities.find((q) => q.id === '1080p');

    let defaultQuality: SocialVideoQualityOption = firstQuality;
    if (
      optOrig &&
      typeof optOrig.sizeBytes === 'number' &&
      optOrig.sizeBytes <= DOUYIN_ORIGINAL_AUTO_SELECT_MAX_BYTES
    ) {
      defaultQuality = optOrig;
    } else if (opt1080) {
      defaultQuality = opt1080;
    }

    return { qualities, defaultQuality };
  }

  async openUpstreamVideoStream(
    downloadUrl: string,
    customFetch?: typeof fetch,
  ): Promise<{
    body: ReadableStream<Uint8Array>;
    contentType: string;
    contentLength: number | null;
    abortUpstream: () => void;
  }> {
    const parsed = assertAllowedMediaUrl(downloadUrl);
    const fetcher = customFetch ?? this.fetchFn;

    const isDouyinCdn =
      parsed.hostname.includes('douyin') ||
      parsed.hostname.includes('snssdk') ||
      parsed.hostname.includes('amemv') ||
      parsed.hostname.includes('byte');

    // Timeout ONLY the initial connection/headers handshake (25s), NEVER the body stream!
    // Otherwise large 80-200 MB Douyin videos get aborted mid-stream with "network error".
    const upstreamController = new AbortController();
    const connectTimer = setTimeout(() => upstreamController.abort(), 25_000);

    let response: Response;
    try {
      response = await fetcher(parsed.toString(), {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent': isDouyinCdn ? MOBILE_SAFARI_UA : DESKTOP_CHROME_UA,
          Referer: isDouyinCdn
            ? 'https://www.iesdouyin.com/'
            : 'https://www.tiktok.com/',
          Accept: '*/*',
        },
        signal: upstreamController.signal,
      });
    } finally {
      clearTimeout(connectTimer);
    }

    if (!response.ok || !response.body) {
      throw new BadRequestException(
        `Không thể tải luồng video từ máy chủ gốc (HTTP ${response.status}). Hãy bấm "Lấy video" lại để làm mới link.`,
      );
    }

    // Re-validate final redirected host as SSRF defense-in-depth
    if (response.url) {
      assertAllowedMediaUrl(response.url);
    }

    const lenHeader = response.headers.get('content-length');
    const contentLength = lenHeader ? Number(lenHeader) : null;
    if (
      contentLength !== null &&
      Number.isFinite(contentLength) &&
      contentLength > MAX_SOCIAL_VIDEO_BYTES
    ) {
      upstreamController.abort();
      throw new BadRequestException(
        `Video vượt quá giới hạn ${(MAX_SOCIAL_VIDEO_BYTES / (1024 * 1024)).toFixed(0)} MB để đảm bảo ổn định máy chủ.`,
      );
    }

    return {
      body: response.body as ReadableStream<Uint8Array>,
      contentType: response.headers.get('content-type') || 'video/mp4',
      contentLength:
        contentLength !== null && Number.isFinite(contentLength)
          ? contentLength
          : null,
      abortUpstream: () => upstreamController.abort(),
    };
  }

  /**
   * Probes whether upstream supports `206 Partial Content` Range requests.
   * Large Douyin videos (> 6 MB) throttle single signed CDN URLs down to ~50 KB/s
   * after ~42 MB; fetching fresh 4 MB Range chunks with rotating `line=0|1` CDNs
   * sustains full 2.5–4.5 MB/s (20-30x faster) while capping server RAM at ~16 MB.
   */
  async probeRangeSupport(
    downloadUrl: string,
    customFetch?: typeof fetch,
  ): Promise<{
    supportsTurbo: boolean;
    totalBytes: number | null;
    contentType: string;
    resolvedUrl: string;
    isDouyinPlayRedirect: boolean;
  }> {
    const parsed = assertAllowedMediaUrl(downloadUrl);
    const fetcher = customFetch ?? this.fetchFn;
    const isDouyinPlayRedirect =
      parsed.hostname.includes('snssdk.com') &&
      parsed.pathname.includes('/aweme/v1/play');
    const isDouyinCdn =
      isDouyinPlayRedirect ||
      parsed.hostname.includes('douyin') ||
      parsed.hostname.includes('amemv') ||
      parsed.hostname.includes('byte');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const probeRes = await fetcher(parsed.toString(), {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent': isDouyinCdn ? MOBILE_SAFARI_UA : DESKTOP_CHROME_UA,
          Referer: isDouyinCdn
            ? 'https://www.iesdouyin.com/'
            : 'https://www.tiktok.com/',
          Range: 'bytes=0-1023',
          Connection: 'close',
        },
        signal: controller.signal,
      });

      const resolvedUrl = probeRes.url || parsed.toString();
      if (probeRes.url) {
        assertAllowedMediaUrl(probeRes.url);
      }

      // Drain tiny 1 KB probe body cleanly
      try {
        await probeRes.arrayBuffer();
      } catch {
        // Ignore probe drain errors
      }

      if (probeRes.status !== 206) {
        return {
          supportsTurbo: false,
          totalBytes: null,
          contentType: probeRes.headers.get('content-type') || 'video/mp4',
          resolvedUrl,
          isDouyinPlayRedirect,
        };
      }

      const totalBytes = parseContentRangeTotal(
        probeRes.headers.get('content-range'),
      );
      if (totalBytes !== null && totalBytes > MAX_SOCIAL_VIDEO_BYTES) {
        throw new BadRequestException(
          `Video vượt quá giới hạn ${(MAX_SOCIAL_VIDEO_BYTES / (1024 * 1024)).toFixed(0)} MB để đảm bảo ổn định máy chủ.`,
        );
      }

      return {
        supportsTurbo:
          totalBytes !== null && totalBytes > TURBO_MIN_BYTES,
        totalBytes,
        contentType: probeRes.headers.get('content-type') || 'video/mp4',
        resolvedUrl,
        isDouyinPlayRedirect,
      };
    } catch (err: unknown) {
      if (err instanceof BadRequestException) throw err;
      return {
        supportsTurbo: false,
        totalBytes: null,
        contentType: 'video/mp4',
        resolvedUrl: parsed.toString(),
        isDouyinPlayRedirect,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Streams a large video using a bounded 3-worker sliding window of 4 MB HTTP Range
   * chunks with `Connection: close` and rotating Douyin CDN lines (`line=0` / `line=1`),
   * completely avoiding ByteDance's 42 MB single-connection throttle.
   */
  async streamTurboRangeVideo(params: {
    originalDownloadUrl: string;
    resolvedUrl: string;
    isDouyinPlayRedirect: boolean;
    totalBytes: number;
    signal: AbortSignal;
    writeChunk: (chunk: Buffer) => Promise<void>;
    customFetch?: typeof fetch;
  }): Promise<void> {
    const {
      originalDownloadUrl,
      resolvedUrl,
      isDouyinPlayRedirect,
      totalBytes,
      signal,
      writeChunk,
    } = params;
    const fetcher = params.customFetch ?? this.fetchFn;

    const isDouyinCdn =
      isDouyinPlayRedirect ||
      resolvedUrl.includes('douyin') ||
      resolvedUrl.includes('zjcdn') ||
      resolvedUrl.includes('byte');

    const totalChunks = Math.ceil(totalBytes / TURBO_CHUNK_BYTES);
    const ready = new Map<number, Buffer>();
    let nextFetchIdx = 0;
    let nextWriteIdx = 0;
    let inFlight = 0;
    let failedError: Error | null = null;
    let notifyLoop: (() => void) | null = null;

    const wakeLoop = () => {
      if (notifyLoop) {
        const fn = notifyLoop;
        notifyLoop = null;
        fn();
      }
    };

    const fetchSingleChunk = async (chunkIdx: number): Promise<Buffer> => {
      const start = chunkIdx * TURBO_CHUNK_BYTES;
      const end = Math.min(totalBytes - 1, start + TURBO_CHUNK_BYTES - 1);
      const expectedLen = end - start + 1;
      let lastErr: unknown;

      for (let attempt = 0; attempt < 3; attempt++) {
        if (signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const chunkController = new AbortController();
        const onOuterAbort = () => chunkController.abort();
        signal.addEventListener('abort', onOuterAbort, { once: true });
        const chunkTimeoutMs = attempt === 0 ? 12_000 : 22_000;
        const chunkTimer = setTimeout(
          () => chunkController.abort(),
          chunkTimeoutMs,
        );

        try {
          const line: 0 | 1 = (chunkIdx + attempt) % 2 === 0 ? 0 : 1;
          const targetUrl = isDouyinPlayRedirect
            ? buildDouyinLineUrl(originalDownloadUrl, line)
            : resolvedUrl;

          const res = await fetcher(targetUrl, {
            method: 'GET',
            redirect: 'follow',
            headers: {
              'User-Agent': isDouyinCdn ? MOBILE_SAFARI_UA : DESKTOP_CHROME_UA,
              Referer: isDouyinCdn
                ? 'https://www.iesdouyin.com/'
                : 'https://www.tiktok.com/',
              Range: `bytes=${start}-${end}`,
              Connection: 'close',
              Accept: '*/*',
            },
            signal: chunkController.signal,
          });

          if (res.url) {
            assertAllowedMediaUrl(res.url);
          }
          if (res.status !== 206 && res.status !== 200) {
            throw new Error(`Chunk ${chunkIdx} HTTP ${res.status}`);
          }

          const arrBuf = await res.arrayBuffer();
          const buf = Buffer.from(arrBuf);
          if (buf.length < expectedLen) {
            throw new Error(
              `Chunk ${chunkIdx} truncated (${buf.length}/${expectedLen})`,
            );
          }
          return buf.length === expectedLen ? buf : buf.subarray(0, expectedLen);
        } catch (err: unknown) {
          lastErr = err;
          if (signal.aborted) throw err;
          await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        } finally {
          clearTimeout(chunkTimer);
          signal.removeEventListener('abort', onOuterAbort);
        }
      }

      throw lastErr instanceof Error
        ? lastErr
        : new Error(`Failed to fetch chunk ${chunkIdx}`);
    };

    const scheduleWorkers = () => {
      while (
        !failedError &&
        !signal.aborted &&
        inFlight < TURBO_CONCURRENCY &&
        ready.size + inFlight < TURBO_CONCURRENCY + 2 &&
        nextFetchIdx < totalChunks
      ) {
        const idx = nextFetchIdx++;
        inFlight++;
        void fetchSingleChunk(idx)
          .then((buf) => {
            inFlight--;
            if (!signal.aborted && !failedError) {
              ready.set(idx, buf);
            }
            scheduleWorkers();
            wakeLoop();
          })
          .catch((err: unknown) => {
            inFlight--;
            if (!failedError && !signal.aborted) {
              failedError =
                err instanceof Error ? err : new Error('Turbo stream error');
            }
            wakeLoop();
          });
      }
    };

    scheduleWorkers();

    while (nextWriteIdx < totalChunks) {
      if (signal.aborted) {
        return;
      }
      if (failedError) {
        throw failedError;
      }
      const chunkBuf = ready.get(nextWriteIdx);
      if (chunkBuf) {
        ready.delete(nextWriteIdx);
        nextWriteIdx++;
        scheduleWorkers();
        await writeChunk(chunkBuf);
      } else {
        await new Promise<void>((resolve) => {
          notifyLoop = resolve;
        });
      }
    }
  }
}
