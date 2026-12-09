import api from '../../shared/lib/axios';

export interface TeamTierInfo {
  code: 'LEGEND' | 'DIAMOND' | 'GOLD' | 'SILVER' | 'BRONZE' | string;
  name: string;
  minPoints: number;
  color: string;
}

export interface TeamSummary {
  teamId: number;
  teamName: string;
  sportId: number;
  sportName: string;
  captainId: number;
  captainName: string;
  captainAvatar?: string | null;
  level: string;
  points: number;
  challengePoints: number;
  matchesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  winStreak: number;
  winRate: number;
  tier: TeamTierInfo;
  inviteCode: string;
  description: string;
  homeArea: string;
  logoUrl?: string | null;
  maxMembers: number;
  memberCount: number;
  myRole: 'CAPTAIN' | 'VICE_CAPTAIN' | 'MEMBER' | null;
  isMember: boolean;
  createdAt: string;
}

export interface TeamMemberItem {
  memberId: number;
  userId: number;
  fullName: string;
  email: string;
  phone?: string;
  avatarUrl?: string | null;
  reputationScore: number;
  role: 'CAPTAIN' | 'VICE_CAPTAIN' | 'MEMBER';
  jerseyNumber?: number | null;
  position?: string;
  joinedAt: string;
}

export interface TeamPendingInvitation {
  invitationId: number;
  inviteeUserId?: number | null;
  inviteeName: string;
  inviteeEmail?: string | null;
  inviteePhone?: string | null;
  inviterName?: string | null;
  message: string;
  status: string;
  createdAt: string;
}

export interface TeamRankingHistoryItem {
  historyId: number;
  resultId: number;
  opponentTeamId: number;
  opponentName: string;
  outcome: 'WIN' | 'DRAW' | 'LOSS';
  scoreDisplay: string;
  matchType: 'FRIENDLY' | 'RANKED' | 'CHALLENGE' | string;
  pointsBefore: number;
  eloDelta: number;
  challengeBonus: number;
  totalDelta: number;
  pointsAfter: number;
  formulaSummary: string;
  createdAt: string;
}

export interface TeamDetail extends TeamSummary {
  members: TeamMemberItem[];
  pendingInvitations: TeamPendingInvitation[];
  rankingHistory: TeamRankingHistoryItem[];
}

export interface MyInvitationItem {
  invitationId: number;
  teamId: number;
  teamName: string;
  sportName: string;
  level: string;
  points: number;
  inviterName: string;
  message: string;
  status: string;
  createdAt: string;
}

export interface InvitableUser {
  userId: number;
  fullName: string;
  email: string;
  phone: string;
  avatarUrl?: string | null;
  reputationScore: number;
}

export interface ChallengeItem {
  challengeId: number;
  challengerTeamId: number;
  challengerName: string;
  challengerPoints: number;
  opponentTeamId: number;
  opponentName: string;
  opponentPoints: number;
  sportId: number;
  sportName: string;
  courtId?: number | null;
  courtName?: string | null;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  locationNote: string;
  message: string;
  stakePoints: number;
  challengeType: string;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED' | 'SCORE_SUBMITTED' | 'DISPUTED' | 'COMPLETED';
  canRespondAsOpponent: boolean;
  canCancelAsChallenger: boolean;
  result?: {
    resultId: number;
    teamAScore: number | null;
    teamBScore: number | null;
    status: string;
    submittedByTeamId: number | null;
    confirmedByTeamId: number | null;
    disputeReason?: string | null;
    counterTeamAScore?: number | null;
    counterTeamBScore?: number | null;
    teamAPointsDelta?: number | null;
    teamBPointsDelta?: number | null;
    challengeBonusA?: number;
    challengeBonusB?: number;
  } | null;
  createdAt: string;
}

export interface MatchResultItem {
  resultId: number;
  challengeId?: number | null;
  matchId?: number | null;
  sportId: number;
  sportName: string;
  matchType: 'FRIENDLY' | 'RANKED' | 'CHALLENGE' | string;
  stakePoints: number;
  teamAId: number;
  teamAName: string;
  teamBId: number;
  teamBName: string;
  teamAScore: number | null;
  teamBScore: number | null;
  submittedByTeamId: number | null;
  submittedByName?: string | null;
  submittedAt?: string | null;
  confirmedByTeamId?: number | null;
  confirmedByName?: string | null;
  confirmedAt?: string | null;
  disputeReason?: string | null;
  counterTeamAScore?: number | null;
  counterTeamBScore?: number | null;
  status: 'PENDING_SCORE' | 'AWAITING_CONFIRMATION' | 'DISPUTED' | 'CONFIRMED';
  teamAPointsBefore?: number | null;
  teamBPointsBefore?: number | null;
  teamAPointsDelta?: number | null;
  teamBPointsDelta?: number | null;
  teamAPointsAfter?: number | null;
  teamBPointsAfter?: number | null;
  challengeBonusA: number;
  challengeBonusB: number;
  winnerTeamId?: number | null;
  note: string;
  matchDate: string;
  canConfirmAsOpponent: boolean;
  canResolveDispute: boolean;
  createdAt: string;
}

export interface LeaderboardEntry extends TeamSummary {
  rank: number;
  recentForm: ('W' | 'D' | 'L')[];
}

export interface RankingFormulaConfig {
  initialPoints: number;
  minFloorPoints: number;
  minWinnerEloGain: number;
  kFactors: { FRIENDLY: number; RANKED: number; CHALLENGE: number };
  goalDiffMultipliers: { label: string; maxDiff: number | null; multiplier: number }[];
  challengeBonus: {
    defaultStakePoints: number;
    minStakePoints: number;
    maxStakePoints: number;
    upsetBonusRate: number;
    loserPenaltyRate: number;
    drawSpiritRate: number;
  };
  tiers: TeamTierInfo[];
}

export interface RankingPreviewResult {
  matchType: string;
  kFactor: number;
  goalDiffMultiplier: number;
  expectedA: number;
  expectedB: number;
  isUpsetWin: boolean;
  stakePoints: number;
  formulaSummary: string;
  teamA: {
    outcome: 'WIN' | 'DRAW' | 'LOSS';
    pointsBefore: number;
    eloDelta: number;
    challengeBonus: number;
    totalDelta: number;
    pointsAfter: number;
    tierAfter: TeamTierInfo;
  };
  teamB: {
    outcome: 'WIN' | 'DRAW' | 'LOSS';
    pointsBefore: number;
    eloDelta: number;
    challengeBonus: number;
    totalDelta: number;
    pointsAfter: number;
    tierAfter: TeamTierInfo;
  };
}

// ====================== Teams API (S4-08) ======================

export async function getTeamsApi(params?: {
  sportId?: string | number;
  level?: string;
  search?: string;
  mine?: boolean;
}): Promise<TeamSummary[]> {
  const res = await api.get('/teams', { params });
  return res.data.data || [];
}

export async function getTeamDetailApi(teamId: number): Promise<TeamDetail> {
  const res = await api.get(`/teams/${teamId}`);
  return res.data.data;
}

export async function createTeamApi(payload: {
  teamName: string;
  sportId: number;
  level?: string;
  description?: string;
  homeArea?: string;
  maxMembers?: number;
}) {
  const res = await api.post('/teams', payload);
  return res.data;
}

export async function updateTeamApi(
  teamId: number,
  payload: {
    teamName?: string;
    level?: string;
    description?: string;
    homeArea?: string;
    maxMembers?: number;
  }
) {
  const res = await api.put(`/teams/${teamId}`, payload);
  return res.data;
}

export async function joinTeamByCodeApi(inviteCode: string) {
  const res = await api.post('/teams/join-by-code', { inviteCode });
  return res.data;
}

export async function searchInvitableUsersApi(q: string, teamId?: number): Promise<InvitableUser[]> {
  const res = await api.get('/teams/users/search', { params: { q, teamId } });
  return res.data.data || [];
}

export async function inviteMemberToTeamApi(
  teamId: number,
  payload: { userId?: number; identifier?: string; message?: string }
) {
  const res = await api.post(`/teams/${teamId}/invitations`, payload);
  return res.data;
}

export async function getMyTeamInvitationsApi(): Promise<MyInvitationItem[]> {
  const res = await api.get('/teams/invitations/mine');
  return res.data.data || [];
}

export async function respondTeamInvitationApi(
  invitationId: number,
  action: 'ACCEPT' | 'REJECT'
) {
  const res = await api.post(`/teams/invitations/${invitationId}/respond`, { action });
  return res.data;
}

export async function updateTeamMemberRoleApi(
  teamId: number,
  userId: number,
  role: 'CAPTAIN' | 'VICE_CAPTAIN' | 'MEMBER'
) {
  const res = await api.patch(`/teams/${teamId}/members/${userId}/role`, { role });
  return res.data;
}

export async function removeTeamMemberApi(teamId: number, userId: number) {
  const res = await api.delete(`/teams/${teamId}/members/${userId}`);
  return res.data;
}

// ====================== Leaderboard & Formula API (S4-10 TC05) ======================

export async function getLeaderboardApi(params?: {
  sportId?: string | number;
  level?: string;
  search?: string;
}): Promise<{ formula: RankingFormulaConfig; totalTeams: number; leaderboard: LeaderboardEntry[] }> {
  const res = await api.get('/teams/leaderboard', { params });
  return res.data.data;
}

export async function previewRankingFormulaApi(payload: {
  ratingA: number;
  ratingB: number;
  scoreA: number;
  scoreB: number;
  matchType: 'FRIENDLY' | 'RANKED' | 'CHALLENGE';
  stakePoints?: number;
}): Promise<RankingPreviewResult> {
  const res = await api.post('/teams/ranking-formula/preview', payload);
  return res.data.data;
}

// ====================== Challenges API (S4-11) ======================

export async function getChallengesApi(params?: {
  scope?: 'all' | 'my_teams' | 'incoming' | 'outgoing';
  status?: string;
  sportId?: string | number;
}): Promise<ChallengeItem[]> {
  const res = await api.get('/teams/challenges', { params });
  return res.data.data || [];
}

export async function createChallengeApi(payload: {
  challengerTeamId: number;
  opponentTeamId: number;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  stakePoints?: number;
  locationNote?: string;
  message?: string;
}) {
  const res = await api.post('/teams/challenges', payload);
  return res.data;
}

export async function respondChallengeApi(
  challengeId: number,
  action: 'ACCEPT' | 'REJECT' | 'CANCEL'
) {
  const res = await api.post(`/teams/challenges/${challengeId}/respond`, { action });
  return res.data;
}

// ====================== Score Submission & Confirmation API (S4-09) ======================

export async function getMatchResultsApi(params?: {
  status?: string;
  sportId?: string | number;
  teamId?: number;
}): Promise<MatchResultItem[]> {
  const res = await api.get('/teams/results', { params });
  return res.data.data || [];
}

export async function submitTeamScoreApi(payload: {
  challengeId?: number;
  teamAId?: number;
  teamBId?: number;
  matchType?: 'FRIENDLY' | 'RANKED' | 'CHALLENGE';
  stakePoints?: number;
  teamAScore: number;
  teamBScore: number;
  note?: string;
}) {
  const res = await api.post('/teams/results', payload);
  return res.data;
}

export async function confirmTeamScoreApi(
  resultId: number,
  payload: {
    action: 'CONFIRM' | 'DISPUTE' | 'CONFIRM_COUNTER';
    reason?: string;
    counterTeamAScore?: number;
    counterTeamBScore?: number;
  }
) {
  const res = await api.post(`/teams/results/${resultId}/confirm`, payload);
  return res.data;
}
