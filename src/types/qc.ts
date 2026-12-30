export interface GroundingSource {
  title: string;
  uri: string;
}

export type StandardStatus = 'VALID' | 'REPLACED' | 'AMENDED' | 'MISSING' | 'UNKNOWN';

export interface StandardLookupItem {
  code: string;
  name: string;
  status: StandardStatus;
  statusLabel: string;
  effectiveDate?: string;
  replacedBy?: string;
  summary: string;
}

export interface StandardLookupResponse {
  standards: StandardLookupItem[];
  note?: string;
}

export interface SavedStandard {
  id: string;
  code: string;
  name: string;
  status: StandardStatus;
  statusLabel: string;
  updatedAt: number;
  note?: string;
}

export interface DocumentAuditItem {
  code: string;
  name: string;
  status: StandardStatus;
  statusLabel: string;
  latestCode?: string;
  reason: string;
}

export interface DocumentAuditResult {
  overallStatus: 'UP_TO_DATE' | 'NEEDS_UPDATE';
  summary: string;
  items: DocumentAuditItem[];
  checkedAt: number;
  sources?: GroundingSource[];
}

export interface QCImageAttachment {
  id: string;
  name: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  dataUrl: string;
  width?: number;
  height?: number;
}

export interface QCMessage {
  id: string;
  role: 'user' | 'model';
  content: string;
  images?: QCImageAttachment[];
  sources?: GroundingSource[];
  standardAudit?: DocumentAuditResult;
  standardsUpdatedAt?: number;
}

export interface QCSession {
  id: string;
  title: string;
  projectName?: string;
  projectCategory?: string;
  messages: QCMessage[];
  stamps?: Record<string, string>;
  updatedAt: number;
}
