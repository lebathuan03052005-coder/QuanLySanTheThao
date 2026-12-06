import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  cancelMatch,
  createMatch,
  fetchAvailableCourtsForMatch,
  fetchMatchById,
  fetchMatches,
  joinMatch,
  leaveMatch,
  type AvailableMatchCourt,
  type Match,
} from './match.api';
import { getAllSportsApi } from '../sports/sport.api';
import { getPublicFacilitiesApi, type PublicFacilityItem } from '../facilities/facility.api';
import { SportIconMono } from '../home/PlayerHomePage';
import { formatCurrency } from '../../shared/utils/format';
import { useAuthStore } from '../../shared/stores/authStore';
import {
  BOOKING_END_TIMES,
  BOOKING_START_TIMES,
  getInitialBookingTimes,
  getLocalTodayIso,
  isPastBookingSlot,
  timeToMinutes,
} from '../../shared/utils/bookingTime';

interface MatchListPageProps {
  openCreateOnLoad?: boolean;
}

const SKILL_LEVELS = [
  'Mọi trình độ',
  'Phong trào / Vui vẻ',
  'Trung bình',
  'Khá',
  'Bán chuyên',
];

const COST_SPLIT_LABELS: Record<string, string> = {
  EQUAL: 'Chia đều đầu người',
  '50_50': 'Chia 50/50 hai đội',
  '70_30': 'Thua 70% - Thắng 30%',
  HOST_FREE: 'Chủ kèo bao sân (Miễn phí)',
};

function formatDateVi(iso?: string | null): string {
  if (!iso) return '';
  const clean = String(iso).slice(0, 10);
  const [y, m, d] = clean.split('-');
  if (!y || !m || !d) return clean;
  return `${d}/${m}/${y}`;
}

function formatHoldCountdown(holdExpiresAt?: string | null, nowMs = Date.now()): string | null {
  if (!holdExpiresAt) return null;
  const diffSec = Math.floor((new Date(holdExpiresAt).getTime() - nowMs) / 1000);
  if (diffSec <= 0) return 'Đã hết hạn';
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  if (h > 0) {
    return `${h}h ${String(m).padStart(2, '0')}p ${String(s).padStart(2, '0')}s`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function MatchListPage({ openCreateOnLoad = false }: MatchListPageProps) {
  const navigate = useNavigate();
  const { user, token } = useAuthStore();
  const { id: routeMatchId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const numericRouteId =
    routeMatchId && /^\d+$/.test(routeMatchId) ? Number(routeMatchId) : 0;
  const targetMatchId = Number(searchParams.get('matchId') || numericRouteId || 0);

  // Danh mục Môn thể thao & Cơ sở sân
  const [sports, setSports] = useState<{ id: number; name: string }[]>([]);
  const [facilities, setFacilities] = useState<PublicFacilityItem[]>([]);

  // Bảng tin kèo & Bộ lọc (S4-02)
  const [matches, setMatches] = useState<Match[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedTab, setFeedTab] = useState<'OPEN' | 'FULL' | 'MY' | 'CLOSED' | 'ALL'>('ALL');
  const [keyword, setKeyword] = useState('');
  const [selectedSportId, setSelectedSportId] = useState<string>('ALL');
  const [selectedMatchType, setSelectedMatchType] = useState<string>('ALL');
  const [selectedLevel, setSelectedLevel] = useState<string>('ALL');
  const [selectedFacilityId, setSelectedFacilityId] = useState<string>('ALL');
  const [selectedDate, setSelectedDate] = useState<string>('');

  // Đồng hồ đếm ngược thời gian giữ sân (realtime 1s)
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Modal chi tiết Kèo đấu & Tham gia / Hủy kèo (S4-05 & S4-07)
  const [selectedMatch, setSelectedMatch] = useState<Match | null>(null);
  const [highlightedMatchId, setHighlightedMatchId] = useState<number | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [joinSlotsCount, setJoinSlotsCount] = useState<number>(1);
  const [joinOpponentTeamName, setJoinOpponentTeamName] = useState<string>('');
  const [joinNote, setJoinNote] = useState<string>('');
  const [showCancelConfirm, setShowCancelConfirm] = useState<boolean>(false);
  const [cancelReasonInput, setCancelReasonInput] = useState<string>(
    'Không gom đủ người đúng giờ, chủ động hủy kèo để giải phóng sân'
  );

  // Modal Tạo kèo mới & Tự động kiểm tra / giữ sân (S4-01 & S4-04)
  const [isCreateOpen, setIsCreateOpen] = useState<boolean>(openCreateOnLoad);
  const initialTimes = useMemo(() => getInitialBookingTimes(getLocalTodayIso()), []);
  const [createType, setCreateType] = useState<'FIND_PLAYER' | 'FIND_OPPONENT'>('FIND_PLAYER');
  const [createSportId, setCreateSportId] = useState<number>(1);
  const [createFacilityFilter, setCreateFacilityFilter] = useState<string>('ALL');
  const [createDate, setCreateDate] = useState<string>(initialTimes.bookingDate);
  const [createStartTime, setCreateStartTime] = useState<string>(initialTimes.startTime);
  const [createEndTime, setCreateEndTime] = useState<string>(initialTimes.endTime);
  const [createCourtId, setCreateCourtId] = useState<number | null>(null);
  const [createMaxPlayers, setCreateMaxPlayers] = useState<number>(10);
  const [createInitialPlayers, setCreateInitialPlayers] = useState<number>(7);
  const [createTeamName, setCreateTeamName] = useState<string>('');
  const [createLevel, setCreateLevel] = useState<string>('Mọi trình độ');
  const [createCostSplit, setCreateCostSplit] = useState<'EQUAL' | '50_50' | '70_30' | 'HOST_FREE'>(
    'EQUAL'
  );
  const [createHoldMinutes, setCreateHoldMinutes] = useState<number>(0);
  const [createTitle, setCreateTitle] = useState<string>('');
  const [createDescription, setCreateDescription] = useState<string>('');
  const [createPhone, setCreatePhone] = useState<string>(user?.phone || '');
  const [availableCourts, setAvailableCourts] = useState<AvailableMatchCourt[]>([]);
  const [loadingCourts, setLoadingCourts] = useState<boolean>(false);
  const [creatingMatch, setCreatingMatch] = useState<boolean>(false);
  const [createError, setCreateError] = useState<string | null>(null);

  function showToast(text: string) {
    setToastMsg(text);
    window.setTimeout(() => setToastMsg(null), 4000);
  }

  // Tick đồng hồ 1 giây để hiển thị thời gian giữ sân HOLD trực quan
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Tải danh mục môn thể thao & cơ sở sân
  useEffect(() => {
    getAllSportsApi()
      .then((list) => {
        if (Array.isArray(list) && list.length > 0) {
          const mapped = list.map((s) => ({ id: s.sport_id, name: s.sport_name }));
          setSports(mapped);
          setCreateSportId(mapped[0].id);
        }
      })
      .catch(() => {});

    getPublicFacilitiesApi()
      .then((facs) => {
        if (Array.isArray(facs)) setFacilities(facs);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (openCreateOnLoad) {
      setIsCreateOpen(true);
    }
  }, [openCreateOnLoad]);

  useEffect(() => {
    if (user?.phone && !createPhone) {
      setCreatePhone(user.phone);
    }
  }, [user?.phone, createPhone]);

  // Tải danh sách kèo theo bộ lọc (S4-02)
  async function loadMatches() {
    setLoading(true);
    try {
      const statusParam =
        feedTab === 'OPEN'
          ? 'OPEN'
          : feedTab === 'FULL'
            ? 'FULL'
            : feedTab === 'ALL' || feedTab === 'MY' || feedTab === 'CLOSED'
              ? 'ALL'
              : 'OPEN';

      const data = await fetchMatches({
        status: statusParam,
        myMatches: feedTab === 'MY' ? true : undefined,
        sportId: selectedSportId !== 'ALL' ? selectedSportId : undefined,
        matchType: selectedMatchType !== 'ALL' ? selectedMatchType : undefined,
        level: selectedLevel !== 'ALL' ? selectedLevel : undefined,
        facilityId: selectedFacilityId !== 'ALL' ? selectedFacilityId : undefined,
        date: selectedDate || undefined,
        keyword: keyword.trim() || undefined,
      });

      let list = Array.isArray(data) ? data : [];
      if (feedTab === 'CLOSED') {
        list = list.filter((m) => m.status === 'cancelled' || m.status === 'expired');
      }
      setMatches(list);
    } catch {
      setMatches([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadMatches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    feedTab,
    selectedSportId,
    selectedMatchType,
    selectedLevel,
    selectedFacilityId,
    selectedDate,
    user?.id,
  ]);

  // [S4-04] Tự động kiểm tra sân trống & tính giá động khi mở Modal Tạo kèo
  useEffect(() => {
    if (!isCreateOpen) return;
    if (timeToMinutes(createEndTime) <= timeToMinutes(createStartTime)) {
      setAvailableCourts([]);
      return;
    }

    let cancelled = false;
    setLoadingCourts(true);
    fetchAvailableCourtsForMatch({
      sportId: createSportId,
      facilityId: createFacilityFilter !== 'ALL' ? createFacilityFilter : undefined,
      date: createDate,
      startTime: createStartTime,
      endTime: createEndTime,
      maxPlayers: createMaxPlayers,
    })
      .then((res) => {
        if (cancelled) return;
        const list = res.courts || [];
        setAvailableCourts(list);
        // Nếu sân đang chọn không còn khả dụng hoặc chưa chọn sân -> gợi ý tự động sân trống đầu tiên
        setCreateCourtId((prev) => {
          if (prev === -1) return -1; // Người dùng chủ động chọn "Chưa chốt sân"
          const stillValid = list.find((c) => c.courtId === prev && c.isAvailable);
          if (stillValid) return prev;
          const firstAvail = list.find((c) => c.isAvailable);
          return firstAvail ? firstAvail.courtId : null;
        });
      })
      .catch(() => {
        if (!cancelled) setAvailableCourts([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingCourts(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    isCreateOpen,
    createSportId,
    createFacilityFilter,
    createDate,
    createStartTime,
    createEndTime,
    createMaxPlayers,
  ]);

  // Mở chi tiết trận đấu khi đi từ thông báo (?matchId=... hoặc /matches/:id)
  useEffect(() => {
    if (!targetMatchId || loading) return;

    let cancelled = false;
    async function focusTargetMatch() {
      let detail: Match | null = null;
      try {
        detail = await fetchMatchById(targetMatchId);
      } catch {
        detail = matches.find((m) => m.id === targetMatchId) || null;
      }

      if (cancelled || !detail) return;
      handleSelectMatch(detail);
      setHighlightedMatchId(targetMatchId);

      window.setTimeout(() => {
        const el = document.getElementById(`match-card-${targetMatchId}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 150);

      if (searchParams.has('matchId')) {
        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete('matchId');
        setSearchParams(nextParams, { replace: true });
      }
    }

    focusTargetMatch();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetMatchId, loading]);

  function handleSelectMatch(m: Match) {
    setSelectedMatch(m);
    setActionMsg(null);
    setJoinSlotsCount(1);
    setJoinOpponentTeamName('');
    setJoinNote('');
    setShowCancelConfirm(false);
    // Tải chi tiết mới nhất từ server
    fetchMatchById(m.id)
      .then((fresh) => {
        if (fresh) setSelectedMatch(fresh);
      })
      .catch(() => {});
  }

  function handleSwitchCreateType(nextType: 'FIND_PLAYER' | 'FIND_OPPONENT') {
    setCreateType(nextType);
    if (nextType === 'FIND_OPPONENT') {
      setCreateMaxPlayers(2);
      setCreateInitialPlayers(1);
      setCreateCostSplit('50_50');
    } else {
      setCreateMaxPlayers(10);
      setCreateInitialPlayers(7);
      setCreateCostSplit('EQUAL');
    }
  }

  function handleCreateDateChange(nextDate: string) {
    setCreateDate(nextDate);
    setCreateError(null);
    if (isPastBookingSlot(nextDate, createStartTime)) {
      const next = getInitialBookingTimes(nextDate);
      setCreateStartTime(next.startTime);
      setCreateEndTime(next.endTime);
    }
  }

  function handleCreateStartChange(nextStart: string) {
    setCreateStartTime(nextStart);
    setCreateError(null);
    const sMin = timeToMinutes(nextStart);
    const eMin = timeToMinutes(createEndTime);
    if (eMin <= sMin) {
      const targetMin = Math.min(23 * 60, sMin + 90);
      const h = String(Math.floor(targetMin / 60)).padStart(2, '0');
      const m = String(targetMin % 60).padStart(2, '0');
      setCreateEndTime(`${h}:${m}`);
    }
  }

  const selectedCourtObj = useMemo(
    () => availableCourts.find((c) => c.courtId === createCourtId) || null,
    [availableCourts, createCourtId]
  );

  const previewSplitAmount = useMemo(() => {
    if (!selectedCourtObj) return null;
    if (createCostSplit === 'HOST_FREE') return 0;
    if (createCostSplit === '50_50' && createType === 'FIND_OPPONENT') {
      return selectedCourtObj.costPerTeam;
    }
    return Math.round(selectedCourtObj.totalPrice / Math.max(2, createMaxPlayers));
  }, [selectedCourtObj, createCostSplit, createType, createMaxPlayers]);

  // Xử lý Tạo kèo mới & Tự động Giữ sân (S4-01 & S4-04)
  async function handleSubmitCreateMatch(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !user) {
      setCreateError('Vui lòng đăng nhập tài khoản Người chơi để tạo kèo và giữ sân.');
      return;
    }
    if (isPastBookingSlot(createDate, createStartTime)) {
      setCreateError('Khung giờ thi đấu đã ở trong quá khứ. Vui lòng chọn khung giờ hợp lệ.');
      return;
    }
    if (timeToMinutes(createEndTime) <= timeToMinutes(createStartTime)) {
      setCreateError('Giờ kết thúc phải lớn hơn giờ bắt đầu.');
      return;
    }
    if (createInitialPlayers >= createMaxPlayers) {
      setCreateError('Số người hiện có phải nhỏ hơn tổng số lượng của kèo.');
      return;
    }

    setCreatingMatch(true);
    setCreateError(null);

    try {
      const targetCourt = createCourtId !== null && createCourtId >= 0 ? createCourtId : null;
      const targetFacility =
        createFacilityFilter !== 'ALL'
          ? Number(createFacilityFilter)
          : !targetCourt && facilities.length > 0
            ? facilities[0].facility_id
            : null;
      const res = await createMatch({
        title: createTitle.trim() || undefined,
        description: createDescription.trim() || undefined,
        matchType: createType,
        sportId: createSportId,
        courtId: targetCourt,
        facilityId: targetFacility,
        bookingDate: createDate,
        startClock: createStartTime,
        endClock: createEndTime,
        maxPlayers: createMaxPlayers,
        initialPlayers: createInitialPlayers,
        teamName: createTeamName.trim() || undefined,
        level: createLevel,
        costSplitType: createCostSplit,
        estimatedCostPerPerson: previewSplitAmount,
        contactPhone: createPhone.trim() || undefined,
        holdMinutes: createHoldMinutes,
        autoHoldCourt: targetCourt !== null,
      });

      setIsCreateOpen(false);
      if (openCreateOnLoad) {
        navigate('/matches', { replace: true });
      }
      showToast(res.message);
      setCreateTitle('');
      setCreateDescription('');
      await loadMatches();
      if (res.match) {
        handleSelectMatch(res.match);
        setHighlightedMatchId(res.match.id);
      }
    } catch (err: unknown) {
      const eObj = err as { response?: { data?: { message?: string } } };
      setCreateError(
        eObj.response?.data?.message || 'Không thể tạo kèo đấu. Vui lòng kiểm tra lại sân & khung giờ.'
      );
    } finally {
      setCreatingMatch(false);
    }
  }

  // Xử lý Tham gia kèo / Nhận kèo đối thủ (S4-05 / TC03)
  async function handleJoin(matchId: number) {
    if (!token || !user) {
      setActionMsg({ type: 'error', text: 'Vui lòng đăng nhập để tham gia kèo đấu.' });
      return;
    }
    setActionLoading(true);
    setActionMsg(null);
    try {
      const isOpponentMode =
        String(selectedMatch?.matchType || '').toUpperCase() === 'FIND_OPPONENT';
      const res = await joinMatch(matchId, {
        slotsCount: isOpponentMode ? undefined : joinSlotsCount,
        opponentTeamName: isOpponentMode ? joinOpponentTeamName.trim() || undefined : undefined,
        note: joinNote.trim() || undefined,
      });

      setActionMsg({ type: 'success', text: res.message });
      showToast(res.message);
      const refreshed = res.match || (await fetchMatchById(matchId));
      setSelectedMatch(refreshed);
      await loadMatches();
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setActionMsg({
        type: 'error',
        text: e.response?.data?.message || 'Không thể tham gia kèo đấu này.',
      });
    } finally {
      setActionLoading(false);
    }
  }

  // Xử lý Rời kèo khi kèo còn đang OPEN
  async function handleLeave(matchId: number) {
    setActionLoading(true);
    setActionMsg(null);
    try {
      const updated = await leaveMatch(matchId);
      setSelectedMatch(updated);
      setActionMsg({ type: 'success', text: 'Bạn đã rời khỏi kèo đấu.' });
      await loadMatches();
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setActionMsg({
        type: 'error',
        text: e.response?.data?.message || 'Không thể rời khỏi kèo đấu.',
      });
    } finally {
      setActionLoading(false);
    }
  }

  // Xử lý Chủ kèo Hủy kèo & Giải phóng sân (S4-07)
  async function handleCancel(matchId: number) {
    setActionLoading(true);
    setActionMsg(null);
    try {
      const res = await cancelMatch(matchId, cancelReasonInput.trim());
      setActionMsg({ type: 'success', text: res.message });
      showToast(res.message);
      setShowCancelConfirm(false);
      const refreshed = await fetchMatchById(matchId);
      setSelectedMatch(refreshed);
      await loadMatches();
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setActionMsg({
        type: 'error',
        text: e.response?.data?.message || 'Không thể hủy kèo đấu này.',
      });
    } finally {
      setActionLoading(false);
    }
  }

  // Thống kê nhanh KPI trên bảng tin
  const kpis = useMemo(() => {
    const openCount = matches.filter((m) => m.status === 'open').length;
    const findPlayerCount = matches.filter(
      (m) => m.status === 'open' && String(m.matchType).toUpperCase() !== 'FIND_OPPONENT'
    ).length;
    const findOpponentCount = matches.filter(
      (m) => m.status === 'open' && String(m.matchType).toUpperCase() === 'FIND_OPPONENT'
    ).length;
    const confirmedOrHeldCount = matches.filter(
      (m) => m.bookingStatus === 'HOLD' || m.bookingStatus === 'CONFIRMED'
    ).length;
    return { openCount, findPlayerCount, findOpponentCount, confirmedOrHeldCount };
  }, [matches]);

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {toastMsg && (
        <div className="fixed top-20 right-5 z-50 max-w-md bg-emerald-600 text-white px-4 py-3 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold flex items-center gap-2">
          <span>✓</span>
          <span>{toastMsg}</span>
        </div>
      )}

      {/* 1. HERO BANNER & NÚT TẠO KÈO GIỮ SÂN (S4-01, S4-02, S4-04) */}
      <div className="bg-gradient-to-br from-[#0f172a] via-[#1e293b] to-[#0c2f68] rounded-3xl p-6 sm:p-8 text-white shadow-xl relative overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 relative z-10">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/20 border border-blue-400/30 text-blue-200 text-xs font-bold mb-3">
              <span>⚡ WBS 5.1 & 5.2</span>
              <span>•</span>
              <span>Cáp kèo thông minh & Tự động Giữ / Xác nhận sân (TC03)</span>
            </div>
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black tracking-tight">
              Bảng Tin Cáp Kèo Thể Thao SportLink
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-2 leading-relaxed">
              Tạo kèo <strong>tuyển thêm người chơi</strong> hoặc <strong>tìm đối thủ giao hữu</strong>. Hệ thống tự động kiểm tra sân trống, khóa giữ sân tạm thời (<code className="text-amber-300">HOLD</code>), tự động chốt xác nhận sân (<code className="text-emerald-300">CONFIRMED</code>) ngay khi đủ quân và tự động giải phóng sân nếu hủy hoặc hết hạn!
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (!token) {
                  navigate('/login');
                  return;
                }
                handleSwitchCreateType('FIND_PLAYER');
                setIsCreateOpen(true);
              }}
              className="px-5 py-3 rounded-2xl bg-blue-500 hover:bg-blue-400 text-white font-extrabold text-xs sm:text-sm shadow-lg shadow-blue-500/30 transition cursor-pointer flex items-center gap-2"
            >
              <span>🏃</span>
              <span>+ Tạo kèo Thiếu người</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (!token) {
                  navigate('/login');
                  return;
                }
                handleSwitchCreateType('FIND_OPPONENT');
                setIsCreateOpen(true);
              }}
              className="px-5 py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs sm:text-sm shadow-lg shadow-amber-400/20 transition cursor-pointer flex items-center gap-2"
            >
              <span>⚔️</span>
              <span>+ Tạo kèo Tìm đối thủ</span>
            </button>
          </div>
        </div>

        {/* 4 Thẻ KPI nhanh */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-6 pt-6 border-t border-white/10">
          <div className="bg-white/10 backdrop-blur-xs rounded-2xl px-4 py-3 border border-white/10">
            <span className="text-[11px] text-slate-300 block">Kèo đang mở gom quân</span>
            <strong className="text-2xl font-black text-white">{kpis.openCount} kèo</strong>
          </div>
          <div className="bg-white/10 backdrop-blur-xs rounded-2xl px-4 py-3 border border-white/10">
            <span className="text-[11px] text-blue-200 block">🏃 Kèo tuyển thêm người</span>
            <strong className="text-2xl font-black text-blue-300">{kpis.findPlayerCount} kèo</strong>
          </div>
          <div className="bg-white/10 backdrop-blur-xs rounded-2xl px-4 py-3 border border-white/10">
            <span className="text-[11px] text-amber-200 block">⚔️ Kèo tìm đối thủ giao hữu</span>
            <strong className="text-2xl font-black text-amber-300">
              {kpis.findOpponentCount} kèo
            </strong>
          </div>
          <div className="bg-white/10 backdrop-blur-xs rounded-2xl px-4 py-3 border border-white/10">
            <span className="text-[11px] text-emerald-200 block">🔒 Kèo gắn giữ / chốt sân</span>
            <strong className="text-2xl font-black text-emerald-300">
              {kpis.confirmedOrHeldCount} sân
            </strong>
          </div>
        </div>
      </div>

      {/* 2. THANH TÌM KIẾM & BỘ LỌC ĐA CHIỀU (S4-02) */}
      <div className="mt-6 bg-white rounded-3xl border border-gray-200 shadow-xs p-4 sm:p-5 space-y-4">
        {/* Tabs Trạng thái Bảng tin */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-gray-100">
          <div className="flex flex-wrap items-center gap-1.5 bg-gray-100 p-1 rounded-2xl">
            {(
              [
                { id: 'ALL', label: '🔥 Tất cả bảng tin' },
                { id: 'OPEN', label: '🟢 Đang mở tìm người' },
                { id: 'FULL', label: '🏆 Đã đủ quân & Chốt sân' },
                ...(user ? [{ id: 'MY', label: '👤 Kèo của tôi' }] : []),
                { id: 'CLOSED', label: '⏰ Đã hủy / Hết hạn' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFeedTab(t.id as typeof feedTab)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  feedTab === t.id
                    ? 'bg-black text-white shadow-xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Bộ lọc nhanh theo Môn thể thao */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedSportId('ALL')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer shrink-0 ${
                selectedSportId === 'ALL'
                  ? 'bg-blue-600 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              Tất cả môn
            </button>
            {sports.map((sp) => (
              <button
                key={sp.id}
                type="button"
                onClick={() => setSelectedSportId(String(sp.id))}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer shrink-0 inline-flex items-center gap-1.5 ${
                  selectedSportId === String(sp.id)
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                <SportIconMono name={sp.name} className="w-3.5 h-3.5" />
                <span>{sp.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Hàng tìm kiếm từ khóa & lọc chi tiết */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadMatches();
          }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3"
        >
          <div className="lg:col-span-4 flex items-center gap-2 px-3.5 py-2 bg-gray-50 rounded-2xl border border-gray-200">
            <span className="text-gray-400 text-sm">🔍</span>
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="Tìm mã #M-..., tiêu đề kèo, tên sân, chủ kèo..."
              className="w-full text-xs sm:text-sm bg-transparent focus:outline-none text-gray-800"
            />
          </div>

          <select
            value={selectedMatchType}
            onChange={(e) => setSelectedMatchType(e.target.value)}
            className="lg:col-span-2 px-3 py-2 bg-gray-50 rounded-2xl border border-gray-200 text-xs font-bold text-gray-700 focus:outline-none cursor-pointer"
          >
            <option value="ALL">🎯 Mọi hình thức kèo</option>
            <option value="FIND_PLAYER">🏃 Thiếu người (Tuyển lẻ)</option>
            <option value="FIND_OPPONENT">⚔️ Tìm đối thủ (Cáp đội)</option>
          </select>

          <select
            value={selectedLevel}
            onChange={(e) => setSelectedLevel(e.target.value)}
            className="lg:col-span-2 px-3 py-2 bg-gray-50 rounded-2xl border border-gray-200 text-xs font-bold text-gray-700 focus:outline-none cursor-pointer"
          >
            <option value="ALL">🏅 Mọi trình độ</option>
            {SKILL_LEVELS.map((lv) => (
              <option key={lv} value={lv}>
                {lv}
              </option>
            ))}
          </select>

          <select
            value={selectedFacilityId}
            onChange={(e) => setSelectedFacilityId(e.target.value)}
            className="lg:col-span-2 px-3 py-2 bg-gray-50 rounded-2xl border border-gray-200 text-xs font-bold text-gray-700 focus:outline-none cursor-pointer"
          >
            <option value="ALL">🏢 Tất cả cơ sở sân</option>
            {facilities.map((f) => (
              <option key={f.facility_id} value={String(f.facility_id)}>
                {f.name}
              </option>
            ))}
          </select>

          <div className="lg:col-span-2 flex items-center gap-1.5">
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="flex-1 min-w-0 px-2.5 py-2 bg-gray-50 rounded-2xl border border-gray-200 text-xs font-bold text-gray-700 focus:outline-none"
            />
            <button
              type="submit"
              className="px-3.5 py-2 rounded-2xl bg-black hover:bg-gray-800 text-white text-xs font-bold cursor-pointer shrink-0"
            >
              Tìm
            </button>
            {(keyword ||
              selectedSportId !== 'ALL' ||
              selectedMatchType !== 'ALL' ||
              selectedLevel !== 'ALL' ||
              selectedFacilityId !== 'ALL' ||
              selectedDate) && (
              <button
                type="button"
                onClick={() => {
                  setKeyword('');
                  setSelectedSportId('ALL');
                  setSelectedMatchType('ALL');
                  setSelectedLevel('ALL');
                  setSelectedFacilityId('ALL');
                  setSelectedDate('');
                }}
                title="Xóa bộ lọc"
                className="px-2.5 py-2 rounded-2xl bg-gray-100 hover:bg-gray-200 text-gray-600 text-xs font-bold cursor-pointer shrink-0"
              >
                ↺
              </button>
            )}
          </div>
        </form>
      </div>

      {/* 3. DANH SÁCH THẺ KÈO ĐẤU TRÊN BẢNG TIN (S4-02, S4-04, S4-05, S4-07) */}
      <div className="mt-6">
        {loading ? (
          <div className="text-center py-20 text-gray-400 font-semibold">
            Đang tải bảng tin cáp kèo thể thao...
          </div>
        ) : matches.length === 0 ? (
          <div className="bg-white rounded-3xl border border-gray-200 p-12 text-center shadow-2xs">
            <div className="text-4xl mb-3">⚽</div>
            <h3 className="text-lg font-extrabold text-gray-900">
              Chưa có kèo đấu nào khớp với bộ lọc hiện tại
            </h3>
            <p className="text-xs sm:text-sm text-gray-500 mt-1 max-w-md mx-auto">
              Hãy là người đầu tiên mở kèo tuyển đồng đội hoặc tìm đối thủ giao hữu — hệ thống sẽ tự động kiểm tra và giữ sân trống cho kèo của bạn!
            </p>
            <div className="mt-5 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  if (!token) {
                    navigate('/login');
                    return;
                  }
                  setIsCreateOpen(true);
                }}
                className="px-5 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold cursor-pointer shadow-md"
              >
                + Tạo kèo & Giữ sân ngay
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {matches.map((match) => {
              const isHighlighted = highlightedMatchId === match.id;
              const isOpponent = String(match.matchType).toUpperCase() === 'FIND_OPPONENT';
              const maxP = match.maxPlayers || 2;
              const curP = match.currentPlayers ?? 1;
              const progressPct = Math.min(100, Math.round((curP / Math.max(1, maxP)) * 100));
              const countdown =
                match.bookingStatus === 'HOLD'
                  ? formatHoldCountdown(match.holdExpiresAt, nowMs)
                  : null;

              return (
                <div
                  id={`match-card-${match.id}`}
                  key={match.id}
                  onClick={() => handleSelectMatch(match)}
                  className={`bg-white rounded-3xl border p-5 flex flex-col justify-between transition-all duration-300 cursor-pointer hover:shadow-xl hover:-translate-y-0.5 ${
                    isHighlighted
                      ? 'border-blue-500 ring-4 ring-blue-500/20 shadow-xl'
                      : 'border-gray-200/90 hover:border-gray-400'
                  }`}
                >
                  <div>
                    {/* Hàng 1: Loại kèo + Môn thể thao + Mã kèo */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold ${
                            isOpponent
                              ? 'bg-amber-100 text-amber-900 border border-amber-300'
                              : 'bg-blue-50 text-blue-700 border border-blue-200'
                          }`}
                        >
                          {isOpponent ? '⚔️ Tìm đối thủ' : '🏃 Tuyển thêm người'}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-gray-900 text-white">
                          <SportIconMono name={match.sport} className="w-3 h-3" />
                          <span>{match.sport}</span>
                        </span>
                      </div>

                      <span className="text-[11px] font-mono font-extrabold text-gray-400">
                        #M-{match.id}
                      </span>
                    </div>

                    {/* Hàng 2: Tiêu đề kèo & Tên đội */}
                    <h3 className="text-base font-extrabold text-gray-900 mt-3 line-clamp-1">
                      {match.title || `Kèo ${match.sport} #M-${match.id}`}
                    </h3>
                    {match.teamName && (
                      <p className="text-xs font-bold text-indigo-700 mt-0.5">
                        🛡️ Đội chủ kèo: {match.teamName}
                        {match.opponentTeamName ? ` ⚔️ ${match.opponentTeamName}` : ''}
                      </p>
                    )}

                    {/* Hàng 3: Ngày giờ & Địa điểm sân */}
                    <div className="mt-3 p-3 rounded-2xl bg-gray-50 border border-gray-100 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between text-gray-800 font-bold">
                        <span>
                          📅 {formatDateVi(match.bookingDate) || 'Hôm nay'} •{' '}
                          <span className="text-blue-700">
                            {match.startClock} - {match.endClock}
                          </span>
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-white border border-gray-200 text-[11px] text-gray-700">
                          {match.level || 'Mọi trình độ'}
                        </span>
                      </div>

                      {match.courtName ? (
                        <div className="text-gray-600">
                          <p className="font-bold text-gray-800 truncate">
                            🏟️ {match.courtName}
                          </p>
                          {match.facilityName && (
                            <p className="text-[11px] text-gray-500 truncate">
                              📍 {match.facilityName}
                              {match.facilityAddress ? ` — ${match.facilityAddress}` : ''}
                            </p>
                          )}
                        </div>
                      ) : match.facilityName ? (
                        <div>
                          <p className="font-bold text-blue-700 truncate">
                            📍 {match.facilityName}{' '}
                            <span className="font-medium text-xs text-slate-500">
                              (Đủ quân sẽ tự động xếp sân)
                            </span>
                          </p>
                          {match.facilityAddress && (
                            <p className="text-[11px] text-gray-500 truncate">
                              {match.facilityAddress}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="text-gray-500 italic">📍 Sân tự do / Thỏa thuận địa điểm</p>
                      )}
                    </div>

                    {/* Hàng 4: Trạng thái Giữ sân (HOLD) / Tự động Xác nhận sân (CONFIRMED - TC03) / Đã giải phóng sân */}
                    {match.bookingId && (
                      <div className="mt-2.5">
                        {match.bookingStatus === 'HOLD' && match.status === 'open' ? (
                          <div className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold flex items-center justify-between">
                            <span>🔒 Đang giữ sân (#SPL-{match.bookingId})</span>
                            {countdown && (
                              <span className="font-mono bg-amber-200/70 px-2 py-0.5 rounded-md text-amber-950">
                                ⏳ {countdown}
                              </span>
                            )}
                          </div>
                        ) : match.bookingStatus === 'CONFIRMED' ? (
                          <div className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold flex items-center justify-between">
                            <span>✅ Đã chốt xác nhận sân (#SPL-{match.bookingId})</span>
                            <span>Đủ quân</span>
                          </div>
                        ) : (
                          <div className="px-3 py-1.5 rounded-xl bg-gray-100 border border-gray-200 text-gray-600 text-[11px] font-semibold flex items-center justify-between">
                            <span>🔓 Đã giải phóng sân (#SPL-{match.bookingId})</span>
                            <span>{match.bookingStatus}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Hàng 5: Thanh tiến độ số lượng người / đội */}
                    <div className="mt-3.5">
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-bold text-gray-700">
                          {isOpponent
                            ? match.slots > 0
                              ? 'Đang chờ 1 đội đối thủ nhận kèo'
                              : 'Hai đội đã chốt kèo thành công!'
                            : `Quân số: ${curP}/${maxP} người`}
                        </span>
                        <span
                          className={`font-extrabold ${
                            match.status === 'open'
                              ? 'text-blue-600'
                              : match.status === 'full' || match.status === 'confirmed'
                                ? 'text-emerald-600'
                                : 'text-gray-500'
                          }`}
                        >
                          {match.status === 'open'
                            ? isOpponent
                              ? 'Còn 1 suất Đội B'
                              : `Thiếu ${match.slots} người`
                            : match.status === 'full' || match.status === 'confirmed'
                              ? '✓ Đủ người'
                              : match.status === 'expired'
                                ? 'Hết hạn giữ sân'
                                : 'Đã hủy'}
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-gray-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            match.status === 'full' || match.status === 'confirmed'
                              ? 'bg-emerald-500'
                              : match.status === 'open'
                                ? 'bg-blue-600'
                                : 'bg-gray-400'
                          }`}
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Chân thẻ: Chủ kèo, Chi phí dự kiến & Nút hành động */}
                  <div className="mt-4 pt-3.5 border-t border-gray-100 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[11px] text-gray-400 block truncate">
                        Chủ kèo: <strong className="text-gray-700">{match.hostName}</strong> (★{' '}
                        {match.hostReputation ?? 5.0})
                      </span>
                      <strong className="text-sm font-black text-emerald-700">
                        {match.estimatedCostPerPerson === 0
                          ? 'Miễn phí (Bao sân)'
                          : match.estimatedCostPerPerson != null
                            ? `~${formatCurrency(match.estimatedCostPerPerson)}/${
                                isOpponent && match.costSplitType === '50_50' ? 'đội' : 'người'
                              }`
                            : 'Thỏa thuận chia sân'}
                      </strong>
                    </div>

                    <span
                      className={`px-3.5 py-2 rounded-xl text-xs font-extrabold shrink-0 ${
                        match.status === 'open'
                          ? match.isJoined
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-black text-white'
                          : match.status === 'full' || match.status === 'confirmed'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-gray-100 text-gray-500'
                      }`}
                    >
                      {match.status === 'open'
                        ? match.isHost
                          ? 'Quản lý kèo'
                          : match.isJoined
                            ? '✓ Đã tham gia'
                            : isOpponent
                              ? '⚔️ Nhận kèo'
                              : '+ Tham gia'
                        : 'Xem chi tiết'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* MODAL 1: TẠO KÈO MỚI & TỰ ĐỘNG KIỂM TRA / GIỮ SÂN (S4-01 & S4-04)         */}
      {/* ========================================================================= */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-7 shadow-2xl border border-gray-100 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3.5 border-b border-gray-100">
              <div>
                <span className="text-[11px] font-extrabold text-blue-600 uppercase tracking-wider">
                  WBS 5.1 & 5.2 • Tạo kèo & Giữ sân tự động
                </span>
                <h2 className="text-xl font-black text-gray-900 mt-0.5">
                  Mở Kèo Thể Thao Mới
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsCreateOpen(false);
                  if (openCreateOnLoad) navigate('/matches', { replace: true });
                }}
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-600 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmitCreateMatch} className="mt-4 space-y-4 text-xs sm:text-sm">
              {/* Chọn hình thức kèo: Thiếu người vs Tìm đối thủ (S4-01) */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => handleSwitchCreateType('FIND_PLAYER')}
                  className={`p-3.5 rounded-2xl border-2 text-left transition cursor-pointer ${
                    createType === 'FIND_PLAYER'
                      ? 'border-blue-600 bg-blue-50/70'
                      : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <div className="font-extrabold text-gray-900 flex items-center gap-1.5">
                    <span>🏃</span>
                    <span>Kèo Thiếu Người</span>
                  </div>
                  <p className="text-[11px] text-gray-500 mt-1">
                    Nhóm đã có người nhưng còn thiếu vài vị trí, tuyển thêm người chơi lẻ ghép đội.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => handleSwitchCreateType('FIND_OPPONENT')}
                  className={`p-3.5 rounded-2xl border-2 text-left transition cursor-pointer ${
                    createType === 'FIND_OPPONENT'
                      ? 'border-amber-500 bg-amber-50/70'
                      : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <div className="font-extrabold text-gray-900 flex items-center gap-1.5">
                    <span>⚔️</span>
                    <span>Kèo Tìm Đối Thủ</span>
                  </div>
                  <p className="text-[11px] text-gray-500 mt-1">
                    Đã có sẵn 1 đội hoàn chỉnh, cần tìm 1 đội đối thủ giao hữu cùng trình độ.
                  </p>
                </button>
              </div>

              {/* Môn thể thao, Ngày & Khung giờ */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-1">
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Môn thể thao *
                  </label>
                  <select
                    value={createSportId}
                    onChange={(e) => setCreateSportId(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 font-bold text-gray-800 focus:outline-none focus:border-blue-500"
                  >
                    {sports.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Ngày đấu *</label>
                  <input
                    type="date"
                    min={getLocalTodayIso()}
                    value={createDate}
                    onChange={(e) => handleCreateDateChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 font-bold text-gray-800 focus:outline-none focus:border-blue-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Từ giờ *</label>
                  <select
                    value={createStartTime}
                    onChange={(e) => handleCreateStartChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 font-bold text-gray-800 focus:outline-none focus:border-blue-500"
                  >
                    {BOOKING_START_TIMES.map((t) => {
                      const past = isPastBookingSlot(createDate, t);
                      return (
                        <option key={t} value={t} disabled={past}>
                          {t} {past ? '(Đã qua)' : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Đến giờ *</label>
                  <select
                    value={createEndTime}
                    onChange={(e) => setCreateEndTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 font-bold text-gray-800 focus:outline-none focus:border-blue-500"
                  >
                    {BOOKING_END_TIMES.filter(
                      (t) => timeToMinutes(t) > timeToMinutes(createStartTime)
                    ).map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Cấu hình Số lượng người / Tên đội */}
              {createType === 'FIND_PLAYER' ? (
                <div className="p-3.5 rounded-2xl bg-blue-50/50 border border-blue-100 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Tổng số người cả trận *
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={30}
                      value={createMaxPlayers}
                      onChange={(e) => {
                        const v = Math.max(2, Number(e.target.value));
                        setCreateMaxPlayers(v);
                        if (createInitialPlayers >= v) {
                          setCreateInitialPlayers(Math.max(1, v - 1));
                        }
                      }}
                      className="w-full px-3 py-2 bg-white rounded-xl border border-gray-200 font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Nhóm bạn đã có *
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, createMaxPlayers - 1)}
                      value={createInitialPlayers}
                      onChange={(e) =>
                        setCreateInitialPlayers(
                          Math.max(1, Math.min(createMaxPlayers - 1, Number(e.target.value)))
                        )
                      }
                      className="w-full px-3 py-2 bg-white rounded-xl border border-gray-200 font-bold"
                    />
                  </div>
                  <div className="flex flex-col justify-center bg-white rounded-xl px-3 py-2 border border-blue-200">
                    <span className="text-[11px] text-gray-500">Số chỗ cần tuyển thêm:</span>
                    <strong className="text-base font-black text-blue-700">
                      Thiếu {Math.max(1, createMaxPlayers - createInitialPlayers)} người
                    </strong>
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-2xl bg-amber-50/60 border border-amber-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Tên đội của bạn (Đội A)
                    </label>
                    <input
                      type="text"
                      value={createTeamName}
                      onChange={(e) => setCreateTeamName(e.target.value)}
                      placeholder="VD: FC Kỹ Thuật PTIT / CLB Pickleball Thủ Đức"
                      className="w-full px-3 py-2 bg-white rounded-xl border border-gray-200 font-medium"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Quy mô cáp đội
                    </label>
                    <select
                      value={createMaxPlayers}
                      onChange={(e) => {
                        const total = Number(e.target.value);
                        setCreateMaxPlayers(total);
                        setCreateInitialPlayers(total === 2 ? 1 : Math.floor(total / 2));
                      }}
                      className="w-full px-3 py-2 bg-white rounded-xl border border-gray-200 font-bold"
                    >
                      <option value={2}>1 Đội Chủ nhà vs 1 Đội Đối thủ (Chốt nhanh 1 click)</option>
                      <option value={4}>Giao hữu Đôi 2 vs 2 (4 người)</option>
                      <option value={10}>Giao hữu Sân 5 vs 5 (10 người)</option>
                      <option value={14}>Giao hữu Sân 7 vs 7 (14 người)</option>
                    </select>
                  </div>
                </div>
              )}

              {/* [S4-04] KHU VỰC TỰ ĐỘNG KIỂM TRA SÂN TRỐNG & KHÓA GIỮ SÂN (HOLD) */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-extrabold text-slate-900 block">
                      🏟️ Chọn sân tự động kiểm tra trống & Giữ sân tạm thời (S4-04)
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Sân được chọn sẽ chuyển sang trạng thái <strong>HOLD</strong> cho kèo của bạn và tự động <strong>CONFIRMED</strong> khi đủ người!
                    </span>
                  </div>

                  <select
                    value={createFacilityFilter}
                    onChange={(e) => setCreateFacilityFilter(e.target.value)}
                    className="px-2.5 py-1.5 bg-white rounded-xl border border-slate-200 text-xs font-bold text-slate-700"
                  >
                    <option value="ALL">Tất cả cơ sở</option>
                    {facilities.map((f) => (
                      <option key={f.facility_id} value={String(f.facility_id)}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>

                {loadingCourts ? (
                  <div className="py-6 text-center text-xs text-slate-400">
                    Đang kiểm tra tình trạng sân trống theo thời gian thực...
                  </div>
                ) : availableCourts.length === 0 ? (
                  <div className="py-4 text-center text-xs text-amber-700 bg-amber-50 rounded-xl border border-amber-200">
                    Không có sân nào thuộc môn thể thao này tại cơ sở đang lọc. Bạn có thể đổi môn/cơ sở hoặc tạo kèo tự do chưa chốt sân.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-48 overflow-y-auto pr-1">
                    {availableCourts.map((c) => {
                      const selected = createCourtId === c.courtId;
                      return (
                        <button
                          key={c.courtId}
                          type="button"
                          disabled={!c.isAvailable}
                          onClick={() => setCreateCourtId(c.courtId)}
                          className={`p-3 rounded-xl border text-left transition ${
                            !c.isAvailable
                              ? 'bg-gray-100 border-gray-200 opacity-60 cursor-not-allowed'
                              : selected
                                ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-500/20 cursor-pointer'
                                : 'bg-white border-slate-200 hover:border-slate-400 cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-extrabold text-slate-900 truncate">
                              {c.courtName}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                                c.isAvailable
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-red-100 text-red-700'
                              }`}
                            >
                              {c.isAvailable ? '🟢 Trống' : '🔴 Đã bận'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {c.facilityName}
                          </p>
                          {c.isAvailable ? (
                            <div className="mt-1.5 flex items-center justify-between text-[11px]">
                              <span className="font-bold text-slate-700">
                                Giá sân: {formatCurrency(c.totalPrice)}
                              </span>
                              <span className="font-extrabold text-emerald-700">
                                ~
                                {formatCurrency(
                                  createType === 'FIND_OPPONENT' && createCostSplit === '50_50'
                                    ? c.costPerTeam
                                    : c.estimatedCostPerPerson
                                )}
                                /{createType === 'FIND_OPPONENT' && createCostSplit === '50_50' ? 'đội' : 'người'}
                              </span>
                            </div>
                          ) : (
                            <p className="mt-1 text-[10px] text-red-600 font-semibold truncate">
                              {c.conflictReason}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 text-xs">
                  <label className="inline-flex items-center gap-2 cursor-pointer text-slate-600 font-semibold">
                    <input
                      type="checkbox"
                      checked={createCourtId === -1}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setCreateCourtId(-1);
                        } else {
                          const firstAvail = availableCourts.find((c) => c.isAvailable);
                          setCreateCourtId(firstAvail ? firstAvail.courtId : null);
                        }
                      }}
                    />
                    <span>
                      Chỉ chọn Cơ sở (Chưa chọn sân cụ thể — đủ người hệ thống tự động xếp sân trống)
                    </span>
                  </label>

                  {createCourtId !== null && createCourtId >= 0 && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-bold text-slate-600">
                        Thời hạn giữ sân:
                      </span>
                      <select
                        value={createHoldMinutes}
                        onChange={(e) => setCreateHoldMinutes(Number(e.target.value))}
                        className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-bold text-amber-800"
                      >
                        <option value={0}>Trước giờ đá 15 phút (Thực tế — Khuyên dùng)</option>
                        <option value={30}>30 phút</option>
                        <option value={60}>60 phút</option>
                        <option value={120}>2 giờ</option>
                        <option value={240}>4 giờ</option>
                      </select>
                    </div>
                  )}
                </div>
              </div>

              {/* Trình độ, Chia tiền & SĐT liên hệ */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Trình độ yêu cầu
                  </label>
                  <select
                    value={createLevel}
                    onChange={(e) => setCreateLevel(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 font-semibold"
                  >
                    {SKILL_LEVELS.map((lv) => (
                      <option key={lv} value={lv}>
                        {lv}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Hình thức chia tiền sân
                  </label>
                  <select
                    value={createCostSplit}
                    onChange={(e) =>
                      setCreateCostSplit(
                        e.target.value as 'EQUAL' | '50_50' | '70_30' | 'HOST_FREE'
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 font-semibold"
                  >
                    <option value="EQUAL">Chia đều đầu người</option>
                    <option value="50_50">Chia 50/50 hai đội</option>
                    <option value="70_30">Thua 70% - Thắng 30%</option>
                    <option value="HOST_FREE">Chủ kèo bao sân (Miễn phí)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    SĐT liên hệ chủ kèo
                  </label>
                  <input
                    type="tel"
                    value={createPhone}
                    onChange={(e) => setCreatePhone(e.target.value)}
                    placeholder="0912345678"
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 font-semibold"
                  />
                </div>
              </div>

              {/* Tiêu đề & Ghi chú kèo */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Tiêu đề kèo (để trống sẽ tạo tự động)
                  </label>
                  <input
                    type="text"
                    value={createTitle}
                    onChange={(e) => setCreateTitle(e.target.value)}
                    placeholder="VD: Giao lưu Bóng đá 5v5 vui vẻ không quạu"
                    className="w-full px-3 py-2 rounded-xl border border-gray-200"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Ghi chú thêm (màu áo, vị trí cần tuyển...)
                  </label>
                  <input
                    type="text"
                    value={createDescription}
                    onChange={(e) => setCreateDescription(e.target.value)}
                    placeholder="VD: Cần 1 thủ môn + 2 hậu vệ, mang giày đinh TF"
                    className="w-full px-3 py-2 rounded-xl border border-gray-200"
                  />
                </div>
              </div>

              {createError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">
                  ⚠️ {createError}
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => {
                    setIsCreateOpen(false);
                    if (openCreateOnLoad) navigate('/matches', { replace: true });
                  }}
                  className="px-4 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  disabled={creatingMatch}
                  className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold shadow-lg cursor-pointer"
                >
                  {creatingMatch
                    ? 'Đang khóa sân & mở kèo...'
                    : createCourtId && createCourtId > 0
                      ? '🔒 Đăng kèo & Tự động Giữ sân'
                      : '📢 Đăng kèo lên bảng tin'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: CHI TIẾT KÈO ĐẤU, THAM GIA CHỐT SÂN (TC03) & HỦY GIẢI PHÓNG SÂN   */}
      {/* ========================================================================= */}
      {selectedMatch && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 sm:p-7 shadow-2xl border border-gray-100 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-gray-100">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full bg-gray-900 text-white text-[11px] font-bold">
                    {selectedMatch.sport}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      String(selectedMatch.matchType).toUpperCase() === 'FIND_OPPONENT'
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-blue-100 text-blue-800'
                    }`}
                  >
                    {String(selectedMatch.matchType).toUpperCase() === 'FIND_OPPONENT'
                      ? '⚔️ Tìm đối thủ giao hữu'
                      : '🏃 Tuyển thêm người chơi'}
                  </span>
                  <span className="text-xs font-mono font-bold text-gray-400">
                    #M-{selectedMatch.id}
                  </span>
                </div>
                <h3 className="text-lg sm:text-xl font-black text-gray-900 mt-1.5">
                  {selectedMatch.title || `Kèo ${selectedMatch.sport} #M-${selectedMatch.id}`}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => {
                  setSelectedMatch(null);
                  setActionMsg(null);
                }}
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-600 font-bold cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs sm:text-sm">
              {/* Banner trạng thái Giữ sân / Xác nhận sân (S4-04, S4-05, S4-07) */}
              {selectedMatch.bookingId && (
                <div
                  className={`p-3.5 rounded-2xl border ${
                    selectedMatch.bookingStatus === 'CONFIRMED'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : selectedMatch.bookingStatus === 'HOLD' && selectedMatch.status === 'open'
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-gray-100 border-gray-200 text-gray-700'
                  }`}
                >
                  <div className="flex items-center justify-between font-extrabold">
                    <span>
                      {selectedMatch.bookingStatus === 'CONFIRMED'
                        ? `✅ ĐÃ TỰ ĐỘNG XÁC NHẬN SÂN (#SPL-${selectedMatch.bookingId})`
                        : selectedMatch.bookingStatus === 'HOLD' && selectedMatch.status === 'open'
                          ? `🔒 ĐANG TẠM GIỮ SÂN (#SPL-${selectedMatch.bookingId})`
                          : `🔓 ĐÃ GIẢI PHÓNG LỊCH SÂN (#SPL-${selectedMatch.bookingId})`}
                    </span>
                    {selectedMatch.bookingStatus === 'HOLD' && selectedMatch.status === 'open' && (
                      <span className="font-mono bg-amber-200/80 px-2 py-0.5 rounded-lg text-xs">
                        ⏳ {formatHoldCountdown(selectedMatch.holdExpiresAt, nowMs)}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] mt-1 opacity-90">
                    {selectedMatch.bookingStatus === 'CONFIRMED'
                      ? 'Kèo đã gom đủ người nên hệ thống đã tự động khóa xác nhận sân chính thức và gửi thông báo tới Chủ sân & toàn bộ thành viên (TC03).'
                      : selectedMatch.bookingStatus === 'HOLD' && selectedMatch.status === 'open'
                        ? 'Khung giờ sân đang được khóa tạm thời cho kèo này. Ngay khi đủ số lượng người tham gia, đơn sân sẽ tự động chuyển sang ĐÃ XÁC NHẬN.'
                        : selectedMatch.cancelReason ||
                          'Khung giờ sân đã được mở lại cho người chơi khác đặt.'}
                  </p>
                </div>
              )}

              {/* Thông tin chi tiết Kèo */}
              <div className="p-4 rounded-2xl bg-gray-50 border border-gray-100 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div>
                  <span className="text-gray-400 block">Chủ kèo</span>
                  <strong className="text-gray-900">
                    {selectedMatch.hostName} (★ {selectedMatch.hostReputation ?? 5.0})
                  </strong>
                  {selectedMatch.hostPhone && (
                    <span className="block text-blue-600 font-semibold">
                      📞 {selectedMatch.hostPhone}
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-gray-400 block">Thời gian thi đấu</span>
                  <strong className="text-blue-700">
                    {formatDateVi(selectedMatch.bookingDate)} • {selectedMatch.startClock} -{' '}
                    {selectedMatch.endClock}
                  </strong>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-gray-400 block">Địa điểm sân thi đấu</span>
                  <strong className="text-gray-900">
                    {selectedMatch.courtName
                      ? `${selectedMatch.courtName}${
                          selectedMatch.facilityName ? ` — ${selectedMatch.facilityName}` : ''
                        }`
                      : selectedMatch.facilityName
                        ? `${selectedMatch.facilityName} (Chờ đủ quân để tự động xếp sân trống)`
                        : 'Thỏa thuận sân'}
                  </strong>
                  {selectedMatch.facilityAddress && (
                    <span className="block text-gray-500">{selectedMatch.facilityAddress}</span>
                  )}
                </div>
                <div>
                  <span className="text-gray-400 block">Quân số & Trình độ</span>
                  <strong className="text-gray-900">
                    {selectedMatch.currentPlayers ?? 1}/{selectedMatch.maxPlayers ?? 2} người •{' '}
                    {selectedMatch.level || 'Mọi trình độ'}
                  </strong>
                </div>
                <div>
                  <span className="text-gray-400 block">
                    Chi phí ({COST_SPLIT_LABELS[selectedMatch.costSplitType || 'EQUAL'] || 'Chia đều'})
                  </span>
                  <strong className="text-emerald-700">
                    {selectedMatch.totalCourtCost != null && (
                      <span>Tổng sân {formatCurrency(selectedMatch.totalCourtCost)} • </span>
                    )}
                    {selectedMatch.estimatedCostPerPerson === 0
                      ? 'Miễn phí'
                      : selectedMatch.estimatedCostPerPerson != null
                        ? `~${formatCurrency(selectedMatch.estimatedCostPerPerson)}/suất`
                        : 'Thỏa thuận'}
                  </strong>
                </div>
                {selectedMatch.description && (
                  <div className="sm:col-span-2 pt-1.5 border-t border-gray-200/70">
                    <span className="text-gray-400 block">Ghi chú từ chủ kèo:</span>
                    <p className="text-gray-700 font-medium">{selectedMatch.description}</p>
                  </div>
                )}
              </div>

              {/* Danh sách thành viên đã tham gia (Đội A / Đội B) */}
              {selectedMatch.participants && selectedMatch.participants.length > 0 && (
                <div>
                  <h4 className="text-xs font-extrabold text-gray-700 uppercase tracking-wider mb-2">
                    👥 Danh sách người chơi trong kèo ({selectedMatch.currentPlayers}/
                    {selectedMatch.maxPlayers})
                  </h4>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {selectedMatch.participants.map((p) => (
                      <div
                        key={p.participantId}
                        className="px-3 py-2 rounded-xl bg-white border border-gray-200 flex items-center justify-between text-xs"
                      >
                        <div>
                          <span className="font-bold text-gray-900">{p.fullName}</span>
                          {p.role === 'HOST' && (
                            <span className="ml-1.5 px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 text-[10px] font-extrabold">
                              Chủ kèo
                            </span>
                          )}
                          {p.slotsCount > 1 && (
                            <span className="ml-1.5 px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 text-[10px] font-bold">
                              {p.slotsCount} suất
                            </span>
                          )}
                          {p.joinNote && (
                            <span className="block text-[11px] text-gray-500">{p.joinNote}</span>
                          )}
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                            p.teamSide === 'TEAM_A'
                              ? 'bg-indigo-50 text-indigo-700'
                              : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {p.teamSide === 'TEAM_A' ? 'Đội A' : 'Đội B'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Form nhập thông tin Tham gia kèo khi kèo đang OPEN và user chưa tham gia */}
              {selectedMatch.status === 'open' && !selectedMatch.isJoined && (
                <div className="p-3.5 rounded-2xl bg-blue-50/60 border border-blue-200 space-y-2.5">
                  <span className="text-xs font-extrabold text-blue-900 block">
                    {String(selectedMatch.matchType).toUpperCase() === 'FIND_OPPONENT'
                      ? '⚔️ Thông tin Đội đối thủ nhận kèo:'
                      : '⚡ Đăng ký tham gia kèo đấu:'}
                  </span>

                  {String(selectedMatch.matchType).toUpperCase() === 'FIND_OPPONENT' ? (
                    <input
                      type="text"
                      value={joinOpponentTeamName}
                      onChange={(e) => setJoinOpponentTeamName(e.target.value)}
                      placeholder="Nhập tên Đội / Nhóm của bạn (VD: FC Điện Tử PTIT)..."
                      className="w-full px-3 py-2 bg-white rounded-xl border border-blue-200 text-xs font-medium"
                    />
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] font-bold text-gray-600 mb-0.5">
                          Số người tham gia
                        </label>
                        <select
                          value={joinSlotsCount}
                          onChange={(e) => setJoinSlotsCount(Number(e.target.value))}
                          className="w-full px-2.5 py-2 bg-white rounded-xl border border-blue-200 text-xs font-bold"
                        >
                          {Array.from(
                            { length: Math.max(1, selectedMatch.slots) },
                            (_, idx) => idx + 1
                          ).map((n) => (
                            <option key={n} value={n}>
                              {n} người {n === selectedMatch.slots ? '(Chốt đủ quân!)' : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-bold text-gray-600 mb-0.5">
                          Ghi chú vị trí / lời nhắn
                        </label>
                        <input
                          type="text"
                          value={joinNote}
                          onChange={(e) => setJoinNote(e.target.value)}
                          placeholder="VD: Đá tiền vệ / Đi đúng giờ"
                          className="w-full px-3 py-2 bg-white rounded-xl border border-blue-200 text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Khu vực xác nhận Hủy kèo & Giải phóng sân cho Chủ kèo (S4-07) */}
              {showCancelConfirm && selectedMatch.isHost && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 space-y-2.5">
                  <span className="text-xs font-extrabold text-rose-800 block">
                    ⚠️ Xác nhận hủy kèo & Giải phóng lịch giữ sân ngay lập tức:
                  </span>
                  <input
                    type="text"
                    value={cancelReasonInput}
                    onChange={(e) => setCancelReasonInput(e.target.value)}
                    placeholder="Nhập lý do hủy kèo để thông báo cho các thành viên..."
                    className="w-full px-3 py-2 bg-white rounded-xl border border-rose-200 text-xs"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCancelConfirm(false)}
                      className="px-3 py-1.5 rounded-xl bg-white border border-gray-200 text-xs font-bold text-gray-600 cursor-pointer"
                    >
                      Quay lại
                    </button>
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => handleCancel(selectedMatch.id)}
                      className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer"
                    >
                      {actionLoading ? 'Đang hủy & mở sân...' : 'Xác nhận Hủy kèo & Giải phóng sân'}
                    </button>
                  </div>
                </div>
              )}

              {actionMsg && (
                <div
                  className={`p-3 rounded-xl text-xs font-bold ${
                    actionMsg.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-red-50 text-red-700 border border-red-200'
                  }`}
                >
                  {actionMsg.text}
                </div>
              )}

              {/* Thanh nút thao tác dưới cùng */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-gray-100">
                <Link
                  to="/bookings"
                  className="text-xs font-bold text-blue-600 hover:underline"
                >
                  Xem Lịch đặt sân của tôi →
                </Link>

                <div className="flex items-center gap-2">
                  {['open', 'full', 'confirmed'].includes(selectedMatch.status) &&
                    user &&
                    Number(user.id) === Number(selectedMatch.hostId) &&
                    !showCancelConfirm && (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => setShowCancelConfirm(true)}
                        className="px-4 py-2 rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 text-xs font-extrabold transition cursor-pointer"
                      >
                        🚫 Hủy kèo & Giải phóng sân
                      </button>
                    )}

                  {selectedMatch.status === 'open' &&
                    selectedMatch.isJoined &&
                    !selectedMatch.isHost && (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => handleLeave(selectedMatch.id)}
                        className="px-4 py-2 rounded-xl bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 text-xs font-bold transition cursor-pointer"
                      >
                        Rời kèo
                      </button>
                    )}

                  {selectedMatch.status === 'open' && !selectedMatch.isJoined && (
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => handleJoin(selectedMatch.id)}
                      className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-md transition cursor-pointer disabled:opacity-50"
                    >
                      {actionLoading
                        ? 'Đang xử lý...'
                        : String(selectedMatch.matchType).toUpperCase() === 'FIND_OPPONENT'
                          ? '⚔️ Nhận kèo đối thủ & Chốt sân'
                          : '⚡ Tham gia kèo ngay'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setSelectedMatch(null)}
                    className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold transition cursor-pointer"
                  >
                    Đóng
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
