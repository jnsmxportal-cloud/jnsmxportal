import { useState } from 'react'
import { Check, ClipboardText, ListChecks, PencilSimple, Thermometer, X } from '@phosphor-icons/react'
import { useAuth } from '../../auth/AuthProvider'
import { useCreateTask, useProfiles } from '../../data/hooks'
import { recurrenceSummary, useSaveTemplate, useTemplates, type TaskTemplate } from '../../data/admin'
import { useToast } from '../../components/Toast'
import { categoryMeta, useCategories } from '../../data/categories'
import { roleOf, useRoles } from '../../data/roles'
import ScheduleEditor, {
  buildRecurrence,
  firstSlotDeadline,
  isRecurring,
  scheduleDraft,
  todayIso,
  type ScheduleDraft,
  type ScheduleFreq,
} from '../../components/ScheduleEditor'
import TaskFormFields, {
  emptyTaskDraft,
  formInput as inputCls,
  formLabel as label,
  taskDraftColumns,
  taskDraftFrom,
  type TaskDraft,
} from '../../components/TaskFormFields'

const CUSTOM = 'custom'
const chip = (active: boolean) =>
  `rounded-[10px] border px-3 py-2 text-xs font-semibold ${
    active ? 'border-brand bg-brand-tint text-brand-dark' : 'border-ink/15 bg-white text-slate'
  }`

/** store ids a template is scoped to ([] = chain-wide) */
function templateStores(t: TaskTemplate): string[] {
  return t.store_ids?.length ? t.store_ids : t.store_id ? [t.store_id] : []
}

/** Why this schedule can never produce a task, or null when it can. */
function scheduleError(d: ScheduleDraft): string | null {
  if (d.freq === 'once' && !d.onceDue) return 'Pick a due date & time, or choose “No schedule”.'
  const timed = d.freq === 'daily' || d.freq === 'weekly' || d.freq === 'biweekly'
  if (timed && d.times.length === 0) return 'Add at least one time for this schedule.'
  if ((d.freq === 'weekly' || d.freq === 'biweekly') && d.byweekday.length === 0)
    return 'Pick at least one day for this schedule.'
  return null
}

/** templates can only be inserted by owners here (RLS), so recurring chips are owner-only */
const NON_OWNER_FREQS: ScheduleFreq[] = ['none', 'once']

/** the schedule a picked template contributes to the form */
function draftFromTemplate(t: TaskTemplate, canRecur: boolean): ScheduleDraft {
  const r = t.recurrence
  if (!r || r.freq === 'ad_hoc') return scheduleDraft(null)
  if (canRecur || !isRecurring(r.freq)) return scheduleDraft(r)
  // no recurring chips: fall back to one task today at the template's deadline (or first run time)
  const draft = scheduleDraft(r)
  const clock = firstSlotDeadline(draft) || r.times?.[0]
  return { ...draft, freq: 'once', onceDue: clock ? `${todayIso()}T${clock}` : '' }
}

/**
 * Create a task. Picking a template copies every template field into the form; all of them stay
 * editable and apply to this task only — the template itself is never changed. The fields are
 * the shared TaskFormFields (the same ones the template editor and Edit task show). Tasks don't
 * repeat, so a recurring schedule that differs from the picked template saves a new template;
 * the same schedule just adds one extra task to it.
 */
export default function CreateTaskModal({ onClose }: { onClose: () => void }) {
  const { stores, profile } = useAuth()
  const canRecur = profile?.role === 'owner'
  const { data: profiles } = useProfiles()
  const { data: templates } = useTemplates()
  const { data: categories } = useCategories()
  const { data: roles } = useRoles()
  const create = useCreateTask()
  const saveTemplate = useSaveTemplate()
  const toast = useToast()

  const allStoreIds = stores.map((s) => s.id)
  const [templateId, setTemplateId] = useState<string>(CUSTOM)
  const [draft, setDraft] = useState<TaskDraft>(() => emptyTaskDraft())
  const [storeIds, setStoreIds] = useState<string[]>(allStoreIds)
  const [assignee, setAssignee] = useState<string>('')
  const [schedule, setSchedule] = useState<ScheduleDraft>(() => scheduleDraft(null))
  const roleId = draft.roleId
  const patch = (p: Partial<TaskDraft>) => {
    // a named person must hold the chosen role
    if ('roleId' in p && p.roleId !== draft.roleId) setAssignee('')
    setDraft((d) => ({ ...d, ...p }))
  }

  const template =
    templateId === CUSTOM ? null : ((templates ?? []).find((t) => t.id === templateId) ?? null)

  const recurrence = buildRecurrence(schedule)
  const recurring = isRecurring(schedule.freq)
  // the template's own schedule is already running, so nothing new needs scheduling
  const sameAsTemplate =
    recurring &&
    !!template &&
    JSON.stringify(recurrence) === JSON.stringify(buildRecurrence(scheduleDraft(template.recurrence)))
  const savesTemplate = recurring && !sameAsTemplate
  const firstDeadline = firstSlotDeadline(schedule)
  const extraTaskClock = firstDeadline || schedule.times[0]
  // same rule as the scheduler: a deadline earlier than the trigger time means the next day
  const extraTaskNextDay = !!firstDeadline && !!schedule.times[0] && firstDeadline < schedule.times[0]

  const pickTemplate = (t: TaskTemplate | null) => {
    setAssignee('')
    if (!t) {
      // blank one-off: back to defaults
      setTemplateId(CUSTOM)
      setDraft(emptyTaskDraft())
      setStoreIds(allStoreIds)
      setSchedule(scheduleDraft(null))
      return
    }
    // copy every template field; the copies are edited freely for this task only
    const scope = templateStores(t).filter((id) => allStoreIds.includes(id))
    setTemplateId(t.id)
    setDraft(taskDraftFrom(t))
    setStoreIds(scope.length ? scope : allStoreIds)
    setSchedule(draftFromTemplate(t, canRecur))
  }

  const toggleStore = (id: string) =>
    setStoreIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const save = () => {
    if (storeIds.length === 0) {
      toast('Pick at least one store', 'error')
      return
    }
    const problem = scheduleError(schedule)
    if (problem) {
      toast(problem, 'error')
      return
    }
    const cols = taskDraftColumns(draft, template?.title || 'Untitled task')
    if (savesTemplate) {
      saveTemplate.mutate(
        { ...cols, store_ids: storeIds.length === stores.length ? null : storeIds, recurrence },
        {
          onSuccess: () => {
            toast(`Recurring template “${cols.title}” saved — the scheduler picks it up within a minute`)
            onClose()
          },
          onError: (e) => toast(e.message, 'error'),
        },
      )
      return
    }
    const due =
      schedule.freq === 'once'
        ? schedule.onceDue
        : sameAsTemplate && extraTaskClock
          ? `${todayIso()}T${extraTaskClock}`
          : ''
    const dueAt = due ? new Date(due) : null
    if (dueAt && sameAsTemplate && extraTaskNextDay) dueAt.setDate(dueAt.getDate() + 1)
    const cutoffAt =
      dueAt && schedule.escalateAfter !== null
        ? new Date(dueAt.getTime() + schedule.escalateAfter * 3600_000)
        : null
    create.mutate(
      {
        title: cols.title,
        storeIds,
        assignedTo: assignee || null,
        assignedRoleId: cols.assigned_role_id,
        dueAt: dueAt ? dueAt.toISOString() : null,
        cutoffAt: cutoffAt ? cutoffAt.toISOString() : null,
        priority: cols.priority,
        category: cols.category,
        evidence: cols.evidence,
        templateId: template?.id ?? null,
        description: cols.description,
        geofencePolicy: cols.geofence_policy,
        isTemperatureLog: cols.is_temperature_log,
        requiresApproval: cols.requires_approval,
        checklist: cols.checklist,
      },
      {
        onSuccess: () => {
          const where =
            storeIds.length === stores.length
              ? 'all stores'
              : storeIds.length === 1
                ? stores.find((s) => s.id === storeIds[0])?.name
                : `${storeIds.length} stores`
          toast(`Task “${cols.title}” created · assigned to ${where}`)
          onClose()
        },
        onError: (e) => toast(e.message, 'error'),
      },
    )
  }

  const scopeLabel = (t: TaskTemplate) => {
    const ids = templateStores(t)
    if (ids.length === 0 || ids.length >= stores.length) return 'Chain-wide'
    const names = ids.map((id) => stores.find((s) => s.id === id)?.name).filter(Boolean)
    return names.length <= 2 ? names.join(' + ') : `${names.length} stores`
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-navy/50 p-3 sm:p-6">
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-[680px] max-w-full animate-fade flex-col overflow-hidden rounded-[20px] bg-white shadow-[0_30px_80px_rgba(0,0,0,.3)]"
      >
        <div className="flex items-center gap-3 border-b border-line px-6 py-5">
          <div className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-brand-soft">
            <ClipboardText size={20} weight="fill" color="#FF5A2D" />
          </div>
          <div className="flex-1">
            <h3 className="font-display text-[17px] font-bold">Create task</h3>
            <div className="text-xs text-muted">Start from a template or build your own</div>
          </div>
          <button onClick={onClose} className="p-1 text-muted">
            <X size={20} />
          </button>
        </div>

        <div className="flex flex-col gap-4 overflow-y-auto px-6 py-5">
          <div>
            <label className={label}>Choose template</label>
            <div className="flex max-h-[200px] flex-col gap-1.5 overflow-y-auto rounded-xl border-[1.5px] border-ink/15 p-1.5">
              <button
                onClick={() => pickTemplate(null)}
                className={`flex items-center gap-2.5 rounded-[10px] border px-3 py-2 text-left ${
                  !template ? 'border-brand bg-brand-tint' : 'border-transparent hover:bg-canvas'
                }`}
              >
                <PencilSimple size={16} className="flex-none text-slate" />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold">Custom task</div>
                  <div className="text-[11px] text-muted">Blank task — fill in every detail below</div>
                </div>
              </button>
              {(templates ?? []).map((t) => (
                <button
                  key={t.id}
                  onClick={() => pickTemplate(t)}
                  className={`flex items-center gap-2.5 rounded-[10px] border px-3 py-2 text-left ${
                    template?.id === t.id ? 'border-brand bg-brand-tint' : 'border-transparent hover:bg-canvas'
                  }`}
                >
                  {t.is_temperature_log ? (
                    <Thermometer size={16} className="flex-none text-danger" />
                  ) : (
                    <ListChecks size={16} className="flex-none text-slate" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[13px] font-semibold">
                      <span className="truncate">{t.title}</span>
                      <span
                        className="rounded-full px-1.5 py-px text-[10px] font-semibold"
                        style={{
                          background: categoryMeta(categories, t.category).b,
                          color: categoryMeta(categories, t.category).c,
                        }}
                      >
                        {categoryMeta(categories, t.category).name}
                      </span>
                    </div>
                    <div className="truncate text-[11px] text-muted">
                      {t.checklist.length} item{t.checklist.length === 1 ? '' : 's'} · {scopeLabel(t)} ·{' '}
                      {recurrenceSummary(t.recurrence)}
                    </div>
                  </div>
                </button>
              ))}
            </div>
            {template && (
              <div className="mt-1.5 text-[11.5px] text-muted">
                Everything below was copied from “{template.title}”. Change anything for this task only —
                the template itself is not modified.
              </div>
            )}
          </div>

          <TaskFormFields
            draft={draft}
            onChange={patch}
            titlePlaceholder={template ? template.title : 'e.g. Check backroom fridge door seals'}
            checklistHint={template ? 'Copied from the template — edits apply to this task only.' : undefined}
            stores={
              <div>
                <label className={label}>Stores</label>
                <div className="flex flex-wrap gap-1.5">
                  {stores.map((s) => (
                    <button key={s.id} onClick={() => toggleStore(s.id)} className={chip(storeIds.includes(s.id))}>
                      {s.name}
                    </button>
                  ))}
                  {stores.length > 1 && (
                    <button
                      onClick={() => setStoreIds(storeIds.length === stores.length ? [] : allStoreIds)}
                      className="rounded-[10px] px-2.5 py-2 text-xs font-semibold text-brand-dark"
                    >
                      {storeIds.length === stores.length ? 'Clear' : 'All stores'}
                    </button>
                  )}
                </div>
                <div className="mt-1.5 text-[11.5px] text-muted">
                  {storeIds.length === 0
                    ? 'Pick at least one store.'
                    : `One task is created per store (${storeIds.length} of ${stores.length}).`}
                </div>
              </div>
            }
            person={
              <div>
                <label className={label}>Assign to a person (optional)</label>
                <select
                  value={savesTemplate ? '' : assignee}
                  onChange={(e) => setAssignee(e.target.value)}
                  disabled={savesTemplate}
                  className={inputCls}
                >
                  <option value="">{roleId ? 'Anyone with this role' : 'Any on-shift'}</option>
                  {(profiles ?? [])
                    .filter(
                      (p) =>
                        !p.deactivated_at &&
                        (roleId
                          ? roleOf(roles, p)?.id === roleId
                          : p.role === 'staff' || p.role === 'team_leader'),
                    )
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name}
                      </option>
                    ))}
                </select>
                {savesTemplate && (
                  <div className="mt-1.5 text-[11.5px] text-muted">
                    Recurring tasks go to {roleId ? 'everyone with the role above' : 'whoever is on shift'}; they
                    can’t be assigned to one person.
                  </div>
                )}
              </div>
            }
            schedule={
              <div>
                <label className={label}>Schedule</label>
                <ScheduleEditor
                  value={schedule}
                  onChange={setSchedule}
                  freqs={canRecur ? undefined : NON_OWNER_FREQS}
                  onceHint="Creates this task once, for every selected store. Staff see it under its due date; it does not repeat."
                >
                  <div className="mt-2.5 rounded-lg border border-line bg-white px-3 py-2 text-[11.5px] text-slate empty:hidden">
                    {schedule.freq === 'none' && 'Created now with no due time, so it never goes overdue.'}
                    {schedule.freq === 'once' && template?.recurrence && isRecurring(template.recurrence.freq) && (
                      <>
                        “{template.title}” normally runs <b>{recurrenceSummary(template.recurrence)}</b>. That schedule
                        stays on the template and keeps generating its own tasks; this adds one extra task due at the
                        time above.
                      </>
                    )}
                    {sameAsTemplate && (
                      <>
                        “{template?.title}” already runs on this schedule, so nothing new is scheduled. This adds one
                        extra task {extraTaskClock ? <>{extraTaskNextDay ? 'tomorrow' : 'today'} at <b>{extraTaskClock}</b></> : 'now, with no due time'}.
                        Choose One-off to pick another time.
                      </>
                    )}
                    {savesTemplate &&
                      (template ? (
                        <>
                          Saves a new recurring template, <b>{draft.title.trim() || template.title}</b>, with this schedule.
                          “{template.title}” is not changed and keeps running, so both will generate tasks.
                        </>
                      ) : (
                        <>Saves this as a recurring template in Admin → Templates; the scheduler creates the tasks.</>
                      ))}
                  </div>
                </ScheduleEditor>
              </div>
            }
          />
        </div>

        <div className="flex gap-2.5 border-t border-line px-6 py-4">
          <button
            onClick={onClose}
            className="flex-1 rounded-xl border border-ink/15 bg-white p-3 text-[13.5px] font-semibold text-slate"
          >
            Cancel
          </button>
          <button
            onClick={save}
            disabled={create.isPending || saveTemplate.isPending || storeIds.length === 0}
            className="flex flex-[2] items-center justify-center gap-2 rounded-xl bg-brand p-3 text-[13.5px] font-semibold text-white disabled:opacity-60"
          >
            <Check size={15} weight="bold" /> {savesTemplate ? 'Save recurring task' : 'Create & assign'}
          </button>
        </div>
      </div>
    </div>
  )
}
