export type UserRole = 'sadmin' | 'admin' | 'editor' | 'viewer' | 'customer';

export type DrawStatus = 'draft' | 'upcoming' | 'active' | 'paused' | 'completed' | 'archived';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  isActive: boolean;
}

export interface AuthStatus {
  needsBootstrap: boolean;
  envAdminConfigured: boolean;
  adminEmailHint?: string;
}

export interface PublicWinnerResult {
  id: string;
  drawTitle: string;
  campaignCode: string;
  cycleLabel: string;
  prizeTitle: string;
  prizeValue: string;
  winnerDisplay: string;
  entrantRef: string;
  finalizedAt: string;
  auditReceiptHash: string;
}

export interface PublicEntryVerifyResult {
  kind: 'voucher' | 'ticket';
  code: string;
  status: string;
  eligible: boolean;
  ineligibilityReason?: string;
  ticketCount: number;
  holderDisplay: string;
  drawId: string;
  drawTitle: string;
  campaignCode: string;
  drawStatus: DrawStatus;
  drawDate: string;
  drawScheduleMode: 'selected_day' | 'every_day';
  drawWeekdays: number[];
  verifiedAt?: string | null;
  token?: string;
  user?: AuthUser;
}

export interface Prize {
  id?: string;
  drawId?: string;
  rankOrder: number;
  title: string;
  valueDisplay: string;
  numericValue: number;
  currency: string;
  quantity: number;
  description?: string;
}

export interface ProjectedCycle {
  startDate: string;
  closeDate: string;
  drawDate: string;
  cycleLabel: string;
}

export interface Draw {
  id: string;
  pantaNumber: number;
  campaignCode: string;
  title: string;
  drawType: string;
  status: DrawStatus;
  description: string;
  rules: string;
  posterUrl: string | null;
  ticketPrice?: string | null;
  entryPoints?: number | null;
  startDate: string;
  closeDate: string;
  drawDate: string;
  drawScheduleMode: 'selected_day' | 'every_day';
  drawWeekdays: number[];
  cycleMonths: number;
  cycleIndex: number;
  cycleLabel: string;
  autoScheduleNext: boolean;
  parentDrawId: string | null;
  nextCycleDraw: {
    id: string;
    title: string;
    campaignCode: string;
    cycleIndex: number;
    cycleLabel: string;
  } | null;
  projectedNextCycle: ProjectedCycle;
  prizes: Prize[];
  totalEntrants: number;
  eligibleEntrants: number;
  eligibleTickets: number;
  approvedWinnersCount: number;
  pendingWinnersCount: number;
  createdAt: string;
}

export interface Entrant {
  id: string;
  drawId: string;
  customerId: string | null;
  externalRef: string;
  fullName: string;
  email: string;
  phone: string;
  ticketCount: number;
  eligible: boolean;
  ineligibilityReason: string;
  createdAt: string;
}

export interface ImportBatch {
  id: string;
  drawId: string;
  filename: string;
  fileType: string;
  totalRows: number;
  importedRows: number;
  skippedRows: number;
  importedByEmail: string;
  createdAt: string;
}

export interface Voucher {
  id: string;
  drawId: string;
  voucherCode: string;
  holderName: string;
  ticketCount: number;
  status: 'active' | 'redeemed' | 'void';
  createdAt: string;
  redeemedAt: string | null;
}

export interface Winner {
  id: string;
  drawId: string;
  drawTitle: string;
  campaignCode: string;
  prizeId: string;
  prizeTitle: string;
  prizeValue: string;
  entrantId: string;
  entrantName: string;
  entrantRef: string;
  eligiblePoolCount: number;
  totalTicketsWeight: number;
  randomIndex: number;
  poolSha256: string;
  auditReceiptHash: string;
  approvalStatus: 'pending_approval' | 'approved' | 'rejected';
  selectedByUserId: string;
  selectedByEmail: string;
  selectedAt: string;
  approvedByEmail: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
}

export interface CycleNotification {
  id: string;
  sourceDrawId: string;
  sourceCampaignCode: string;
  sourceDrawTitle: string;
  nextCycleLabel: string;
  nextCycleStart: string;
  nextCycleClose: string;
  nextCycleDraw: string;
  status: 'due' | 'previewed' | 'upcoming' | 'scheduled' | 'dismissed';
}

export interface BackupRecord {
  id: string;
  filename: string;
  backupType: string;
  sizeBytes: number;
  sha256: string;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorUserId: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  summary: string;
  createdAt: string;
}

export interface CustomerRecord {
  id: string;
  userId: string | null;
  customerCode: string;
  fullName: string;
  email: string;
  phone: string;
  idNumber: string;
  dateOfBirth: string;
  kycVerified: boolean;
  status: 'active' | 'suspended';
  termsAcceptedAt: string | null;
  privacyAcceptedAt: string | null;
  marketingConsent: boolean;
  createdAt: string;
  entryCount?: number;
}

export interface DashboardSummary {
  metrics: {
    upcomingDraws: number;
    totalEntrants: number;
    eligibleEntrants: number;
    winnersRecorded: number;
    pendingApprovals: number;
    archivedDraws: number;
  };
  nextDraw: Draw | null;
  recentDraws: Draw[];
  latestWinner: {
    id: string;
    winnerName: string;
    drawTitle: string;
    prizeTitle: string;
    prizeValue: string;
    auditReceiptHash: string;
  } | null;
  cycleNotifications: CycleNotification[];
  lastBackup: BackupRecord | null;
}

export interface CustomerOverview {
  customer: CustomerRecord;
  promotions: Array<
    Draw & {
      myEntry: {
        id: string;
        externalRef: string;
        ticketCount: number;
        eligible: boolean;
      } | null;
    }
  >;
  myEntries: Array<{
    id: string;
    drawId: string;
    drawTitle: string;
    campaignCode: string;
    cycleLabel: string;
    externalRef: string;
    ticketCount: number;
    eligible: boolean;
    drawDate: string;
    drawStatus: string;
    isWinner: boolean;
  }>;
  publicResults: Array<{
    id: string;
    drawTitle: string;
    campaignCode: string;
    cycleLabel: string;
    prizeTitle: string;
    prizeValue: string;
    winnerDisplay: string;
    entrantRef: string;
    finalizedAt: string;
    auditReceiptHash: string;
  }>;
}

export interface ReportsSummary {
  totals: {
    totalDraws: number;
    activeDraws: number;
    archivedDraws: number;
    totalCustomers: number;
    verifiedCustomers: number;
    eligibleEntrants: number;
    eligibleTickets: number;
    finalizedWinners: number;
    pendingWinners: number;
  };
  byDrawType: Array<{
    drawType: string;
    drawCount: number;
    totalEntrants: number;
    eligibleTickets: number;
    finalizedWinners: number;
  }>;
  byCycle: Array<{
    cycleLabel: string;
    drawCount: number;
    totalEntrants: number;
    eligibleTickets: number;
  }>;
  recentWinners: Array<{
    drawTitle: string;
    campaignCode: string;
    prizeTitle: string;
    prizeValue: string;
    winnerName: string;
    entrantRef: string;
    approvedAt: string;
    auditReceiptHash: string;
  }>;
}

export interface DrawHistoryItem extends Draw {
  approvedWinners: Array<{
    id: string;
    winnerName: string;
    entrantRef: string;
    prizeTitle: string;
    prizeValue: string;
    approvedAt: string;
    auditReceiptHash: string;
  }>;
}

export type AdminSectionId =
  | 'dashboard'
  | 'draws'
  | 'schedule'
  | 'entrants'
  | 'customers'
  | 'winners'
  | 'reports'
  | 'history'
  | 'audit'
  | 'settings';
