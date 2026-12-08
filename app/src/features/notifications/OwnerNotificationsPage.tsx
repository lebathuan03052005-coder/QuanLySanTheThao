import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useNotificationStore } from '../../shared/stores/notificationStore';
import { useAuthStore } from '../../shared/stores/authStore';
import { formatDate, formatNotificationTime } from '../../shared/utils/format';
import {
  resolveNotificationLink,
  type NotificationItem,
  type NotificationType,
} from './notification.api';

type FilterMode = 'all' | 'unread';

function getTypeStyle(type: NotificationType) {
  switch (type) {
    case 'BOOKING':
    case 'PAYMENT':
      return {
        bg: 'bg-emerald-50 text-emerald-600',
        icon: (
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        ),
      };
    case 'MATCH':
      return {
        bg: 'bg-violet-50 text-violet-600',
        icon: (
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"
            />
          </svg>
        ),
      };
    case 'TEAM':
      return {
        bg: 'bg-amber-50 text-amber-600',
        icon: (
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
            />
          </svg>
        ),
      };
    default:
      return {
        bg: 'bg-slate-100 text-slate-500',
        icon: (
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
            />
          </svg>
        ),
      };
  }
}

/** Rút số tiền & cổng thanh toán ra khỏi nội dung thông báo để hiển thị riêng bên phải. */
function extractPaymentMeta(content: string): { amount: string | null; method: string | null } {
  const text = content || '';
  const amountMatch = text.match(/(\d[\d.,]*)\s*(?:đ|₫|vnd)\b/i);
  const methodMatch = text.match(/qua\s+([A-Za-z][A-Za-z0-9_-]*)/i);
  return {
    amount: amountMatch ? `${amountMatch[1]}đ` : null,
    method: methodMatch ? methodMatch[1].toUpperCase() : null,
  };
}

/** Nhãn nhóm theo ngày: Hôm nay / Hôm qua / dd/mm/yyyy. */
function getDayKey(item: NotificationItem): string {
  const date = new Date(item.created_at);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function getDayLabel(item: NotificationItem): string {
  const date = new Date(item.created_at);
  if (Number.isNaN(date.getTime())) return 'Khác';
  const now = new Date();
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (diffDays === 0) return 'Hôm nay';
  if (diffDays === 1) return 'Hôm qua';
  return formatDate(date, false);
}

export default function OwnerNotificationsPage() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const { notifications, unreadCount, total, loading, loadNotifications, markAsRead, markAllAsRead } =
    useNotificationStore();
  const [filterMode, setFilterMode] = useState<FilterMode>('all');

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  const filteredList = useMemo(
    () => (filterMode === 'unread' ? notifications.filter((n) => !n.is_read) : notifications),
    [notifications, filterMode]
  );

  const groupedList = useMemo(() => {
    const groups: { key: string; label: string; items: NotificationItem[] }[] = [];
    filteredList.forEach((item) => {
      const key = getDayKey(item);
      const last = groups[groups.length - 1];
      if (last && last.key === key) {
        last.items.push(item);
      } else {
        groups.push({ key, label: getDayLabel(item), items: [item] });
      }
    });
    return groups;
  }, [filteredList]);

  function handleItemClick(item: NotificationItem) {
    const targetUrl = resolveNotificationLink(item, user?.role);
    if (!item.is_read) {
      void markAsRead(item.notification_id);
    }
    if (targetUrl) {
      navigate(targetUrl);
    }
  }

  return (
    <section className="flex-1 flex flex-col bg-white rounded-3xl border border-slate-200/70 shadow-sm overflow-hidden">
      {/* Header */}
      <div className="px-6 md:px-8 pt-7 pb-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-[#1b2340] tracking-tight">Thông báo</h1>
            <p className="text-[13px] text-slate-500 mt-1">
              Bạn sẽ nhận được thông báo của chủ sân.
            </p>
          </div>
          <button
            type="button"
            onClick={() => markAllAsRead()}
            disabled={unreadCount === 0}
            className="shrink-0 inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 text-[13px] font-semibold text-[#1b2340] hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" d="M2 13l4 4L14 9" />
              <path strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" d="M9 13l4 4L21 9" />
            </svg>
            Đọc tất cả
          </button>
        </div>

        {/* Filter tabs */}
        <div className="flex items-center gap-2 mt-5">
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className={`px-4 py-2 rounded-lg text-[13px] transition-colors cursor-pointer ${
              filterMode === 'all'
                ? 'bg-[#e6ebf9] text-[#1b2340] font-semibold'
                : 'text-slate-500 hover:bg-slate-50 font-medium'
            }`}
          >
            Tất cả{total > 0 ? ` (${total})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('unread')}
            className={`px-4 py-2 rounded-lg text-[13px] transition-colors cursor-pointer ${
              filterMode === 'unread'
                ? 'bg-[#e6ebf9] text-[#1b2340] font-semibold'
                : 'text-slate-500 hover:bg-slate-50 font-medium'
            }`}
          >
            Chưa đọc ({unreadCount})
          </button>
        </div>
      </div>

      {/* Danh sách thông báo */}
      <div className="flex-1 px-6 md:px-8 pb-4 overflow-y-auto">
        {loading && notifications.length === 0 ? (
          <div className="py-16 text-center text-sm text-slate-400">Đang tải thông báo...</div>
        ) : groupedList.length === 0 ? (
          <div className="py-16 text-center text-sm text-slate-500">
            {filterMode === 'unread' ? 'Không có thông báo chưa đọc.' : 'Bạn chưa có thông báo nào.'}
          </div>
        ) : (
          groupedList.map((group) => (
            <div key={group.key} className="mt-4 first:mt-0">
              <h2 className="text-[12px] font-semibold text-slate-400 uppercase tracking-wide mb-2.5">
                {group.label}
              </h2>
              <div className="flex flex-col gap-2">
                {group.items.map((item) => {
                  const style = getTypeStyle(item.type);
                  const { amount, method } = extractPaymentMeta(item.content);
                  const targetUrl = resolveNotificationLink(item, user?.role);
                  return (
                    <button
                      key={item.notification_id}
                      type="button"
                      onClick={() => handleItemClick(item)}
                      title={targetUrl ? 'Bấm để mở nơi phát sinh thông báo' : undefined}
                      className={`w-full text-left flex items-start gap-3.5 px-4 py-3.5 rounded-2xl border transition-colors cursor-pointer ${
                        !item.is_read
                          ? 'bg-[#f5f8ff] border-[#dbe6fb] hover:bg-[#eff4ff]'
                          : 'bg-white border-slate-100 hover:bg-slate-50/80'
                      }`}
                    >
                      <span
                        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${style.bg}`}
                      >
                        {style.icon}
                      </span>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          {!item.is_read && (
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                          )}
                          <h3
                            className={`text-sm truncate ${
                              !item.is_read ? 'font-bold' : 'font-semibold'
                            } text-[#1b2340]`}
                          >
                            {item.title}
                          </h3>
                        </div>
                        <p className="text-xs leading-relaxed text-slate-500 mt-1 line-clamp-2">
                          {item.content}
                        </p>
                      </div>

                      {/* Số tiền & thời gian */}
                      <div className="shrink-0 text-right ml-2 hidden sm:block">
                        {amount && (
                          <>
                            <div className="text-sm font-bold text-[#1b2340]">{amount}</div>
                            {method && (
                              <div className="text-[11px] text-slate-400 mt-0.5">qua {method}</div>
                            )}
                          </>
                        )}
                        <div className={`text-[11px] text-slate-400 ${amount ? 'mt-2' : ''}`}>
                          {formatNotificationTime(item.seconds_ago, item.created_at)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Footer */}
      {filteredList.length > 0 && (
        <div className="px-6 md:px-8 py-4 text-center text-[12px] text-slate-400 border-t border-slate-100">
          Bạn đã xem hết thông báo
        </div>
      )}
    </section>
  );
}
