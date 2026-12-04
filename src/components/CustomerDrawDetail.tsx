import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import jsQR from 'jsqr';
import {
  Archive,
  ArrowLeft,
  Calendar,
  CalendarCheck,
  Camera,
  CameraOff,
  CircleCheck,
  CirclePause,
  CirclePlay,
  FileText,
  Info,
  ImageUp,
  Layers,
  PenLine,
  Plus,
  QrCode,
  Ticket,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react';
import type {
  AuthUser,
  Draw,
  Entrant,
  PublicEntryVerifyResult,
  UserRole,
  Voucher,
  Winner,
} from '../types.ts';
import {
  ApiError,
  STATUS_BADGES,
  api,
  canEditRole,
  formatDate,
  formatDateTime,
  formatDrawDateDisplay,
  isAdminRole,
  setAuthToken,
} from '../lib/api.ts';
import { usePosterTheme, type PosterTheme } from '../lib/posterTheme.ts';
import { TicketPackVisual } from './TicketPackVisual.tsx';

type DetailTabId = 'details' | 'entrants' | 'winners' | 'vouchers';

const BARCODE_FORMATS = [
  'qr_code',
  'code_128',
  'code_39',
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'itf',
];

interface BarcodeDetectorInstance {
  detect(
    source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement
  ): Promise<Array<{ rawValue?: string }>>;
}

async function decodeBarcodeFromSource(
  source: HTMLVideoElement | HTMLImageElement,
  canvas: HTMLCanvasElement
): Promise<string | null> {
  const win = window as unknown as {
    BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorInstance;
  };
  if (typeof win.BarcodeDetector === 'function') {
    try {
      const detector = new win.BarcodeDetector({ formats: BARCODE_FORMATS });
      const results = await detector.detect(source);
      const hit = results.find((item) => Boolean(item.rawValue?.trim()));
      if (hit?.rawValue) return hit.rawValue.trim();
    } catch {
      // fall through to jsQR
    }
  }

  const width =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth
        : 0;
  const height =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight
        : 0;
  if (!width || !height) return null;

  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);
  return (
    jsQR(imageData.data, imageData.width, imageData.height, {
      inversionAttempts: 'dontInvert',
    })?.data?.trim() || null
  );
}


interface CircularRingProps {
  percent: number;
  size?: number;
  strokeWidth?: number;
  label: string;
  valueText: string;
  accent?: 'cyan' | 'indigo';
  strokeColor?: string;
  trackColor?: string;
}

function CircularRing({
  percent,
  size = 112,
  strokeWidth = 9,
  label,
  valueText,
  accent = 'indigo',
  strokeColor,
  trackColor,
}: CircularRingProps) {
  const clamped = Math.max(0, Math.min(100, percent));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={trackColor || 'rgba(79, 109, 245, 0.22)'}
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor || (accent === 'cyan' ? '#22d3ee' : '#5b7cfa')}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
        <span className="font-mono-tabular text-lg font-bold text-white leading-none">
          {valueText}
        </span>
        <span className="text-[11px] text-slate-400 mt-1 leading-tight">{label}</span>
      </div>
    </div>
  );
}


export type CustomerDrawItem = Draw & {
  myEntry?: {
    id: string;
    externalRef: string;
    ticketCount: number;
    eligible: boolean;
  } | null;
};

export interface DrawAdminControls {
  userRole: UserRole;
  onEdit: (draw: Draw) => void;
  onTransition: (id: string, action: 'publish' | 'pause' | 'complete' | 'archive') => Promise<void>;
  onPreviewNextCycle: (draw: Draw) => void;
}

interface CustomerDrawDetailProps {
  draw: CustomerDrawItem;
  currentUser: AuthUser | null;
  initialJoinMode?: 'scan' | 'buy';
  posterTheme?: PosterTheme;
  onBack: () => void;
  onAuthenticated: (user: AuthUser, verifiedEntry?: PublicEntryVerifyResult) => void;
  onRefreshOverview: () => Promise<void>;
  onViewMyEntries: () => void;
  adminControls?: DrawAdminControls;
}

export function CustomerDrawDetail({
  draw,
  currentUser,
  initialJoinMode = 'buy',
  posterTheme,
  onBack,
  onAuthenticated,
  onRefreshOverview,
  onViewMyEntries,
  adminControls,
}: CustomerDrawDetailProps) {
  const [liveDraw, setLiveDraw] = useState<Draw>(draw);
  const [entrants, setEntrants] = useState<Entrant[]>([]);
  const [winners, setWinners] = useState<Winner[]>([]);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DetailTabId>('details');

  const [joinMode, setJoinMode] = useState<'scan' | 'buy'>(initialJoinMode);
  const joinPanelRef = useRef<HTMLDivElement | null>(null);

  const [scanCode, setScanCode] = useState('');
  const [scanVerifying, setScanVerifying] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<PublicEntryVerifyResult | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [scanWarning, setScanWarning] = useState<string | null>(null);
  const [scanInfo, setScanInfo] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pollRef = useRef<number | null>(null);

  const [buyTicketCount, setBuyTicketCount] = useState(1);
  const [buyFullName, setBuyFullName] = useState(currentUser?.fullName || '');
  const [buyPhone, setBuyPhone] = useState('');
  const [buyingTicket, setBuyingTicket] = useState(false);
  const [buyError, setBuyError] = useState<string | null>(null);
  const [buyReceipt, setBuyReceipt] = useState<{
    externalRef: string;
    ticketCount: number;
    drawTitle: string;
    campaignCode: string;
  } | null>(null);

  const [newVoucherCode, setNewVoucherCode] = useState('');
  const [newHolderName, setNewHolderName] = useState('');
  const [newTicketCount, setNewTicketCount] = useState(1);
  const [batchCount, setBatchCount] = useState(5);
  const [issuing, setIssuing] = useState(false);

  const current = liveDraw.id === draw.id ? liveDraw : draw;
  const fallbackTheme = usePosterTheme(posterTheme ? null : current.posterUrl);
  const theme = posterTheme ?? fallbackTheme;
  const badge = STATUS_BADGES[current.status];
  const isJoinable = !['completed', 'archived', 'paused'].includes(current.status);
  const isAdminSession = Boolean(adminControls);
  const isAdmin = adminControls ? isAdminRole(adminControls.userRole) : false;
  const canEdit = adminControls ? canEditRole(adminControls.userRole) : false;
  const isLocked = ['completed', 'archived'].includes(current.status);

  const loadDetails = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (isAdminSession) {
        const [drawRes, entrantsRes, vouchersRes] = await Promise.all([
          api.get<{ draw: Draw; winners: Winner[] }>(`/api/draws/${draw.id}`),
          api.get<{ entrants: Entrant[] }>(`/api/draws/${draw.id}/entrants`),
          api.get<{ vouchers: Voucher[] }>(`/api/draws/${draw.id}/vouchers`),
        ]);
        if (drawRes.draw) setLiveDraw(drawRes.draw);
        setEntrants(entrantsRes.entrants || []);
        setWinners(drawRes.winners || []);
        setVouchers(vouchersRes.vouchers || []);
      } else {
        const res = await api.get<{
          draw: Draw;
          entrants: Entrant[];
          winners: Winner[];
          vouchers: Voucher[];
        }>(`/api/public/draws/${draw.id}`);
        if (res.draw) setLiveDraw(res.draw);
        setEntrants(res.entrants || []);
        setWinners(res.winners || []);
        setVouchers(res.vouchers || []);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load draw details');
    } finally {
      setLoading(false);
    }
  }, [draw.id, isAdminSession]);

  useEffect(() => {
    setLiveDraw(draw);
    setBuyReceipt(null);
    setBuyError(null);
    setScanResult(null);
    setScanError(null);
    void loadDetails();
  }, [draw, loadDetails]);

  useEffect(() => {
    setJoinMode(initialJoinMode);
  }, [initialJoinMode]);

  const stopCamera = useCallback(() => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const numericTotal = current.prizes.reduce(
    (sum, prize) => sum + (Number(prize.numericValue) || 0) * (Number(prize.quantity) || 1),
    0
  );
  const prizePoolDisplay =
    numericTotal > 0
      ? `R ${numericTotal.toLocaleString('en-ZA', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`
      : current.prizes[0]?.valueDisplay || 'To be confirmed';

  const eligibleEntrantsCount = Math.max(
    current.eligibleEntrants,
    entrants.filter((e) => e.eligible).length
  );
  const totalEntriesCount = Math.max(current.totalEntrants ?? 0, entrants.length);
  const eligibilityRatio =
    totalEntriesCount > 0 ? Math.round((eligibleEntrantsCount / totalEntriesCount) * 100) : 100;

  async function verifyCode(rawCode: string) {
    const trimmed = rawCode.trim().toUpperCase();
    if (!trimmed) {
      setScanError('Please enter or scan a Voucher Code or Ticket Reference.');
      return;
    }
    setScanError(null);
    setScanResult(null);
    setScanVerifying(true);
    try {
      const res = await api.post<PublicEntryVerifyResult>('/api/public/verify-entry', {
        code: trimmed,
        drawId: current.id,
      });
      setScanResult(res);
      if (res.eligible && res.token && res.user) {
        setAuthToken(res.token);
        onAuthenticated(res.user, res);
      }
      await Promise.all([loadDetails(), onRefreshOverview()]);
    } catch (err) {
      setScanError(err instanceof ApiError ? err.message : 'Unable to verify code');
    } finally {
      setScanVerifying(false);
    }
  }

  async function handleStartCamera() {
    setScanError(null);
    setScanWarning(null);
    setScanInfo(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanWarning(
        'Camera access is unavailable in this browser. Upload a voucher image or enter the code manually.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);

      pollRef.current = window.setInterval(async () => {
        if (!videoRef.current || !canvasRef.current) return;
        const detected = await decodeBarcodeFromSource(videoRef.current, canvasRef.current);
        if (detected) {
          const upper = detected.toUpperCase();
          setScanCode(upper);
          setScanInfo(`Detected code: ${upper}`);
          stopCamera();
          void verifyCode(upper);
        }
      }, 450);
    } catch {
      setScanWarning(
        'Unable to access camera. Check browser permissions or upload a voucher image instead.'
      );
    }
  }

  async function handleImageScan(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canvasRef.current) return;
    setScanError(null);
    setScanWarning(null);
    setScanInfo('Scanning image...');

    const imgUrl = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Unable to load image file'));
        img.src = imgUrl;
      });
      const detected = await decodeBarcodeFromSource(img, canvasRef.current);
      if (detected) {
        const upper = detected.toUpperCase();
        setScanCode(upper);
        setScanInfo(`Detected code: ${upper}`);
        await verifyCode(upper);
      } else {
        setScanInfo(null);
        setScanWarning('No QR or barcode found in this image. Please enter the code below.');
      }
    } catch (err) {
      setScanInfo(null);
      setScanWarning(err instanceof Error ? err.message : 'Image scan failed');
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  }

  async function handleBuyTicketSubmit(e: FormEvent) {
    e.preventDefault();
    setBuyError(null);
    setBuyReceipt(null);
    setBuyingTicket(true);
    try {
      const qty = Math.min(100, Math.max(1, Number(buyTicketCount) || 1));
      if (currentUser?.role === 'customer') {
        const res = await api.post<{
          entry?: { externalRef: string; ticketCount: number };
          entrant?: { externalRef: string; ticketCount: number };
        }>(`/api/customer/draws/${current.id}/enter`, {
          ticketCount: qty,
          fullName: buyFullName.trim() || undefined,
          phone: buyPhone.trim() || undefined,
        });
        const record = res.entry ?? res.entrant;
        if (record) {
          setBuyReceipt({
            externalRef: record.externalRef,
            ticketCount: record.ticketCount,
            drawTitle: current.title,
            campaignCode: current.campaignCode,
          });
        }
      } else {
        const res = await api.post<{
          entry?: { externalRef: string; ticketCount: number };
          entrant?: { externalRef: string; ticketCount: number };
          token: string;
          user: AuthUser;
        }>(`/api/public/draws/${current.id}/enter`, {
          ticketCount: qty,
          fullName: buyFullName.trim() || undefined,
          phone: buyPhone.trim() || undefined,
        });
        setAuthToken(res.token);
        onAuthenticated(res.user);
        const record = res.entry ?? res.entrant;
        if (record) {
          setBuyReceipt({
            externalRef: record.externalRef,
            ticketCount: record.ticketCount,
            drawTitle: current.title,
            campaignCode: current.campaignCode,
          });
        }
      }
      await Promise.all([loadDetails(), onRefreshOverview()]);
    } catch (err) {
      setBuyError(err instanceof ApiError ? err.message : 'Failed to buy ticket for this draw');
    } finally {
      setBuyingTicket(false);
    }
  }

  async function handleIssueVoucher(e: FormEvent) {
    e.preventDefault();
    if (!isAdminSession) return;
    setError(null);
    setIssuing(true);
    try {
      await api.post(`/api/draws/${current.id}/vouchers`, {
        voucherCode: newVoucherCode.trim(),
        holderName: newHolderName.trim(),
        ticketCount: newTicketCount,
      });
      setNewVoucherCode('');
      setNewHolderName('');
      setNewTicketCount(1);
      await loadDetails();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to issue voucher');
    } finally {
      setIssuing(false);
    }
  }

  async function handleGenerateBatch() {
    if (!isAdminSession) return;
    setError(null);
    setIssuing(true);
    try {
      await api.post(`/api/draws/${current.id}/vouchers`, {
        generateBatchCount: batchCount,
        ticketCount: newTicketCount,
      });
      await loadDetails();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to generate voucher batch');
    } finally {
      setIssuing(false);
    }
  }

  async function handleVoidVoucher(voucherId: string) {
    if (!isAdminSession) return;
    setError(null);
    try {
      await api.post(`/api/vouchers/${voucherId}/void`);
      await loadDetails();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to void voucher');
    }
  }

  const approvedWinnersCount = isAdminSession
    ? winners.filter((w) => w.approvalStatus === 'approved').length
    : winners.length;

  const dockTabs: Array<{ id: DetailTabId; label: string; icon: typeof Layers }> = [
    { id: 'details', label: 'Draw Details & Prizes', icon: Layers },
    { id: 'entrants', label: `Entrants List (${totalEntriesCount})`, icon: Users },
    { id: 'winners', label: `Winners (${approvedWinnersCount})`, icon: Trophy },
    { id: 'vouchers', label: `Vouchers (${vouchers.length})`, icon: Ticket },
  ];

  return (
    <div className="space-y-4">
      <canvas ref={canvasRef} className="hidden" />

      {/* Top Navigation Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onBack();
            }}
            aria-label="Back to All Draws"
            style={{ backgroundColor: theme.controlBg, borderColor: theme.borderStrong }}
            className="min-h-[40px] px-3 rounded-lg border text-xs font-semibold text-slate-100 inline-flex items-center gap-2 cursor-pointer shrink-0 transition-all hover:brightness-115"
          >
            <ArrowLeft className="w-3.5 h-3.5" style={{ color: theme.primarySoft }} />
            <span>Back</span>
          </button>

          <div className="min-w-0 flex-1 flex items-center gap-2 text-xs text-slate-300 overflow-hidden">
            <span className="font-display text-sm font-bold text-white truncate min-w-0">
              {current.title}
            </span>
            <span className="text-slate-500 shrink-0" aria-hidden="true">
              ·
            </span>
            <span className="font-mono-tabular shrink-0" style={{ color: theme.primarySoft }}>
              {current.campaignCode}
            </span>
            <span className="hidden sm:inline text-slate-500 shrink-0" aria-hidden="true">
              ·
            </span>
            <span className="hidden sm:inline text-slate-400 shrink-0">{badge.label}</span>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-red-950/80 border border-red-500/40 px-4 py-3 text-sm text-red-200 flex flex-wrap items-start sm:items-center justify-between gap-3"
        >
          <span className="min-w-0 flex-1 break-words">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs font-semibold text-red-300 hover:text-white cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main 3-Column Bento Grid matching Wireframe */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 items-stretch">
        {/* Column 1: Top Large Ring Card + Bottom 2x2 KPI Card */}
        <div className="lg:col-span-4 flex flex-col gap-4">
          <section
            style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
            className="flex-1 rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-4 transition-colors duration-300"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium" style={{ color: theme.primarySoft }}>
                  {current.drawType} · {current.cycleMonths}-Month Cycle
                </p>
                <h2 className="font-display text-base sm:text-lg font-bold text-white mt-0.5 text-balance break-words">
                  {current.title}
                </h2>
              </div>
              <span className={`px-2.5 py-0.5 rounded text-xs font-semibold shrink-0 ${badge.className}`}>
                {badge.label}
              </span>
            </div>

            <div className="flex flex-col min-[380px]:flex-row lg:flex-col xl:flex-row items-center gap-4 sm:gap-5 lg:gap-3.5 xl:gap-5 py-1">
              <CircularRing
                percent={eligibilityRatio}
                size={112}
                strokeWidth={10}
                valueText={eligibleEntrantsCount.toLocaleString()}
                label="Eligible"
                strokeColor={theme.ringStroke}
                trackColor={theme.ringTrack}
              />

              <div className="w-full min-[380px]:w-auto lg:w-full xl:w-auto min-w-0 flex-1 space-y-2 text-xs">
                <div
                  className="flex items-center justify-between gap-2 border-b pb-1.5"
                  style={{ borderColor: theme.divider }}
                >
                  <span className="text-slate-400 shrink-0">Panta No.</span>
                  <span className="font-mono-tabular font-semibold text-white text-right">
                    #{current.pantaNumber}
                  </span>
                </div>
                <div
                  className="flex items-center justify-between gap-2 border-b pb-1.5"
                  style={{ borderColor: theme.divider }}
                >
                  <span className="text-slate-400 shrink-0">Entries</span>
                  <span className="font-mono-tabular font-semibold text-white text-right">
                    {totalEntriesCount.toLocaleString()}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400 shrink-0">Prize Pool</span>
                  <span
                    className="font-mono-tabular font-semibold truncate text-right"
                    style={{ color: theme.accentText }}
                  >
                    {prizePoolDisplay}
                  </span>
                </div>
              </div>
            </div>

            {current.posterUrl && (
              <div
                style={{ backgroundColor: theme.innerCardBg, borderColor: theme.borderStrong }}
                className="rounded-xl overflow-hidden border h-28 transition-colors duration-300"
              >
                <img
                  src={current.posterUrl}
                  alt={current.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}
          </section>

          {/* Bottom-Left 2x2 Grid Card */}
          <section
            style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
            className="rounded-2xl border p-3 sm:p-4 lg:p-3 xl:p-4 grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5 sm:gap-3 transition-colors duration-300"
          >
            <div
              style={{ backgroundColor: theme.innerCardBg, borderColor: theme.border }}
              className="rounded-xl border p-3 sm:p-3.5 lg:p-2.5 xl:p-3.5 flex flex-col justify-between gap-1.5 sm:gap-2 transition-colors duration-300 min-w-0"
            >
              <div className="flex items-center justify-between gap-2 text-slate-400">
                <span className="text-[11px] sm:text-xs">Start Date</span>
                <Calendar className="w-4 h-4 shrink-0" style={{ color: theme.primarySoft }} />
              </div>
              <p className="font-mono-tabular text-xs sm:text-base lg:text-xs xl:text-sm font-bold text-white break-words">
                {formatDate(current.startDate)}
              </p>
            </div>

            <div
              style={{ backgroundColor: theme.innerCardBg, borderColor: theme.border }}
              className="rounded-xl border p-3 sm:p-3.5 lg:p-2.5 xl:p-3.5 flex flex-col justify-between gap-1.5 sm:gap-2 transition-colors duration-300 min-w-0"
            >
              <div className="flex items-center justify-between gap-2 text-slate-400">
                <span className="text-[11px] sm:text-xs">Closing Date</span>
                <CalendarCheck className="w-4 h-4 shrink-0" style={{ color: theme.primary }} />
              </div>
              <p className="font-mono-tabular text-xs sm:text-base lg:text-xs xl:text-sm font-bold text-white break-words">
                {formatDate(current.closeDate)}
              </p>
            </div>

            <div
              style={{ backgroundColor: theme.innerCardBg, borderColor: theme.border }}
              className="rounded-xl border p-3 sm:p-3.5 lg:p-2.5 xl:p-3.5 flex flex-col justify-between gap-1.5 sm:gap-2 transition-colors duration-300 min-w-0"
            >
              <div className="flex items-center justify-between gap-2 text-slate-400">
                <span className="text-[11px] sm:text-xs">Draw Date</span>
                <Trophy className="w-4 h-4 shrink-0" style={{ color: theme.accentText }} />
              </div>
              <p
                className="font-mono-tabular text-xs sm:text-base lg:text-xs xl:text-sm font-bold break-words"
                style={{ color: theme.accentText }}
              >
                {formatDrawDateDisplay(
                  current.drawDate,
                  current.drawScheduleMode,
                  current.drawWeekdays
                )}
              </p>
            </div>

            <div
              style={{ backgroundColor: theme.innerCardBg, borderColor: theme.border }}
              className="rounded-xl border p-3 sm:p-3.5 lg:p-2.5 xl:p-3.5 flex flex-col justify-between gap-1.5 sm:gap-2 transition-colors duration-300 min-w-0"
            >
              <div className="flex items-center justify-between gap-2 text-slate-400">
                <span className="text-[11px] sm:text-xs">Eligible Entrants</span>
                <Users className="w-4 h-4 shrink-0" style={{ color: theme.primarySoft }} />
              </div>
              <p className="font-mono-tabular text-sm sm:text-lg lg:text-base xl:text-lg font-bold text-white">
                {eligibleEntrantsCount.toLocaleString()}
              </p>
            </div>
          </section>
        </div>

        {/* Column 2: Top Panta Information + Rules/Details */}
        <div className="lg:col-span-4 flex flex-col gap-4">
          <section
            style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
            className="rounded-2xl border p-4 sm:p-5 space-y-3 transition-colors duration-300"
          >
            <div
              className="flex items-center justify-between gap-2 border-b pb-2.5"
              style={{ borderColor: theme.divider }}
            >
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Info className="w-4 h-4" style={{ color: theme.primarySoft }} />
                <span>Panta Information</span>
              </h3>
              <span className="font-mono-tabular text-xs" style={{ color: theme.primarySoft }}>
                #{current.pantaNumber}
              </span>
            </div>

            <dl className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
              <div className="min-w-0">
                <dt className="text-slate-400">Panta Name</dt>
                <dd className="font-semibold text-white truncate mt-0.5">{current.title}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-slate-400">Game Type</dt>
                <dd className="font-semibold text-white truncate mt-0.5">{current.drawType}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-slate-400">Total Entries</dt>
                <dd className="font-mono-tabular font-semibold text-white mt-0.5">
                  {totalEntriesCount.toLocaleString()}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-slate-400">Prize Pool</dt>
                <dd
                  className="font-mono-tabular font-semibold truncate mt-0.5"
                  style={{ color: theme.accentText }}
                >
                  {prizePoolDisplay}
                </dd>
              </div>
            </dl>
          </section>

          <section
            style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
            className="flex-1 rounded-2xl border p-4 sm:p-5 space-y-4 transition-colors duration-300"
          >
            <div>
              <h3 className="text-xs font-semibold" style={{ color: theme.primarySoft }}>
                Campaign Description
              </h3>
              <p className="text-xs sm:text-sm text-slate-200 mt-1.5 leading-relaxed">
                {current.description}
              </p>
            </div>
            <div className="pt-3 border-t" style={{ borderColor: theme.divider }}>
              <h3
                className="text-xs font-semibold flex items-center gap-1.5"
                style={{ color: theme.primarySoft }}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Official Rules</span>
              </h3>
              <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                {current.rules}
              </p>
            </div>
          </section>

          {/* Configured Prizes / Active Dock Tab Records Feed */}
          <section
            style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
            className="rounded-2xl border p-4 flex flex-col gap-2 transition-colors duration-300"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-white">
                {activeTab === 'details'
                  ? 'Configured Prizes'
                  : activeTab === 'entrants'
                    ? `Entrants List (${totalEntriesCount})`
                    : activeTab === 'winners'
                      ? `Approved Winners (${winners.length})`
                      : `Issued Vouchers (${vouchers.length})`}
              </h3>
              <span
                className="text-[11px] font-mono-tabular"
                style={{ color: theme.primarySoft }}
              >
                {current.campaignCode}
              </span>
            </div>

            <div className="max-h-28 overflow-y-auto pr-1 space-y-1.5 text-xs">
              {loading ? (
                <p className="text-slate-400 py-2">Loading draw records...</p>
              ) : activeTab === 'details' ? (
                current.prizes.length === 0 ? (
                  <p className="text-slate-400 py-2">Prize tiers to be confirmed.</p>
                ) : (
                  current.prizes.map((prize, idx) => (
                    <div
                      key={prize.id || idx}
                      style={{ borderColor: theme.divider }}
                      className="flex items-center justify-between gap-2 py-1 border-b last:border-b-0"
                    >
                      <span className="text-slate-200 truncate">
                        Tier #{prize.rankOrder} · {prize.title}
                      </span>
                      <span
                        className="font-mono-tabular font-semibold shrink-0"
                        style={{ color: theme.accentText }}
                      >
                        {prize.valueDisplay}
                      </span>
                    </div>
                  ))
                )
              ) : activeTab === 'entrants' ? (
                entrants.length === 0 ? (
                  <p className="text-slate-400 py-2">No entrants have joined this draw yet.</p>
                ) : (
                  entrants.map((entry) => (
                    <div
                      key={entry.id}
                      style={{ borderColor: theme.divider }}
                      className="flex items-center justify-between gap-2 py-1 border-b last:border-b-0"
                    >
                      <span className="text-slate-200 truncate">
                        <span className="font-mono-tabular" style={{ color: theme.primarySoft }}>
                          {entry.externalRef}
                        </span>{' '}
                        · {entry.fullName}
                      </span>
                      <span className="font-mono-tabular font-semibold text-white shrink-0">
                        {entry.ticketCount}x · {entry.eligible ? 'Eligible' : 'Ineligible'}
                      </span>
                    </div>
                  ))
                )
              ) : activeTab === 'winners' ? (
                winners.length === 0 ? (
                  <p className="text-slate-400 py-2">No approved winners finalized yet.</p>
                ) : (
                  winners.map((winner) => (
                    <div
                      key={winner.id}
                      style={{ borderColor: theme.divider }}
                      className="flex items-center justify-between gap-2 py-1 border-b last:border-b-0"
                    >
                      <span className="text-slate-200 truncate">
                        {winner.entrantName} ({winner.entrantRef})
                      </span>
                      <span
                        className="font-mono-tabular font-semibold shrink-0"
                        style={{ color: theme.accentText }}
                      >
                        {winner.prizeValue}
                      </span>
                    </div>
                  ))
                )
              ) : vouchers.length === 0 ? (
                <p className="text-slate-400 py-2">No vouchers issued for this draw yet.</p>
              ) : (
                vouchers.map((voucher) => (
                  <div
                    key={voucher.id}
                    style={{ borderColor: theme.divider }}
                    className="flex items-center justify-between gap-2 py-1 border-b last:border-b-0"
                  >
                    <span className="font-mono-tabular truncate" style={{ color: theme.primarySoft }}>
                      {voucher.voucherCode} · {voucher.holderName}
                    </span>
                    <span
                      className="font-mono-tabular font-semibold shrink-0"
                      style={{ color: theme.accentText }}
                    >
                      {voucher.ticketCount}x · {voucher.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        {/* Column 3: Join Draw Workspace */}
        <div ref={joinPanelRef} className="md:col-span-2 lg:col-span-4 flex flex-col gap-4">
          <section
            style={{ backgroundImage: theme.joinPanelBg, borderColor: theme.borderStrong }}
            className="flex-1 rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-xl transition-colors duration-300"
          >
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="font-display text-base font-bold text-white">Join Draw</h3>
              </div>

              {isJoinable && (
                <div
                  style={{
                    backgroundImage: theme.pillBg,
                    borderColor: theme.pillBorder,
                    boxShadow: theme.pillShadow,
                  }}
                  className="rounded-xl border px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-center gap-2 sm:gap-2.5 text-center"
                >
                  <Wallet className="w-5 h-5 shrink-0" style={{ color: theme.accentText }} />
                  <span className="text-xs sm:text-sm font-semibold text-white">
                    Balance Amount:
                  </span>
                  <span
                    className="font-mono-tabular text-base sm:text-xl font-extrabold tracking-tight"
                    style={{ color: theme.accentText }}
                  >
                    R0.00
                  </span>
                </div>
              )}
            </div>

            {!isJoinable ? (
              <div className="my-auto text-center space-y-2 py-8">
                <p className="font-display text-sm font-bold text-white">
                  Entries Are Closed for This Draw
                </p>
                <p className="text-xs text-slate-400">
                  Inspect finalized results, entrants, and receipts using the records panels.
                </p>
              </div>
            ) : joinMode === 'buy' ? (
              <form onSubmit={handleBuyTicketSubmit} className="flex-1 flex flex-col justify-between gap-4">
                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor="detail-ticket-qty"
                      className="block text-xs font-semibold text-white mb-2"
                    >
                      Number of Tickets
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      {[1, 2, 5, 10].map((qty) => (
                        <button
                          key={qty}
                          type="button"
                          onClick={() => setBuyTicketCount(qty)}
                          style={
                            buyTicketCount === qty
                              ? {
                                  backgroundImage: theme.activeChipBg,
                                  borderColor: theme.activeChipBorder,
                                  boxShadow: theme.activeChipShadow,
                                }
                              : {
                                  backgroundColor: theme.innerCardBg,
                                  borderColor: theme.border,
                                }
                          }
                          className="min-h-[40px] px-3 py-2 rounded-lg text-xs font-bold font-mono-tabular border text-white cursor-pointer transition-all shrink-0 hover:brightness-115"
                        >
                          {qty}x
                        </button>
                      ))}
                      <input
                        id="detail-ticket-qty"
                        type="number"
                        min={1}
                        max={100}
                        required
                        value={buyTicketCount}
                        onChange={(e) =>
                          setBuyTicketCount(Math.min(100, Math.max(1, Number(e.target.value) || 1)))
                        }
                        style={{ backgroundColor: theme.innerCardBg, borderColor: theme.border }}
                        className="flex-1 min-w-[74px] min-h-[40px] rounded-lg border px-3 py-2 text-sm font-bold text-white font-mono-tabular focus:outline-none focus:ring-1 focus:ring-white/40"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <label htmlFor="detail-buy-name" className="block text-xs text-slate-200 mb-1.5">
                        Your Name (Optional)
                      </label>
                      <input
                        id="detail-buy-name"
                        type="text"
                        value={buyFullName}
                        onChange={(e) => setBuyFullName(e.target.value)}
                        placeholder="Full name"
                        style={{ backgroundColor: theme.innerCardBg, borderColor: theme.border }}
                        className="w-full min-h-[40px] rounded-lg border px-3 py-2 text-xs sm:text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-white/40"
                      />
                    </div>
                    <div className="min-w-0">
                      <label htmlFor="detail-buy-phone" className="block text-xs text-slate-200 mb-1.5">
                        Phone Number (Optional)
                      </label>
                      <input
                        id="detail-buy-phone"
                        type="tel"
                        value={buyPhone}
                        onChange={(e) => setBuyPhone(e.target.value)}
                        placeholder="Winner alert"
                        style={{ backgroundColor: theme.innerCardBg, borderColor: theme.border }}
                        className="w-full min-h-[40px] rounded-lg border px-3 py-2 text-xs sm:text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-white/40"
                      />
                    </div>
                  </div>

                  {!buyReceipt && <TicketPackVisual count={buyTicketCount} />}

                  {buyError && (
                    <div
                      role="alert"
                      className="rounded-lg bg-red-950/70 border border-red-500/40 px-3 py-2 text-xs text-red-200"
                    >
                      {buyError}
                    </div>
                  )}

                  {buyReceipt && (
                    <div className="rounded-xl bg-emerald-950/60 border border-emerald-500/40 p-3 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2 text-emerald-300 font-semibold">
                        <span className="inline-flex items-center gap-1.5">
                          <CircleCheck className="w-4 h-4" />
                          <span>Ticket Confirmed</span>
                        </span>
                        <span className="font-mono-tabular text-amber-300 font-bold">
                          {buyReceipt.ticketCount}{' '}
                          {buyReceipt.ticketCount === 1 ? 'ticket' : 'tickets'}
                        </span>
                      </div>
                      <p className="text-slate-300">
                        Reference:{' '}
                        <strong className="font-mono-tabular text-amber-300">
                          {buyReceipt.externalRef}
                        </strong>
                      </p>
                    </div>
                  )}
                </div>

                <div
                  className="flex flex-wrap items-center justify-end gap-2.5 pt-3.5 border-t"
                  style={{ borderColor: theme.divider }}
                >
                  <button
                    type="button"
                    onClick={onBack}
                    style={{ backgroundColor: theme.controlBg, borderColor: theme.border }}
                    className="min-h-[40px] px-4 sm:px-5 py-2 rounded-xl border text-xs sm:text-sm font-semibold text-white cursor-pointer transition-all hover:brightness-115"
                  >
                    Cancel
                  </button>
                  {buyReceipt ? (
                    <button
                      type="button"
                      onClick={onViewMyEntries}
                      style={{
                        backgroundImage: theme.activeChipBg,
                        borderColor: theme.activeChipBorder,
                      }}
                      className="flex-1 sm:flex-initial min-h-[40px] px-4 sm:px-5 py-2 rounded-xl border text-xs sm:text-sm font-bold text-white cursor-pointer hover:brightness-110"
                    >
                      View My Entries
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={buyingTicket}
                      className="flex-1 sm:flex-initial min-h-[40px] betlink-gold-btn px-4 sm:px-5 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      <Ticket className="w-4 h-4 shrink-0" />
                      <span>
                        {buyingTicket
                          ? 'Issuing...'
                          : `Buy ${buyTicketCount} ${buyTicketCount === 1 ? 'Ticket' : 'Tickets'} & Join`}
                      </span>
                    </button>
                  )}
                </div>
              </form>
            ) : (
              <div className="flex-1 flex flex-col justify-between gap-3">
                <div className="space-y-2.5">
                  <div
                    style={{ backgroundColor: theme.innerCardBg, borderColor: theme.border }}
                    className="relative rounded-xl overflow-hidden border h-32 w-full flex flex-col items-center justify-center p-3 text-center"
                  >
                    {cameraActive ? (
                      <>
                        <video
                          ref={videoRef}
                          playsInline
                          muted
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                        <div className="relative z-10 w-36 h-20 border-2 border-amber-400/85 rounded-lg shadow-[0_0_0_9999px_rgba(3,9,23,0.45)] flex items-center justify-center">
                          <div
                            className="w-full h-0.5"
                            style={{ backgroundColor: theme.primarySoft }}
                          />
                        </div>
                      </>
                    ) : (
                      <div className="space-y-1">
                        <QrCode className="w-7 h-7 mx-auto" style={{ color: theme.primarySoft }} />
                        <p className="text-[11px] text-slate-300">
                          Scan a voucher QR/barcode or type your code below.
                        </p>
                      </div>
                    )}
                  </div>

                  {scanWarning && (
                    <p className="text-[11px] text-amber-300 bg-amber-950/40 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
                      {scanWarning}
                    </p>
                  )}

                  {scanInfo && (
                    <p
                      className="text-[11px] font-mono-tabular text-center"
                      style={{ color: theme.primarySoft }}
                    >
                      {scanInfo}
                    </p>
                  )}

                  <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
                    {cameraActive ? (
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="min-h-[42px] py-2 px-3 rounded-lg bg-red-950/75 hover:bg-red-900/80 border border-red-500/40 text-xs font-semibold text-red-200 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <CameraOff className="w-3.5 h-3.5" />
                        <span>Stop</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStartCamera}
                        style={{
                          backgroundImage: theme.activeChipBg,
                          borderColor: theme.activeChipBorder,
                        }}
                        className="min-h-[42px] py-2 px-3 rounded-lg border text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer hover:brightness-110"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>Start Camera</span>
                      </button>
                    )}

                    <label
                      style={{ backgroundColor: theme.controlBg, borderColor: theme.border }}
                      className="min-h-[42px] py-2 px-3 rounded-lg border text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer hover:brightness-115"
                    >
                      <ImageUp className="w-3.5 h-3.5" style={{ color: theme.accentText }} />
                      <span>Scan Image</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={handleImageScan}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void verifyCode(scanCode);
                  }}
                  className="space-y-2.5"
                >
                  <input
                    type="text"
                    required
                    value={scanCode}
                    onChange={(e) => setScanCode(e.target.value.toUpperCase())}
                    placeholder="Voucher or Ticket Ref (e.g. DM-XXXX)"
                    style={{ backgroundColor: theme.innerCardBg, borderColor: theme.border }}
                    className="w-full min-h-[42px] rounded-lg border px-3 py-2 text-xs text-white font-mono-tabular placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-white/40"
                  />

                  {scanError && (
                    <div
                      role="alert"
                      className="rounded-lg bg-red-950/70 border border-red-500/40 px-2.5 py-1.5 text-xs text-red-200"
                    >
                      {scanError}
                    </div>
                  )}

                  {scanResult && (
                    <div
                      className={`rounded-lg bg-slate-950/85 border p-2.5 text-xs flex items-center justify-between gap-2 ${
                        scanResult.eligible ? 'border-emerald-500/40' : 'border-amber-500/40'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                        <CircleCheck className="w-3.5 h-3.5" />
                        <span>Joined · {scanResult.code}</span>
                      </span>
                      <span className="font-mono-tabular text-amber-300 font-bold">
                        {scanResult.ticketCount}x
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="submit"
                      disabled={scanVerifying}
                      className="w-full min-h-[42px] betlink-gold-btn px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      {scanVerifying ? 'Joining...' : 'Verify & Join Draw'}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </section>
        </div>
      </div>

      {adminControls ? (
        <section
          style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
          className="rounded-2xl border p-4 sm:p-5 space-y-5 transition-colors duration-300"
        >
          <div
            className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b pb-3"
            style={{ borderColor: theme.divider }}
          >
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Draw records">
              {dockTabs.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={`min-h-[38px] px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      active ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canEdit && !isLocked && (
                <button
                  type="button"
                  onClick={() => adminControls.onEdit(current)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
                >
                  <PenLine className="w-3.5 h-3.5 text-sky-400" />
                  <span>Edit Draw</span>
                </button>
              )}
              {canEdit && ['draft', 'paused', 'upcoming'].includes(current.status) && (
                <button
                  type="button"
                  onClick={async () => {
                    await adminControls.onTransition(current.id, 'publish');
                    await loadDetails();
                  }}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white cursor-pointer"
                >
                  <CirclePlay className="w-3.5 h-3.5" />
                  <span>Publish</span>
                </button>
              )}
              {canEdit && ['active', 'upcoming'].includes(current.status) && (
                <button
                  type="button"
                  onClick={async () => {
                    await adminControls.onTransition(current.id, 'pause');
                    await loadDetails();
                  }}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600/80 hover:bg-amber-600 text-xs font-semibold text-white cursor-pointer"
                >
                  <CirclePause className="w-3.5 h-3.5" />
                  <span>Pause</span>
                </button>
              )}
              {isAdmin && ['active', 'paused', 'upcoming'].includes(current.status) && (
                <button
                  type="button"
                  onClick={async () => {
                    await adminControls.onTransition(current.id, 'complete');
                    await loadDetails();
                  }}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                >
                  <CircleCheck className="w-3.5 h-3.5" />
                  <span>Complete Draw</span>
                </button>
              )}
              {isAdmin && current.status === 'completed' && (
                <button
                  type="button"
                  onClick={async () => {
                    await adminControls.onTransition(current.id, 'archive');
                    await loadDetails();
                  }}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-xs font-semibold text-white cursor-pointer"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>Archive</span>
                </button>
              )}
              {isAdmin && !current.nextCycleDraw && (
                <button
                  type="button"
                  onClick={() => adminControls.onPreviewNextCycle(current)}
                  className="min-h-[38px] betlink-gold-btn px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                >
                  Preview & Approve Next Cycle
                </button>
              )}
            </div>
          </div>

          {activeTab === 'entrants' && (
            <div>
              {loading ? (
                <p className="py-6 text-center text-xs text-slate-400">Loading entrants...</p>
              ) : entrants.length === 0 ? (
                <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-6 text-center text-xs text-slate-400">
                  No entrants have been added or imported for this draw yet.
                </div>
              ) : (
                <>
                  <div className="md:hidden space-y-2.5">
                    {entrants.map((entry) => (
                      <div
                        key={entry.id}
                        className="rounded-xl bg-slate-950/75 border border-slate-800 p-3 space-y-2 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-white break-words">{entry.fullName}</p>
                            <p className="font-mono-tabular text-[11px] text-sky-300">
                              {entry.externalRef}
                            </p>
                          </div>
                          {entry.eligible ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-500/40 font-semibold shrink-0">
                              Eligible
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-red-950/80 text-red-300 border border-red-500/40 font-semibold shrink-0">
                              Ineligible
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 text-slate-300 min-w-0">
                          <span className="truncate min-w-0 flex-1">
                            {entry.email || entry.phone || '—'}
                          </span>
                          <span className="font-mono-tabular text-white font-semibold shrink-0">
                            {entry.ticketCount} tickets
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-800">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-950/70 text-slate-400 uppercase border-b border-slate-800">
                        <tr>
                          <th className="px-3.5 py-2.5">Ref</th>
                          <th className="px-3.5 py-2.5">Entrant</th>
                          <th className="px-3.5 py-2.5">Contact</th>
                          <th className="px-3.5 py-2.5 text-right">Tickets</th>
                          <th className="px-3.5 py-2.5">Eligibility</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {entrants.map((entry) => (
                          <tr key={entry.id}>
                            <td className="px-3.5 py-2.5 font-mono-tabular text-sky-300">
                              {entry.externalRef}
                            </td>
                            <td className="px-3.5 py-2.5 font-semibold text-white">
                              {entry.fullName}
                            </td>
                            <td className="px-3.5 py-2.5 text-slate-300">
                              {entry.email || entry.phone || '—'}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono-tabular text-white font-semibold">
                              {entry.ticketCount}
                            </td>
                            <td className="px-3.5 py-2.5">
                              {entry.eligible ? (
                                <span className="px-2 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-500/40 font-semibold">
                                  Eligible
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded bg-red-950/80 text-red-300 border border-red-500/40 font-semibold">
                                  Ineligible
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {activeTab === 'winners' && (
            <div>
              {loading ? (
                <p className="py-6 text-center text-xs text-slate-400">Loading winners...</p>
              ) : winners.length === 0 ? (
                <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-6 text-center text-xs text-slate-400">
                  No winners have been selected for this draw yet.
                </div>
              ) : (
                <>
                  <div className="md:hidden space-y-2.5">
                    {winners.map((winner) => (
                      <div
                        key={winner.id}
                        className="rounded-xl bg-slate-950/75 border border-slate-800 p-3 space-y-2 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-white break-words">{winner.prizeTitle}</p>
                            <p className="font-mono-tabular text-amber-300 font-semibold">
                              {winner.prizeValue}
                            </p>
                          </div>
                          {winner.approvalStatus === 'approved' ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-500/40 font-semibold shrink-0">
                              Finalized
                            </span>
                          ) : winner.approvalStatus === 'pending_approval' ? (
                            <span className="px-2 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-500/40 font-semibold shrink-0">
                              Pending Approval
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-red-950/80 text-red-300 border border-red-500/40 font-semibold shrink-0">
                              Rejected
                            </span>
                          )}
                        </div>
                        <p className="text-slate-200 break-words">
                          {winner.entrantName}{' '}
                          <span className="font-mono-tabular text-slate-400">
                            ({winner.entrantRef})
                          </span>
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                          <span className="font-mono-tabular">
                            {formatDateTime(winner.approvedAt || winner.selectedAt)}
                          </span>
                          <span className="font-mono-tabular text-sky-300 break-all">
                            {winner.auditReceiptHash.slice(0, 14)}…
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-800">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-950/70 text-slate-400 uppercase border-b border-slate-800">
                        <tr>
                          <th className="px-3.5 py-2.5">Prize</th>
                          <th className="px-3.5 py-2.5">Winner</th>
                          <th className="px-3.5 py-2.5">Status</th>
                          <th className="px-3.5 py-2.5">Recorded</th>
                          <th className="px-3.5 py-2.5">Audit Receipt</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {winners.map((winner) => (
                          <tr key={winner.id}>
                            <td className="px-3.5 py-2.5">
                              <span className="font-semibold text-white">{winner.prizeTitle}</span>{' '}
                              <span className="font-mono-tabular text-amber-300">
                                {winner.prizeValue}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-slate-200">
                              {winner.entrantName}{' '}
                              <span className="font-mono-tabular text-slate-400">
                                ({winner.entrantRef})
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5">
                              {winner.approvalStatus === 'approved' ? (
                                <span className="px-2 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-500/40 font-semibold">
                                  Finalized
                                </span>
                              ) : winner.approvalStatus === 'pending_approval' ? (
                                <span className="px-2 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-500/40 font-semibold">
                                  Pending Approval
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded bg-red-950/80 text-red-300 border border-red-500/40 font-semibold">
                                  Rejected
                                </span>
                              )}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono-tabular text-slate-300">
                              {formatDateTime(winner.approvedAt || winner.selectedAt)}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono-tabular text-sky-300">
                              {winner.auditReceiptHash.slice(0, 14)}…
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {activeTab === 'vouchers' && (
            <div className="space-y-4">
              {canEdit && !isLocked && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <form
                    onSubmit={handleIssueVoucher}
                    className="lg:col-span-2 rounded-xl bg-slate-950/75 border border-slate-800 p-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 items-end"
                  >
                    <div className="min-w-0">
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Voucher Code / Number
                      </label>
                      <input
                        type="text"
                        required
                        value={newVoucherCode}
                        onChange={(e) => setNewVoucherCode(e.target.value.toUpperCase())}
                        placeholder="VCH-1001"
                        className="w-full min-h-[38px] rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs font-mono-tabular text-white"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Holder Name (Optional)
                      </label>
                      <input
                        type="text"
                        value={newHolderName}
                        onChange={(e) => setNewHolderName(e.target.value)}
                        placeholder="Customer name"
                        className="w-full min-h-[38px] rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-white"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[11px] text-slate-400 mb-1">Tickets</label>
                      <input
                        type="number"
                        min={1}
                        value={newTicketCount}
                        onChange={(e) =>
                          setNewTicketCount(Math.max(1, Number(e.target.value) || 1))
                        }
                        className="w-full min-h-[38px] rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs font-mono-tabular text-white"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={issuing}
                      className="min-h-[38px] betlink-blue-btn px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                      <span>Issue Voucher</span>
                    </button>
                  </form>

                  <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-4 flex flex-col sm:flex-row lg:flex-col xl:flex-row items-stretch sm:items-end lg:items-stretch xl:items-end gap-2.5">
                    <div className="flex-1 min-w-0">
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Generate Batch Count
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        value={batchCount}
                        onChange={(e) =>
                          setBatchCount(Math.min(200, Math.max(1, Number(e.target.value) || 1)))
                        }
                        className="w-full min-h-[38px] rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs font-mono-tabular text-white"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={issuing}
                      onClick={handleGenerateBatch}
                      className="min-h-[38px] betlink-gold-btn px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0"
                    >
                      <Ticket className="w-3.5 h-3.5 shrink-0" />
                      <span>Generate</span>
                    </button>
                  </div>
                </div>
              )}

              {loading ? (
                <p className="py-6 text-center text-xs text-slate-400">Loading vouchers...</p>
              ) : vouchers.length === 0 ? (
                <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-6 text-center text-xs text-slate-400">
                  No vouchers issued for this draw yet.
                </div>
              ) : (
                <>
                  <div className="md:hidden space-y-2.5">
                    {vouchers.map((voucher) => (
                      <div
                        key={voucher.id}
                        className="rounded-xl bg-slate-950/75 border border-slate-800 p-3 space-y-2 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono-tabular font-semibold text-sky-300 break-all">
                              {voucher.voucherCode}
                            </p>
                            <p className="text-white break-words">{voucher.holderName || 'Unassigned'}</p>
                          </div>
                          {voucher.status === 'active' ? (
                            <span className="px-2 py-0.5 rounded bg-sky-950/80 text-sky-300 border border-sky-500/40 font-semibold shrink-0">
                              Active
                            </span>
                          ) : voucher.status === 'redeemed' ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-500/40 font-semibold shrink-0">
                              Redeemed
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-red-950/80 text-red-300 border border-red-500/40 font-semibold shrink-0">
                              Void
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono-tabular text-amber-300 font-semibold">
                            {voucher.ticketCount} tickets
                          </span>
                          <span className="font-mono-tabular text-[11px] text-slate-400">
                            {voucher.redeemedAt
                              ? `Redeemed ${formatDateTime(voucher.redeemedAt)}`
                              : `Issued ${formatDateTime(voucher.createdAt)}`}
                          </span>
                        </div>
                        {canEdit && voucher.status === 'active' && (
                          <div className="flex justify-end pt-1">
                            <button
                              type="button"
                              onClick={() => handleVoidVoucher(voucher.id)}
                              className="min-h-[38px] px-3 py-1.5 rounded bg-slate-800 hover:bg-red-950/70 text-[11px] font-semibold text-slate-200 hover:text-red-200 cursor-pointer"
                            >
                              Void Voucher
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-800">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-950/70 text-slate-400 uppercase border-b border-slate-800">
                        <tr>
                          <th className="px-3.5 py-2.5">Voucher Code</th>
                          <th className="px-3.5 py-2.5">Holder</th>
                          <th className="px-3.5 py-2.5 text-right">Tickets</th>
                          <th className="px-3.5 py-2.5">Status</th>
                          <th className="px-3.5 py-2.5">Issued / Redeemed</th>
                          <th className="px-3.5 py-2.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {vouchers.map((voucher) => (
                          <tr key={voucher.id}>
                            <td className="px-3.5 py-2.5 font-mono-tabular font-semibold text-sky-300">
                              {voucher.voucherCode}
                            </td>
                            <td className="px-3.5 py-2.5 text-white">
                              {voucher.holderName || 'Unassigned'}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono-tabular text-amber-300 font-semibold">
                              {voucher.ticketCount}
                            </td>
                            <td className="px-3.5 py-2.5">
                              {voucher.status === 'active' ? (
                                <span className="px-2 py-0.5 rounded bg-sky-950/80 text-sky-300 border border-sky-500/40 font-semibold">
                                  Active
                                </span>
                              ) : voucher.status === 'redeemed' ? (
                                <span className="px-2 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-500/40 font-semibold">
                                  Redeemed
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded bg-red-950/80 text-red-300 border border-red-500/40 font-semibold">
                                  Void
                                </span>
                              )}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono-tabular text-slate-300">
                              {voucher.redeemedAt
                                ? `Redeemed ${formatDateTime(voucher.redeemedAt)}`
                                : `Issued ${formatDateTime(voucher.createdAt)}`}
                            </td>
                            <td className="px-3.5 py-2.5 text-right">
                              {canEdit && voucher.status === 'active' ? (
                                <button
                                  type="button"
                                  onClick={() => handleVoidVoucher(voucher.id)}
                                  className="px-2.5 py-1 rounded bg-slate-800 hover:bg-red-950/70 text-[11px] font-semibold text-slate-200 hover:text-red-200 cursor-pointer"
                                >
                                  Void
                                </button>
                              ) : (
                                <span className="text-[11px] text-slate-500">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      ) : (
        <div
          role="tablist"
          aria-label="Draw records navigation"
          style={{ backgroundColor: theme.dockBg, borderColor: theme.border }}
          className="rounded-2xl px-2.5 sm:px-4 py-2 sm:py-2.5 border grid grid-cols-2 md:grid-cols-4 gap-1.5 sm:gap-2 transition-colors duration-300"
        >
          {dockTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                style={active ? { backgroundColor: theme.dockActiveBg, color: theme.primarySoft } : undefined}
                className={`relative min-h-[42px] py-2 px-2 sm:px-3 rounded-lg flex items-center justify-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer min-w-0 ${
                  active
                    ? ''
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
                {active && (
                  <span
                    aria-hidden="true"
                    style={{ backgroundColor: theme.dockIndicator }}
                    className="absolute bottom-0 left-1/2 -translate-x-1/2 w-10 h-0.5 rounded-full"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
