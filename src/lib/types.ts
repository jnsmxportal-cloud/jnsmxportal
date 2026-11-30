export type AppRole = 'owner' | 'manager' | 'team_leader' | 'remote_office' | 'staff'

export type TaskStatus =
  | 'scheduled'
  | 'assigned'
  | 'in_progress'
  | 'submitted'
  | 'approved'
  | 'rejected'
  | 'completed'
  | 'missed'
  | 'cancelled'

/** Category slug, e.g. 'daily' or 'deep_clean'. Defined per org in the categories table. */
export type TaskCategory = string

export interface Category {
  id: string
  org_id: string
  slug: string
  name: string
  color: string
  icon: string
  /** the six built-ins that drive app flows; cannot be deleted */
  is_system: boolean
  display_order: number
  /** set = hidden from pickers; existing templates/tasks keep it */
  archived_at: string | null
  created_at: string
}
export type TaskPriority = 'low' | 'medium' | 'high' | 'critical'
export type DeliveryStatus = 'review' | 'verified' | 'approved' | 'rejected'

export interface Profile {
  id: string
  org_id: string
  full_name: string
  /** base role = data access (RLS); derived from the chosen role's base by a trigger */
  role: AppRole
  /** the admin-defined role (roles table) this member holds; null = the base role's built-in */
  role_id: string | null
  avatar_color: string
  is_online: boolean
  /** set when the owner removed this member but their history had to be kept (sign-in banned) */
  deactivated_at?: string | null
}

export interface Store {
  id: string
  org_id: string
  name: string
  city: string | null
  timezone: string
  lat: number | null
  lng: number | null
  geofence_radius_m: number
  qr_zones: number
}

export interface StoreUnit {
  id: string
  store_id: string
  name: string
  type: 'chiller' | 'freezer'
  safe_limit: number
  breach_above: number
  min_pick: number
  max_pick: number
  display_order: number
}

export interface EvidenceReqs {
  photo?: boolean
  temp?: boolean
  qr?: boolean
  signature?: boolean
  note?: boolean
  geofence?: boolean
}

export interface TaskInstance {
  id: string
  org_id: string
  template_id: string | null
  /** set on scheduler-generated tasks (template:store:date:time); null for manual / Run now */
  generated_key?: string | null
  store_id: string
  title: string
  description: string | null
  category: TaskCategory
  priority: TaskPriority
  status: TaskStatus
  evidence: EvidenceReqs
  geofence_policy: 'none' | 'flag' | 'block'
  is_temperature_log: boolean
  /** false = submit completes immediately, no reviewer sign-off */
  requires_approval: boolean
  due_at: string | null
  cutoff_at: string | null
  assigned_to: string | null
  /** role (roles table) the task is for when nobody is named on it; null = anyone at the store */
  assigned_role_id?: string | null
  submitted_at: string | null
  submitted_by: string | null
  reviewed_at: string | null
  reviewed_by: string | null
  review_feedback: string | null
  completed_at: string | null
  geofence_verdict: string | null
  created_at: string
}

export interface ChecklistItem {
  id: string
  instance_id: string
  label: string
  position: number
  requires_photo: boolean
  requires_temp: boolean
  temp_unit_id: string | null
  temp_limit: number | null
  temp_is_max: boolean | null
  requires_qr: boolean
  requires_signature: boolean | null
  checked: boolean
  temp_value: number | null
  photo_count: number
  qr_verified: boolean
}

export interface Delivery {
  id: string
  org_id: string
  store_id: string
  supplier: string
  invoice_no: string | null
  invoice_date: string | null
  invoice_total: number | null
  discrepancy_units: number
  /** deliveries.issue_types: short · damaged · wrong_item · expired · over · other (see lib/deliveryIssues) */
  issue_types: string[]
  remarks: string | null
  photo_count: number
  status: DeliveryStatus
  cost: number | null
  final_qty: number | null
  epos_updated: boolean | null
  stock_shortages: string | null
  submitted_by: string | null
  submitted_at: string
  review_due_at: string | null
  geofence_verdict: string | null
  /** Consolidated invoice scan in the `invoices` bucket (multi-page PDF). */
  invoice_pdf_path: string | null
  invoice_pages: number | null
}

export interface Invoice {
  id: string
  org_id: string
  store_id: string
  supplier: string
  invoice_no: string | null
  invoice_date: string | null
  pdf_path: string | null
  uploaded_by: string | null
  uploaded_at: string
}

export interface Escalation {
  id: string
  org_id: string
  store_id: string
  source: string
  title: string
  detail: string | null
  level: 'high' | 'critical'
  stage: 'team_leader' | 'owner'
  status: 'open' | 'investigating' | 'resolved'
  action_due_at: string | null
  created_at: string
}

export interface Shift {
  id: string
  org_id: string
  store_id: string
  user_id: string
  starts_at: string
  ends_at: string
  role_note: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface AppNotification {
  id: string
  user_id: string
  type: string
  title: string
  body: string | null
  deep_link: string | null
  icon: string | null
  created_at: string
  read_at: string | null
}
