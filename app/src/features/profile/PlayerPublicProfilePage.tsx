import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  reputationApi,
  type ReputationHistoryItem,
  type ReputationTier,
  type UserReputationData,
} from '../reputation/reputationApi';
import { ReviewFormModal } from '../reputation/ReviewFormModal';
import { fetchMatches, type Match } from '../matches/match.api';
import { useAuthStore } from '../../shared/stores/authStore';
import AppIcon from '../../shared/components/AppIcon';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  Pencil,
  ShieldCheck,
  Star,
  User,
} from 'lucide-react';

const TIER_INFO: Record<ReputationTier, { label: string; cls: string }> = {
  EXCELLENT: { label: 'Rất uy tín', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  GOOD: { label: 'Uy tín tốt', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  WARNING: { label: 'Cần cải thiện', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  RESTRICTED: { label: 'Đang bị hạn chế', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
};

const PLAYER_REVIEW_TAGS = [
  'Chơi fair play',
  'Đúng giờ',
  'Kỹ năng tốt',
  'Thân thiện',
  'Nhiệt tình',
  'Giao tiếp tốt',
];

interface PlayerReviewItem {
  review_id: number;
  match_id: number | null;
  rating: number;
  tags: string[];
  comment: string | null;
  created_at: string;
  reviewer_id: number;
  reviewer_name: string;
  reviewer_avatar: string | null;
}

interface PlayerReviewsData {
  stats: { total_reviews: number; average_rating: number };
  reviews: PlayerReviewItem[];
}

function getAvatarUrl(url?: string | null): string {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) return url;
  const backendBase = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(
    /\/api\/?$/,
    ''
  );
  return `${backendBase}${url.startsWith('/') ? '' : '/'}${url}`;
}

function formatDateVi(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          aria-hidden="true"
          className={`h-3.5 w-3.5 ${
            value >= star - 0.25 ? 'fill-amber-400 text-amber-400' : 'text-gray-300'
          }`}
        />
      ))}
    </span>
  );
}

/**
 * Hồ sơ công khai của một người chơi: thông tin cơ bản, điểm uy tín,
 * đánh giá nhận được và form đánh giá dành cho người từng chơi chung kèo.
 */
export default function PlayerPublicProfilePage() {
  const { id } = useParams();
  const userId = Number(id);
  const { user } = useAuthStore();

  const [profile, setProfile] = useState<UserReputationData | null>(null);
  const [reviews, setReviews] = useState<PlayerReviewsData | null>(null);
  const [myMatches, setMyMatches] = useState<Match[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState(false);
  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const [reviewMatchId, setReviewMatchId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    if (!userId || Number.isNaN(userId)) {
      setError('Mã người chơi không hợp lệ.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    const [profileRes, reviewsRes, matchesRes] = await Promise.allSettled([
      reputationApi.getUserReputation(userId, 1, 20),
      reputationApi.getPlayerReviews(userId, 1, 20) as Promise<PlayerReviewsData>,
      fetchMatches({ myMatches: true }),
    ]);

    if (profileRes.status === 'fulfilled') {
      setProfile(profileRes.value);
    } else {
      const err = profileRes.reason as {
        response?: { status?: number; data?: { message?: string } };
      };
      setError(
        err.response?.status === 401
          ? 'Vui lòng đăng nhập để xem hồ sơ người chơi này.'
          : err.response?.data?.message || 'Không thể tải hồ sơ người chơi.'
      );
    }

    setReviews(reviewsRes.status === 'fulfilled' ? reviewsRes.value : null);
    setMyMatches(matchesRes.status === 'fulfilled' && Array.isArray(matchesRes.value) ? matchesRes.value : []);
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Các kèo mà tôi và người này từng tham gia chung (dùng để gắn đánh giá)
  const sharedMatches = useMemo(() => {
    if (!user) return [];
    return myMatches
      .filter((m) => (m.participants || []).some((p) => Number(p.userId) === userId))
      .sort((a, b) => (b.bookingDate || '').localeCompare(a.bookingDate || '') || b.id - a.id);
  }, [myMatches, userId, user]);

  const myReviewedMatchIds = useMemo(() => {
    if (!user || !reviews) return new Set<number>();
    return new Set(
      reviews.reviews
        .filter((r) => Number(r.reviewer_id) === Number(user.id) && r.match_id != null)
        .map((r) => Number(r.match_id))
    );
  }, [reviews, user]);

  const reviewableMatches = useMemo(
    () => sharedMatches.filter((m) => !myReviewedMatchIds.has(m.id)),
    [sharedMatches, myReviewedMatchIds]
  );

  useEffect(() => {
    setReviewMatchId((prev) => {
      if (prev && reviewableMatches.some((m) => m.id === prev)) return prev;
      return reviewableMatches[0]?.id ?? null;
    });
  }, [reviewableMatches]);

  if (loading) {
    return (
      <div className="max-w-[1100px] mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center text-sm font-semibold text-gray-400">
        Đang tải hồ sơ người chơi...
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="max-w-[1100px] mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
          <AlertTriangle className="h-7 w-7" aria-hidden="true" />
        </div>
        <p className="text-base font-bold text-gray-800">{error || 'Không tìm thấy người chơi.'}</p>
        <Link
          to="/matches"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0c2f68] text-white text-sm font-bold"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Về bảng tin cáp kèo
        </Link>
      </div>
    );
  }

  const player = profile.user;
  const displayName = player.full_name || 'Người chơi SportLink';
  const avatarUrl = player.avatar_url ? getAvatarUrl(player.avatar_url) : '';
  const score = Number(player.reputation_score ?? 5);
  const tierInfo = TIER_INFO[player.reputation_tier] || null;
  const totalReviews = Number(reviews?.stats.total_reviews ?? 0);
  const averageRating = Number(reviews?.stats.average_rating ?? 0);
  const history: ReputationHistoryItem[] = profile.history || [];
  const isSelf = user && Number(user.id) === userId;
  const selectedReviewMatch =
    reviewableMatches.find((m) => m.id === reviewMatchId) || reviewableMatches[0] || null;

  return (
    <div className="max-w-[1100px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-5">
      <Link
        to="/matches"
        className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-500 hover:text-blue-600"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Quay lại bảng tin cáp kèo
      </Link>

      {/* Thẻ hồ sơ */}
      <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-200/80 flex flex-col md:flex-row md:items-start justify-between gap-5">
        <div className="flex items-start gap-4">
          {avatarUrl && !avatarError ? (
            <img
              src={avatarUrl}
              alt={displayName}
              onError={() => setAvatarError(true)}
              className="w-20 h-20 rounded-2xl object-cover border border-gray-200"
            />
          ) : (
            <div className="w-20 h-20 rounded-2xl bg-[#0c2f68] text-white text-3xl font-bold flex items-center justify-center">
              {displayName.trim().charAt(0).toUpperCase()}
            </div>
          )}

          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl md:text-2xl font-extrabold text-gray-900">{displayName}</h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                <User className="h-3 w-3" aria-hidden="true" />
                Người chơi
              </span>
              {tierInfo && (
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${tierInfo.cls}`}
                >
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  {tierInfo.label}
                </span>
              )}
            </div>

            <p className="text-xs text-gray-500">
              Mã người chơi: <strong className="font-mono text-gray-700">#{player.user_id}</strong>
            </p>

            <p className="inline-flex flex-wrap items-center gap-1.5 text-xs md:text-sm text-gray-600">
              <Stars value={score} />
              <strong className="text-amber-600">{score.toFixed(1)}/5</strong>
              <span className="text-gray-400">điểm uy tín</span>
            </p>

            {player.restricted_until && (
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Tài khoản đang bị hạn chế đến {formatDateVi(player.restricted_until)}
              </p>
            )}
          </div>
        </div>

        <Link
          to="/matches"
          className="self-start inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
        >
          <CalendarDays className="h-4 w-4" aria-hidden="true" />
          Xem các kèo đang mở
        </Link>
      </div>

      {/* Chỉ số uy tín */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-2xl p-4 border border-gray-200/80">
          <p className="text-[11px] text-gray-500">Điểm uy tín hiện tại</p>
          <p className="text-lg font-bold text-amber-600">{score.toFixed(1)}/5</p>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-gray-200/80">
          <p className="text-[11px] text-blue-700">Lượt đánh giá từ người chơi</p>
          <p className="text-lg font-bold text-blue-700">{totalReviews} lượt</p>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-gray-200/80">
          <p className="text-[11px] text-emerald-700">Điểm đánh giá trung bình</p>
          <p className="text-lg font-bold text-emerald-700">
            {totalReviews > 0 ? `${averageRating.toFixed(1)}/5` : 'Chưa có'}
          </p>
        </div>
      </div>

      {/* Đánh giá người chơi này */}
      {!isSelf && (
        <div className="bg-white rounded-3xl p-5 border border-gray-200/80 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-bold text-gray-900">Đánh giá người chơi này</h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Đánh giá được gắn với kèo đấu mà hai bạn từng tham gia chung. Mỗi kèo chỉ đánh giá
                một lần.
              </p>

              {!user ? (
                <p className="text-xs text-gray-500 mt-2">
                  <Link to="/login" className="font-bold text-blue-600 hover:underline">
                    Đăng nhập
                  </Link>{' '}
                  để gửi đánh giá cho người chơi này.
                </p>
              ) : sharedMatches.length === 0 ? (
                <p className="text-xs text-amber-700 mt-2">
                  Bạn cần tham gia chung một kèo đấu với người này thì mới có thể đánh giá.
                </p>
              ) : reviewableMatches.length === 0 ? (
                <p className="text-xs text-emerald-700 mt-2">
                  Bạn đã đánh giá người chơi này ở tất cả các kèo từng chơi chung.
                </p>
              ) : null}
            </div>

            {user && reviewableMatches.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {reviewableMatches.length > 1 && (
                  <select
                    value={reviewMatchId ?? ''}
                    onChange={(e) => setReviewMatchId(Number(e.target.value))}
                    className="px-3 py-2 rounded-xl border border-gray-200 bg-gray-50 text-xs font-bold text-gray-700 cursor-pointer"
                  >
                    {reviewableMatches.map((m) => (
                      <option key={m.id} value={m.id}>
                        {formatDateVi(m.bookingDate)} • {m.sport} • #{m.id}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => setIsReviewOpen(true)}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-black hover:bg-gray-800 text-white text-xs font-bold transition cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  Viết đánh giá
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Đánh giá từ người chơi khác */}
        <div className="xl:col-span-2 bg-white rounded-3xl p-5 border border-gray-200/80 shadow-sm">
          <h2 className="text-sm font-bold text-gray-900 mb-3">
            Đánh giá từ người chơi khác ({totalReviews})
          </h2>

          {!reviews || reviews.reviews.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-300 bg-gray-50/60 p-8 text-center">
              <Star className="mx-auto h-7 w-7 text-gray-300" aria-hidden="true" />
              <p className="mt-3 text-sm font-bold text-gray-700">Chưa có đánh giá nào</p>
              <p className="mt-1 text-xs text-gray-500">
                Người chơi này chưa nhận được đánh giá từ các kèo đấu trước.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {reviews.reviews.map((review) => (
                <li
                  key={review.review_id}
                  className="rounded-2xl border border-gray-200/80 bg-white p-4"
                >
                  <div className="flex items-start gap-3">
                    <div className="h-9 w-9 shrink-0 rounded-full bg-gradient-to-tr from-gray-900 to-gray-700 text-white text-xs font-bold flex items-center justify-center overflow-hidden">
                      {review.reviewer_avatar ? (
                        <img
                          src={getAvatarUrl(review.reviewer_avatar)}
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
                          {formatDateVi(review.created_at)}
                        </span>
                        {review.match_id && (
                          <span className="text-[11px] font-mono text-gray-400">
                            #M-{review.match_id}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 mt-0.5">
                        <Stars value={review.rating} />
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
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Lịch sử điểm uy tín */}
        <div className="bg-white rounded-3xl p-5 border border-gray-200/80 shadow-sm">
          <h2 className="text-sm font-bold text-gray-900 mb-3">Biến động điểm uy tín</h2>

          {history.length === 0 ? (
            <p className="text-xs text-gray-500">Chưa có biến động điểm uy tín nào.</p>
          ) : (
            <ul className="space-y-2">
              {history.map((item) => (
                <li
                  key={item.history_id}
                  className="flex items-start justify-between gap-3 border-b border-gray-100 pb-2 last:border-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-gray-700">
                      {item.description || item.reason_code}
                    </p>
                    <p className="text-[11px] text-gray-400">
                      {new Date(item.created_at).toLocaleString('vi-VN')}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-xs font-bold ${
                      Number(item.delta) >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {Number(item.delta) > 0 ? '+' : ''}
                    {Number(item.delta).toFixed(1)} <AppIcon icon={ArrowLeft} className="rotate-180" />{' '}
                    {Number(item.score_after).toFixed(1)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {user && !isSelf && selectedReviewMatch && (
        <ReviewFormModal
          isOpen={isReviewOpen}
          onClose={() => setIsReviewOpen(false)}
          title="Đánh giá người chơi"
          subtitle={`${displayName} • Kèo ${formatDateVi(selectedReviewMatch.bookingDate)} #M-${selectedReviewMatch.id}`}
          quickTags={PLAYER_REVIEW_TAGS}
          defaultRating={5}
          commentPlaceholder="Thái độ thi đấu, đúng giờ, tinh thần đồng đội..."
          submitLabel="Gửi đánh giá"
          onSubmit={async (values) => {
            await reputationApi.createPlayerReview({
              matchId: selectedReviewMatch.id,
              targetUserId: userId,
              rating: values.rating,
              tags: values.tags,
              comment: values.comment,
            });
            await loadData();
          }}
        />
      )}
    </div>
  );
}
