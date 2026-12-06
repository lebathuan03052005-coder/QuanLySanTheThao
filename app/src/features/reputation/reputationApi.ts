import api from '../../shared/lib/axios';

export type ReputationTier = 'EXCELLENT' | 'GOOD' | 'WARNING' | 'RESTRICTED';

export interface ReputationHistoryItem {
  history_id: number;
  delta: number;
  score_after: number;
  reason_code: string;
  description: string;
  reference_type: string | null;
  reference_id: number | null;
  created_at: string;
}

export interface UserReputationData {
  user: {
    user_id: number;
    full_name: string;
    avatar_url: string | null;
    reputation_score: number;
    reputation_tier: ReputationTier;
    restricted_until: string | null;
  };
  history: ReputationHistoryItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
  };
}

export interface FacilityReviewItem {
  review_id: number;
  rating: number;
  tags: string[];
  comment: string | null;
  created_at: string;
  updated_at: string | null;
  reviewer_id: number;
  reviewer_name: string;
  reviewer_avatar: string | null;
}

export interface FacilityReviewsData {
  stats: { total_reviews: number; average_rating: number };
  reviews: FacilityReviewItem[];
  pagination: { page: number; limit: number; total: number };
}

export const reputationApi = {
  getMyReputation: async (page = 1, limit = 20): Promise<UserReputationData> => {
    const res = await api.get('/reputation/me', { params: { page, limit } });
    return res.data.data;
  },

  getUserReputation: async (userId: number, page = 1, limit = 20): Promise<UserReputationData> => {
    const res = await api.get(`/reputation/users/${userId}`, { params: { page, limit } });
    return res.data.data;
  },

  createPlayerReview: async (payload: {
    matchId: number;
    targetUserId: number;
    rating: number;
    tags?: string[];
    comment?: string;
  }) => {
    const res = await api.post('/reputation/reviews', payload);
    return res.data;
  },

  getPlayerReviews: async (userId: number, page = 1, limit = 20) => {
    const res = await api.get(`/reputation/reviews/users/${userId}`, { params: { page, limit } });
    return res.data.data;
  },

  getFacilityReviews: async (facilityId: number, page = 1, limit = 20): Promise<FacilityReviewsData> => {
    const res = await api.get(`/reputation/reviews/facilities/${facilityId}`, { params: { page, limit } });
    return res.data.data;
  },

  createFacilityReview: async (payload: {
    facilityId: number;
    rating: number;
    tags?: string[];
    comment?: string;
  }) => {
    const res = await api.post('/reputation/reviews/facilities', payload);
    return res.data;
  },

  createViolationReport: async (payload: {
    reportedUserId: number;
    referenceType?: string;
    referenceId?: number;
    category: 'NO_SHOW' | 'UNSPORTSMANLIKE' | 'HARASSMENT' | 'DAMAGE_FACILITY' | 'OTHER';
    description?: string;
  }) => {
    const res = await api.post('/reputation/reports', payload);
    return res.data;
  },
};
