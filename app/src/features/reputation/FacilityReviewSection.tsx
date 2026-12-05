import { useState } from 'react';
import { Link } from 'react-router';
import { reputationApi, type FacilityReviewItem, type FacilityReviewsData } from './reputationApi';
import { ReviewFormModal } from './ReviewFormModal';
import { useAuthStore } from '../../shared/stores/authStore';
import AppIcon from '../../shared/components/AppIcon';
import { AlertTriangle, Pencil, Star } from 'lucide-react';

export const FACILITY_REVIEW_TAGS = [
  'Sân sạch sẽ',
  'Nhân viên thân thiện',
  'Đúng giờ',
  'Cơ sở vật chất tốt',
  'Giá hợp lý',
];

interface FacilityReviewSectionProps {
  facilityId: number;
  facilityName: string;
  data: FacilityReviewsData | null;
  loading: boolean;
  error: string | null;
  onReload: () => void;
}

function Stars({ value, size = 'md' }: { value: number; size?: 'sm' | 'md' }) {
  const dimension = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';
  return (
    <span className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={`${dimension} ${value >= star - 0.25 ? 'fill-amber-400 text-amber-400' : 'text-gray-300'}`}
        />
      ))}
    </span>
  );
}

function formatReviewDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function FacilityReviewSection({
  facilityId,
  facilityName,
  data,
  loading,
  error,
  onReload,
}: FacilityReviewSectionProps) {
  const user = useAuthStore((state) => state.user);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const reviews: FacilityReviewItem[] = data?.reviews ?? [];
  const totalReviews = data?.stats.total_reviews ?? 0;
  const averageRating = data?.stats.average_rating ?? 0;
  const myReview = user ? reviews.find((item) => item.reviewer_id === user.id) ?? null : null;

  return (
    <div className="mt-12">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 mb-6 border-b border-gray-200">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-gray-900 flex items-center gap-2">
            Đánh giá cơ sở
            <span className="text-sm font-bold text-gray-500">({totalReviews})</span>
          </h2>
          <p className="text-xs sm:text-sm text-gray-500 mt-1">
            Chia sẻ trải nghiệm của bạn về sân bãi, nhân viên và dịch vụ để người chơi khác tham khảo
          </p>
        </div>

        {isAuthenticated ? (
          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-black hover:bg-gray-800 active:scale-95 text-white text-xs font-bold rounded-xl transition shadow-xs cursor-pointer shrink-0"
          >
            <AppIcon icon={Pencil} className="h-3.5 w-3.5" />
            {myReview ? 'Sửa đánh giá của bạn' : 'Viết đánh giá'}
          </button>
        ) : (
          <Link
            to="/login"
            className="inline-flex items-center gap-2 px-5 py-2.5 border border-gray-300 hover:border-gray-400 hover:bg-gray-50 text-gray-800 text-xs font-bold rounded-xl transition shrink-0"
          >
            Đăng nhập để đánh giá
          </Link>
        )}
      </div>

      {loading && (
        <div className="bg-white rounded-3xl border border-gray-200/80 p-6 shadow-xs animate-pulse">
          <div className="h-4 w-32 bg-gray-200 rounded mb-3" />
          <div className="h-3 w-full bg-gray-100 rounded mb-2" />
          <div className="h-3 w-2/3 bg-gray-100 rounded" />
        </div>
      )}

      {!loading && error && (
        <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          <AppIcon icon={AlertTriangle} className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!loading && !error && (
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6">
          {/* Điểm trung bình */}
          <div className="rounded-3xl border border-gray-200/80 bg-white p-6 shadow-xs h-fit">
            <p className="text-4xl font-black text-gray-900 leading-none">
              {averageRating > 0 ? averageRating.toFixed(1) : '—'}
              <span className="text-base font-bold text-gray-400">/5</span>
            </p>
            <div className="mt-2">
              <Stars value={averageRating} />
            </div>
            <p className="text-xs text-gray-500 mt-2">
              {totalReviews > 0 ? `${totalReviews} lượt đánh giá từ người chơi` : 'Chưa có đánh giá nào'}
            </p>

            {myReview && (
              <div className="mt-4 pt-4 border-t border-gray-100">
                <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wide mb-1">
                  Đánh giá của bạn
                </p>
                <div className="flex items-center gap-2">
                  <Stars value={myReview.rating} size="sm" />
                  <span className="text-xs font-bold text-gray-700">{myReview.rating}/5</span>
                </div>
              </div>
            )}
          </div>

          {/* Danh sách đánh giá */}
          <div className="space-y-3">
            {reviews.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-gray-300 bg-gray-50/60 p-8 text-center">
                <Star className="mx-auto h-8 w-8 text-gray-300" />
                <p className="mt-3 text-sm font-bold text-gray-700">Cơ sở chưa có đánh giá nào</p>
                <p className="mt-1 text-xs text-gray-500">
                  Hãy là người đầu tiên chia sẻ trải nghiệm tại {facilityName}
                </p>
              </div>
            ) : (
              reviews.map((review) => (
                <article
                  key={review.review_id}
                  className="rounded-2xl border border-gray-200/80 bg-white p-4 sm:p-5 shadow-xs"
                >
                  <div className="flex items-start gap-3">
                    <div className="h-9 w-9 shrink-0 rounded-full bg-gradient-to-tr from-gray-900 to-gray-700 text-white text-xs font-bold flex items-center justify-center overflow-hidden">
                      {review.reviewer_avatar ? (
                        <img
                          src={review.reviewer_avatar}
                          alt={review.reviewer_name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        (review.reviewer_name || '?').charAt(0).toUpperCase()
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-gray-900 truncate">
                          {review.reviewer_name}
                        </p>
                        <span className="text-[11px] text-gray-400">
                          {formatReviewDate(review.created_at)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 mt-0.5">
                        <Stars value={review.rating} size="sm" />
                        <span className="text-xs font-bold text-gray-700">{review.rating}/5</span>
                      </div>

                      {review.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          {review.tags.map((tag) => (
                            <span
                              key={tag}
                              className="px-2 py-0.5 rounded-full bg-gray-100 text-[11px] font-semibold text-gray-600"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}

                      {review.comment && (
                        <p className="mt-2 text-sm text-gray-600 leading-relaxed whitespace-pre-line">
                          {review.comment}
                        </p>
                      )}
                    </div>
                  </div>
                </article>
              ))
            )}
          </div>
        </div>
      )}

      {isAuthenticated && (
        <ReviewFormModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          title={myReview ? 'Cập nhật đánh giá cơ sở' : 'Đánh giá cơ sở sân'}
          subtitle={facilityName}
          quickTags={FACILITY_REVIEW_TAGS}
          defaultRating={myReview?.rating ?? 5}
          defaultTags={myReview?.tags ?? []}
          defaultComment={myReview?.comment ?? ''}
          commentPlaceholder="Mặt sân, ánh sáng, nhân viên, chỗ giữ xe..."
          submitLabel={myReview ? 'Cập nhật đánh giá' : 'Gửi đánh giá'}
          onSubmit={async (values) => {
            await reputationApi.createFacilityReview({ facilityId, ...values });
            onReload();
          }}
        />
      )}
    </div>
  );
}

export default FacilityReviewSection;
