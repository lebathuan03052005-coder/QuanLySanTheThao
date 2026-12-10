import api from '../../shared/lib/axios';

export interface MatchParticipant {
  participantId: number;
  matchId: number;
  userId: number;
  fullName: string;
  phone?: string | null;
  avatarUrl?: string | null;
  reputationScore?: number;
  teamSide: 'TEAM_A' | 'TEAM_B' | string;
  role: 'HOST' | 'PLAYER' | 'OPPONENT_CAPTAIN' | string;
  slotsCount: number;
  joinStatus: 'JOINED' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'LEFT' | string;
  joinNote?: string | null;
  paymentStatus?: string;
  amountToPay?: number | null;
  joinedAt?: string;
}

export interface Match {
  id: number;
  title?: string;
  description?: string;
  hostId: number;
  hostName?: string | null;
  hostPhone?: string | null;
  hostAvatar?: string | null;
  hostReputation?: number;
  sportId?: number;
  sport: string;
  courtId: number | null;
  courtName?: string | null;
  facilityId?: number | null;
  facilityName?: string | null;
  facilityAddress?: string | null;
  bookingDate?: string;
  startClock?: string;
  endClock?: string;
  matchDate: string;
  endTime?: string | null;
  slots: number;
  maxPlayers?: number;
  currentPlayers?: number;
  matchType?: 'FIND_PLAYER' | 'FIND_OPPONENT' | string;
  teamName?: string | null;
  opponentTeamName?: string | null;
  level?: string | null;
  costSplitType?: 'EQUAL' | '50_50' | '70_30' | 'HOST_FREE' | string;
  totalCourtCost?: number | null;
  estimatedCostPerPerson?: number | null;
  holdMinutes?: number;
  status: 'open' | 'full' | 'confirmed' | 'cancelled' | 'expired' | string;
  cancelReason?: string | null;
  bookingId?: number | null;
  bookingStatus?: 'HOLD' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED' | string | null;
  holdExpiresAt?: string | null;
  holdRemainingSeconds?: number;
  isHost?: boolean;
  isJoined?: boolean;
  participants?: MatchParticipant[];
  /** Phí hủy suất sát giờ (50% giá trị suất) khi rời kèo đã chốt trong vòng 90 phút */
  leaveFee?: number;
  leaveFeeTransactionId?: number | null;
  minutesUntilStart?: number | null;
}

export interface AvailableMatchCourt {
  courtId: number;
  courtName: string;
  sportId: number;
  sportName: string;
  facilityId: number | null;
  facilityName: string;
  facilityAddress: string;
  capacity: number;
  totalPrice: number;
  estimatedCostPerPerson: number;
  costPerTeam: number;
  isAvailable: boolean;
  conflictReason: string | null;
}

export interface AvailableMatchCourtsResponse {
  date: string;
  startTime: string;
  endTime: string;
  totalCourts: number;
  availableCount: number;
  courts: AvailableMatchCourt[];
}

export interface MatchFilterParams {
  status?: string;
  matchType?: string;
  sportId?: string | number;
  sport?: string;
  facilityId?: string | number;
  level?: string;
  date?: string;
  maxCost?: number;
  keyword?: string;
  myMatches?: boolean;
}

export interface CreateMatchPayload {
  title?: string;
  description?: string;
  matchType: 'FIND_PLAYER' | 'FIND_OPPONENT';
  sportId: number;
  courtId?: number | null;
  facilityId?: number | null;
  bookingDate: string;
  startClock: string;
  endClock: string;
  maxPlayers: number;
  initialPlayers?: number;
  teamName?: string;
  level?: string;
  costSplitType?: 'EQUAL' | '50_50' | '70_30' | 'HOST_FREE';
  estimatedCostPerPerson?: number | null;
  contactPhone?: string;
  holdMinutes?: number;
  autoHoldCourt?: boolean;
}

/**
 * [S4-02] Lấy bảng tin kèo đấu với bộ lọc đa chiều và tìm kiếm.
 */
export async function fetchMatches(params?: MatchFilterParams): Promise<Match[]> {
  const res = await api.get('/matches', { params });
  return res.data.data || [];
}

/**
 * Lấy chi tiết một kèo đấu kèm danh sách người chơi & thông tin giữ sân.
 */
export async function fetchMatchById(id: number): Promise<Match> {
  const res = await api.get(`/matches/${id}`);
  return res.data.data;
}

/**
 * [S4-04] Kiểm tra danh sách sân trống & tự động báo giá chia tiền theo khung giờ dự kiến tạo kèo.
 */
export async function fetchAvailableCourtsForMatch(params: {
  sportId?: number | string;
  facilityId?: number | string;
  date: string;
  startTime: string;
  endTime: string;
  maxPlayers?: number;
}): Promise<AvailableMatchCourtsResponse> {
  const res = await api.get('/matches/available-courts', { params });
  return res.data.data;
}

/**
 * [S4-01 & S4-04] Tạo kèo mới (Thiếu người / Tìm đối thủ) và tự động giữ sân (HOLD).
 */
export async function createMatch(data: CreateMatchPayload): Promise<{
  match: Match;
  message: string;
}> {
  const res = await api.post('/matches', data, {
    headers: { 'X-Skip-Confirm': '1' },
  });
  return {
    match: res.data.data,
    message: res.data.message || 'Tạo kèo thành công!',
  };
}

/**
 * [S4-05 / TC03] Tham gia kèo đấu / Nhận kèo đối thủ.
 */
export async function joinMatch(
  matchId: number,
  payload?: {
    slotsCount?: number;
    teamSide?: 'TEAM_A' | 'TEAM_B';
    opponentTeamName?: string;
    note?: string;
  }
): Promise<{
  message: string;
  match?: Match;
  autoConfirmedBookingId?: number | null;
}> {
  const res = await api.post(`/matches/${matchId}/join`, payload || {}, {
    headers: { 'X-Skip-Confirm': '1' },
  });
  return {
    message: res.data.message || 'Tham gia kèo thành công!',
    match: res.data.data?.match,
    autoConfirmedBookingId: res.data.data?.autoConfirmedBookingId,
  };
}

/**
 * Rời kèo đấu. Kèo đã chốt mà rời trong vòng 90 phút trước giờ đá sẽ bị tính 50% giá trị suất.
 */
export async function leaveMatch(matchId: number): Promise<Match> {
  const res = await api.post(`/matches/${matchId}/leave`, undefined, {
    headers: { 'X-Skip-Confirm': '1' },
  });
  return res.data.data;
}

/**
 * Phí hủy suất sát giờ (50% giá trị suất) mà người chơi còn nợ chủ kèo.
 */
export interface PenaltyItem {
  transaction_id: number;
  match_id: number | null;
  amount: number;
  status: 'PENDING' | 'SUCCESS' | string;
  payment_method: string;
  order_code: string;
  note?: string | null;
  created_at?: string;
  updated_at?: string;
  match_status?: string | null;
  booking_date?: string | null;
  start_clock?: string | null;
  end_clock?: string | null;
  court_name?: string | null;
  sport_name?: string | null;
  host_id?: number | null;
  host_name?: string | null;
  host_phone?: string | null;
}

/**
 * Lấy danh sách phí hủy sát giờ của người chơi đang đăng nhập.
 */
export async function fetchMyPenalties(): Promise<PenaltyItem[]> {
  const res = await api.get('/matches/penalties');
  return res.data.data || [];
}

/**
 * Ghi nhận người chơi đã trả phí hủy sát giờ trực tiếp cho chủ kèo.
 * Đây là ghi nhận thủ công, không đi qua cổng thanh toán.
 */
export async function payPenalty(
  transactionId: number
): Promise<{ message: string; penalty: PenaltyItem }> {
  const res = await api.post(
    `/matches/penalties/${transactionId}/pay`,
    {},
    { headers: { 'X-Skip-Confirm': '1' } }
  );
  return {
    message: res.data.message || 'Đã ghi nhận bạn trả phí trực tiếp cho chủ kèo.',
    penalty: res.data.data?.penalty,
  };
}

/**
 * [S4-07] Chủ kèo hủy kèo đấu và giải phóng sân ngay lập tức.
 */
export async function cancelMatch(
  matchId: number,
  reason?: string
): Promise<{
  message: string;
  releasedBookingId?: number | null;
}> {
  const res = await api.post(
    `/matches/${matchId}/cancel`,
    { reason },
    { headers: { 'X-Skip-Confirm': '1' } }
  );
  return {
    message: res.data.message || 'Đã hủy kèo đấu và giải phóng sân.',
    releasedBookingId: res.data.data?.releasedBookingId,
  };
}

/* ============================================================================
 * [5.1] YÊU CẦU THAM GIA KÈO — CHỦ KÈO DUYỆT / TỪ CHỐI
 * ========================================================================== */

export type MatchJoinRequestStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'EXPIRED';

export interface MatchJoinRequest {
  requestId: number;
  matchId: number;
  userId: number;
  status: MatchJoinRequestStatus;
  note: string;
  responseNote: string;
  respondedBy: number | null;
  respondedAt: string | null;
  createdAt: string | null;
  fullName?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
  phone?: string | null;
  reputationScore?: number | null;
  reputationTier?: string | null;
}

/** Người chơi gửi yêu cầu tham gia kèo đấu (chờ chủ kèo duyệt). */
export async function requestJoinMatchApi(
  matchId: number,
  payload: { note?: string } = {},
): Promise<{ message: string; data: MatchJoinRequest }> {
  const res = await api.post(`/matches/${matchId}/join-requests`, payload, {
    headers: { 'X-Skip-Confirm': '1' },
  });
  return res.data;
}

/** Chủ kèo xem danh sách yêu cầu tham gia của kèo. */
export async function fetchMatchJoinRequests(
  matchId: number,
): Promise<{ pendingCount: number; requests: MatchJoinRequest[] }> {
  const res = await api.get(`/matches/${matchId}/join-requests`);
  return res.data.data;
}

/** Người chơi xem trạng thái yêu cầu tham gia của chính mình trong kèo. */
export async function fetchMyMatchJoinRequest(
  matchId: number,
): Promise<MatchJoinRequest | null> {
  const res = await api.get(`/matches/${matchId}/join-requests/me`);
  return res.data.data;
}

/** Chủ kèo duyệt hoặc từ chối một yêu cầu tham gia. */
export async function respondMatchJoinRequest(
  matchId: number,
  requestId: number,
  action: 'approve' | 'reject',
  note?: string,
): Promise<{ message: string; data: { requestId: number; status: string } }> {
  const res = await api.patch(
    `/matches/${matchId}/join-requests/${requestId}`,
    { action, note },
    { headers: { 'X-Skip-Confirm': '1' } },
  );
  return res.data;
}
