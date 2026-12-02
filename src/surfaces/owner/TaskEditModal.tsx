import { useState } from 'react'
import { format } from 'date-fns'
import { ArrowsClockwise, Check, CircleNotch, X } from '@phosphor-icons/react'
import { useToast } from '../../components/Toast'
import { DateTimeField, HoursField } from '../../components/TimeField'
import PersonPicker from '../../components/PersonPicker'
import ScheduleEditor, {
  buildRecurrence,
  isRecurring,
  scheduleDraft,
  scheduleError,
  type ScheduleDraft,
  type ScheduleFreq,
} from '../../components/ScheduleEditor'
import TaskFormFields, {
  formInput as inputCls,
  formLabel as label,
  taskDraftColumns,
  taskDraftFrom,
  type TaskDraft,
} from '../../components/TaskFormFields'
import { useChecklistItems } from '../../data/hooks'
import { useUpdateTask } from '../../data/taskAdmin'
import { roleOf, useRoles } from '../../data/roles'
import {
  recurrenceSummary,
  useSaveTemplate,
  useTemplates,
  type ChecklistDef,
  type TaskTemplate,
} from '../../data/admin'
import type { ChecklistItem, TaskInstance } from '../../lib/types'
import { useNames, useStorePeople } from './shared'

/** ISO → the local 'YYYY-MM-DDTHH:MM' the DateTimeField edits */
function toLocalInput(iso: string | null): string {
  return iso ? format(new Date(iso), "yyyy-MM-dd'T'HH:mm") : ''
}

/** whole hours between due and cutoff, or null when the task never escalates */
function hoursBetween(due: string | null, cutoff: string | null): number | null {
  if (!due || !cutoff) return null
  return Math.max(0, Math.round((new Date(cutoff).getTime() - new Date(due).getTime()) / 3600_000))
}

/** a task's live checklist rows as editable definitions (row id kept so progress survives a save) */
function defsFromRows(rows: ChecklistItem[]): ChecklistDef[] {
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    photo: r.requires_photo,
    temp: r.requires_temp,
    limit: r.temp_limit ?? undefined,
    qr: r.requires_qr,
    signature: !!r.requires_signature,
  }))
}

/** what a repeating template can be changed to from a task: another rhythm, or stop repeating */
const REPEAT_FREQS: ScheduleFreq[] = ['none', 'daily', 'weekly', 'biweekly', 'month_end', 'on_clock_in']

/**
 * Admin → Tasks → Edit. Shows every option the template editor shows (the shared
 * TaskFormFields), applied to this one task: the template it came from is not changed.
 * Only the store is fixed, and "schedule" is this task's own due time and escalation.
 *
 * The one exception is the "Repeats" box: which days and times the task comes back, and who it
 * goes to each time, belong to the repeating template, so that box edits the template (future
 * tasks) from here instead of sending the owner to Admin → Templates to find it.
 */
export default function TaskEditModal({ task, onClose }: { task: TaskInstance; onClose: () => void }) {
  const { data: rows } = useChecklistItems(task.id)
  const { data: templates, isLoading: templatesLoading } = useTemplates()
  const template = task.template_id ? ((templates ?? []).find((t) => t.id === task.template_id) ?? null) : null
  if (!rows || (task.template_id && templatesLoading))
    return (
      <div className="fixed inset-0 z-[80] flex items-center justify-center bg-navy/50">
        <CircleNotch size={30} color="#fff" className="animate-spin" />
      </div>
    )
  return <TaskEditForm task={task} rows={rows} template={template} onClose={onClose} />
}

function TaskEditForm({
  task,
  rows,
  template,
  onClose,
}: {
  task: TaskInstance
  rows: ChecklistItem[]
  /** the template this task came from, when it still exists */
  template: TaskTemplate | null
  onClose: () => void
}) {
  const toast = useToast()
  const update = useUpdateTask()
  const saveTemplate = useSaveTemplate()
  const { storeName } = useNames()
  const { data: roles } = useRoles()
  const [draft, setDraft] = useState<TaskDraft>(() => taskDraftFrom(task, defsFromRows(rows)))
  const patch = (p: Partial<TaskDraft>) => setDraft((d) => ({ ...d, ...p }))
  const [due, setDue] = useState(toLocalInput(task.due_at))
  const [escalateAfter, setEscalateAfter] = useState<number | null>(hoursBetween(task.due_at, task.cutoff_at))
  const [assignee, setAssignee] = useState<string>(task.assigned_to ?? '')

  // the repeating schedule this task came from (lives on the template, applies to future tasks)
  const repeats = !!template?.recurrence && isRecurring(template.recurrence.freq)
  const [repeatOpen, setRepeatOpen] = useState(false)
  const [repeat, setRepeat] = useState<ScheduleDraft>(() => scheduleDraft(template?.recurrence))
  const [repeatPerson, setRepeatPerson] = useState<string>(template?.assigned_to ?? '')
  // a named person gets every task, so the rota has nobody to pick
  const repeatRecurrence = buildRecurrence(repeatPerson ? { ...repeat, assignOnShift: false } : repeat)
  const repeatChanged =
    repeats &&
    repeatOpen &&
    (JSON.stringify(repeatRecurrence) !== JSON.stringify(buildRecurrence(scheduleDraft(template!.recurrence))) ||
      (repeatPerson || null) !== (template!.assigned_to ?? null))
  const templateStoreCount = template?.store_ids?.length ?? 0

  // handed in or finished: what staff had to do is history and stays as it was
  const locked = ['submitted', 'approved', 'completed'].includes(task.status)

  // people who work at this task's store (any role), owner/manager included so a task can be
  // pinned on a supervisor; the current assignee always stays selectable
  const people = useStorePeople(task.store_id, [task.assigned_to], true)
  const roleHolders = draft.roleId ? people.filter((p) => roleOf(roles, p)?.id === draft.roleId) : []
  const removedWithProgress = rows.filter(
    (r) => (r.checked || r.photo_count > 0) && !draft.items.some((i) => i.id === r.id),
  ).length

  const save = async () => {
    if (!draft.title.trim()) {
      toast('Give the task a title', 'error')
      return
    }
    if (repeatChanged) {
      const problem = scheduleError(repeat)
      if (problem) {
        toast(problem, 'error')
        return
      }
    }
    const columns = taskDraftColumns(draft, task.title)
    try {
      // the repeating schedule first: if it is refused, nothing else has been saved yet
      if (repeatChanged)
        await saveTemplate.mutateAsync({
          id: template!.id,
          recurrence: repeatRecurrence,
          assigned_to: repeatPerson || null,
        })
      await update.mutateAsync({
        instance: task,
        columns,
        items: draft.items.filter((i) => i.label.trim()),
        existingItems: rows,
        syncChecklist: !locked && !draft.isTempLog,
        dueAt: due ? new Date(due).toISOString() : null,
        escalateAfterHours: escalateAfter,
        assignedTo: assignee || null,
      })
      toast(
        repeatChanged
          ? repeatRecurrence
            ? `“${columns.title}” updated · now repeats ${recurrenceSummary(repeatRecurrence)}`
            : `“${columns.title}” updated · it no longer repeats`
          : `“${columns.title}” updated`,
      )
      onClose()
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error')
    }
  }
  const saving = update.isPending || saveTemplate.isPending

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-navy/50 p-3 sm:p-6">
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-[680px] max-w-full animate-fade flex-col overflow-hidden rounded-[20px] bg-white shadow-[0_30px_80px_rgba(0,0,0,.3)]"
      >
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div>
            <h3 className="font-display text-[17px] font-bold">Edit task</h3>
            <div className="text-xs text-muted">
              {storeName(task.store_id)} · changes apply to this task only
              {task.template_id ? ', not to its template' : ''}
            </div>
          </div>
          <button onClick={onClose} className="p-1 text-muted">
            <X size={20} />
          </button>
        </div>

        <div className="flex flex-col gap-4 overflow-y-auto px-6 py-5">
          <TaskFormFields
            draft={draft}
            onChange={patch}
            locked={locked}
            lockedNote="This task has already been handed in, so its review step, evidence, geofence and checklist can no longer be changed. Reopen it from the list to change what staff must do."
            tempItemsNote=" The checklist items are kept but not used."
            checklistHint="Editing an item keeps its tick and photos; removing an item deletes them."
            stores={
              <div>
                <label className={label}>Store</label>
                <div className={`${inputCls} bg-canvas text-slate`}>{storeName(task.store_id)}</div>
                <div className="mt-1.5 text-[11px] text-muted">
                  A task belongs to one store. For another store, create a new task.
                </div>
              </div>
            }
            person={
              <div>
                <label className={label}>Assign to a person (optional)</label>
                <select value={assignee} onChange={(e) => setAssignee(e.target.value)} className={inputCls}>
                  <option value="">
                    {draft.roleId ? 'Anyone with the role above' : 'Unassigned · anyone at the store'}
                  </option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
                <div className="mt-1 text-[11px] text-muted">
                  {assignee
                    ? 'Only this person sees the task, whatever the role above. A new assignee gets a notification straight away.'
                    : draft.roleId
                      ? `${roleHolders.length} member${roleHolders.length === 1 ? '' : 's'} at this store hold${
                          roleHolders.length === 1 ? 's' : ''
                        } the role.`
                      : 'A new assignee gets a notification straight away.'}
                </div>
              </div>
            }
            schedule={
              <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className={label}>Due date &amp; time</label>
                  <DateTimeField value={due} onChange={setDue} className={inputCls} />
                  {!due && <div className="mt-1 text-[11px] text-muted">No due time: the task never goes overdue.</div>}
                </div>
                <div>
                  <label className={label}>Escalate after</label>
                  <HoursField value={escalateAfter} onChange={setEscalateAfter} className={inputCls} />
                  <div className="mt-1 text-[11px] text-muted">
                    {due ? 'Hours past the due time before it is marked missed and escalated.' : 'Needs a due time.'}
                  </div>
                </div>
              </div>
              {repeats ? (
                <div className="rounded-xl border border-line bg-canvas p-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate">
                        <ArrowsClockwise size={14} weight="bold" /> Repeats
                      </div>
                      <div className="mt-0.5 text-[13px] font-semibold text-ink">
                        {recurrenceSummary(repeatOpen ? repeatRecurrence : template!.recurrence)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        // closing discards the unsaved schedule changes
                        if (repeatOpen) {
                          setRepeat(scheduleDraft(template!.recurrence))
                          setRepeatPerson(template!.assigned_to ?? '')
                        }
                        setRepeatOpen(!repeatOpen)
                      }}
                      className="rounded-[10px] border border-brand bg-white px-3 py-1.5 text-xs font-semibold text-brand-dark"
                    >
                      {repeatOpen ? 'Keep as it was' : 'Change days & times'}
                    </button>
                  </div>
                  {!repeatOpen && (
                    <div className="mt-1.5 text-[11px] text-muted">
                      The due date above moves this one task. The days and times it comes back on are changed here.
                    </div>
                  )}
                  {repeatOpen && (
                    <div className="mt-3 flex flex-col gap-3">
                      <div className="rounded-lg bg-warn-soft px-3 py-2 text-[11.5px] font-medium text-amber">
                        This changes the repeating schedule “{template!.title}”
                        {templateStoreCount > 1
                          ? ` at all ${templateStoreCount} of its stores`
                          : templateStoreCount === 0
                            ? ' at every store'
                            : ''}
                        : every task it creates from now on, not this one. Tasks already created keep their dates.
                      </div>
                      <ScheduleEditor
                        value={repeat}
                        onChange={setRepeat}
                        freqs={REPEAT_FREQS}
                        personAssigned={!!repeatPerson}
                        onceHint=""
                      >
                        {repeat.freq === 'none' && (
                          <div className="mt-0.5 rounded-lg border border-line bg-white px-3 py-2 text-[11.5px] text-slate">
                            No schedule = it stops repeating. The template stays in Admin → Templates for Run now.
                          </div>
                        )}
                      </ScheduleEditor>
                      {repeat.freq !== 'none' && (
                        <div>
                          <div className="mb-1 text-[11px] font-semibold text-slate">Who gets it each time</div>
                          <PersonPicker
                            value={repeatPerson}
                            onChange={setRepeatPerson}
                            storeIds={template!.store_ids ?? []}
                            roleId={draft.roleId}
                            emptyLabel={draft.roleId ? 'Anyone with the role above' : 'Anyone at the store'}
                          />
                          <div className="mt-1 text-[11px] text-muted">
                            {repeatPerson
                              ? 'Every future task goes to this person only. Days they are off: leave those days out above.'
                              : 'Pick a person to make every future task theirs.'}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-ink/20 bg-canvas p-3 text-[11.5px] text-slate">
                  This task does not repeat, so there are no days to set. For a task that comes back on chosen days,
                  use <b>New task</b> and pick Daily or Weekly under Schedule.
                </div>
              )}
              </>
            }
          />
          {!locked && !draft.isTempLog && removedWithProgress > 0 && (
            <div className="rounded-xl bg-warn-soft p-3 text-[11.5px] font-medium text-amber">
              {removedWithProgress} removed item{removedWithProgress === 1 ? ' has' : 's have'} already been ticked or
              photographed by staff. Saving deletes that progress.
            </div>
          )}
          {task.status === 'missed' && (
            <div
              className="rounded-xl border border-dashed p-3 text-[11.5px] text-slate"
              style={{ borderColor: 'rgba(245,158,11,.4)', background: 'rgba(254,243,226,.6)' }}
            >
              This task is marked <b>Missed</b>. Saving keeps that status — use <b>Reopen</b> in the list to put it back
              in front of staff.
            </div>
          )}
        </div>

        <div className="flex gap-2.5 border-t border-line px-6 py-4">
          <button onClick={onClose} className="flex-1 rounded-xl border border-ink/15 bg-white p-3 text-[13.5px] font-semibold text-slate">
            Cancel
          </button>
          <button
            onClick={save}
            disabled={saving}
            className="flex flex-[2] items-center justify-center gap-2 rounded-xl bg-brand p-3 text-[13.5px] font-bold text-white disabled:opacity-60"
          >
            <Check size={15} weight="bold" /> {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </div>
    </div>
  )
}
