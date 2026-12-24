import type { TranslationPresetId } from './subtitle.types';

export interface TranslationPreset {
  id: TranslationPresetId;
  label: string;
  systemGuidance: string;
}

export const TRANSLATION_PRESETS: Record<TranslationPresetId, TranslationPreset> = {
  xianxia_costume: {
    id: 'xianxia_costume',
    label: 'Cổ trang / Tiên hiệp',
    systemGuidance:
      'Ưu tiên thuật ngữ và văn phong Hán Việt chuẩn mực, trang trọng. Giữ nhất quán thứ bậc xưng hô (sư tôn, đồ nhi, sư huynh, sư muội, bổn tọa, tại hạ, vãn bối) và tên công pháp, cảnh giới, tông môn, địa danh.',
  },
  modern_romance: {
    id: 'modern_romance',
    label: 'Hiện đại / Ngôn tình',
    systemGuidance:
      'Văn phong đời thường, tự nhiên như hội thoại tiếng Việt hiện đại. Linh hoạt cặp đại từ xưng hô (anh/em, tôi/cậu, mày/tao, bố/con, sếp/tôi) đúng với vai vế và cảm xúc trong ngữ cảnh liền trước.',
  },
  douyin_entertainment: {
    id: 'douyin_entertainment',
    label: 'Douyin / Giải trí',
    systemGuidance:
      'Lời thoại ngắn gọn, súc tích, nhịp nhanh, bắt trend tự nhiên phù hợp video ngắn Shorts/TikTok/Douyin. Giữ câu ngắn (1–2 dòng, ≤42 ký tự/dòng), tuyệt đối tránh dài dòng hay dịch word-by-word.',
  },
  documentary_tech: {
    id: 'documentary_tech',
    label: 'Tài liệu / Công nghệ',
    systemGuidance:
      'Chính xác thuật ngữ chuyên ngành, câu văn rõ ràng, trung lập và mạch lạc. Không thêm tiếng lóng hay suy diễn ngoài nội dung gốc.',
  },
};
