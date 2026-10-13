-- Operator scheduling shares the allocator's event lock. A rejected move must
-- leave the original row/id/price intact; occupied destinations are not swaps.
alter table public.timeslot_assignments add column revision bigint not null default 1;

create function public.bump_assignment_revision()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  new.revision := old.revision + 1;
  return new;
end;
$$;
revoke all on function public.bump_assignment_revision() from public, anon, authenticated;
create trigger bump_assignment_revision before update on public.timeslot_assignments
for each row execute function public.bump_assignment_revision();

-- Keep member SELECT policies. Station operators may view the schedule but
-- cannot mutate it, including by bypassing the dashboard and writing directly.
drop policy "Organization members can manage reservations" on public.timeslot_reservations;
create policy "Organization admins can manage reservations" on public.timeslot_reservations
for all to authenticated using (public.is_org_admin_or_above(auth.uid(), organization_id))
with check (public.is_org_admin_or_above(auth.uid(), organization_id));
drop policy "Organization members can manage assignments" on public.timeslot_assignments;
create policy "Organization admins can manage assignments" on public.timeslot_assignments
for all to authenticated using (public.is_org_admin_or_above(auth.uid(), organization_id))
with check (public.is_org_admin_or_above(auth.uid(), organization_id));
drop policy "Organization members can manage blocked slots" on public.timeslot_blocked_slots;
create policy "Organization admins can manage blocked slots" on public.timeslot_blocked_slots
for all to authenticated using (public.is_org_admin_or_above(auth.uid(), organization_id))
with check (public.is_org_admin_or_above(auth.uid(), organization_id));

create function public.set_schedule_assignment(
  p_organization_id uuid, p_event_id uuid, p_reservation_id uuid,
  p_from_pod_id uuid, p_to_pod_id uuid, p_timeslot text,
  p_expected_id uuid, p_expected_revision bigint
) returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare current_assignment public.timeslot_assignments%rowtype; result public.timeslot_assignments%rowtype;
begin
  if auth.uid() is null or not public.is_org_admin_or_above(auth.uid(), p_organization_id) then
    raise exception 'Only organization admins can edit scheduling' using errcode = '42501';
  end if;
  if not exists(select 1 from public.timeslot_events where id=p_event_id and organization_id=p_organization_id)
    or not exists(select 1 from public.pods where id=p_from_pod_id and organization_id=p_organization_id)
    or not exists(select 1 from public.pods where id=p_to_pod_id and organization_id=p_organization_id) then
    raise exception 'Invalid scheduling scope' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('booking:' || p_organization_id || ':' || p_event_id, 0));
  perform 1 from public.timeslot_reservations where id=p_reservation_id
    and event_id=p_event_id and organization_id=p_organization_id for key share;
  if not found then raise exception 'Reservation no longer available' using errcode = '40001'; end if;
  if (select count(*) from public.timeslot_assignments where reservation_id=p_reservation_id
    and pod_id=p_from_pod_id and event_id=p_event_id and organization_id=p_organization_id) > 1 then
    raise exception 'Multiple source assignments require review' using errcode = '40001';
  end if;
  select * into current_assignment from public.timeslot_assignments where reservation_id=p_reservation_id
    and pod_id=p_from_pod_id and event_id=p_event_id and organization_id=p_organization_id for update;
  if current_assignment.id is distinct from p_expected_id
    or current_assignment.revision is distinct from p_expected_revision then
    raise exception 'Schedule changed; refresh before retrying' using errcode = '40001';
  end if;
  if current_assignment.id is null and (p_from_pod_id <> p_to_pod_id or p_timeslot is null) then
    raise exception 'Source assignment no longer available' using errcode = '40001';
  end if;
  if p_timeslot is null then
    delete from public.timeslot_assignments where id=current_assignment.id
      and event_id=p_event_id and organization_id=p_organization_id;
    return null;
  end if;
  if length(trim(p_timeslot)) = 0 then raise exception 'Timeslot is required' using errcode = '22023'; end if;
  if exists(select 1 from public.timeslot_assignments where reservation_id=p_reservation_id
    and pod_id=p_to_pod_id and event_id=p_event_id and organization_id=p_organization_id
    and id is distinct from current_assignment.id) then
    raise exception 'Reservation already assigned to target pod' using errcode = '23505';
  end if;
  if current_assignment.id is null then
    insert into public.timeslot_assignments(organization_id,event_id,reservation_id,pod_id,timeslot)
      values(p_organization_id,p_event_id,p_reservation_id,p_to_pod_id,p_timeslot) returning * into result;
  else
    -- Capacity and tenant triggers run on this single UPDATE. Any rejection rolls
    -- back the statement/transaction, including the revision bump.
    update public.timeslot_assignments set pod_id=p_to_pod_id, timeslot=p_timeslot
      where id=current_assignment.id and event_id=p_event_id and organization_id=p_organization_id
      returning * into result;
  end if;
  return to_jsonb(result);
end;
$$;
revoke all on function public.set_schedule_assignment(uuid,uuid,uuid,uuid,uuid,text,uuid,bigint) from public, anon;
grant execute on function public.set_schedule_assignment(uuid,uuid,uuid,uuid,uuid,text,uuid,bigint) to authenticated;

create function public.clear_event_schedule(p_organization_id uuid, p_event_id uuid)
returns void language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.is_org_admin_or_above(auth.uid(), p_organization_id)
    or not exists(select 1 from public.timeslot_events where id=p_event_id and organization_id=p_organization_id) then
    raise exception 'Only organization admins can clear scheduling' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('booking:' || p_organization_id || ':' || p_event_id, 0));
  delete from public.timeslot_assignments where event_id=p_event_id and organization_id=p_organization_id;
  delete from public.timeslot_reservations where event_id=p_event_id and organization_id=p_organization_id;
  delete from public.timeslot_blocked_slots where event_id=p_event_id and organization_id=p_organization_id;
end;
$$;
revoke all on function public.clear_event_schedule(uuid,uuid) from public, anon;
grant execute on function public.clear_event_schedule(uuid,uuid) to authenticated;
