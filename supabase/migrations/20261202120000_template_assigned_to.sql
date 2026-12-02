-- Give a repeating template to one person.
--
--   task_templates.assigned_to   the member every task this template generates goes to;
--                                null = whoever the role / rota rules pick (as before)
--
-- Until now only a single task could name a person, so a repeating job for one member of staff
-- (e.g. "Vithusha patrols the shelves daily except Wednesday") came out unassigned every day.
-- No change to scheduler_tick(): the insert triggers below fill the person in.

alter table public.task_templates
  add column if not exists assigned_to uuid references public.profiles(id) on delete set null;

-- Scheduler-generated tasks (generated_key set) take the template's role and, when nobody was
-- picked from the rota, the template's person. The person must still be active and work at the
-- task's store (owners and managers cover every store); otherwise the task stays open to the
-- role / store as before. Tasks created from the app send their own values.
create or replace function app.inherit_template_defaults()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.requires_approval is null then
    if new.template_id is not null then
      select coalesce(t.requires_approval, true) into new.requires_approval
        from task_templates t where t.id = new.template_id;
    end if;
    new.requires_approval := coalesce(new.requires_approval, true);
  end if;
  if new.assigned_role_id is null and new.generated_key is not null and new.template_id is not null then
    select t.assigned_role_id into new.assigned_role_id
      from task_templates t where t.id = new.template_id;
  end if;
  if new.assigned_to is null and new.generated_key is not null and new.template_id is not null then
    select p.id into new.assigned_to
      from task_templates t
      join profiles p on p.id = t.assigned_to
     where t.id = new.template_id
       and p.deactivated_at is null
       and (p.role in ('owner', 'manager')
            or exists (select 1 from user_store_roles u
                        where u.user_id = p.id and u.store_id = new.store_id));
  end if;
  return new;
end $function$;

-- Tell the person when one of their repeating tasks is created. AFTER INSERT fires only for rows
-- that were really inserted (the scheduler retries every minute with ON CONFLICT DO NOTHING).
-- Rota-assigned templates are skipped: the scheduler already notifies whoever it picked.
create or replace function app.notify_template_assignee()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  tpl record;
  tz text;
begin
  if new.assigned_to is null or new.generated_key is null or new.template_id is null then
    return new;
  end if;
  select t.assigned_to, t.recurrence into tpl from task_templates t where t.id = new.template_id;
  if tpl.assigned_to is distinct from new.assigned_to
     or coalesce(tpl.recurrence->>'assign_on_shift', '') = 'true' then
    return new;
  end if;
  select coalesce(s.timezone, 'Europe/London') into tz from stores s where s.id = new.store_id;
  tz := coalesce(tz, 'Europe/London');
  insert into notifications (org_id, user_id, type, title, body, deep_link, icon)
  values (new.org_id, new.assigned_to, 'assigned', 'Assigned to you: ' || new.title,
    case when new.due_at is null then null
         else 'Due ' || to_char(new.due_at at time zone tz, 'Dy DD Mon HH24:MI') end,
    '/staff/tasks', 'clipboard-text');
  return new;
end $function$;

drop trigger if exists trg_notify_template_assignee on public.task_instances;
create trigger trg_notify_template_assignee
  after insert on public.task_instances
  for each row
  execute function app.notify_template_assignee();

-- Changing a template's person moves its still-open generated tasks that were with the previous
-- person (or with nobody), so the change shows on staff phones straight away. Tasks someone
-- re-assigned by hand to a third person are left alone.
create or replace function app.sync_template_assignee()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  update task_instances
     set assigned_to = new.assigned_to
   where template_id = new.id
     and generated_key is not null
     and status in ('scheduled','assigned','in_progress','rejected')
     and assigned_to is not distinct from old.assigned_to;
  return new;
end $function$;

drop trigger if exists trg_sync_template_assignee on public.task_templates;
create trigger trg_sync_template_assignee
  after update of assigned_to on public.task_templates
  for each row
  when (old.assigned_to is distinct from new.assigned_to)
  execute function app.sync_template_assignee();
