import React, { useState } from 'react';
import { reputationApi } from './reputationApi';
import AppIcon from '../../shared/components/AppIcon';
import { X } from 'lucide-react';

const CATEGORIES = [
  { value: 'NO_SHOW', label: 'Không đến sân (No-show)' },
  { value: 'UNSPORTSMANLIKE', label: 'Thái độ thiếu tinh thần thể thao' },
  { value: 'HARASSMENT', label: 'Quấy rối / Xúc phạm người khác' },
  { value: 'DAMAGE_FACILITY', label: 'Làm hư hại cơ sở vật chất' },
  { value: 'OTHER', label: 'Vi phạm khác' },
] as const;

interface ViolationReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  reportedUserId: number;
  reportedUserName: string;
  referenceType?: string;
  referenceId?: number;
  onSuccess?: () => void;
}

export const ViolationReportModal: React.FC<ViolationReportModalProps> = ({
  isOpen,
  onClose,
  reportedUserId,
  reportedUserName,
  referenceType,
  referenceId,
  onSuccess,
}) => {
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]['value']>('UNSPORTSMANLIKE');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await reputationApi.createViolationReport({
        reportedUserId,
        referenceType,
        referenceId,
        category,
        description,
      });
      onSuccess?.();
      onClose();
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Không thể gửi báo cáo.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold text-gray-900">
            Báo cáo vi phạm: {reportedUserName}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-sm"
          >
            <AppIcon icon={X} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Loại vi phạm
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as any)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
            >
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Mô tả chi tiết
            </label>
            <textarea
              rows={3}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Mô tả hành vi vi phạm..."
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
            />
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-gray-200 text-sm text-gray-700 hover:bg-gray-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-50"
            >
              {submitting ? 'Đang gửi...' : 'Gửi báo cáo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
