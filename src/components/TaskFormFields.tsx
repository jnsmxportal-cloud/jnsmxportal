import type { ReactNode } from 'react'
import { Camera, MapPin, Note, QrCode, Signature, Thermometer } from '@phosphor-icons/react'
import { categoryOptions, useCategories } from '../data/categories'
import { useRoles } from '../data/roles'
import type { ChecklistDef } from '../data/admin'
import type { EvidenceReqs, TaskCategory, TaskPriority } from '../lib/types'
import ChecklistEditor from './ChecklistEditor'
import RolePicker from './RolePicker'

/**
 * THE task form. Every option that describes a piece of work — title, role, instructions,
 * category, priority, what happens on submit, required evidence, geofence policy, checklist —
 * lives here and nowhere else. The three screens that edit work all render this component:
 *
 *   • Admin → Templates   (new / edit template)
 *   • Dashboard → New task
 *   • Admin → Tasks       (edit an existing task)
 *
 * so an option added here appears in all three at once, and none of them can fall behind.
 * What genuinely differs per screen (which stores, which person, when) is passed in as slots.
 *
 * Adding an option: add it to TaskDraft, taskDraftFrom and taskDraftColumns, render it below.
 * task_templates and task_instances use the same column names for all of these.
 */

export type GeoPolicy = 'none' | 'flag' | 'block'

export interface TaskDraft {
  title: string
  description: string
  category: TaskCategory
  priority: TaskPriority
  /** role the work is for; null = anyone at the store */
  roleId: string | null
  requiresApproval: boolean
  /** evidence flags other than the temperature log (that one is isTempLog) */
  evidence: Record<string, boolean>
  /** readings screen (store chillers/freezers) instead of a checklist */
  isTempLog: boolean
  geoPolicy: GeoPolicy
  items: ChecklistDef[]
}

export const emptyTaskDraft = (category: TaskCategory = 'ad_hoc'): TaskDraft => ({
  title: '',
  description: '',
  category,
  priority: 'medium',
  roleId: null,
  requiresApproval: true,
  evidence: {},
  isTempLog: false,
  geoPolicy: 'none',
  items: [],
})

/** the fields a template row and a task row have in common */
export interface TaskDraftSource {
  title: string
  description: string | null
  category: TaskCategory
  priority: TaskPriority
  evidence: EvidenceReqs
  geofence_policy: GeoPolicy
  requires_approval: boolean
  is_temperature_log: boolean
  assigned_role_id?: string | null
  checklist?: ChecklistDef[] | null
}

/** Form state from a template or a task. `items` overrides the row's checklist definition. */
export function taskDraftFrom(src: TaskDraftSource, items?: ChecklistDef[]): TaskDraft {
  const evidence = { ...(src.evidence as Record<string, boolean>) }
  delete evidence.temp
  return {
    title: src.title,
    description: src.description ?? '',
    category: src.category,
    priority: src.priority,
    roleId: src.assigned_role_id ?? null,
    requiresApproval: src.requires_approval ?? true,
    evidence,
    isTempLog: src.is_temperature_log,
    geoPolicy: src.geofence_policy ?? 'none',
    items: (items ?? src.checklist ?? []).map((i) => ({ ...i })),
  }
}

/** checklist items worth saving: labelled ones, none at all for a temperature log */
export function draftChecklist(d: TaskDraft): ChecklistDef[] {
  // a temp log has no checklist: its rows come from the store's unit registry
  return d.isTempLog ? [] : d.items.filter((i) => i.label.trim())
}

/** The draft as database columns — identical for task_templates and task_instances. */
export function taskDraftColumns(d: TaskDraft, fallbackTitle: string) {
  return {
    title: d.title.trim() || fallbackTitle,
    description: d.description.trim() || null,
    category: d.category,
    priority: d.priority,
    evidence: { ...d.evidence, temp: d.isTempLog },
    geofence_policy: d.geoPolicy,
    requires_approval: d.requiresApproval,
    is_temperature_log: d.isTempLog,
    assigned_role_id: d.roleId,
    // row ids (present when editing an existing task) are not part of the definition
    checklist: draftChecklist(d).map(({ id: _id, ...def }) => def),
  }
}

const prios: TaskPriority[] = ['low', 'medium', 'high', 'critical']
const evidenceDefs = [
  { k: 'photo', label: 'Photo', Icon: Camera },
  { k: 'temp', label: 'Temperature log', Icon: Thermometer },
  { k: 'qr', label: 'QR scan', Icon: QrCode },
  { k: 'signature', label: 'Signature', Icon: Signature },
  { k: 'note', label: 'Note', Icon: Note },
  { k: 'geofence', label: 'Geofence', Icon: MapPin },
] as const

export const formInput =
  'w-full rounded-xl border-[1.5px] border-ink/15 bg-white p-2.5 text-sm outline-none focus:border-brand disabled:opacity-60'
export const formLabel = 'mb-1.5 block text-xs font-semibold text-slate'
export const formChip = (active: boolean) =>
  `rounded-[10px] border px-3 py-1.5 text-xs font-semibold ${
    active ? 'border-brand bg-brand-tint text-brand-dark' : 'border-ink/15 bg-white text-slate'
  }`

export default function TaskFormFields({
  draft,
  onChange,
  titlePlaceholder = 'e.g. Closing Checklist',
  stores,
  person,
  schedule,
  checklistHint,
  tempItemsNote = ' The checklist items are not used.',
  locked = false,
  lockedNote,
}: {
  draft: TaskDraft
  onChange: (patch: Partial<TaskDraft>) => void
  titlePlaceholder?: string
  /** slot under the title: which store(s) the work is for */
  stores?: ReactNode
  /** slot under the role picker: naming one person (tasks only) */
  person?: ReactNode
  /** slot: when the work is due / how it recurs */
  schedule?: ReactNode
  /** extra line above the checklist, e.g. where the items came from */
  checklistHint?: string
  /** what happens to existing checklist items when the temperature log is switched on */
  tempItemsNote?: string
  /** the work is already handed in: what staff had to do can no longer change */
  locked?: boolean
  lockedNote?: string
}) {
  const { data: categories } = useCategories()
  const { data: roles } = useRoles()
  const { evidence, isTempLog, geoPolicy, items } = draft
  const role = draft.roleId ? (roles ?? []).find((r) => r.id === draft.roleId) : undefined
  // back-office members are not in the shop, so on-site checks would lock them out
  const offSiteClash =
    role?.base_role === 'remote_office' && (geoPolicy === 'block' || !!evidence.qr || isTempLog)

  return (
    <>
      <div>
        <label className={formLabel}>Title</label>
        <input
          value={draft.title}
          onChange={(e) => onChange({ title: e.target.value })}
          className={formInput}
          placeholder={titlePlaceholder}
        />
      </div>

      {stores}

      <div>
        <label className={formLabel}>Assign to role</label>
        <RolePicker value={draft.roleId} onChange={(roleId) => onChange({ roleId })} />
        <div className="mt-1.5 text-[11px] text-muted">
          {role
            ? `Only members with the ${role.name} role at the store see this work and get the reminders.${
                role.base_role === 'remote_office' ? ' They open it from “My tasks” in the portal.' : ''
              }`
            : 'Every staff member and team leader at the store sees this work.'}
        </div>
        {offSiteClash && (
          <div className="mt-1.5 rounded-lg bg-warn-soft px-3 py-2 text-[11.5px] font-medium text-amber">
            {role!.name} members work away from the store.{' '}
            {isTempLog
              ? 'A temperature log has to be taken at the units.'
              : geoPolicy === 'block'
                ? 'With “Block off-site” they cannot submit — set the geofence policy to Off or Allow & flag.'
                : 'A QR scan needs the label in the store.'}
          </div>
        )}
      </div>

      {person}

      <div>
        <label className={formLabel}>Instructions</label>
        <textarea
          value={draft.description}
          onChange={(e) => onChange({ description: e.target.value })}
          className={`${formInput} h-16 resize-none`}
          placeholder="Shown to staff at the top of the task"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={formLabel}>Category</label>
          <select
            value={draft.category}
            onChange={(e) => onChange({ category: e.target.value })}
            className={formInput}
          >
            {categoryOptions(categories, draft.category).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={formLabel}>Priority</label>
          <div className="flex flex-wrap gap-1.5">
            {prios.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onChange({ priority: p })}
                className={`${formChip(draft.priority === p)} capitalize`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>
      </div>

      {schedule}

      {locked && lockedNote && (
        <div className="rounded-xl border border-dashed border-ink/20 bg-canvas p-3 text-[11.5px] text-slate">
          {lockedNote}
        </div>
      )}
      <fieldset disabled={locked} className={`flex min-w-0 flex-col gap-4 ${locked ? 'opacity-60' : ''}`}>
        <div>
          <label className={formLabel}>Upon submit</label>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => onChange({ requiresApproval: true })}
              className={formChip(draft.requiresApproval)}
            >
              Needs review
            </button>
            <button
              type="button"
              onClick={() => onChange({ requiresApproval: false })}
              className={formChip(!draft.requiresApproval)}
            >
              Completes immediately
            </button>
          </div>
          <div className="mt-1.5 text-[11.5px] text-muted">
            {draft.requiresApproval
              ? 'Goes to the approvals queue for a Team Leader, Manager or Owner to sign off.'
              : 'Marked completed as soon as staff submit — no sign-off step.'}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className={formLabel}>Required evidence</label>
            <div className="flex flex-wrap gap-1.5">
              {evidenceDefs.map((e) => {
                // "Temperature log" switches the whole task to the readings screen
                // (is_temperature_log); the other chips are plain evidence requirements
                const isTemp = e.k === 'temp'
                const on = isTemp ? isTempLog : !!evidence[e.k]
                const toggle = () =>
                  isTemp
                    ? onChange({ isTempLog: !isTempLog })
                    : onChange({ evidence: { ...evidence, [e.k]: !evidence[e.k] } })
                return (
                  <button key={e.k} type="button" onClick={toggle} className={`${formChip(on)} flex items-center gap-1`}>
                    <e.Icon size={13} /> {e.label}
                  </button>
                )
              })}
            </div>
          </div>
          <div>
            <label className={formLabel}>Geofence policy</label>
            <div className="flex flex-wrap gap-1.5">
              {(['none', 'flag', 'block'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => onChange({ geoPolicy: p })}
                  className={formChip(geoPolicy === p)}
                >
                  {p === 'none' ? 'Off' : p === 'flag' ? 'Allow & flag' : 'Block off-site'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {isTempLog ? (
          <div className="rounded-xl border border-dashed border-danger/40 bg-danger-soft/40 p-4 text-[11.5px] text-slate">
            <div className="mb-0.5 flex items-center gap-1.5 font-semibold">
              <Thermometer size={13} /> Temperature log
            </div>
            Staff record a reading for every chiller and freezer in the store's unit registry (Admin → Units)
            instead of ticking checklist items. Breaches above a unit's threshold escalate automatically.
            {evidence.photo && ' Photo evidence is on, so staff must photograph every unit’s display before they can submit.'}
            {evidence.qr &&
              ' QR is on, so each unit’s reading is unlocked only by scanning that unit’s own QR label (Admin → Units), in order — nothing can be skipped.'}
            {items.length > 0 && tempItemsNote}
          </div>
        ) : (
          <ChecklistEditor
            items={items}
            onChange={(next) => onChange({ items: next })}
            hint={`${checklistHint ? `${checklistHint} ` : ''}${
              evidence.photo
                ? 'Photo evidence is on, so staff must attach at least one photo of the finished task before they can submit. Camera toggles below require a photo per item.'
                : 'Photo, temperature and QR checks are enforced per item.'
            }`}
          />
        )}
      </fieldset>
    </>
  )
}
