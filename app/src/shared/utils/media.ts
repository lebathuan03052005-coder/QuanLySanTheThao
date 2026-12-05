/**
 * SPORTLINK - MEDIA & IMAGE UTILITIES
 * Chuẩn hóa xử lý chuỗi ảnh, mảng ảnh JSON và đường dẫn ảnh tải lên từ backend.
 */

/**
 * Trợ giúp phân tích chuỗi images thành mảng URL sạch.
 * Hỗ trợ:
 * - Mảng JSON: '["/uploads/facilities/1.jpg", "/uploads/facilities/2.jpg"]'
 * - Chuỗi phân cách dấu phẩy: '/path/1.jpg, /path/2.jpg'
 * - Mảng string: ['/path/1.jpg']
 * - Chuỗi đơn lẻ: '/path/1.jpg'
 */
export function parseImages(raw?: string | string[] | null): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter(Boolean);

  const trimmed = String(raw).trim();
  if (!trimmed) return [];

  // Trường hợp chuỗi mảng JSON
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed.filter(Boolean);
    } catch {
      // Bỏ qua lỗi parse, thử tiếp split phẩy
    }
  }

  // Trường hợp phân cách dấu phẩy
  return trimmed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Chuẩn hóa URL ảnh (hỗ trợ cả ảnh tĩnh public và ảnh upload từ backend).
 */
export function getMediaUrl(url?: string | null): string {
  if (!url) return '';
  const trimmed = String(url).trim();
  if (!trimmed) return '';

  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }

  if (trimmed.startsWith('/uploads/')) {
    const backendBase = (
      import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
    ).replace(/\/api\/?$/, '');
    return `${backendBase}${trimmed}`;
  }

  return trimmed;
}

/**
 * Ảnh minh họa mặc định theo từng môn thể thao (lưu trong /public/courts).
 */
const COURT_IMAGE_FOOTBALL_5 = '/courts/bong-da-5.jpg';
const COURT_IMAGE_FOOTBALL_7 = '/courts/bong-da-7.jpg';
const COURT_IMAGE_FOOTBALL_11 = '/courts/bong-da-11.jpg';
const COURT_IMAGE_BADMINTON = '/courts/cau-long.jpg';
const COURT_IMAGE_PICKLEBALL = '/courts/pickleball.jpg';
const COURT_IMAGE_TENNIS = '/courts/tennis.jpg';
const COURT_IMAGE_BASKETBALL = '/courts/bong-ro.jpg';
const COURT_IMAGE_VOLLEYBALL = '/courts/bong-chuyen.jpg';

/**
 * Chọn ảnh minh họa phù hợp với môn thể thao / tên sân.
 * Trả về chuỗi rỗng nếu không nhận diện được môn nào.
 */
export function getSportCourtImage(
  sportName?: string | null,
  courtName?: string | null
): string {
  const hay = `${sportName || ''} ${courtName || ''}`.toLowerCase();
  if (!hay.trim()) return '';

  if (hay.includes('bóng đá') || hay.includes('bong da') || hay.includes('futsal')) {
    if (/11\s*người|11v11|sân\s*11\b/.test(hay)) return COURT_IMAGE_FOOTBALL_11;
    if (/7\s*người|7v7|sân\s*7\b/.test(hay)) return COURT_IMAGE_FOOTBALL_7;
    return COURT_IMAGE_FOOTBALL_5;
  }
  if (hay.includes('cầu lông') || hay.includes('cau long')) return COURT_IMAGE_BADMINTON;
  if (hay.includes('pickleball')) return COURT_IMAGE_PICKLEBALL;
  if (hay.includes('tennis') || hay.includes('quần vợt') || hay.includes('quan vot'))
    return COURT_IMAGE_TENNIS;
  if (hay.includes('bóng rổ') || hay.includes('bong ro')) return COURT_IMAGE_BASKETBALL;
  if (hay.includes('bóng chuyền') || hay.includes('bong chuyen')) return COURT_IMAGE_VOLLEYBALL;

  return '';
}

/**
 * Ảnh cho thẻ sân. Nguồn duy nhất là cột [courts].[images] trong DB
 * (ảnh chủ sân tải lên hoặc ảnh riêng của sân /courts/court-<id>.jpg);
 * nếu sân chưa có ảnh thì dùng ảnh minh họa theo môn thể thao.
 */
export function getCourtImage(
  court: {
    court_id?: number | null;
    images?: string | string[] | null;
    sport_name?: string | null;
    court_name?: string | null;
  },
  fallback = '/nenHomePage.png'
): string {
  const uploaded = parseImages(court?.images).map((img) => getMediaUrl(img));
  if (uploaded.length > 0 && uploaded[0]) return uploaded[0];

  return getSportCourtImage(court?.sport_name, court?.court_name) || fallback;
}

/**
 * Lấy URL ảnh đầu tiên từ chuỗi/mảng bất kỳ, đã được chuẩn hóa qua getMediaUrl.
 */
export function getFirstMediaUrl(
  raw?: string | string[] | null,
  fallback = '/nenHomePage.png'
): string {
  const list = parseImages(raw);
  if (list.length > 0 && list[0]) {
    return getMediaUrl(list[0]);
  }
  return fallback;
}
