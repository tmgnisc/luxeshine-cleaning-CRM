export type Role = "super_admin" | "admin" | "cleaner" | "customer";

export type BookingStatus =
  | "pending"
  | "confirmed"
  | "in_progress"
  | "completed"
  | "cancelled";

export type VerificationStatus = "pending" | "verified" | "rejected";

export interface User {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  role: Role;
  avatar_url: string | null;
  initials: string;
  is_active: boolean;
  email_verified: boolean;
  last_login_at: string | null;
  created_at: string | null;
  cleaner_id?: number | null;
  customer_id?: number | null;
}

export interface PublicSettings {
  site_title: string;
  tagline: string | null;
  hero_headline: string | null;
  hero_subline: string | null;
  support_phone: string | null;
  support_email: string | null;
  office_address: string | null;
  google_review_url: string | null;
  currency: string;
  business_open_time: string | null;
  business_close_time: string | null;
  service_areas: string[];
  accepting_bookings: boolean;
  maintenance_mode: boolean;
  maintenance_message: string | null;
}

export interface ServiceCategory {
  id: number;
  name: string;
  slug: string;
  sort_order: number;
  services_count?: number;
  services?: Service[];
}

export interface Service {
  id: number;
  category_id: number;
  category?: ServiceCategory;
  name: string;
  slug: string;
  short_description: string;
  description: string | null;
  image_url: string | null;
  price_per_hour: number;
  default_duration_hours: number;
  min_duration_hours: number;
  max_duration_hours: number;
  is_live: boolean;
  sort_order: number;
  bookings_count?: number;
}

export interface Address {
  id: number;
  customer_id: number;
  label: string;
  line1: string;
  line2: string | null;
  suburb: string | null;
  city: string;
  postal_code: string | null;
  access_instructions: string | null;
  is_default: boolean;
}

export type BookingType = "work" | "quote";

export type PriceType = "hourly" | "fixed" | "estimate" | "tbd";

export type RescheduleStatus = "none" | "pending" | "approved" | "rejected";

export interface CleanerSummary {
  id: number;
  name: string | null;
  phone: string | null;
  avatar_url?: string | null;
  bio?: string | null;
  rating_avg?: number;
  rating_count?: number;
  completed_jobs_count?: number;
  skills?: Array<{ id: number; name: string }> | null;
  reviews?: Array<{ id: number; rating: number; comment: string; author: string | null; created_at: string | null }> | null;
}

export interface Booking {
  id: number;
  reference: string;
  guest_token?: string | null;
  booking_type?: BookingType;
  status: BookingStatus;
  source: "website" | "admin";
  scheduled_date: string;
  start_time: string;
  end_time: string;
  duration_hours: number;
  price_per_hour: number;
  total_price: number;
  price_overridden: boolean;
  price_type?: PriceType;
  is_paid: boolean;
  paid_at: string | null;
  customer_notes: string | null;
  internal_notes?: string | null;
  job_notes?: string | null;
  reschedule_status?: RescheduleStatus;
  reschedule_date?: string | null;
  reschedule_start_time?: string | null;
  reschedule_duration_hours?: number | null;
  reschedule_reason?: string | null;
  reschedule_requested_at?: string | null;
  cancellation_reason: string | null;
  cancelled_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  work_started_at?: string | null;
  work_ended_at?: string | null;
  photos_required?: boolean;
  address_snapshot: Record<string, string | null> | null;
  customer_id: number;
  service_id: number;
  cleaner_id: number | null;
  address_id: number | null;
  customer?: { id: number; name: string; phone: string | null; email: string };
  service?: { id: number; name: string; slug: string };
  services?: { id: number; name: string; slug: string; duration_hours: number; price_per_hour: number; line_total: number }[];
  cleaner?: CleanerSummary | null;
  cleaners?: { id: number; name: string; phone: string | null; avatar_url?: string | null }[];
  address?: Address;
  photos?: JobPhoto[];
  review?: Review | null;
  status_history?: BookingStatusHistory[];
  created_at: string;
}

export type OpportunityStage =
  | "new_enquiry"
  | "contacted"
  | "quote_sent"
  | "follow_up"
  | "won"
  | "job_done"
  | "lost";

export type OpportunitySource = "google_ads" | "meta" | "tiktok" | "direct" | "referral" | "other";

export interface Opportunity {
  id: number;
  reference: string;
  contact_name: string;
  contact_email: string | null;
  contact_phone: string | null;
  title: string | null;
  stage: OpportunityStage;
  stage_label: string;
  reports_as: string | null;
  value: number;
  source: OpportunitySource;
  source_label: string;
  click_id_field: string | null;
  is_won: boolean;
  is_lost: boolean;
  gclid: string | null;
  fbclid: string | null;
  ttclid: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
  landing_page: string | null;
  referrer: string | null;
  notes: string | null;
  lost_reason: string | null;
  customer_id: number | null;
  booking_id: number | null;
  service_id: number | null;
  assigned_to: number | null;
  service?: { id: number; name: string } | null;
  assignee?: { id: number; name: string } | null;
  first_response_at: string | null;
  won_at: string | null;
  lost_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PipelineColumn {
  stage: OpportunityStage;
  label: string;
  reports_as: string | null;
  count: number;
  value: number;
  opportunities: Opportunity[];
}

export interface PipelineRow {
  stage: OpportunityStage;
  label: string;
  count: number;
  value: number;
  reports_as: string | null;
}

export interface AttributionRow {
  source: OpportunitySource;
  label: string;
  click_id: string;
  leads: number;
  won: number;
  revenue: number;
}

export interface LeadMetrics {
  awaiting_first_reply: number;
  open_leads: number;
  oldest_wait_days: number;
  median_response_minutes: number;
  responded_count: number;
  won_count: number;
  won_value: number;
  enquiries_this_month: number;
  won_rate: number;
}

export type JobPhotoType = "before" | "after";

export interface JobPhoto {
  id: number;
  booking_id: number;
  type: JobPhotoType;
  url: string;
  original_name: string | null;
  size: number | null;
  uploaded_by?: string | null;
  created_at: string;
}

export interface BookingStatusHistory {
  id: number;
  from_status: string | null;
  to_status: string;
  note: string | null;
  changed_by?: string | null;
  created_at: string;
}

export interface Cleaner {
  id: number;
  user_id: number;
  name: string;
  email: string;
  phone: string | null;
  avatar_url: string | null;
  initials: string;
  is_active: boolean;
  verification_status: VerificationStatus;
  verification_notes: string | null;
  is_available: boolean;
  joined_at: string | null;
  bio: string | null;
  rating_avg: number;
  rating_count: number;
  completed_jobs_count: number;
  upcoming_jobs_count?: number;
  skills?: Array<{ id: number; name: string }> | Service[];
  working_hours?: WorkingHour[];
  time_off?: TimeOff[];
}

export interface WorkingHour {
  id?: number;
  day_of_week: number;
  start_time: string | null;
  end_time: string | null;
  is_off: boolean;
}

export type TimeOffStatus = "pending" | "approved" | "rejected" | "cancelled";

export interface TimeOff {
  id: number;
  start_date: string;
  end_date: string;
  reason: string | null;
  status?: TimeOffStatus;
  reviewed_at?: string | null;
  cleaner_id?: number;
  cleaner?: { id: number; name: string | null } | null;
}

export type CustomerEntityType = "individual" | "company";

export interface Customer {
  id: number;
  user_id: number;
  entity_type: CustomerEntityType;
  name: string;
  contact_person: string | null;
  nzbn: string | null;
  contact_id: string | null;
  additional_emails?: string[];
  additional_phones?: string[];
  created_at?: string | null;
  email: string;
  phone: string | null;
  is_active: boolean;
  customer_since: string | null;
  notes: string | null;
  addresses?: Address[];
  addresses_count?: number;
  bookings_count?: number;
  lifetime_spend?: number | null;
}

export interface Review {
  id: number;
  booking_id: number;
  booking_reference?: string;
  customer_id: number;
  customer_name?: string;
  cleaner_id: number;
  cleaner_name?: string;
  service_name?: string;
  rating: number;
  comment: string;
  is_published: boolean;
  admin_reply: string | null;
  moderated_at: string | null;
  created_at: string;
}

export interface PublicReview {
  id: number;
  rating: number;
  comment: string;
  customer_first_name: string;
  cleaner_first_name: string | null;
  service: string | null;
  admin_reply: string | null;
  created_at: string;
}

export interface AppNotification {
  id: string;
  type: string;
  data: {
    event: string;
    title: string;
    message: string;
    booking_id?: number;
    booking_reference?: string;
  };
  read: boolean;
  read_at: string | null;
  created_at: string;
}

export type CalendarFeedSource = "airbnb" | "booking_com" | "vrbo" | "google" | "ical" | "other";

export interface CalendarFeed {
  id: number;
  name: string;
  source: CalendarFeedSource;
  location: string | null;
  customer_id: number | null;
  customer_name: string | null;
  fixed_rate: number | null;
  photos_required: boolean;
  url: string;
  is_active: boolean;
  last_synced_at: string | null;
  last_sync_status: "success" | "failed" | null;
  last_sync_message: string | null;
  events_count: number;
  created_at: string | null;
}

export interface CalendarEvent {
  id: number;
  feed_id: number;
  feed_name?: string;
  feed_location?: string | null;
  feed_customer_id?: number | null;
  feed_fixed_rate?: number | null;
  feed_photos_required?: boolean;
  source?: CalendarFeedSource;
  uid: string;
  summary: string | null;
  location: string | null;
  status: "reserved" | "blocked" | null;
  notes?: string | null;
  converted_booking_id?: number | null;
  starts_on: string | null;
  ends_on: string | null;
  is_checkin?: boolean;
  is_checkout?: boolean;
}

export interface PropertyReservation {
  id: number;
  uid: string;
  summary: string | null;
  location: string | null;
  status: "reserved" | "blocked" | null;
  starts_on: string | null;
  ends_on: string | null;
  nights: number | null;
  notes?: string | null;
}

export interface PropertyCalendar {
  id: number;
  name: string;
  location: string | null;
  source: CalendarFeedSource;
  customer_id: number | null;
  customer_name: string | null;
  events: PropertyReservation[];
}

export interface ScheduleDay {
  date: string;
  bookings: Booking[];
  events: CalendarEvent[];
}

export interface BulkDeleteResult {
  deleted: number;
  skipped: Array<{ id: number; reason: string }>;
}

export interface AvailabilitySlot {
  start_time: string;
  available: boolean;
}

export interface DashboardStats {
  total_bookings: number;
  today_scheduled: number;
  revenue: number;
  collected: number;
  active_jobs: number;
  customers: number;
  staff_total: number;
  staff_available: number;
  alerts: { unassigned_soon: number; reviews_awaiting: number; overdue: number };
}

export type InvoiceTaxMode = "exclusive" | "inclusive";
export type GstCode = "gst15" | "zero" | "exempt";
export type InvoiceStatus = "draft" | "sent" | "paid" | "void";

export interface InvoiceItem {
  id?: number;
  booking_id: number | null;
  description: string;
  quantity: number;
  unit_price: number;
  gst_code: GstCode;
  amount?: number;
}

export interface Invoice {
  id: number;
  number: string;
  customer_id: number;
  customer_name: string;
  booking_id: number | null;
  booking_reference?: string | null;
  customer_po: string | null;
  issue_date: string;
  due_date: string;
  tax_mode: InvoiceTaxMode;
  status: InvoiceStatus;
  display_status: InvoiceStatus | "overdue";
  bill_to_name: string;
  bill_to_email: string | null;
  bill_to_nzbn: string | null;
  bill_to_address: string | null;
  subtotal: number;
  gst_total: number;
  total: number;
  amount_paid: number;
  balance_due: number;
  notes: string | null;
  items?: InvoiceItem[];
  created_at: string | null;
}

export interface InvoiceDefaults {
  number: string;
  issue_date: string;
  due_date: string;
  due_days: number;
}

export type SentEmailStatus = "sent" | "failed";

export interface SentEmail {
  id: number;
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  status: SentEmailStatus;
  error: string | null;
  sender_id: number | null;
  sender_name: string | null;
  sent_at: string | null;
  created_at: string | null;
}

export interface MailContact {
  name: string | null;
  email: string;
  type: "customer" | "staff";
}
