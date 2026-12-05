import React, { useEffect, useState } from 'react';
import { reputationApi, type UserReputationData } from './reputationApi';
import { ReputationBadge } from './ReputationBadge';

interface ReputationHistoryPanelProps {
  userId?: number; // Nếu không truyền, lấy của user hiện tại (/me)
}

export const ReputationHistoryPanel: React.FC<ReputationHistoryPanelProps> = ({ userId }) => {
  const [data, setData] = useState<UserReputationData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const fetchPromise = userId
      ? reputationApi.getUserReputation(userId)
      : reputationApi.getMyReputation();

    fetchPromise
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.response?.data?.message || 'Không thể tải lịch sử uy tín.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (loading) {
    return <div className="p-4 text-sm text-gray-500">Đang tải thông tin uy tín...</div>;
  }

  if (error || !data) {
    return <div className="p-4 text-sm text-red-600">{error || 'Không có dữ liệu.'}</div>;
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-gray-900">Điểm uy tín & Lịch sử</h3>
          <p className="text-xs text-gray-500">
            Cập nhật tự động dựa trên lịch sử đặt sân và đánh giá từ cộng đồng
          </p>
        </div>
        <ReputationBadge
          score={Number(data.user.reputation_score)}
          tier={data.user.reputation_tier}
        />
      </div>

      {data.user.restricted_until && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
          Tài khoản đang bị hạn chế đặt sân đến{' '}
          <strong>{new Date(data.user.restricted_until).toLocaleString('vi-VN')}</strong> do điểm
          uy tín thấp.
        </div>
      )}

      {data.history.length === 0 ? (
        <div className="text-sm text-gray-500 py-6 text-center">
          Chưa có biến động điểm uy tín nào.
        </div>
      ) : (
        <div className="divide-y divide-gray-100">
          {data.history.map((item) => {
            const isPositive = item.delta >= 0;
            return (
              <div key={item.history_id} className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-gray-800">{item.description || item.reason_code}</p>
                  <p className="text-xs text-gray-400">
                    {new Date(item.created_at).toLocaleString('vi-VN')}
                  </p>
                </div>
                <div className="text-right">
                  <span
                    className={`text-sm font-semibold ${
                      isPositive ? 'text-emerald-600' : 'text-red-600'
                    }`}
                  >
                    {isPositive ? `+${item.delta.toFixed(1)}` : item.delta.toFixed(1)}
                  </span>
                  <p className="text-xs text-gray-400">Còn {Number(item.score_after).toFixed(1)}</p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
