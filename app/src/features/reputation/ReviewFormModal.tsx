import { useState } from 'react';
import AppIcon from '../../shared/components/AppIcon';
import { AlertTriangle, Check, Star, X } from 'lucide-react';

export interface ReviewFormValues {
  rating: number;
  tags: string[];
  comment: string;
}

interface ReviewFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Tiêu đề form, ví dụ "Đánh giá cơ sở sân" hoặc "Đánh giá người chơi" */
  title: string;
  /** Dòng phụ: tên cơ sở / tên người chơi được đánh giá */
  subtitle?: string;
  /** Danh sách nhận xét nhanh */
  quickTags?: string[];
  defaultRating?: number;
  defaultTags?: string[];
  defaultComment?: string;
  commentPlaceholder?: string;
  submitLabel: string;
  submittingLabel?: string;
  /** Gọi API; lỗi ném ra sẽ được hiển thị trong form */
  onSubmit: (values: ReviewFormValues) => Promise<void>;
  onClickOutside?: boolean;
}

/**
 * Form đánh giá dùng chung: chọn sao + nhận xét nhanh + bình luận.
 * Dùng cho cả đánh giá cơ sở sân và đánh giá người chơi.
 */
export function ReviewFormModal({
  isOpen,
  onClose,
  title,
  subtitle,
  quickTags = [],
  defaultRating = 5,
  defaultTags = [],
  defaultComment = '',
  commentPlaceholder = 'Chia sẻ trải nghiệm của bạn...',
  submitLabel,
  submittingLabel = 'Đang gửi...',
  onSubmit,
}: ReviewFormModalProps) {
  const [rating, setRating] = useState(defaultRating);
  const [selectedTags, setSelectedTags] = useState<string[]>(defaultTags);
  const [comment, setComment] = useState(defaultComment);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({ rating, tags: selectedTags, comment: comment.trim() });
      onClose();
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Không thể gửi đánh giá. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
      <div className="bg-white rounded-3xl w-full max-w-lg p-6 sm:p-7 shadow-2xl border border-gray-100">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h3 className="text-lg font-black text-gray-900">{title}</h3>
            {subtitle && <p className="text-xs text-gray-500 mt-1">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-2 -m-1 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-xl transition cursor-pointer"
          >
            <AppIcon icon={X} className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-2">
              Mức độ hài lòng
            </label>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  aria-label={`${star} sao`}
                  className="p-1.5 rounded-xl hover:bg-amber-50 transition cursor-pointer active:scale-95"
                >
                  <Star
                    className={`h-7 w-7 ${rating >= star ? 'fill-amber-400 text-amber-400' : 'text-gray-300'}`}
                  />
                </button>
              ))}
              <span className="ml-2 text-sm font-bold text-gray-700">{rating}/5</span>
            </div>
          </div>

          {quickTags.length > 0 && (
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-2">
                Nhận xét nhanh
              </label>
              <div className="flex flex-wrap gap-2">
                {quickTags.map((tag) => {
                  const active = selectedTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                        active
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                          : 'bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100'
                      }`}
                    >
                      {active && <AppIcon icon={Check} className="h-3.5 w-3.5" />}
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-2">
              Bình luận thêm
            </label>
            <textarea
              rows={3}
              maxLength={1000}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={commentPlaceholder}
              className="w-full rounded-2xl border border-gray-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-black/20 focus:border-gray-400"
            />
            <p className="text-[11px] text-gray-400 mt-1 text-right">{comment.length}/1000</p>
          </div>

          {error && (
            <p className="flex items-start gap-1.5 text-xs text-red-600">
              <AppIcon icon={AlertTriangle} className="mt-0.5 h-3.5 w-3.5" />
              <span>{error}</span>
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50 transition cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-black hover:bg-gray-800 active:scale-95 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
            >
              {submitting ? submittingLabel : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default ReviewFormModal;
