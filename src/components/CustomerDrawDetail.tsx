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
  ArrowLeft,
  Calendar,
  CalendarCheck,
  Camera,
  CameraOff,
  CircleCheck,
  FileText,
  Info,
  ImageUp,
  Layers,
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
  Voucher,
  Winner,
} from '../types.ts';
import {
  ApiError,
  STATUS_BADGES,
  api,
  formatDate,
  formatDrawDateDisplay,
  setAuthToken,
} from '../lib/api.ts';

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
}

function CircularRing({
  percent,
  size = 112,
  strokeWidth = 9,
  label,
  valueText,
  accent = 'indigo',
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
          stroke="rgba(79, 109, 245, 0.22)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={accent === 'cyan' ? '#22d3ee' : '#5b7cfa'}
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

interface CustomerDrawDetailProps {
  draw: CustomerDrawItem;
  currentUser: AuthUser | null;
  initialJoinMode?: 'scan' | 'buy';
  onBack: () => void;
  onAuthenticated: (user: AuthUser, verifiedEntry?: PublicEntryVerifyResult) => void;
  onRefreshOverview: () => Promise<void>;
  onViewMyEntries: () => void;
}

export function CustomerDrawDetail({
  draw,
  currentUser,
  initialJoinMode = 'buy',
  onBack,
  onAuthenticated,
  onRefreshOverview,
  onViewMyEntries,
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

  const current = liveDraw.id === draw.id ? liveDraw : draw;
  const badge = STATUS_BADGES[current.status];
  const isJoinable = !['completed', 'archived', 'paused'].includes(current.status);

  const loadDetails = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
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
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load draw details');
    } finally {
      setLoading(false);
    }
  }, [draw.id]);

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

  const dockTabs: Array<{ id: DetailTabId; label: string; icon: typeof Layers }> = [
    { id: 'details', label: 'Draw Details & Prizes', icon: Layers },
    { id: 'entrants', label: `Entrants List (${totalEntriesCount})`, icon: Users },
    { id: 'winners', label: `Winners (${winners.length})`, icon: Trophy },
    { id: 'vouchers', label: `Vouchers (${vouchers.length})`, icon: Ticket },
  ];

  return (
    <div className="rounded-2xl bg-[#071026] border border-indigo-400/20 overflow-hidden shadow-2xl">
      <canvas ref={canvasRef} className="hidden" />

      {/* Top Frame Bar matching Bento Wireframe */}
      <div className="px-4 sm:px-5 py-3 border-b border-indigo-400/20 bg-[#08132D] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onBack();
            }}
            aria-label="Back to All Draws"
            className="h-9 px-3 rounded-lg bg-[#111E42] hover:bg-[#172855] border border-indigo-400/25 text-xs font-semibold text-slate-100 inline-flex items-center gap-2 cursor-pointer shrink-0 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-cyan-400" />
            <span>Back</span>
          </button>

          <div className="min-w-0 flex items-center gap-2 text-xs text-slate-300 truncate">
            <span className="font-display text-sm font-bold text-white truncate">
              {current.title}
            </span>
            <span className="text-slate-500" aria-hidden="true">
              ·
            </span>
            <span className="font-mono-tabular text-sky-300 shrink-0">{current.campaignCode}</span>
            <span className="hidden sm:inline text-slate-500" aria-hidden="true">
              ·
            </span>
            <span className="hidden sm:inline text-slate-400 shrink-0">{badge.label}</span>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mx-4 mt-4 rounded-xl bg-red-950/80 border border-red-500/40 px-4 py-3 text-sm text-red-200 flex items-center justify-between gap-4"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs font-semibold text-red-300 hover:text-white cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main 3-Column Bento Grid matching Wireframe */}
      <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Column 1: Top Large Ring Card + Bottom 2x2 KPI Card */}
        <div className="lg:col-span-4 flex flex-col gap-4">
          <section className="flex-1 rounded-2xl bg-[#0D1938] border border-indigo-400/15 p-5 flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-cyan-300">
                  {current.drawType} · {current.cycleMonths}-Month Cycle
                </p>
                <h2 className="font-display text-lg font-bold text-white mt-0.5 text-balance">
                  {current.title}
                </h2>
              </div>
              <span className={`px-2.5 py-0.5 rounded text-xs font-semibold shrink-0 ${badge.className}`}>
                {badge.label}
              </span>
            </div>

            <div className="flex items-center gap-5 py-1">
              <CircularRing
                percent={eligibilityRatio}
                size={118}
                strokeWidth={10}
                valueText={eligibleEntrantsCount.toLocaleString()}
                label="Eligible"
                accent="indigo"
              />

              <div className="min-w-0 flex-1 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2 border-b border-indigo-300/10 pb-1.5">
                  <span className="text-slate-400">Panta No.</span>
                  <span className="font-mono-tabular font-semibold text-white">
                    #{current.pantaNumber}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 border-b border-indigo-300/10 pb-1.5">
                  <span className="text-slate-400">Entries</span>
                  <span className="font-mono-tabular font-semibold text-white">
                    {totalEntriesCount.toLocaleString()}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Prize Pool</span>
                  <span className="font-mono-tabular font-semibold text-amber-300 truncate">
                    {prizePoolDisplay}
                  </span>
                </div>
              </div>
            </div>

            {current.posterUrl && (
              <div className="rounded-xl overflow-hidden border border-indigo-300/15 bg-[#071026] h-28">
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
          <section className="rounded-2xl bg-[#0D1938] border border-indigo-400/15 p-4 grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-[#0A1430] border border-indigo-300/15 p-3.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-2 text-slate-400">
                <span className="text-xs">Start Date</span>
                <Calendar className="w-4 h-4 text-sky-400 shrink-0" />
              </div>
              <p className="font-mono-tabular text-sm sm:text-base font-bold text-white">
                {formatDate(current.startDate)}
              </p>
            </div>

            <div className="rounded-xl bg-[#0A1430] border border-indigo-300/15 p-3.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-2 text-slate-400">
                <span className="text-xs">Closing Date</span>
                <CalendarCheck className="w-4 h-4 text-indigo-400 shrink-0" />
              </div>
              <p className="font-mono-tabular text-sm sm:text-base font-bold text-white">
                {formatDate(current.closeDate)}
              </p>
            </div>

            <div className="rounded-xl bg-[#0A1430] border border-indigo-300/15 p-3.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-2 text-slate-400">
                <span className="text-xs">Draw Date</span>
                <Trophy className="w-4 h-4 text-cyan-400 shrink-0" />
              </div>
              <p className="font-mono-tabular text-sm sm:text-base font-bold text-amber-300 truncate">
                {formatDrawDateDisplay(
                  current.drawDate,
                  current.drawScheduleMode,
                  current.drawWeekdays
                )}
              </p>
            </div>

            <div className="rounded-xl bg-[#0A1430] border border-indigo-300/15 p-3.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-2 text-slate-400">
                <span className="text-xs">Eligible Entrants</span>
                <Users className="w-4 h-4 text-emerald-400 shrink-0" />
              </div>
              <p className="font-mono-tabular text-base sm:text-lg font-bold text-white">
                {eligibleEntrantsCount.toLocaleString()}
              </p>
            </div>
          </section>
        </div>

        {/* Column 2: Top Panta Information + Rules/Details */}
        <div className="lg:col-span-4 flex flex-col gap-4">
          <section className="rounded-2xl bg-[#0D1938] border border-indigo-400/15 p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-indigo-300/15 pb-2.5">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Info className="w-4 h-4 text-cyan-400" />
                <span>Panta Information</span>
              </h3>
              <span className="font-mono-tabular text-xs text-sky-300">#{current.pantaNumber}</span>
            </div>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
              <div>
                <dt className="text-slate-400">Panta Name</dt>
                <dd className="font-semibold text-white truncate mt-0.5">{current.title}</dd>
              </div>
              <div>
                <dt className="text-slate-400">Game Type</dt>
                <dd className="font-semibold text-white truncate mt-0.5">{current.drawType}</dd>
              </div>
              <div>
                <dt className="text-slate-400">Total Entries</dt>
                <dd className="font-mono-tabular font-semibold text-white mt-0.5">
                  {totalEntriesCount.toLocaleString()}
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Prize Pool</dt>
                <dd className="font-mono-tabular font-semibold text-amber-300 truncate mt-0.5">
                  {prizePoolDisplay}
                </dd>
              </div>
            </dl>
          </section>

          <section className="flex-1 rounded-2xl bg-[#0D1938] border border-indigo-400/15 p-4 sm:p-5 space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-cyan-300">Campaign Description</h3>
              <p className="text-xs sm:text-sm text-slate-200 mt-1.5 leading-relaxed">
                {current.description}
              </p>
            </div>
            <div className="pt-3 border-t border-indigo-300/15">
              <h3 className="text-xs font-semibold text-cyan-300 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" />
                <span>Official Rules</span>
              </h3>
              <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                {current.rules}
              </p>
            </div>
          </section>

          {/* Configured Prizes / Active Dock Tab Records Feed */}
          <section className="rounded-2xl bg-[#0D1938] border border-indigo-400/15 p-4 flex flex-col gap-2">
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
              <span className="text-[11px] font-mono-tabular text-cyan-300">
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
                      className="flex items-center justify-between gap-2 py-1 border-b border-indigo-300/10 last:border-b-0"
                    >
                      <span className="text-slate-200 truncate">
                        Tier #{prize.rankOrder} · {prize.title}
                      </span>
                      <span className="font-mono-tabular font-semibold text-amber-300 shrink-0">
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
                      className="flex items-center justify-between gap-2 py-1 border-b border-indigo-300/10 last:border-b-0"
                    >
                      <span className="text-slate-200 truncate">
                        <span className="font-mono-tabular text-sky-300">{entry.externalRef}</span> ·{' '}
                        {entry.fullName}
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
                      className="flex items-center justify-between gap-2 py-1 border-b border-indigo-300/10 last:border-b-0"
                    >
                      <span className="text-slate-200 truncate">
                        {winner.entrantName} ({winner.entrantRef})
                      </span>
                      <span className="font-mono-tabular font-semibold text-amber-300 shrink-0">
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
                    className="flex items-center justify-between gap-2 py-1 border-b border-indigo-300/10 last:border-b-0"
                  >
                    <span className="font-mono-tabular text-sky-300 truncate">
                      {voucher.voucherCode} · {voucher.holderName}
                    </span>
                    <span className="font-mono-tabular text-amber-300 font-semibold shrink-0">
                      {voucher.ticketCount}x · {voucher.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        {/* Column 3: Join Draw Workspace */}
        <div ref={joinPanelRef} className="lg:col-span-4 flex flex-col gap-4">
          <section className="flex-1 rounded-2xl bg-gradient-to-b from-[#0A183D] via-[#07112B] to-[#050C20] border border-sky-400/25 p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-xl">
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="font-display text-base font-bold text-white">Join Draw</h3>
              </div>

              {isJoinable && (
                <div className="rounded-xl border border-sky-400/55 bg-gradient-to-b from-[#0C214A] via-[#061332] to-[#081A3D] px-4 py-2.5 flex items-center justify-center gap-2.5 shadow-[inset_0_1px_0_rgba(125,211,252,0.35),0_0_16px_rgba(14,165,233,0.18)]">
                  <Wallet className="w-5 h-5 text-yellow-400 shrink-0" />
                  <span className="text-xs sm:text-sm font-semibold text-white">
                    Balance Amount:
                  </span>
                  <span className="font-mono-tabular text-lg sm:text-xl font-extrabold text-yellow-400 tracking-tight">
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
                    <div className="flex items-center gap-2">
                      {[1, 2, 5, 10].map((qty) => (
                        <button
                          key={qty}
                          type="button"
                          onClick={() => setBuyTicketCount(qty)}
                          className={`px-3 py-2 rounded-lg text-xs font-bold font-mono-tabular border cursor-pointer transition-all shrink-0 ${
                            buyTicketCount === qty
                              ? 'bg-gradient-to-b from-sky-400 to-blue-600 border-sky-200 text-white shadow-[0_0_12px_rgba(56,189,248,0.45)]'
                              : 'bg-[#071128] border-sky-400/25 text-white hover:border-sky-400/60'
                          }`}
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
                        className="flex-1 min-w-[60px] rounded-lg bg-[#071128] border border-sky-400/25 px-3 py-2 text-sm font-bold text-white font-mono-tabular focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="detail-buy-name" className="block text-xs text-slate-200 mb-1.5">
                        Your Name (Optional)
                      </label>
                      <input
                        id="detail-buy-name"
                        type="text"
                        value={buyFullName}
                        onChange={(e) => setBuyFullName(e.target.value)}
                        placeholder="Full name"
                        className="w-full rounded-lg bg-[#071128] border border-sky-400/25 px-3 py-2.5 text-xs sm:text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                    <div>
                      <label htmlFor="detail-buy-phone" className="block text-xs text-slate-200 mb-1.5">
                        Phone Number (Optional)
                      </label>
                      <input
                        id="detail-buy-phone"
                        type="tel"
                        value={buyPhone}
                        onChange={(e) => setBuyPhone(e.target.value)}
                        placeholder="Winner alert"
                        className="w-full rounded-lg bg-[#071128] border border-sky-400/25 px-3 py-2.5 text-xs sm:text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                  </div>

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

                <div className="flex items-center justify-end gap-2.5 pt-3.5 border-t border-sky-300/20">
                  <button
                    type="button"
                    onClick={onBack}
                    className="px-5 py-2.5 rounded-xl bg-[#162344] hover:bg-[#1E2F5A] border border-indigo-400/20 text-xs sm:text-sm font-semibold text-white cursor-pointer transition-colors"
                  >
                    Cancel
                  </button>
                  {buyReceipt ? (
                    <button
                      type="button"
                      onClick={onViewMyEntries}
                      className="betlink-blue-btn px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold cursor-pointer"
                    >
                      View My Entries
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={buyingTicket}
                      className="betlink-gold-btn px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      <Ticket className="w-4 h-4" />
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
                  <div className="relative rounded-xl overflow-hidden bg-[#060E23] border border-sky-500/30 h-32 w-full flex flex-col items-center justify-center p-3 text-center">
                    {cameraActive ? (
                      <>
                        <video
                          ref={videoRef}
                          playsInline
                          muted
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                        <div className="relative z-10 w-36 h-20 border-2 border-amber-400/85 rounded-lg shadow-[0_0_0_9999px_rgba(3,9,23,0.45)] flex items-center justify-center">
                          <div className="w-full h-0.5 bg-cyan-400/90" />
                        </div>
                      </>
                    ) : (
                      <div className="space-y-1">
                        <QrCode className="w-7 h-7 text-cyan-400 mx-auto" />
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
                    <p className="text-[11px] text-cyan-300 font-mono-tabular text-center">
                      {scanInfo}
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    {cameraActive ? (
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="py-2 px-3 rounded-lg bg-red-950/75 hover:bg-red-900/80 border border-red-500/40 text-xs font-semibold text-red-200 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <CameraOff className="w-3.5 h-3.5" />
                        <span>Stop</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStartCamera}
                        className="betlink-blue-btn py-2 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>Start Camera</span>
                      </button>
                    )}

                    <label className="py-2 px-3 rounded-lg bg-[#08122B] hover:bg-slate-800 border border-indigo-400/25 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer">
                      <ImageUp className="w-3.5 h-3.5 text-amber-400" />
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
                    className="w-full rounded-lg bg-[#08122B] border border-indigo-400/25 px-3 py-2 text-xs text-white font-mono-tabular placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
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
                      className="w-full betlink-gold-btn px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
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

      {/* Bottom Navigation Dock Bar matching Bento Wireframe */}
      <div
        role="tablist"
        aria-label="Draw records navigation"
        className="px-4 py-2.5 border-t border-indigo-400/20 bg-[#060E23] grid grid-cols-2 sm:grid-cols-4 gap-2"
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
              className={`relative py-2 px-3 rounded-lg flex items-center justify-center gap-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'text-cyan-300 bg-[#0E1B3D]'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-[#0A1430]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{tab.label}</span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-1/2 -translate-x-1/2 w-10 h-0.5 rounded-full bg-cyan-400"
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
