import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import jsQR from 'jsqr';
import {
  Archive,
  ArrowLeft,
  Award,
  Banknote,
  Bell,
  Calendar,
  CalendarCheck,
  Camera,
  CameraOff,
  CircleCheck,
  CirclePause,
  CirclePlay,
  CircleUserRound,
  Download,
  ImageUp,
  Info,
  PenLine,
  Plus,
  Printer,
  QrCode,
  ReceiptText,
  ShieldCheck,
  Ticket,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import type { AuthUser, Draw, Entrant, UserRole, Voucher, Winner } from '../types.ts';
import {
  ApiError,
  ROLE_LABELS,
  STATUS_BADGES,
  api,
  canEditRole,
  downloadFile,
  formatDate,
  formatDateTime,
  formatDrawDateDisplay,
  isAdminRole,
} from '../lib/api.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { SmartPoster } from './SmartPoster.tsx';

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

interface VerifiedVoucher {
  code: string;
  status: string;
  method: string;
  verifiedAt: string;
}

interface BarcodeDetectorInstance {
  detect(source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement): Promise<Array<{ rawValue?: string }>>;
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

interface VoucherGateProps {
  draw: Draw;
  userRole: UserRole;
  onBack: () => void;
  onVerified: (v: VerifiedVoucher) => void;
}

function VoucherGate({ draw, userRole, onBack, onVerified }: VoucherGateProps) {
  const [scanOpen, setScanOpen] = useState(false);
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pollRef = useRef<number | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [scanWarning, setScanWarning] = useState<string | null>(null);
  const [scanInfo, setScanInfo] = useState<string | null>(null);

  const canManageVouchers = canEditRole(userRole);
  const [voucherSummary, setVoucherSummary] = useState<{
    total: number;
    active: number;
    redeemed: number;
  } | null>(null);
  const [showIssueForm, setShowIssueForm] = useState(false);
  const [issueCode, setIssueCode] = useState('');
  const [issuing, setIssuing] = useState(false);
  const [issueSuccess, setIssueSuccess] = useState<string | null>(null);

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
    if (userRole === 'customer') return;
    let mounted = true;
    api
      .get<{ summary: { total: number; active: number; redeemed: number } }>(
        `/api/draws/${draw.id}/vouchers`
      )
      .then((res) => {
        if (mounted) setVoucherSummary(res.summary);
      })
      .catch(() => {
        // ignore
      });
    return () => {
      mounted = false;
    };
  }, [draw.id, userRole]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const verifyCode = useCallback(
    async (rawCode: string, method: 'manual' | 'scan') => {
      const normalized = rawCode.trim().toUpperCase();
      if (!normalized) {
        setError('Please enter or scan a voucher code/number.');
        return;
      }
      setError(null);
      setVerifying(true);
      try {
        const res = await api.post<VerifiedVoucher>(`/api/draws/${draw.id}/verify-voucher`, {
          code: normalized,
          method,
        });
        stopCamera();
        onVerified(res);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Voucher verification failed');
      } finally {
        setVerifying(false);
      }
    },
    [draw.id, onVerified, stopCamera]
  );

  async function handleStartCamera() {
    setScanWarning(null);
    setScanInfo(null);
    setError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setScanWarning(
        'Live camera access is unavailable in this browser context. Upload a voucher photo or enter the scanned code below.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
      }
      pollRef.current = window.setInterval(async () => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || video.readyState < 2 || verifying) return;
        const detected = await decodeBarcodeFromSource(video, canvas);
        if (detected) {
          setCode(detected.toUpperCase());
          setScanInfo(`Detected voucher: ${detected.toUpperCase()}`);
          stopCamera();
          await verifyCode(detected, 'scan');
        }
      }, 350);
    } catch (err) {
      setScanWarning(
        err instanceof Error
          ? `Camera unavailable (${err.message}). Upload a voucher photo or scan using a barcode reader.`
          : 'Camera permission denied. Upload a voucher photo or enter the code manually.'
      );
      stopCamera();
    }
  }

  async function handleImageScan(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScanWarning(null);
    setError(null);
    setScanInfo('Scanning voucher image...');
    const objUrl = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Unable to read uploaded image'));
        img.src = objUrl;
      });
      const detected = await decodeBarcodeFromSource(
        img,
        canvasRef.current || document.createElement('canvas')
      );
      if (detected) {
        const upper = detected.toUpperCase();
        setCode(upper);
        setScanInfo(`Detected voucher: ${upper}`);
        await verifyCode(upper, 'scan');
      } else {
        setScanInfo(null);
        setScanWarning(
          'No QR code or barcode was detected in that image. Please try a clearer photo or enter the voucher number manually.'
        );
      }
    } catch (err) {
      setScanInfo(null);
      setScanWarning(err instanceof Error ? err.message : 'Image scan failed');
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  async function handleSubmitCode(e: FormEvent) {
    e.preventDefault();
    await verifyCode(code, 'scan');
  }

  async function handleQuickIssue(autoGenerate: boolean) {
    setError(null);
    setIssueSuccess(null);
    setIssuing(true);
    try {
      const payload = autoGenerate
        ? { batchCount: 1, prefix: 'VCH', ticketCount: 1 }
        : { voucherCode: issueCode.trim(), ticketCount: 1 };
      const res = await api.post<{ vouchers: Voucher[] }>(`/api/draws/${draw.id}/vouchers`, payload);
      const issued = res.vouchers[0];
      if (issued) {
        setCode(issued.voucherCode);
        setIssueCode('');
        setIssueSuccess(`Issued voucher ${issued.voucherCode} — ready to verify.`);
        setVoucherSummary((prev) => ({
          total: (prev?.total ?? 0) + 1,
          active: (prev?.active ?? 0) + 1,
          redeemed: prev?.redeemed ?? 0,
        }));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to issue voucher');
    } finally {
      setIssuing(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="draw-entry-gate-title"
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#030917]/80 backdrop-blur-sm overflow-y-auto"
    >
      <canvas ref={canvasRef} className="hidden" />

      {!scanOpen ? (
        <div className="max-w-xl w-full mx-auto px-4 sm:px-6 py-8 flex flex-col items-center text-center">
          <BrandLogo size="lg" subtitle="PROMOTIONAL DRAW PLATFORM" />

          <p id="draw-entry-gate-title" className="mt-4 text-sm text-slate-400">
            Choose Scan or Cash below for <span className="text-slate-200 font-semibold">{draw.title}</span>
          </p>

          <div className="mt-7 grid grid-cols-2 gap-5 sm:gap-7">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setScanWarning(null);
                setScanInfo(null);
                setScanOpen(true);
              }}
              className="group flex flex-col items-center gap-3 cursor-pointer focus:outline-none"
            >
              <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-3xl betlink-gold-frame p-[3px] group-hover:-translate-y-0.5 transition-transform duration-200">
                <div className="w-full h-full rounded-[21px] bg-[#020612] p-1.5">
                  <div className="w-full h-full rounded-[15px] betlink-gold-ring flex items-center justify-center bg-gradient-to-b from-[#07112a] to-[#02050d] group-hover:from-[#0b1b42] transition-colors">
                    <ReceiptText className="w-11 h-11 sm:w-12 sm:h-12 text-[#fff5cc] stroke-[1.75] drop-shadow-[0_2px_6px_rgba(246,202,69,0.45)]" />
                  </div>
                </div>
              </div>
              <span className="font-display text-sm sm:text-base font-extrabold tracking-wide text-gold-3d group-hover:brightness-110 transition-all">
                Scan
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                stopCamera();
                onVerified({
                  code: 'CASH',
                  status: 'verified',
                  method: 'cash',
                  verifiedAt: new Date().toISOString(),
                });
              }}
              className="group flex flex-col items-center gap-3 cursor-pointer focus:outline-none"
            >
              <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-3xl betlink-gold-frame p-[3px] group-hover:-translate-y-0.5 transition-transform duration-200">
                <div className="w-full h-full rounded-[21px] bg-[#020612] p-1.5">
                  <div className="w-full h-full rounded-[15px] betlink-gold-ring flex items-center justify-center bg-gradient-to-b from-[#07112a] to-[#02050d] group-hover:from-[#0b1b42] transition-colors">
                    <Banknote className="w-11 h-11 sm:w-12 sm:h-12 text-[#fff5cc] stroke-[1.75] drop-shadow-[0_2px_6px_rgba(246,202,69,0.45)]" />
                  </div>
                </div>
              </div>
              <span className="font-display text-sm sm:text-base font-extrabold tracking-wide text-gold-3d group-hover:brightness-110 transition-all">
                Cash
              </span>
            </button>
          </div>

          <div className="w-full max-w-md border-t border-slate-800/90 mt-8 pt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onBack();
              }}
              className="inline-flex items-center gap-1.5 hover:text-slate-200 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-sky-400" />
              <span>Back to Draws</span>
            </button>
            <span className="font-mono-tabular text-sky-300">
              Panta #{draw.pantaNumber} · {draw.campaignCode}
            </span>
          </div>
        </div>
      ) : (
        <div className="w-full max-w-md betlink-card rounded-2xl p-6 shadow-2xl border border-sky-400/40 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                stopCamera();
                setScanOpen(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-sky-400" />
              <span>Back</span>
            </button>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sky-500/15 border border-sky-400/30 text-[11px] font-mono-tabular font-semibold text-sky-300">
              <Ticket className="w-3.5 h-3.5 text-amber-400" />
              Panta #{draw.pantaNumber} · {draw.campaignCode}
            </span>
          </div>

          <div className="text-center space-y-1">
            <h2 className="font-display text-lg font-bold text-white">{draw.title}</h2>
            <p className="text-xs text-slate-300">
              Scan a QR/barcode voucher or enter your voucher code below.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-red-950/85 border border-red-500/45 px-3.5 py-2.5 text-xs text-red-200"
            >
              {error}
            </div>
          )}

          {issueSuccess && (
            <div className="rounded-xl bg-emerald-950/80 border border-emerald-500/40 px-3.5 py-2.5 text-xs text-emerald-200 flex items-center gap-2">
              <CircleCheck className="w-4 h-4 shrink-0" />
              <span>{issueSuccess}</span>
            </div>
          )}

          <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-sky-500/30 aspect-video flex flex-col items-center justify-center p-4 text-center">
            {cameraActive ? (
              <>
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div className="relative z-10 w-44 h-28 border-2 border-amber-400/85 rounded-lg shadow-[0_0_0_9999px_rgba(3,9,23,0.45)] flex items-center justify-center">
                  <div className="w-full h-0.5 bg-sky-400/90 animate-pulse" />
                </div>
              </>
            ) : (
              <div className="space-y-2">
                <QrCode className="w-10 h-10 text-sky-400 mx-auto" />
                <p className="text-xs text-slate-300">
                  Start camera to scan a QR/barcode voucher, or upload a voucher image.
                </p>
              </div>
            )}
          </div>

          {scanWarning && (
            <p className="text-[11px] text-amber-300 bg-amber-950/40 border border-amber-500/30 rounded-lg px-3 py-2">
              {scanWarning}
            </p>
          )}

          {scanInfo && (
            <p className="text-[11px] text-sky-300 font-mono-tabular text-center">{scanInfo}</p>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            {cameraActive ? (
              <button
                type="button"
                onClick={stopCamera}
                className="py-2.5 px-3 rounded-xl bg-red-950/75 hover:bg-red-900/80 border border-red-500/40 text-xs font-semibold text-red-200 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CameraOff className="w-4 h-4" />
                <span>Stop Camera</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartCamera}
                className="betlink-blue-btn py-2.5 px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>Start Camera</span>
              </button>
            )}

            <label className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600/60 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer">
              <ImageUp className="w-4 h-4 text-amber-400" />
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

          <form onSubmit={handleSubmitCode} className="pt-1 flex gap-2">
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Voucher code (e.g. VCH-1001)"
              className="flex-1 rounded-xl bg-slate-950/90 border border-slate-700 px-3 py-2 text-xs font-mono-tabular text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
            <button
              type="submit"
              disabled={verifying || !code.trim()}
              className="betlink-gold-btn px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Verify
            </button>
          </form>

          {canManageVouchers && (
            <div className="pt-3 border-t border-slate-800/80 space-y-2.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>
                  {voucherSummary
                    ? `${voucherSummary.active} active · ${voucherSummary.redeemed} redeemed vouchers`
                    : 'Checking draw vouchers...'}
                </span>
                {!['completed', 'archived'].includes(draw.status) && (
                  <button
                    type="button"
                    onClick={() => setShowIssueForm((prev) => !prev)}
                    className="text-sky-300 hover:text-sky-200 font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{showIssueForm ? 'Hide Issue Form' : 'Issue New Voucher'}</span>
                  </button>
                )}
              </div>

              {showIssueForm && !['completed', 'archived'].includes(draw.status) && (
                <div className="rounded-xl bg-slate-950/85 border border-sky-500/25 p-3 space-y-2">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={issueCode}
                      onChange={(e) => setIssueCode(e.target.value.toUpperCase())}
                      placeholder="Custom code (e.g. VCH-001)"
                      className="flex-1 rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs font-mono-tabular text-white"
                    />
                    <button
                      type="button"
                      disabled={issuing || !issueCode.trim()}
                      onClick={() => handleQuickIssue(false)}
                      className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                    >
                      Issue
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={issuing}
                    onClick={() => handleQuickIssue(true)}
                    className="w-full py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-amber-300 cursor-pointer disabled:opacity-50"
                  >
                    {issuing ? 'Generating...' : 'Auto-Generate CSPRNG Voucher Code'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function receiptCodeFromSeed(seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `RCP-${(hash >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

interface ReceiptModalProps {
  draw: Draw;
  currentUser: AuthUser;
  entrants: Entrant[];
  prizePoolDisplay: string;
  voucherCode?: string;
  includePantaInfo: boolean;
  includeDrawDetails: boolean;
  includeEntrantsList: boolean;
  onClose: () => void;
}

function ReceiptModal({
  draw,
  currentUser,
  entrants,
  prizePoolDisplay,
  voucherCode,
  includePantaInfo,
  includeDrawDetails,
  includeEntrantsList,
  onClose,
}: ReceiptModalProps) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const issuedAt = useMemo(() => new Date().toISOString(), []);
  const receiptNo = useMemo(
    () => receiptCodeFromSeed(`${draw.id}:${draw.campaignCode}:${voucherCode || ''}:${issuedAt}`),
    [draw.id, draw.campaignCode, voucherCode, issuedAt]
  );

  const eligibleCount = entrants.filter((e) => e.eligible).length;
  const eligibleTickets = entrants.reduce((sum, e) => sum + (e.eligible ? e.ticketCount : 0), 0);

  async function handleDownloadPdf() {
    setError(null);
    setDownloading(true);
    try {
      const qs = new URLSearchParams({
        pantaInfo: includePantaInfo ? '1' : '0',
        drawDetails: includeDrawDetails ? '1' : '0',
        entrantsList: includeEntrantsList ? '1' : '0',
        receiptNo,
        issuedAt,
      });
      if (voucherCode) qs.set('voucherCode', voucherCode);
      await downloadFile(
        `/api/draws/${draw.id}/report-pdf?${qs.toString()}`,
        `drawmaster_receipt_${draw.campaignCode}_${receiptNo}.pdf`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to download receipt PDF');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm print:bg-white print:p-0"
    >
      <div className="w-full max-w-md max-h-[92vh] flex flex-col betlink-card rounded-2xl overflow-hidden shadow-2xl print:shadow-none print:border-0 print:bg-white print:max-h-none">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2">
            <ReceiptText className="w-4 h-4 text-sky-400" />
            <h2 id="receipt-modal-title" className="font-display text-sm font-bold text-white">
              DRAWMASTER Draw Receipt
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt preview"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="mx-4 mt-3 rounded-lg bg-red-950/85 border border-red-500/40 px-3 py-2 text-xs text-red-200 print:hidden">
            {error}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 bg-slate-950/75 flex justify-center print:p-0 print:bg-white print:overflow-visible">
          <div
            id="betlink-printable-receipt"
            className="w-full max-w-[320px] bg-white text-slate-900 rounded-md shadow-xl p-5 font-mono text-[11px] leading-relaxed border border-slate-300 print:shadow-none print:border-0 print:max-w-[80mm]"
          >
            <div className="text-center pb-3 border-b border-dashed border-slate-400 flex flex-col items-center">
              <img
                src="/assets/drawmaster-mark-transparent.png"
                alt="DRAWMASTER logo"
                className="w-9 h-9 object-contain mb-1"
              />
              <p className="font-sans text-lg font-black tracking-tight text-slate-950">
                DRAW<span className="text-amber-600">MASTER</span>
              </p>
              <p className="text-[10px] font-bold tracking-wider text-slate-700 mt-0.5">
                OFFICIAL PROMO DRAW RECEIPT
              </p>
            </div>

            <div className="py-3 space-y-1 border-b border-dashed border-slate-400">
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">RECEIPT NO:</span>
                <span className="font-bold text-slate-950">{receiptNo}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">ISSUED:</span>
                <span className="text-slate-900">{formatDateTime(issuedAt)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">OPERATOR:</span>
                <span className="text-slate-900 truncate max-w-[175px]">{currentUser.email}</span>
              </div>
              {voucherCode && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">VOUCHER CODE:</span>
                  <span className="font-bold text-slate-950">{voucherCode}</span>
                </div>
              )}
            </div>

            {includePantaInfo && (
              <div className="py-3 space-y-1 border-b border-dashed border-slate-400">
                <p className="font-bold text-slate-950 uppercase tracking-wide mb-1">
                  Panta Information
                </p>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">PANTA NO:</span>
                  <span className="font-bold">#{draw.pantaNumber}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">CAMPAIGN:</span>
                  <span>{draw.campaignCode}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">PANTA NAME:</span>
                  <span className="font-bold text-right">{draw.title}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">GAME:</span>
                  <span>{draw.drawType}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">STATUS:</span>
                  <span className="font-bold uppercase">{draw.status}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">TOTAL ENTRIES:</span>
                  <span className="font-bold">{entrants.length}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">PRIZE POOL:</span>
                  <span className="font-bold">{prizePoolDisplay}</span>
                </div>
              </div>
            )}

            {includeDrawDetails && (
              <div className="py-3 space-y-1 border-b border-dashed border-slate-400">
                <p className="font-bold text-slate-950 uppercase tracking-wide mb-1">
                  Draw Details
                </p>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">START DATE:</span>
                  <span>{formatDate(draw.startDate)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">CLOSING DATE:</span>
                  <span>{formatDate(draw.closeDate)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">DRAW DATE:</span>
                  <span className="font-bold">
                    {formatDrawDateDisplay(draw.drawDate, draw.drawScheduleMode, draw.drawWeekdays)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">ELIGIBLE:</span>
                  <span>
                    {eligibleCount} ({eligibleTickets} tkt)
                  </span>
                </div>
                {draw.prizes.length > 0 && (
                  <div className="pt-1.5">
                    <p className="text-[10px] font-bold text-slate-700">PRIZES:</p>
                    {draw.prizes.map((p, idx) => (
                      <div key={p.id || idx} className="flex justify-between gap-2 text-[10px]">
                        <span>
                          #{p.rankOrder} {p.title} (x{p.quantity})
                        </span>
                        <span className="font-bold">{p.valueDisplay}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {includeEntrantsList && (
              <div className="py-3 space-y-1 border-b border-dashed border-slate-400">
                <p className="font-bold text-slate-950 uppercase tracking-wide mb-1">
                  Entrants List ({entrants.length})
                </p>
                {entrants.length === 0 ? (
                  <p className="text-[10px] text-slate-500">No entrants recorded yet.</p>
                ) : (
                  <div className="space-y-0.5 max-h-40 overflow-y-auto print:max-h-none">
                    {entrants.slice(0, 50).map((entry) => (
                      <div key={entry.id} className="flex justify-between gap-2 text-[10px]">
                        <span className="truncate">
                          {entry.externalRef} {entry.fullName}
                        </span>
                        <span className="shrink-0">
                          x{entry.ticketCount} [{entry.eligible ? 'OK' : 'EX'}]
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="pt-3 text-center space-y-1.5">
              <div aria-hidden="true" className="mx-auto flex items-stretch justify-center gap-[2px] h-8 px-3">
                {Array.from({ length: 34 }).map((_, i) => {
                  const wide = (receiptNo.charCodeAt(i % receiptNo.length) + i) % 3 === 0;
                  return (
                    <span
                      key={i}
                      className={`bg-slate-950 ${wide ? 'w-[3px]' : 'w-[1.5px]'}`}
                    />
                  );
                })}
              </div>
              <p className="text-[10px] font-bold tracking-widest text-slate-950">
                {receiptNo} · #{draw.campaignCode}
              </p>
              <p className="text-[9px] text-slate-600">THANK YOU FOR PLAYING · 18+ ONLY</p>
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-800 flex items-center justify-between gap-2.5 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="flex-1 betlink-blue-btn py-2.5 px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Print Receipt</span>
          </button>
          <button
            type="button"
            disabled={downloading}
            onClick={handleDownloadPdf}
            className="flex-1 betlink-gold-btn py-2.5 px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Download className="w-4 h-4" />
            <span>{downloading ? 'Preparing PDF...' : 'Download Receipt PDF'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

interface DrawDetailViewProps {
  draw: Draw;
  currentUser: AuthUser;
  dueCyclesCount: number;
  onBack: () => void;
  onOpenSchedule: () => void;
  onEdit: (draw: Draw) => void;
  onTransition: (id: string, action: 'publish' | 'pause' | 'complete' | 'archive') => Promise<void>;
  onPreviewNextCycle: (draw: Draw) => void;
}

export function DrawDetailView({
  draw,
  currentUser,
  dueCyclesCount,
  onBack,
  onOpenSchedule,
  onEdit,
  onTransition,
  onPreviewNextCycle,
}: DrawDetailViewProps) {
  const [verifiedVoucher, setVerifiedVoucher] = useState<VerifiedVoucher | null>(null);
  const [liveDraw, setLiveDraw] = useState<Draw>(draw);
  const [activeTab, setActiveTab] = useState<'details' | 'entrants' | 'winners' | 'vouchers'>(
    'details'
  );
  const [entrants, setEntrants] = useState<Entrant[]>([]);
  const [winners, setWinners] = useState<Winner[]>([]);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [printPantaInfo, setPrintPantaInfo] = useState(true);
  const [printDrawDetails, setPrintDrawDetails] = useState(true);
  const [printEntrantsList, setPrintEntrantsList] = useState(true);
  const [showReceipt, setShowReceipt] = useState(false);

  const [newVoucherCode, setNewVoucherCode] = useState('');
  const [newHolderName, setNewHolderName] = useState('');
  const [newTicketCount, setNewTicketCount] = useState(1);
  const [batchCount, setBatchCount] = useState(5);
  const [issuing, setIssuing] = useState(false);

  const current = liveDraw.id === draw.id ? liveDraw : draw;
  const canEdit = canEditRole(currentUser.role);
  const isAdmin = isAdminRole(currentUser.role);
  const badge = STATUS_BADGES[current.status];
  const isLocked = current.status === 'completed' || current.status === 'archived';

  const loadDetails = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [drawRes, entrantsRes, vouchersRes] = await Promise.all([
        api.get<{ draw: Draw; winners: Winner[] }>(`/api/draws/${draw.id}`),
        api.get<{ entrants: Entrant[] }>(`/api/draws/${draw.id}/entrants`),
        api.get<{ vouchers: Voucher[] }>(`/api/draws/${draw.id}/vouchers`),
      ]);
      if (drawRes.draw) setLiveDraw(drawRes.draw);
      setWinners(drawRes.winners || []);
      setEntrants(entrantsRes.entrants || []);
      setVouchers(vouchersRes.vouchers || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load draw details');
    } finally {
      setLoading(false);
    }
  }, [draw.id]);

  useEffect(() => {
    setLiveDraw(draw);
  }, [draw]);

  useEffect(() => {
    setVerifiedVoucher(null);
  }, [draw.id]);

  useEffect(() => {
    loadDetails();
  }, [loadDetails]);

  const numericTotal = draw.prizes.reduce(
    (sum, prize) => sum + (Number(prize.numericValue) || 0) * (Number(prize.quantity) || 1),
    0
  );
  const prizePoolDisplay =
    numericTotal > 0
      ? `R ${numericTotal.toLocaleString('en-ZA', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`
      : draw.prizes[0]?.valueDisplay || 'R 0.00';

  function handlePrintDetails() {
    if (!printPantaInfo && !printDrawDetails && !printEntrantsList) {
      setError('Select at least one print option before printing your receipt.');
      return;
    }
    setError(null);
    setShowReceipt(true);
  }

  async function handleIssueVoucher(e: FormEvent) {
    e.preventDefault();
    if (!newVoucherCode.trim()) return;
    setError(null);
    setIssuing(true);
    try {
      await api.post(`/api/draws/${draw.id}/vouchers`, {
        voucherCode: newVoucherCode.trim(),
        holderName: newHolderName.trim(),
        ticketCount: Math.max(1, Number(newTicketCount) || 1),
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
    setError(null);
    setIssuing(true);
    try {
      await api.post(`/api/draws/${draw.id}/vouchers`, {
        batchCount: Math.min(200, Math.max(1, Number(batchCount) || 5)),
        prefix: 'VCH',
        ticketCount: 1,
      });
      await loadDetails();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to generate vouchers');
    } finally {
      setIssuing(false);
    }
  }

  async function handleVoidVoucher(voucherId: string) {
    setError(null);
    try {
      await api.patch(`/api/vouchers/${voucherId}/void`, {});
      await loadDetails();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to void voucher');
    }
  }

  return (
    <div className="relative min-h-screen betlink-canvas">
      <div
        aria-hidden={!verifiedVoucher}
        className={`min-h-screen flex flex-col transition-all duration-300 ${
          verifiedVoucher ? '' : 'blur-md brightness-75 pointer-events-none select-none'
        }`}
      >
        <header className="sticky top-0 z-30 border-b border-sky-500/20 bg-[#050C1D]/90 backdrop-blur-md">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold text-slate-200 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-sky-400" />
                <span>Back</span>
              </button>
              <div className="hidden sm:block">
                <BrandLogo size="sm" />
              </div>
              <div className="hidden sm:block h-8 w-px bg-slate-800" />
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center shrink-0">
                  <Calendar className="w-5 h-5 text-sky-400" />
                </div>
                <div className="min-w-0">
                  <h1 className="font-display text-lg sm:text-xl font-bold text-white truncate">
                    {draw.title}
                  </h1>
                  <p className="text-xs text-slate-400 truncate">Manage your promotional draws</p>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {verifiedVoucher && (
                <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-950/80 border border-emerald-500/40 text-[11px] font-mono-tabular font-semibold text-emerald-300">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {verifiedVoucher.method === 'cash' ? 'Cash Access' : `Voucher #${verifiedVoucher.code}`}
                </span>
              )}
              <button
                type="button"
                onClick={onOpenSchedule}
                aria-label="Open cycle notifications"
                title="Cycle Reminders"
                className="relative p-2 rounded-xl bg-slate-900/80 border border-slate-700/70 text-slate-300 hover:text-white cursor-pointer"
              >
                <Bell className="w-5 h-5" />
                {dueCyclesCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-[10px] font-bold font-mono-tabular text-white flex items-center justify-center">
                    {dueCyclesCount}
                  </span>
                )}
              </button>
              <div className="flex items-center gap-2 rounded-xl bg-slate-900/80 border border-slate-700/70 px-3 py-1.5">
                <CircleUserRound className="w-6 h-6 text-sky-400 shrink-0" />
                <div className="text-left">
                  <p className="text-xs font-semibold text-white leading-tight">
                    {ROLE_LABELS[currentUser.role]}
                  </p>
                  <p className="text-[11px] text-slate-400 leading-tight hidden sm:block">
                    {currentUser.fullName}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
          {error && (
            <div
              role="alert"
              className="rounded-xl bg-red-950/80 border border-red-500/40 px-4 py-3 text-sm text-red-200 flex items-center justify-between gap-4"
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

          <section className="rounded-2xl overflow-hidden border border-sky-400/35 bg-slate-950 shadow-xl">
            <SmartPoster
              src={current.posterUrl}
              alt={`${current.title} promotional banner`}
              title={current.title}
              subtitle={current.drawType}
              badgeText={current.campaignCode}
              variant="hero"
            />
          </section>

          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="betlink-card rounded-2xl p-4 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shrink-0">
                <Calendar className="w-6 h-6 text-sky-400" />
              </div>
              <div>
                <p className="text-xs text-slate-400">Start Date</p>
                <p className="font-display text-lg font-bold text-white font-mono-tabular mt-0.5">
                  {formatDate(draw.startDate)}
                </p>
              </div>
            </div>

            <div className="betlink-card rounded-2xl p-4 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center shrink-0">
                <CalendarCheck className="w-6 h-6 text-amber-400" />
              </div>
              <div>
                <p className="text-xs text-slate-400">Closing Date</p>
                <p className="font-display text-lg font-bold text-white font-mono-tabular mt-0.5">
                  {formatDate(draw.closeDate)}
                </p>
              </div>
            </div>

            <div className="betlink-card rounded-2xl p-4 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shrink-0">
                <Trophy className="w-6 h-6 text-sky-400" />
              </div>
              <div>
                <p className="text-xs text-slate-400">Draw Date</p>
                <p className="font-display text-lg font-bold text-white font-mono-tabular mt-0.5">
                  {formatDrawDateDisplay(draw.drawDate, draw.drawScheduleMode, draw.drawWeekdays)}
                </p>
              </div>
            </div>

            <div className="betlink-card rounded-2xl p-4 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center shrink-0">
                <Users className="w-6 h-6 text-emerald-400" />
              </div>
              <div>
                <p className="text-xs text-slate-400">Eligible Entrants</p>
                <p className="font-display text-xl font-bold text-white font-mono-tabular mt-0.5">
                  {entrants.filter((e) => e.eligible).length.toLocaleString()}
                </p>
              </div>
            </div>
          </section>

          <section className="betlink-card rounded-2xl p-5 sm:p-6">
            <div className="flex items-center gap-3 mb-5">
              <div className="w-6 h-6 rounded-full bg-sky-500 flex items-center justify-center shrink-0">
                <Info className="w-3.5 h-3.5 text-slate-950" />
              </div>
              <h2 className="font-display text-base font-bold text-white whitespace-nowrap">
                Panta Information
              </h2>
              <div className="h-px bg-sky-500/25 flex-1" />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-0 lg:divide-x lg:divide-slate-800/80">
              <div className="space-y-3 lg:pr-6">
                <div className="grid grid-cols-5 items-center gap-3">
                  <span className="col-span-2 text-xs text-slate-300">Panta Number</span>
                  <div className="col-span-3 rounded-lg bg-slate-950/80 border border-sky-500/25 px-3 py-2 text-xs font-mono-tabular font-semibold text-white truncate">
                    #{current.pantaNumber}
                  </div>
                </div>
                <div className="grid grid-cols-5 items-center gap-3">
                  <span className="col-span-2 text-xs text-slate-300">Panta Name</span>
                  <div className="col-span-3 rounded-lg bg-slate-950/80 border border-sky-500/25 px-3 py-2 text-xs font-semibold text-white truncate">
                    {draw.title}
                  </div>
                </div>
              </div>

              <div className="space-y-3 lg:px-6">
                <div className="grid grid-cols-5 items-center gap-3">
                  <span className="col-span-2 text-xs text-slate-300">Game</span>
                  <div className="col-span-3 rounded-lg bg-slate-950/80 border border-sky-500/25 px-3 py-2 text-xs font-semibold text-white truncate">
                    {draw.drawType}
                  </div>
                </div>
                <div className="grid grid-cols-5 items-center gap-3">
                  <span className="col-span-2 text-xs text-slate-300">Status</span>
                  <div className="col-span-3">
                    <span
                      className={`inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-semibold ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-3 lg:pl-6">
                <div className="grid grid-cols-5 items-center gap-3">
                  <span className="col-span-2 text-xs text-slate-300">Total Entries</span>
                  <div className="col-span-3 rounded-lg bg-slate-950/80 border border-sky-500/25 px-3 py-2 text-xs font-mono-tabular font-semibold text-white">
                    {entrants.length.toLocaleString()}
                  </div>
                </div>
                <div className="grid grid-cols-5 items-center gap-3">
                  <span className="col-span-2 text-xs text-slate-300">Prize Pool</span>
                  <div className="col-span-3 rounded-lg bg-slate-950/80 border border-sky-500/25 px-3 py-2 text-xs font-mono-tabular font-semibold text-amber-300 truncate">
                    {prizePoolDisplay}
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section className="betlink-card rounded-2xl px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={handlePrintDetails}
                className="betlink-blue-btn px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Print Details</span>
              </button>

              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-200">
                <span className="text-slate-400 font-medium">Print Options:</span>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={printPantaInfo}
                    onChange={(e) => setPrintPantaInfo(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-900 text-sky-500"
                  />
                  <span>Panta Information</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={printDrawDetails}
                    onChange={(e) => setPrintDrawDetails(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-900 text-sky-500"
                  />
                  <span>Draw Details</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={printEntrantsList}
                    onChange={(e) => setPrintEntrantsList(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-900 text-sky-500"
                  />
                  <span>Entrants List</span>
                </label>
              </div>
            </div>

            <p className="text-xs text-slate-400 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>Click 'Print Details' to print or download a receipt.</span>
            </p>
          </section>

          <section className="betlink-card rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Draw records">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'details'}
                  onClick={() => setActiveTab('details')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'details' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Draw Details & Prizes
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'entrants'}
                  onClick={() => setActiveTab('entrants')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'entrants'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Entrants List ({entrants.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'winners'}
                  onClick={() => setActiveTab('winners')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'winners'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Winners ({winners.filter((w) => w.approvalStatus === 'approved').length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'vouchers'}
                  onClick={() => setActiveTab('vouchers')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'vouchers'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Vouchers ({vouchers.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canEdit && !isLocked && (
                  <button
                    type="button"
                    onClick={() => onEdit(draw)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
                  >
                    <PenLine className="w-3.5 h-3.5 text-sky-400" />
                    <span>Edit Draw</span>
                  </button>
                )}
                {canEdit && ['draft', 'paused', 'upcoming'].includes(draw.status) && (
                  <button
                    type="button"
                    onClick={() => onTransition(draw.id, 'publish')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white cursor-pointer"
                  >
                    <CirclePlay className="w-3.5 h-3.5" />
                    <span>Publish</span>
                  </button>
                )}
                {canEdit && ['active', 'upcoming'].includes(draw.status) && (
                  <button
                    type="button"
                    onClick={() => onTransition(draw.id, 'pause')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600/80 hover:bg-amber-600 text-xs font-semibold text-white cursor-pointer"
                  >
                    <CirclePause className="w-3.5 h-3.5" />
                    <span>Pause</span>
                  </button>
                )}
                {isAdmin && ['active', 'paused', 'upcoming'].includes(draw.status) && (
                  <button
                    type="button"
                    onClick={() => onTransition(draw.id, 'complete')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                  >
                    <CircleCheck className="w-3.5 h-3.5" />
                    <span>Complete Draw</span>
                  </button>
                )}
                {isAdmin && draw.status === 'completed' && (
                  <button
                    type="button"
                    onClick={() => onTransition(draw.id, 'archive')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>Archive</span>
                  </button>
                )}
                {isAdmin && !draw.nextCycleDraw && (
                  <button
                    type="button"
                    onClick={() => onPreviewNextCycle(draw)}
                    className="betlink-gold-btn px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                  >
                    Preview & Approve Next Cycle
                  </button>
                )}
              </div>
            </div>

            {activeTab === 'details' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="betlink-card-subtle rounded-xl p-4">
                    <h3 className="text-xs font-semibold text-sky-300 mb-1.5">
                      Campaign Description
                    </h3>
                    <p className="text-sm text-slate-200 whitespace-pre-line leading-relaxed">
                      {draw.description}
                    </p>
                  </div>
                  <div className="betlink-card-subtle rounded-xl p-4">
                    <h3 className="text-xs font-semibold text-sky-300 mb-1.5">Official Rules</h3>
                    <p className="text-sm text-slate-300 whitespace-pre-line leading-relaxed">
                      {draw.rules}
                    </p>
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-amber-300 mb-2 flex items-center gap-1.5">
                    <Award className="w-4 h-4" />
                    <span>Configured Prizes ({draw.prizes.length})</span>
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {draw.prizes.map((prize, idx) => (
                      <div
                        key={prize.id || idx}
                        className="betlink-card-subtle rounded-xl p-3 flex items-center justify-between gap-3"
                      >
                        <div>
                          <p className="text-xs text-slate-400">
                            Tier #{prize.rankOrder} · Qty {prize.quantity}
                          </p>
                          <p className="text-sm font-semibold text-white">{prize.title}</p>
                        </div>
                        <span className="font-mono-tabular text-base font-bold text-amber-300">
                          {prize.valueDisplay}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'entrants' && (
              <div>
                {loading ? (
                  <p className="py-8 text-center text-xs text-slate-400">Loading entrants...</p>
                ) : entrants.length === 0 ? (
                  <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-8 text-center text-xs text-slate-400">
                    No entrants have been added or imported for this draw yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-800">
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
                )}
              </div>
            )}

            {activeTab === 'winners' && (
              <div>
                {loading ? (
                  <p className="py-8 text-center text-xs text-slate-400">Loading winners...</p>
                ) : winners.length === 0 ? (
                  <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-8 text-center text-xs text-slate-400">
                    No winners have been selected for this draw yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-800">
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
                )}
              </div>
            )}

            {activeTab === 'vouchers' && (
              <div className="space-y-4">
                {canEdit && !isLocked && (
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    <form
                      onSubmit={handleIssueVoucher}
                      className="lg:col-span-2 rounded-xl bg-slate-950/75 border border-slate-800 p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                    >
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">
                          Voucher Code / Number
                        </label>
                        <input
                          type="text"
                          required
                          value={newVoucherCode}
                          onChange={(e) => setNewVoucherCode(e.target.value.toUpperCase())}
                          placeholder="VCH-1001"
                          className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs font-mono-tabular text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">
                          Holder Name (Optional)
                        </label>
                        <input
                          type="text"
                          value={newHolderName}
                          onChange={(e) => setNewHolderName(e.target.value)}
                          placeholder="Customer name"
                          className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Tickets</label>
                        <input
                          type="number"
                          min={1}
                          value={newTicketCount}
                          onChange={(e) =>
                            setNewTicketCount(Math.max(1, Number(e.target.value) || 1))
                          }
                          className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs font-mono-tabular text-white"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={issuing}
                        className="betlink-blue-btn px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Issue Voucher</span>
                      </button>
                    </form>

                    <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-4 flex items-end gap-2.5">
                      <div className="flex-1">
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
                          className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs font-mono-tabular text-white"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={issuing}
                        onClick={handleGenerateBatch}
                        className="betlink-gold-btn px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <Ticket className="w-3.5 h-3.5" />
                        <span>Generate</span>
                      </button>
                    </div>
                  </div>
                )}

                {loading ? (
                  <p className="py-8 text-center text-xs text-slate-400">Loading vouchers...</p>
                ) : vouchers.length === 0 ? (
                  <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-8 text-center text-xs text-slate-400">
                    No vouchers issued for this draw yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-800">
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
                )}
              </div>
            )}
          </section>
        </main>
      </div>

      {!verifiedVoucher && (
        <VoucherGate
          draw={draw}
          userRole={currentUser.role}
          onBack={onBack}
          onVerified={(v) => {
            setVerifiedVoucher(v);
            loadDetails();
          }}
        />
      )}

      {showReceipt && (
        <ReceiptModal
          draw={current}
          currentUser={currentUser}
          entrants={entrants}
          prizePoolDisplay={prizePoolDisplay}
          voucherCode={verifiedVoucher?.code}
          includePantaInfo={printPantaInfo}
          includeDrawDetails={printDrawDetails}
          includeEntrantsList={printEntrantsList}
          onClose={() => setShowReceipt(false)}
        />
      )}
    </div>
  );
}
