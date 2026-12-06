import React from 'react';
import type { ReputationTier } from './reputationApi';
import AppIcon from '../../shared/components/AppIcon';
import { Star } from 'lucide-react';

interface ReputationBadgeProps {
  score: number;
  tier?: ReputationTier;
  onClick?: () => void;
}

const TIER_STYLES: Record<ReputationTier, { label: string; className: string }> = {
  EXCELLENT: {
    label: 'Rất uy tín',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  GOOD: {
    label: 'Uy tín tốt',
    className: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  WARNING: {
    label: 'Cảnh báo',
    className: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  RESTRICTED: {
    label: 'Hạn chế',
    className: 'bg-red-50 text-red-700 border-red-200',
  },
};

function inferTier(score: number): ReputationTier {
  if (score >= 4.5) return 'EXCELLENT';
  if (score >= 3.5) return 'GOOD';
  if (score >= 2.0) return 'WARNING';
  return 'RESTRICTED';
}

export const ReputationBadge: React.FC<ReputationBadgeProps> = ({ score, tier, onClick }) => {
  const resolvedTier = tier || inferTier(score);
  const style = TIER_STYLES[resolvedTier] || TIER_STYLES.GOOD;

  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition ${style.className} ${
        onClick ? 'cursor-pointer hover:opacity-85' : 'cursor-default'
      }`}
      title={`Điểm uy tín: ${score.toFixed(1)}/5.0 (${style.label})`}
    >
      <span><AppIcon icon={Star} /> {score.toFixed(1)}</span>
      <span>•</span>
      <span>{style.label}</span>
    </button>
  );
};
