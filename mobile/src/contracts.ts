import type { Language } from './copy';

export type Role = 'farmer' | 'technician' | 'administrator';
export type Profile = { id: string; full_name: string; role: Role; language?: Language; contactRequired?: boolean; avatar_updated_at?: string | null; fieldlensStudy?: boolean; fieldlensCoach?: 'all' | 'non-rice'; fieldlensKnowledge?: boolean; fieldlensAdvisories?: boolean };
export type Account = {
  profile: Profile; email: string | null;
  preferences: { phone: string | null; language: 'en' | 'fil' | 'ceb'; case_updates: boolean };
};
export type Person = Profile & { phone?: string | null };
export type Page<T> = { items: T[]; pages: number; page: number; unread?: number };
export type Incident = { pinned_at?: string | null;
  id: string; reference_number: string; crop: string; status: string; observed_on: string; created_at: string;
  suspected_type: string; suspected_issue?: string; verified_at?: string; location: { label: string; municipalityCode?: string | null; match?: string; latitude?: number | null; longitude?: number | null };
  farmer_id?: string; barangay_code?:string|null; description?: string; symptoms?: string; location_notes?: string;
};
export type Attachment = { id: string; action_id: string | null; original_name: string; content_type: string };
export type CaseAction = {
  id: string; actor_id?: string; actor_role?: Role; status_before?: string; status_after?: string;
  action_type: string; actor_name: string; message?: string; recommendations?: string;
  visibility: string; created_at: string; target_id: string | null; related_action_id: string | null;
};
export type PhotoReview = {
  sign: keyof typeof import('../../public/assets/fieldlens-review.js').signs;
  created_at: string; reviewer_id: string; reviewer?: string; views: string[];
};
export type ReviewPhoto = { ref: string; reply: boolean; actionId?: string; created_at: string };
export type Case = {
  fieldlens?: { enabled: boolean; coach?: boolean; replies?: boolean; replyAssistant?: boolean; caseBrief?: boolean; nextSteps?: boolean; visits?: boolean; visitGuide?: boolean; visitTime?: boolean; visitCheckin?: boolean; visitFeedback?: boolean; study?: boolean; framing?: boolean; recovery?: boolean; investigations?: boolean; knowledge?: boolean; comparison?: boolean; matchStudy?: boolean; unavailable?: boolean; review?: PhotoReview | null; views?: ReviewPhoto[];
    advisories?: {title:string;publishedAt:string;observation:keyof typeof import('../../public/assets/fieldlens-followups.js').observations}[] };
  incident: Incident; people: Person[]; reporter?: string; photos: { id: string }[];
  attachments: Attachment[]; actions: CaseAction[];
  findings: { kind: string; assessment?: string; recommendations?: string; farmer_message?: string; created_at: string; case_action_id?: string }[];
  history: { to_status: string; rejection_reason?: string; remarks?: string; created_at: string; case_action_id?: string }[];
  assignment?: { technician_id: string; assigned_by: string; technician_name: string; administrator_name: string };
};
export type Notice = { pinned_at?: string | null; advisory_id?: string; id: string; incident_id: string | null; reference_number?: string; event_type?: string; title: string; message: string; created_at: string; read_at: string | null };
export type DirectoryUser = Profile & { active: boolean; created_at: string };
export type AuditEvent = { id: string; action: string; created_at: string; actor?: { full_name: string }; subject?: { full_name: string }; details?: Record<string, string | number | boolean> };
export type FieldKey = 'province_code' | 'municipality_code' | 'barangay_code' | 'barangay_name' | 'barangay_id'
  | 'crop' | 'observed_on' | 'suspected_type' | 'suspected_issue' | 'symptoms' | 'description' | 'location_notes';
export type Fields = Partial<Record<FieldKey, string>>;
export type FileInfo = { id: string; name: string; type: string; size: number; stageId?: string };
export type LocalFile = FileInfo & { local: boolean; error?: string };
export type Receipt = { id: string; reference_number: string; created_at: string };
export type DraftStatus = 'saved' | 'waiting' | 'submitting' | 'submitted' | 'failed' | 'conflict';
export type Draft = {
  id: string; version: number; fields: Fields; files: LocalFile[]; status: DraftStatus;
  folder?: 'archive' | 'trash';
  pending: boolean; savedAt: string; attempted?: boolean; error?: string; receipt?: Receipt;
};
export type Snapshot = { fields: Fields; files: FileInfo[] };
export type ServerDraft = { submission_key: string; version: number; snapshot: Snapshot; updated_at: string };
export type PushRegistration = { id: string; key: string; session: string; owner: string };

export type NoticeTarget = { advisory_id?: string; incident_id?:string; announcement?:boolean };
