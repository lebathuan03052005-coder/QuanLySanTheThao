import { useEffect, useState, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  Users,
  Plus,
  KeyRound,
  Copy,
  Check,
  Mail,
  UserPlus,
  Shield,
  Crown,
  Trophy,
  Search,
  Swords,
  LogOut,
  Trash2,
  X,
  TrendingUp,
  MapPin,
  Sparkles,
} from 'lucide-react';
import { useAuthStore } from '../../shared/stores/authStore';
import { getAllSportsApi, type SportItem } from '../sports/sport.api';
import {
  getTeamsApi,
  getTeamDetailApi,
  createTeamApi,
  joinTeamByCodeApi,
  searchInvitableUsersApi,
  inviteMemberToTeamApi,
  getMyTeamInvitationsApi,
  respondTeamInvitationApi,
  updateTeamMemberRoleApi,
  removeTeamMemberApi,
  type TeamSummary,
  type TeamDetail,
  type MyInvitationItem,
  type InvitableUser,
} from './team.api';

const LEVELS = ['Phong trào', 'Trung bình', 'Khá', 'Bán chuyên'];

function getTierBadgeClass(code?: string) {
  switch (code) {
    case 'LEGEND':
      return 'bg-amber-100 text-amber-800 border-amber-300';
    case 'DIAMOND':
      return 'bg-cyan-100 text-cyan-800 border-cyan-300';
    case 'GOLD':
      return 'bg-yellow-100 text-yellow-800 border-yellow-300';
    case 'SILVER':
      return 'bg-slate-100 text-slate-700 border-slate-300';
    default:
      return 'bg-orange-50 text-orange-700 border-orange-200';
  }
}

function getRoleBadge(role: string) {
  if (role === 'CAPTAIN') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
        <Crown className="w-3 h-3" /> Đội trưởng
      </span>
    );
  }
  if (role === 'VICE_CAPTAIN') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-700 border border-blue-200">
        <Shield className="w-3 h-3" /> Đội phó
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-gray-100 text-gray-600 border border-gray-200">
      Thành viên
    </span>
  );
}

export default function TeamsPage() {
  const { user, token } = useAuthStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = (searchParams.get('tab') as 'my' | 'explore' | 'invitations') || (user ? 'my' : 'explore');
  const [activeTab, setActiveTab] = useState<'my' | 'explore' | 'invitations'>(initialTab);
  const [sports, setSports] = useState<SportItem[]>([]);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [invitations, setInvitations] = useState<MyInvitationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [sportFilter, setSportFilter] = useState<string>('ALL');
  const [searchText, setSearchText] = useState('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Create team modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({
    teamName: '',
    sportId: 1,
    level: 'Phong trào',
    homeArea: 'TP. Thủ Đức, TP.HCM',
    maxMembers: 20,
    description: '',
  });
  const [creating, setCreating] = useState(false);

  // Join by code modal
  const [showJoinCodeModal, setShowJoinCodeModal] = useState(false);
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [joiningCode, setJoiningCode] = useState(false);

  // Team detail modal
  const [selectedTeam, setSelectedTeam] = useState<TeamDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Invite member inside detail modal
  const [inviteSearch, setInviteSearch] = useState('');
  const [inviteCandidates, setInviteCandidates] = useState<InvitableUser[]>([]);
  const [inviteMessage, setInviteMessage] = useState('');
  const [inviting, setInviting] = useState(false);

  function showToast(type: 'success' | 'error', text: string) {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  }

  async function loadAll() {
    setLoading(true);
    try {
      const [sportList, allTeams] = await Promise.all([
        getAllSportsApi().catch(() => []),
        getTeamsApi(),
      ]);
      setSports(sportList);
      setTeams(allTeams);
      if (sportList.length > 0 && !createForm.sportId) {
        setCreateForm((prev) => ({ ...prev, sportId: sportList[0].sport_id }));
      }
      if (token && user) {
        const myInvs = await getMyTeamInvitationsApi().catch(() => []);
        setInvitations(myInvs);
      } else {
        setInvitations([]);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể tải danh sách đội bóng.';
      showToast('error', msg);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [user?.id, token]);

  useEffect(() => {
    const teamIdParam = searchParams.get('teamId');
    if (teamIdParam && Number(teamIdParam) > 0) {
      openTeamDetail(Number(teamIdParam));
    }
  }, [searchParams]);

  async function openTeamDetail(teamId: number) {
    setLoadingDetail(true);
    try {
      const detail = await getTeamDetailApi(teamId);
      setSelectedTeam(detail);
      setInviteSearch('');
      setInviteCandidates([]);
      setInviteMessage('');
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      showToast('error', e.response?.data?.message || 'Không thể tải chi tiết đội bóng.');
    } finally {
      setLoadingDetail(false);
    }
  }

  useEffect(() => {
    if (!selectedTeam || !token || !inviteSearch.trim()) {
      setInviteCandidates([]);
      return;
    }
    const timer = window.setTimeout(() => {
      searchInvitableUsersApi(inviteSearch.trim(), selectedTeam.teamId)
        .then(setInviteCandidates)
        .catch(() => setInviteCandidates([]));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [inviteSearch, selectedTeam?.teamId, token]);

  const myTeams = useMemo(() => teams.filter((t) => t.isMember), [teams]);

  const filteredTeams = useMemo(() => {
    const base = activeTab === 'my' ? myTeams : teams;
    return base.filter((t) => {
      if (sportFilter !== 'ALL' && String(t.sportId) !== sportFilter) return false;
      if (searchText.trim()) {
        const kw = searchText.trim().toLowerCase();
        return (
          t.teamName.toLowerCase().includes(kw) ||
          t.inviteCode.toLowerCase().includes(kw) ||
          (t.homeArea || '').toLowerCase().includes(kw) ||
          t.captainName.toLowerCase().includes(kw)
        );
      }
      return true;
    });
  }, [activeTab, myTeams, teams, sportFilter, searchText]);

  const highestElo = useMemo(
    () => (teams.length > 0 ? Math.max(...teams.map((t) => t.points)) : 1000),
    [teams]
  );

  async function handleCreateTeam(e: React.FormEvent) {
    e.preventDefault();
    if (!token) {
      navigate('/login');
      return;
    }
    setCreating(true);
    try {
      const res = await createTeamApi(createForm);
      showToast('success', res.message || 'Tạo đội bóng thành công!');
      setShowCreateModal(false);
      setCreateForm({
        teamName: '',
        sportId: sports[0]?.sport_id || 1,
        level: 'Phong trào',
        homeArea: 'TP. Thủ Đức, TP.HCM',
        maxMembers: 20,
        description: '',
      });
      await loadAll();
      if (res.data?.teamId) {
        setSelectedTeam(res.data);
      }
    } catch (err: unknown) {
      const eObj = err as { response?: { data?: { message?: string } } };
      showToast('error', eObj.response?.data?.message || 'Không thể tạo đội bóng.');
    } finally {
      setCreating(false);
    }
  }

  async function handleJoinByCode(e: React.FormEvent) {
    e.preventDefault();
    if (!token) {
      navigate('/login');
      return;
    }
    setJoiningCode(true);
    try {
      const res = await joinTeamByCodeApi(inviteCodeInput.trim());
      showToast('success', res.message || 'Gia nhập đội thành công!');
      setShowJoinCodeModal(false);
      setInviteCodeInput('');
      await loadAll();
      if (res.data?.teamId) {
        setSelectedTeam(res.data);
      }
    } catch (err: unknown) {
      const eObj = err as { response?: { data?: { message?: string } } };
      showToast('error', eObj.response?.data?.message || 'Mã mời không hợp lệ.');
    } finally {
      setJoiningCode(false);
    }
  }

  async function handleInviteUser(payload: { userId?: number; identifier?: string }) {
    if (!selectedTeam) return;
    setInviting(true);
    try {
      const res = await inviteMemberToTeamApi(selectedTeam.teamId, {
        ...payload,
        message: inviteMessage.trim() || undefined,
      });
      showToast('success', res.message || 'Đã gửi lời mời gia nhập đội!');
      setInviteSearch('');
      setInviteCandidates([]);
      setInviteMessage('');
      await openTeamDetail(selectedTeam.teamId);
    } catch (err: unknown) {
      const eObj = err as { response?: { data?: { message?: string } } };
      showToast('error', eObj.response?.data?.message || 'Không thể gửi lời mời.');
    } finally {
      setInviting(false);
    }
  }

  async function handleRespondInvitation(invId: number, action: 'ACCEPT' | 'REJECT') {
    try {
      const res = await respondTeamInvitationApi(invId, action);
      showToast('success', res.message || 'Đã phản hồi lời mời.');
      await loadAll();
    } catch (err: unknown) {
      const eObj = err as { response?: { data?: { message?: string } } };
      showToast('error', eObj.response?.data?.message || 'Không thể xử lý lời mời.');
    }
  }

  async function handleChangeMemberRole(targetUserId: number, role: 'CAPTAIN' | 'VICE_CAPTAIN' | 'MEMBER') {
    if (!selectedTeam) return;
    try {
      const res = await updateTeamMemberRoleApi(selectedTeam.teamId, targetUserId, role);
      showToast('success', res.message || 'Đã cập nhật vai trò thành viên.');
      setSelectedTeam(res.data);
      await loadAll();
    } catch (err: unknown) {
      const eObj = err as { response?: { data?: { message?: string } } };
      showToast('error', eObj.response?.data?.message || 'Không thể đổi vai trò.');
    }
  }

  async function handleRemoveOrLeave(targetUserId: number, isSelf: boolean) {
    if (!selectedTeam) return;
    const ok = window.confirm(
      isSelf
        ? `Bạn có chắc muốn rời khỏi đội "${selectedTeam.teamName}"?`
        : 'Bạn có chắc muốn xóa thành viên này khỏi đội?'
    );
    if (!ok) return;
    try {
      await removeTeamMemberApi(selectedTeam.teamId, targetUserId);
      showToast('success', isSelf ? 'Bạn đã rời khỏi đội bóng.' : 'Đã xóa thành viên khỏi đội.');
      await loadAll();
      if (isSelf) {
        setSelectedTeam(null);
      } else {
        await openTeamDetail(selectedTeam.teamId);
      }
    } catch (err: unknown) {
      const eObj = err as { response?: { data?: { message?: string } } };
      showToast('error', eObj.response?.data?.message || 'Không thể thực hiện thao tác.');
    }
  }

  function handleCopyCode(code: string) {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 1800);
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Toast thông báo */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-2xl shadow-xl border text-sm font-semibold flex items-center gap-2 ${
            toast.type === 'success'
              ? 'bg-emerald-600 text-white border-emerald-500'
              : 'bg-red-600 text-white border-red-500'
          }`}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} className="opacity-80 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Hero Header */}
      <div className="bg-gradient-to-r from-[#0c2f68] via-[#134696] to-[#1d63ed] rounded-3xl p-6 sm:p-8 text-white shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-xs font-bold mb-3">
              <Users className="w-3.5 h-3.5" />
              <span>WBS 5.2.6 · Quản lý Đội bóng SportLink</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Đội bóng & Thành viên
            </h1>
            <p className="text-blue-100 text-sm mt-1.5 max-w-2xl">
              Thành lập đội bóng của riêng bạn, mời bạn bè qua Email/SĐT hoặc Mã mời, quản lý đội hình và sẵn sàng nhận kèo thách đấu tranh hạng ELO.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => (token ? setShowJoinCodeModal(true) : navigate('/login'))}
              className="px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-sm font-bold flex items-center gap-2 border border-white/25 transition cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              Tham gia bằng mã mời
            </button>
            <button
              type="button"
              onClick={() => (token ? setShowCreateModal(true) : navigate('/login'))}
              className="px-4 py-2.5 rounded-xl bg-white text-[#0c2f68] hover:bg-blue-50 text-sm font-extrabold flex items-center gap-2 shadow-sm transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Tạo đội bóng mới
            </button>
            <button
              type="button"
              onClick={() => navigate('/rankings')}
              className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-900 text-sm font-extrabold flex items-center gap-2 shadow-sm transition cursor-pointer"
            >
              <Trophy className="w-4 h-4" />
              BXH & Thách đấu
            </button>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-4 border border-gray-200/80 shadow-xs">
          <div className="text-xs font-semibold text-gray-500">Tổng số đội hoạt động</div>
          <div className="text-2xl font-extrabold text-gray-900 mt-1">{teams.length}</div>
          <div className="text-[11px] text-emerald-600 font-medium mt-1">Đa môn thể thao</div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-gray-200/80 shadow-xs">
          <div className="text-xs font-semibold text-gray-500">Đội của tôi</div>
          <div className="text-2xl font-extrabold text-blue-600 mt-1">{myTeams.length}</div>
          <div className="text-[11px] text-gray-500 mt-1">
            {myTeams.filter((t) => t.myRole === 'CAPTAIN').length} đội làm Đội trưởng
          </div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-gray-200/80 shadow-xs">
          <div className="text-xs font-semibold text-gray-500">Lời mời chờ phản hồi</div>
          <div className="text-2xl font-extrabold text-amber-600 mt-1">{invitations.length}</div>
          <div className="text-[11px] text-gray-500 mt-1">Từ các đội bóng khác</div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-gray-200/80 shadow-xs">
          <div className="text-xs font-semibold text-gray-500">Điểm ELO cao nhất</div>
          <div className="text-2xl font-extrabold text-indigo-600 mt-1">{highestElo}</div>
          <div className="text-[11px] text-indigo-600 font-medium mt-1">Top 1 toàn hệ thống</div>
        </div>
      </div>

      {/* Tabs + Bộ lọc */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-4 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setActiveTab('my');
                setSearchParams({});
              }}
              className={`px-4 py-2 rounded-xl text-sm font-bold transition cursor-pointer ${
                activeTab === 'my'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              Đội của tôi ({myTeams.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('explore');
                setSearchParams({});
              }}
              className={`px-4 py-2 rounded-xl text-sm font-bold transition cursor-pointer ${
                activeTab === 'explore'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              Khám phá đội bóng ({teams.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('invitations');
                setSearchParams({ tab: 'invitations' });
              }}
              className={`px-4 py-2 rounded-xl text-sm font-bold transition flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'invitations'
                  ? 'bg-amber-500 text-white shadow-xs'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              <Mail className="w-4 h-4" />
              Lời mời vào đội
              {invitations.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-red-500 text-white">
                  {invitations.length}
                </span>
              )}
            </button>
          </div>

          {activeTab !== 'invitations' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Tìm tên đội, mã mời, khu vực..."
                  className="pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 w-56"
                />
              </div>
              <select
                value={sportFilter}
                onChange={(e) => setSportFilter(e.target.value)}
                className="px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              >
                <option value="ALL">Tất cả môn thể thao</option>
                {sports.map((s) => (
                  <option key={s.sport_id} value={String(s.sport_id)}>
                    {s.sport_name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Nội dung Tab Lời mời */}
        {activeTab === 'invitations' ? (
          !token ? (
            <div className="py-12 text-center">
              <p className="text-gray-600 text-sm">Vui lòng đăng nhập để xem các lời mời gia nhập đội bóng.</p>
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="mt-3 px-5 py-2 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700 cursor-pointer"
              >
                Đăng nhập ngay
              </button>
            </div>
          ) : invitations.length === 0 ? (
            <div className="py-12 text-center text-gray-500 text-sm">
              Bạn chưa có lời mời gia nhập đội bóng nào đang chờ xử lý.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {invitations.map((inv) => (
                <div
                  key={inv.invitationId}
                  className="p-5 rounded-2xl border border-amber-200 bg-amber-50/40 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-700">
                        {inv.sportName}
                      </span>
                      <span className="text-xs font-bold text-indigo-700">{inv.points} điểm ELO</span>
                    </div>
                    <h3 className="text-lg font-extrabold text-gray-900 mt-2">{inv.teamName}</h3>
                    <p className="text-xs text-gray-600 mt-1">
                      Người mời: <span className="font-semibold text-gray-900">{inv.inviterName}</span> · Trình độ: {inv.level}
                    </p>
                    {inv.message && (
                      <p className="mt-2 text-xs text-gray-700 bg-white rounded-xl p-2.5 border border-amber-100 italic">
                        "{inv.message}"
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleRespondInvitation(inv.invitationId, 'ACCEPT')}
                      className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
                    >
                      Chấp nhận gia nhập
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRespondInvitation(inv.invitationId, 'REJECT')}
                      className="px-4 py-2 rounded-xl bg-white hover:bg-red-50 text-red-600 border border-red-200 text-xs font-bold transition cursor-pointer"
                    >
                      Từ chối
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : loading ? (
          <div className="py-12 text-center text-gray-500 text-sm">Đang tải danh sách đội bóng...</div>
        ) : filteredTeams.length === 0 ? (
          <div className="py-12 text-center space-y-3">
            <p className="text-gray-500 text-sm">
              {activeTab === 'my'
                ? 'Bạn chưa tham gia đội bóng nào. Hãy tạo đội mới hoặc nhập mã mời để gia nhập!'
                : 'Không tìm thấy đội bóng nào phù hợp với bộ lọc.'}
            </p>
            {activeTab === 'my' && (
              <div className="flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => (token ? setShowCreateModal(true) : navigate('/login'))}
                  className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 cursor-pointer"
                >
                  + Tạo đội bóng đầu tiên
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('explore')}
                  className="px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-xs font-bold hover:bg-gray-200 cursor-pointer"
                >
                  Khám phá các đội
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredTeams.map((team) => (
              <div
                key={team.teamId}
                className="bg-white rounded-2xl border border-gray-200 hover:border-blue-300 hover:shadow-md transition p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-100">
                        {team.sportName}
                      </span>
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${getTierBadgeClass(team.tier?.code)}`}>
                        {team.tier?.name || 'Đồng'}
                      </span>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-lg font-black text-indigo-700 leading-none">{team.points}</div>
                      <div className="text-[10px] font-semibold text-gray-400 mt-0.5">điểm ELO</div>
                    </div>
                  </div>

                  <h3 className="text-lg font-extrabold text-gray-900 mt-3">{team.teamName}</h3>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 mt-1">
                    <span>Đội trưởng: <strong className="text-gray-700">{team.captainName}</strong></span>
                    <span>· {team.level}</span>
                  </div>
                  {team.homeArea && (
                    <div className="flex items-center gap-1 text-xs text-gray-500 mt-1">
                      <MapPin className="w-3.5 h-3.5 text-gray-400" />
                      <span>{team.homeArea}</span>
                    </div>
                  )}
                  {team.description && (
                    <p className="text-xs text-gray-600 mt-2 line-clamp-2">{team.description}</p>
                  )}

                  {/* Thành tích */}
                  <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-gray-100 text-center">
                    <div className="bg-gray-50 rounded-xl py-1.5">
                      <div className="text-xs font-extrabold text-gray-900">
                        {team.memberCount}/{team.maxMembers}
                      </div>
                      <div className="text-[10px] text-gray-500">Thành viên</div>
                    </div>
                    <div className="bg-emerald-50/70 rounded-xl py-1.5">
                      <div className="text-xs font-extrabold text-emerald-700">
                        {team.wins}W-{team.draws}D-{team.losses}L
                      </div>
                      <div className="text-[10px] text-emerald-700/80">Thắng {team.winRate}%</div>
                    </div>
                    <div className="bg-amber-50/70 rounded-xl py-1.5">
                      <div className="text-xs font-extrabold text-amber-700">+{team.challengePoints}</div>
                      <div className="text-[10px] text-amber-700/80">Điểm thách đấu</div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-100">
                    <span className="text-gray-500">Mã mời:</span>
                    <button
                      type="button"
                      onClick={() => handleCopyCode(team.inviteCode)}
                      className="font-mono font-bold text-blue-700 hover:text-blue-900 flex items-center gap-1 cursor-pointer"
                    >
                      <span>{team.inviteCode}</span>
                      {copiedCode === team.inviteCode ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openTeamDetail(team.teamId)}
                      className="flex-1 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition cursor-pointer"
                    >
                      {team.isMember ? 'Quản lý đội & Thành viên' : 'Xem chi tiết đội'}
                    </button>
                    {!team.isMember && (
                      <button
                        type="button"
                        onClick={() => navigate(`/rankings?tab=challenges&opponentTeamId=${team.teamId}`)}
                        className="px-3 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold flex items-center gap-1 transition cursor-pointer"
                        title="Gửi lời thách đấu đội này"
                      >
                        <Swords className="w-3.5 h-3.5" />
                        Thách đấu
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal Tạo đội bóng mới */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-gray-100">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <h2 className="text-lg font-extrabold text-gray-900">Tạo đội bóng mới</h2>
              <button type="button" onClick={() => setShowCreateModal(false)} className="p-1.5 rounded-xl hover:bg-gray-100 cursor-pointer">
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>
            <form onSubmit={handleCreateTeam} className="space-y-4 mt-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Tên đội bóng *</label>
                <input
                  type="text"
                  required
                  value={createForm.teamName}
                  onChange={(e) => setCreateForm({ ...createForm, teamName: e.target.value })}
                  placeholder="Ví dụ: FC Rồng Lửa Thủ Đức"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Môn thể thao *</label>
                  <select
                    value={createForm.sportId}
                    onChange={(e) => setCreateForm({ ...createForm, sportId: Number(e.target.value) })}
                    className="w-full px-3 py-2.5 text-sm border border-gray-200 rounded-xl bg-white"
                  >
                    {sports.map((s) => (
                      <option key={s.sport_id} value={s.sport_id}>
                        {s.sport_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Trình độ</label>
                  <select
                    value={createForm.level}
                    onChange={(e) => setCreateForm({ ...createForm, level: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm border border-gray-200 rounded-xl bg-white"
                  >
                    {LEVELS.map((lv) => (
                      <option key={lv} value={lv}>
                        {lv}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Khu vực hoạt động</label>
                  <input
                    type="text"
                    value={createForm.homeArea}
                    onChange={(e) => setCreateForm({ ...createForm, homeArea: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Số thành viên tối đa</label>
                  <input
                    type="number"
                    min={2}
                    max={50}
                    value={createForm.maxMembers}
                    onChange={(e) => setCreateForm({ ...createForm, maxMembers: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Giới thiệu đội</label>
                <textarea
                  rows={3}
                  value={createForm.description}
                  onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
                  placeholder="Lịch sinh hoạt, phong cách thi đấu, tiêu chí tuyển thành viên..."
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl"
                />
              </div>
              <div className="bg-blue-50 text-blue-800 rounded-xl p-3 text-xs flex items-center gap-2">
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>Đội mới được khởi tạo với <strong>1,000 điểm ELO</strong> và mã mời tự động để mời bạn bè tham gia.</span>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm font-bold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-60 cursor-pointer"
                >
                  {creating ? 'Đang tạo...' : 'Xác nhận tạo đội'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tham gia bằng mã mời */}
      {showJoinCodeModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-gray-100">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <h2 className="text-lg font-extrabold text-gray-900">Tham gia đội bằng mã mời</h2>
              <button type="button" onClick={() => setShowJoinCodeModal(false)} className="p-1.5 rounded-xl hover:bg-gray-100 cursor-pointer">
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>
            <form onSubmit={handleJoinByCode} className="space-y-4 mt-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Nhập mã mời đội bóng *</label>
                <input
                  type="text"
                  required
                  value={inviteCodeInput}
                  onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
                  placeholder="Ví dụ: PTIT2026 hoặc TDU2026"
                  className="w-full px-4 py-3 text-base font-mono uppercase tracking-wider border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowJoinCodeModal(false)}
                  className="px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm font-bold cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={joiningCode}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-60 cursor-pointer"
                >
                  {joiningCode ? 'Đang tham gia...' : 'Gia nhập ngay'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Chi tiết Đội bóng, Mời thành viên & Lịch sử ELO */}
      {(selectedTeam || loadingDetail) && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-3xl w-full p-6 shadow-2xl border border-gray-100 my-8 max-h-[92vh] overflow-y-auto space-y-5">
            {loadingDetail || !selectedTeam ? (
              <div className="py-12 text-center text-gray-500 text-sm">Đang tải thông tin đội bóng...</div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3 pb-4 border-b border-gray-100">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-50 text-blue-700">
                        {selectedTeam.sportName}
                      </span>
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${getTierBadgeClass(selectedTeam.tier?.code)}`}>
                        Hạng {selectedTeam.tier?.name}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-slate-100 text-slate-700">
                        Mã mời: {selectedTeam.inviteCode}
                      </span>
                    </div>
                    <h2 className="text-2xl font-extrabold text-gray-900 mt-2">{selectedTeam.teamName}</h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {selectedTeam.level} {selectedTeam.homeArea ? `· ${selectedTeam.homeArea}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTeam(null);
                      setSearchParams({});
                    }}
                    className="p-2 rounded-xl hover:bg-gray-100 text-gray-500 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Chỉ số đội */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="bg-indigo-50 rounded-2xl p-3 text-center">
                    <div className="text-xl font-black text-indigo-700">{selectedTeam.points}</div>
                    <div className="text-[11px] font-semibold text-indigo-600">Điểm ELO</div>
                  </div>
                  <div className="bg-amber-50 rounded-2xl p-3 text-center">
                    <div className="text-xl font-black text-amber-700">+{selectedTeam.challengePoints}</div>
                    <div className="text-[11px] font-semibold text-amber-700">Điểm Thách đấu</div>
                  </div>
                  <div className="bg-emerald-50 rounded-2xl p-3 text-center">
                    <div className="text-xl font-black text-emerald-700">
                      {selectedTeam.wins}W-{selectedTeam.draws}D-{selectedTeam.losses}L
                    </div>
                    <div className="text-[11px] font-semibold text-emerald-700">
                      Tỷ lệ thắng {selectedTeam.winRate}%
                    </div>
                  </div>
                  <div className="bg-slate-50 rounded-2xl p-3 text-center">
                    <div className="text-xl font-black text-slate-800">
                      {selectedTeam.memberCount}/{selectedTeam.maxMembers}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-600">Thành viên</div>
                  </div>
                </div>

                {/* Khu vực Mời thành viên (chỉ Đội trưởng / Đội phó) */}
                {(selectedTeam.myRole === 'CAPTAIN' || selectedTeam.myRole === 'VICE_CAPTAIN') && (
                  <div className="bg-blue-50/60 border border-blue-200/80 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center gap-2 text-sm font-extrabold text-blue-900">
                      <UserPlus className="w-4 h-4" />
                      <span>Mời thành viên gia nhập đội</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={inviteSearch}
                        onChange={(e) => setInviteSearch(e.target.value)}
                        placeholder="Tìm theo tên, email hoặc SĐT người chơi..."
                        className="px-3.5 py-2 text-sm bg-white border border-blue-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                      />
                      <input
                        type="text"
                        value={inviteMessage}
                        onChange={(e) => setInviteMessage(e.target.value)}
                        placeholder="Lời nhắn mời (tùy chọn)..."
                        className="px-3.5 py-2 text-sm bg-white border border-blue-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-blue-700">
                        Nhập chính xác Email/SĐT rồi bấm "Gửi lời mời trực tiếp", hoặc chọn từ danh sách gợi ý bên dưới.
                      </span>
                      <button
                        type="button"
                        disabled={inviting || !inviteSearch.trim()}
                        onClick={() => handleInviteUser({ identifier: inviteSearch.trim() })}
                        className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50 shrink-0 cursor-pointer"
                      >
                        Gửi lời mời trực tiếp
                      </button>
                    </div>

                    {inviteCandidates.length > 0 && (
                      <div className="bg-white rounded-xl border border-blue-100 divide-y divide-gray-100 max-h-44 overflow-y-auto">
                        {inviteCandidates.map((cand) => (
                          <div key={cand.userId} className="px-3 py-2 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-gray-900 truncate">{cand.fullName}</div>
                              <div className="text-[11px] text-gray-500 truncate">
                                {cand.email} {cand.phone ? `· ${cand.phone}` : ''} · Uy tín {cand.reputationScore}★
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={inviting}
                              onClick={() => handleInviteUser({ userId: cand.userId })}
                              className="px-3 py-1 rounded-lg bg-blue-100 hover:bg-blue-200 text-blue-800 text-xs font-bold shrink-0 cursor-pointer"
                            >
                              + Mời
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {selectedTeam.pendingInvitations.length > 0 && (
                      <div className="pt-2 border-t border-blue-100">
                        <div className="text-[11px] font-bold text-blue-800 mb-1.5">
                          Lời mời đang chờ xác nhận ({selectedTeam.pendingInvitations.length}):
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {selectedTeam.pendingInvitations.map((inv) => (
                            <span
                              key={inv.invitationId}
                              className="px-2.5 py-1 rounded-full bg-white border border-blue-200 text-[11px] font-medium text-blue-900"
                            >
                              {inv.inviteeName} (Chờ duyệt)
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Danh sách thành viên */}
                <div>
                  <h3 className="text-sm font-extrabold text-gray-900 mb-2.5">
                    Danh sách thành viên ({selectedTeam.members.length})
                  </h3>
                  <div className="border border-gray-200 rounded-2xl divide-y divide-gray-100 overflow-hidden">
                    {selectedTeam.members.map((m) => {
                      const isMe = user && Number(user.id) === Number(m.userId);
                      return (
                        <div key={m.memberId} className="px-4 py-3 flex items-center justify-between gap-3 bg-white">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold text-gray-900">
                                {m.fullName} {isMe ? '(Bạn)' : ''}
                              </span>
                              {getRoleBadge(m.role)}
                              <span className="text-[11px] font-semibold text-amber-600">
                                {m.reputationScore}★
                              </span>
                            </div>
                            <div className="text-xs text-gray-500 mt-0.5">
                              {m.email} {m.phone ? `· ${m.phone}` : ''}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {selectedTeam.myRole === 'CAPTAIN' && m.role !== 'CAPTAIN' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleChangeMemberRole(
                                      m.userId,
                                      m.role === 'VICE_CAPTAIN' ? 'MEMBER' : 'VICE_CAPTAIN'
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                                >
                                  {m.role === 'VICE_CAPTAIN' ? 'Hạ xuống TV' : 'Cấp Đội phó'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleChangeMemberRole(m.userId, 'CAPTAIN')}
                                  className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 text-[11px] font-bold cursor-pointer"
                                >
                                  Chuyển Đội trưởng
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveOrLeave(m.userId, false)}
                                  className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 cursor-pointer"
                                  title="Xóa khỏi đội"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                            {isMe && m.role !== 'CAPTAIN' && (
                              <button
                                type="button"
                                onClick={() => handleRemoveOrLeave(m.userId, true)}
                                className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 text-xs font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <LogOut className="w-3.5 h-3.5" /> Rời đội
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Lịch sử biến động điểm ELO của đội */}
                <div>
                  <h3 className="text-sm font-extrabold text-gray-900 mb-2.5 flex items-center gap-1.5">
                    <TrendingUp className="w-4 h-4 text-indigo-600" />
                    Lịch sử thi đấu & Biến động điểm xếp hạng ({selectedTeam.rankingHistory.length})
                  </h3>
                  {selectedTeam.rankingHistory.length === 0 ? (
                    <div className="p-4 rounded-2xl bg-gray-50 text-xs text-gray-500 text-center">
                      Chưa có trận đấu được xác nhận tỷ số. Hãy thách đấu và xác nhận tỷ số để ghi nhận biến động ELO!
                    </div>
                  ) : (
                    <div className="border border-gray-200 rounded-2xl divide-y divide-gray-100 overflow-hidden">
                      {selectedTeam.rankingHistory.map((h) => (
                        <div key={h.historyId} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="font-bold text-gray-900">
                              vs {h.opponentName}{' '}
                              {h.scoreDisplay && (
                                <span className="px-2 py-0.5 ml-1 rounded bg-slate-100 font-mono">
                                  {h.scoreDisplay}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-gray-500 mt-0.5">{h.formulaSummary}</div>
                          </div>
                          <div className="text-right shrink-0">
                            <span
                              className={`font-extrabold ${
                                h.totalDelta >= 0 ? 'text-emerald-600' : 'text-red-600'
                              }`}
                            >
                              {h.totalDelta >= 0 ? `+${h.totalDelta}` : h.totalDelta}đ
                            </span>
                            <div className="text-[11px] text-gray-500">
                              {h.pointsBefore} → <strong>{h.pointsAfter}</strong>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
