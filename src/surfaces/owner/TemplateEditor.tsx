import { useState } from 'react'
import { Check, X } from '@phosphor-icons/react'
import { useAuth } from '../../auth/AuthProvider'
import { useToast } from '../../components/Toast'
import { recurrenceSummary, useSaveTemplate, type TaskTemplate } from '../../data/admin'
import PersonPicker from '../../components/PersonPicker'
import ScheduleEditor, { buildRecurrence, scheduleDraft } from '../../components/ScheduleEditor'
import TaskFormFields, {
  emptyTaskDraft,
  formLabel as label,
  taskDraftColumns,
  taskDraftFrom,
  type TaskDraft,
} from '../../components/TaskFormFields'

/**
 * New / edit template. The work itself (title, role, instructions, category, priority, review,
 * evidence, geofence, checklist) is the shared TaskFormFields — the same fields the New task and
 * Edit task forms show. Only the store scope and the recurring schedule are specific to templates.
 */
export default function TemplateEditor({
  template,
  onClose,
}: {
  template: TaskTemplate | null
  onClose: () => void
}) {
  const { stores } = useAuth()
  const toast = useToast()
  const save = useSaveTemplate()

  const [draft, setDraft] = useState<TaskDraft>(() =>
    template ? taskDraftFrom(template) : emptyTaskDraft('daily'),
  )
  const patch = (p: Partial<TaskDraft>) => setDraft((d) => ({ ...d, ...p }))
  // store scope: [] = chain-wide, otherwise the checked store ids
  const [storeIds, setStoreIds] = useState<string[]>(
    template?.store_ids?.length
      ? template.store_ids
      : template?.store_id
        ? [template.store_id]
        : [],
  )
  const chainWide = storeIds.length === 0
  const toggleStore = (id: string) =>
    setStoreIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  const [schedule, setSchedule] = useState(() => scheduleDraft(template?.recurrence))
  const [assignee, setAssignee] = useState<string>(template?.assigned_to ?? '')

  const doSave = () => {
    if (schedule.freq === 'once' && !schedule.onceDue) {
      toast('Pick a due date & time for the one-off task, or choose “No schedule”.', 'error')
      return
    }
    const cols = taskDraftColumns(draft, 'Untitled template')
    save.mutate(
      {
        id: template?.id,
        ...cols,
        store_ids: chainWide ? null : storeIds,
        // a named person gets every task, so the rota has nobody to pick
        recurrence: buildRecurrence(assignee ? { ...schedule, assignOnShift: false } : schedule),
        assigned_to: assignee || null,
      },
      {
        onSuccess: () => {
          toast(
            schedule.freq === 'once'
              ? `Template “${cols.title}” saved — the one-off task appears for staff within a minute`
              : `Template “${cols.title}” saved — the scheduler picks it up within a minute`,
          )
          onClose()
        },
        onError: (e) => toast(e.message, 'error'),
      },
    )
  }

  const storeBox = (on: boolean) =>
    `flex cursor-pointer items-center gap-2 rounded-[10px] border px-3 py-2 text-xs font-semibold ${
      on ? 'border-brand bg-brand-tint text-brand-dark' : 'border-ink/15 bg-white text-slate'
    }`

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-navy/50 p-3 sm:p-6">
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-[680px] max-w-full animate-fade flex-col overflow-hidden rounded-[20px] bg-white shadow-[0_30px_80px_rgba(0,0,0,.3)]"
      >
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div>
            <h3 className="font-display text-[17px] font-bold">
              {template ? 'Edit template' : 'New template'}
            </h3>
            <div className="text-xs text-muted">{recurrenceSummary(buildRecurrence(schedule))}</div>
          </div>
          <button onClick={onClose} className="p-1 text-muted">
            <X size={20} />
          </button>
        </div>

        <div className="flex flex-col gap-4 overflow-y-auto px-6 py-5">
          <TaskFormFields
            draft={draft}
            onChange={patch}
            tempItemsNote=" Existing checklist items will be dropped when you save."
            stores={
              <div>
                <label className={label}>Store scope</label>
                <div className="flex flex-wrap gap-2">
                  <label className={storeBox(chainWide)}>
                    <input
                      type="checkbox"
                      checked={chainWide}
                      onChange={() => setStoreIds([])}
                      className="accent-[#FF5A2D]"
                    />
                    All stores (chain-wide)
                  </label>
                  {stores.map((s) => {
                    const on = storeIds.includes(s.id)
                    return (
                      <label key={s.id} className={storeBox(on)}>
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => toggleStore(s.id)}
                          className="accent-[#FF5A2D]"
                        />
                        {s.name}
                      </label>
                    )
                  })}
                </div>
                <div className="mt-1.5 text-[11px] text-muted">
                  {chainWide
                    ? 'Scheduled at every store, including any added later.'
                    : `Scheduled at ${storeIds.length} of ${stores.length} stores. Untick all to make it chain-wide.`}
                </div>
              </div>
            }
            person={
              <div>
                <label className={label}>Assign to a person (optional)</label>
                <PersonPicker
                  value={assignee}
                  onChange={setAssignee}
                  storeIds={storeIds}
                  roleId={draft.roleId}
                  emptyLabel={draft.roleId ? 'Anyone with the role above' : 'Anyone at the store'}
                />
                <div className="mt-1.5 text-[11px] text-muted">
                  {assignee
                    ? 'Every task this template creates goes to this person only, and they are notified each time. Days they are off: leave those days out of the schedule below.'
                    : 'Pick a person to make every task from this template theirs.'}
                </div>
              </div>
            }
            schedule={
              <div>
                <label className={label}>Schedule</label>
                <ScheduleEditor
                  value={schedule}
                  onChange={setSchedule}
                  personAssigned={!!assignee}
                  onceHint="Creates this task once, for every store in scope, as soon as you save. Staff see it under its due date; it does not repeat."
                >
                  {schedule.freq === 'once' && template?.recurrence?.freq === 'once' && (
                    <div className="mt-2.5 rounded-lg border border-line bg-white px-3 py-2 text-[11.5px] text-slate">
                      Changing the date re-times the task if it is still open. A completed one-off does not run again —
                      use <b>Run now</b> or the dashboard <b>New task</b> button for a repeat.
                    </div>
                  )}
                </ScheduleEditor>
              </div>
            }
          />
        </div>

        <div className="flex gap-2.5 border-t border-line px-6 py-4">
          <button onClick={onClose} className="flex-1 rounded-xl border border-ink/15 bg-white p-3 text-[13.5px] font-semibold text-slate">
            Cancel
          </button>
          <button
            onClick={doSave}
            disabled={save.isPending}
            className="flex flex-[2] items-center justify-center gap-2 rounded-xl bg-brand p-3 text-[13.5px] font-semibold text-white disabled:opacity-60"
          >
            <Check size={15} weight="bold" /> Save template
          </button>
        </div>
      </div>
    </div>
  )
}
