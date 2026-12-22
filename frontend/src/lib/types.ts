export type UserRole = "head" | "manager" | "mentor";
export type PersonCreateRole = UserRole | "intern";

export type InternStatus =
  | "selected"
  | "active"
  | "completed"
  | "resigned"
  | "terminated";

export type AllocatedDepartment = "Data Engineering" | "Power BI" | "Data Science";

export interface User {
  id: number;
  email: string;
  name: string;
  role: UserRole;
  is_active: boolean;
  deactivated_at?: string | null;
  deactivation_note?: string | null;
  batch_ids?: number[];
  batch_year?: number | null;
  created_at?: string;
}

export interface Batch {
  id: number;
  name: string;
  programme_year: number;
  start_date: string;
  end_date: string | null;
  is_active: boolean;
  is_current?: boolean;
  mentor_ids?: number[];
  created_at: string;
}

export interface MentorWithInterns {
  id: number;
  name: string;
  email: string;
  interns: { id: number; name: string; intern_code: string | null }[];
}

export interface Intern {
  id: number;
  intern_code: string | null;
  name: string;
  email: string;
  internship_title: string;
  status: InternStatus;
  batch_id: number | null;
  batch_name: string | null;
  department_allocation: AllocatedDepartment | null;
  department_id: number | null;
  department_name: string | null;
  team_id: number | null;
  team_name: string | null;
  mentor_id: number | null;
  mentor_name: string | null;
  second_mentor_id: number | null;
  second_mentor_name: string | null;
  start_date: string;
  end_date: string | null;
  exit_date?: string | null;
  exit_note?: string;
  notes: string;
  is_active: boolean;
  created_at: string;
}

export interface PaginatedInterns {
  items: Intern[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

export interface StatusHistoryItem {
  id: number;
  from_status: string | null;
  to_status: string;
  reason: string;
  changed_by_name: string;
  changed_at: string;
}

export interface MentorHistoryItem {
  batch_id: number;
  cohort_batch_name: string | null;
  phase: number;
  mentor_id: number;
  mentor_name: string;
  mentor_role: string;
  source: string;
  period_start: string;
  period_end: string;
  confirmed_by_name: string | null;
  confirmed_at: string | null;
}

export interface AttendanceRecord {
  id: number;
  intern_id: number;
  date: string;
  status: "present" | "absent" | "half_day" | "leave";
  notes: string;
  recorded_by_name: string;
  created_at: string;
}

export interface WfhRecordBrief {
  id: number;
  intern_id: number;
  date: string;
  notes: string;
}

export interface AttendanceSummary {
  total_working_days: number;
  days_present: number;
  days_absent: number;
  half_days: number;
  attendance_percentage: number | null;
  joining_date?: string | null;
  as_of_date?: string | null;
  total_days_since_joining?: number;
  working_days_elapsed?: number;
  non_working_days?: number;
  present_days_in_duration?: number;
  leave_days_taken?: number;
  wfh_days_taken?: number;
  duration_attendance_percentage?: number | null;
  wfh_records?: WfhRecordBrief[];
  records: AttendanceRecord[];
}

export interface InternLeaveRecord {
  id: number;
  date: string;
  requested_date: string | null;
  day_type: string;
  category: string;
  days: number;
  approver: string;
  reason: string;
  comments: string;
}

export interface InternNote {
  id: number;
  intern_id: number;
  author_name: string;
  content: string;
  created_at: string;
}

export interface InternDetail {
  intern: Intern;
  status_history: StatusHistoryItem[];
  mentor_history: MentorHistoryItem[];
  activities: {
    id: number;
    intern_id: number | null;
    action: string;
    summary: string;
    actor_name: string;
    created_at: string;
  }[];
  attendance: AttendanceSummary;
  leave_summary: {
    total_days: number;
    record_count: number;
    by_category: Record<string, number>;
  };
  leave_records: InternLeaveRecord[];
  notes_list: InternNote[];
  overall_score_average: number | null;
  subtopic_score_average: number | null;
}

export interface WeekScheduleItem {
  week_number: number;
  title: string;
  date_range: string;
  start_date: string | null;
  end_date: string | null;
  status: string;
  has_content: boolean;
  topics_count: number;
}

export interface DashboardSummary {
  batch_id: number | null;
  batch_name: string | null;
  total_interns: number;
  total_mentors: number;
  selected_interns: number;
  active_interns: number;
  completed_interns: number;
  resigned_interns: number;
  terminated_interns: number;
  program_progress: {
    current_week_number: number | null;
    total_weeks: number;
    this_week_range: string;
    this_week_topics: string[];
    completed_weeks: WeekScheduleItem[];
    next_email_date: string | null;
    today_on_leave: number;
    today_wfh: number;
    weeks_schedule: WeekScheduleItem[];
  };
  top_performers: {
    rank: number | null;
    intern_id: number;
    intern_code: string | null;
    intern_name: string;
    overall_average: number | null;
    subtopic_average: number | null;
  }[];
  mentors_summary: {
    mentor_id: number;
    mentor_name: string;
    current_interns_count: number;
    scores_pending: number;
  }[];
  top_leave_takers: {
    intern_id: number;
    intern_code: string | null;
    intern_name: string;
    days: number;
    attendance_pct?: number | null;
  }[];
  top_wfh_takers: {
    intern_id: number;
    intern_code: string | null;
    intern_name: string;
    days: number;
  }[];
  unread_notifications_count: number;
  generated_at: string;
}

export interface AppNotification {
  id: number;
  user_id: number | null;
  category: string;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export interface AuditLog {
  id: number;
  actor_id: number | null;
  actor_email: string;
  entity_type: string;
  entity_id: string;
  action: string;
  details: string;
  created_at: string;
}

export interface AuthConfig {
  google_client_id: string;
  dev_login_enabled: boolean;
  dev_hint_email: string;
  dev_presets?: { label: string; email: string; role: string }[];
  timezone: string;
}

export interface AuthTokenResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface PreviewAssignment {
  intern_id: number;
  intern_name: string;
  intern_code: string | null;
  mentor_id: number;
  mentor_name: string;
  previous_mentor_id?: number | null;
  previous_mentor_name?: string | null;
  no_repeated_mentor?: boolean;
  source: "shuffled" | "edited";
  prior_mentor_ids: number[];
}

export interface RotationPreview {
  phase: number;
  cohort_batch_id: number | null;
  period_start: string;
  period_end: string;
  shuffle_seed?: number | null;
  assignments: PreviewAssignment[];
  mentor_loads: { mentor_id: number; mentor_name: string; intern_count: number }[];
  warnings: string[];
}

export interface UnassignedShuffleStatus {
  batch_id: number | null;
  has_existing_shuffle: boolean;
  unassigned_count: number;
  unassigned_interns: { id: number; intern_code: string | null; name: string }[];
}

export interface BatchHierarchy {
  batch_id: number | null;
  batch_name: string;
  confirmed_at: string | null;
  confirmed_by_name: string | null;
  mentors: {
    mentor_id: number;
    mentor_name: string;
    mentor_email: string;
    interns: {
      intern_id: number;
      intern_code: string | null;
      intern_name: string;
      status: string;
      phase: number | null;
      source: string | null;
    }[];
  }[];
  unassigned_interns: {
    intern_id: number;
    intern_code: string | null;
    intern_name: string;
    status: string;
  }[];
}

export interface LearningWeekSummary {
  id: number;
  week_number: number;
  title: string;
  week_start_date: string | null;
  technologies: string;
  topics_count: number;
  is_published: boolean;
  scheduled_email_at: string | null;
  email_status: string;
  email_status_reason?: string | null;
  schedule_id: number | null;
}

export interface CumulativeAttachmentWeek {
  week_number: number;
  title: string;
  date_range: string;
  topics: {
    technology: string;
    topic_name: string;
    subtopics_text: string;
    comments: string;
    links: string[];
  }[];
}

export interface CumulativeAttachmentSheet {
  sheet_name: string;
  row_count: number;
  week_sections: CumulativeAttachmentWeek[];
}

export interface CumulativeAttachmentPreview {
  filename: string;
  mime_type: string;
  estimated_size: number;
  through_week: number;
  has_content: boolean;
  skip_reason: string | null;
  included_weeks: CumulativeAttachmentWeek[];
  sheets?: CumulativeAttachmentSheet[];
}

export interface LearningTopic {
  id: number;
  technology: string;
  topic_name: string;
  subtopics_text: string;
  comments: string;
  display_order: number;
  resources: { id: number; title: string; url: string }[];
}

export interface EmailDeliveryLog {
  id: number;
  schedule_id: number;
  recipient_email: string;
  status: string;
  provider_message_id: string;
  error_detail: string;
  attempted_at: string;
}

export interface EmailSchedule {
  id: number;
  schedule_type: string;
  week_id: number | null;
  batch_id: number | null;
  technology: string | null;
  subject: string;
  body: string;
  attachments: string[];
  attachment_filename?: string | null;
  attachment_size?: number | null;
  has_attachment_blob?: boolean;
  recipient_emails: string[];
  scheduled_for: string;
  status: "scheduled" | "processing" | "sent" | "failed" | "cancelled" | "skipped";
  retry_count: number;
  last_error: string;
  sent_at: string | null;
  created_at: string;
  delivery_logs: EmailDeliveryLog[];
}

export interface LearningWeekDetail {
  id: number;
  week_number: number;
  title: string;
  week_start_date: string | null;
  working_days: string[];
  technologies: string;
  learning_objectives: string;
  study_instructions: string;
  material_markdown: string;
  is_published: boolean;
  updated_at: string;
  topics: LearningTopic[];
  schedules: EmailSchedule[];
}

export interface EmailRecipient {
  id: number;
  name: string;
  email: string;
  recipient_type: "head" | "intern" | "custom";
  is_active: boolean;
  created_at: string;
}

export interface WorkbookGridContact {
  name: string;
  email: string;
  row_index: number;
}

export interface WorkbookGridSheet {
  name: string;
  columns: string[];
  rows: Record<string, string>[];
  email_columns: string[];
  detected_contacts: WorkbookGridContact[];
  placeholders: string[];
}

export interface WorkbookGridResponse {
  id: number;
  filename: string;
  file_size: number;
  updated_at: string;
  parsed_from_file: boolean;
  external_source_status?: {
    configured: boolean;
    available: boolean;
    status_message: string;
  } | null;
  sheets: WorkbookGridSheet[];
}

export interface UnifiedEmailPreviewResponse {
  resolved_subject: string;
  resolved_body: string;
  resolved_html: string;
  preview_recipient_name: string;
  preview_recipient_email: string;
  recipient_count: number;
  attachment_filename: string | null;
  attachment_size: number | null;
  available_placeholders: string[];
}

export interface UseCaseItem {
  id: number;
  seq?: number;
  batch_id: number | null;
  technology: "Excel" | "SQL" | "Python";
  code: string;
  title: string;
  problem_statement: string;
  requirements: string;
  is_active: boolean;
  template_markdown?: string;
}

export interface WorkbookFileInfo {
  id: number;
  filename: string;
  file_size: number;
  updated_at: string;
  external_source_status?: {
    configured: boolean;
    available: boolean;
    status_message: string;
  };
}

export interface UseCaseAssignmentItem {
  id: number;
  batch_id: number | null;
  technology: "Excel" | "SQL" | "Python";
  intern_id: number;
  intern_code: string | null;
  intern_name: string;
  intern_email: string;
  use_case_id: number;
  use_case_seq?: number | null;
  use_case_code: string;
  use_case_title: string;
  assignment_date: string;
  source: string;
  confirmed_at: string;
}

export interface AttendanceSummaryRow {
  intern_id: number;
  intern_code: string | null;
  intern_name: string;
  batch_id: number | null;
  batch_name: string | null;
  status: string;
  start_date: string;
  total_days_since_joining?: number;
  working_days_elapsed: number;
  leave_days: number;
  wfh_days: number;
  leave_pct: number;
  wfh_pct: number;
  leave_by_type: Record<string, number>;
  summary_text: string;
}

export interface AttendanceSummaryPageResponse {
  batch_id: number | null;
  batch_name: string;
  as_of_date: string;
  on_leave_today: {
    count: number;
    items: {
      intern_id: number;
      intern_code: string | null;
      intern_name: string;
      leave_type: string;
      half_day: boolean;
      days: number;
    }[];
  };
  wfh_today: {
    count: number;
    items: {
      intern_id: number;
      intern_code: string | null;
      intern_name: string;
      notes: string;
    }[];
  };
  rows: AttendanceSummaryRow[];
}

export interface ScoringInternListItem {
  intern_id: number;
  intern_code: string | null;
  intern_name: string;
  batch_id: number | null;
  batch_name: string | null;
  status: string;
  is_scored: boolean;
  last_scored_at: string | null;
}

export interface ScorecardRow {
  rank: number | null;
  intern_id: number;
  intern_code: string | null;
  intern_name: string;
  batch_name: string | null;
  status: string;
  excel: number | null;
  sql: number | null;
  python: number | null;
  data_fundamentals?: number | null;
  overall_average: number | null;
  weighted_total: number | null;
  role_fit: RoleSuitability;
}

export interface ScorecardResponse {
  batch_id: number | null;
  batch_name: string;
  weights: Record<string, number>;
  subject_averages: {
    subject: string;
    average_score: number | null;
    assessed_count: number;
  }[];
  cohort_weighted_average: number | null;
  rows: ScorecardRow[];
}

export interface PastePeoplePreviewResponse {
  total_rows: number;
  valid_rows: {
    row_number: number;
    name: string;
    email: string;
    role: string;
    batch_id: number | null;
    batch_name: string;
  }[];
  error_rows: {
    row_number: number;
    name: string;
    email: string;
    role: string;
    batch: string;
    error: string;
  }[];
}

export interface Subtopic {
  id: number;
  subject: "Excel" | "SQL" | "Python" | "Data Fundamentals";
  topic: string;
  name: string;
  display_order: number;
  is_active: boolean;
}

export interface InternScoreSummary {
  intern_id: number;
  intern_name: string;
  overall_average: number | null;
  subtopic_average: number | null;
  rated_subjects_count: number;
  scored_subtopics_count: number;
  editable_subjects?: string[];
  slot_owners?: Record<string, string>;
  subject_summaries: {
    subject: string;
    subtopic_average: number | null;
    scored_subtopics: number;
    overall_rating: number | null;
    effective_score: number | null;
    comment: string;
    mentor_id?: number | null;
    saved_by?: number | null;
    saved_by_name?: string | null;
    scored_at?: string | null;
    updated_at?: string | null;
  }[];
  topic_averages: {
    subject: string;
    topic: string;
    average: number;
    scored_count: number;
  }[];
  subtopic_scores: {
    subtopic_id: number;
    subject: string;
    topic: string;
    name: string;
    score: number | null;
    max_score: number;
    assessment_date: string | null;
    comment: string;
    mentor_id?: number | null;
    saved_by?: number | null;
    saved_by_name?: string | null;
    scored_at: string | null;
    updated_at?: string | null;
  }[];
  improvement_areas?: string[];
}

export interface RoleSuitability {
  intern_id: number;
  intern_name: string;
  suggested_role: AllocatedDepartment | null;
  role_fit_scores?: Record<string, number>;
  confidence: string;
  evidence: Record<string, number | null>;
  strengths: string[];
  improvement_areas: string[];
  explanation: string;
}

export interface EarlyWarning {
  intern_id: number;
  intern_name: string;
  severity: "high" | "medium";
  reasons: string[];
  leave_days: number;
}

export interface AssistantAnswer {
  mode: string;
  question: string;
  answer: string;
  tools_used: string[];
  generated_at: string;
}

export interface WorkbookSheetRow {
  id: number;
  week_number?: number;
  timeline?: string;
  technology: string;
  topic: string;
  sub_topics: string;
  comments?: string;
  links: string[];
}

export interface WorkbookSheet {
  key: "pre_induction" | "sql_python" | "data_fundamentals" | "online_resource";
  name: string;
  display_name: string;
  rows: WorkbookSheetRow[];
}

export interface WorkbookGridContact {
  name: string;
  email: string;
  row_index: number;
}

export interface WorkbookGridSheet {
  name: string;
  columns: string[];
  rows: Record<string, string>[];
  email_columns: string[];
  detected_contacts: WorkbookGridContact[];
  placeholders: string[];
}

export interface WorkbookGridResponse {
  id: number;
  filename: string;
  file_size: number;
  updated_at: string;
  parsed_from_file: boolean;
  external_source_status?: {
    configured: boolean;
    available: boolean;
    status_message: string;
  } | null;
  sheets: WorkbookGridSheet[];
}
