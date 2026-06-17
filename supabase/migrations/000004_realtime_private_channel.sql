alter table realtime.messages enable row level security;

drop policy if exists "Pods live channel receive" on realtime.messages;
drop policy if exists "Pods live channel send" on realtime.messages;

create policy "Pods live channel receive"
on realtime.messages
for select
to authenticated
using (
  realtime.topic() like 'pods:%'
  and (
    public.is_org_member(auth.uid(), nullif(substring(realtime.topic() from 6), '')::uuid)
    or (auth.jwt() -> 'app_metadata' ->> 'organization_id') = substring(realtime.topic() from 6)
  )
);

create policy "Pods live channel send"
on realtime.messages
for insert
to authenticated
with check (
  realtime.topic() like 'pods:%'
  and (
    public.is_org_member(auth.uid(), nullif(substring(realtime.topic() from 6), '')::uuid)
    or (auth.jwt() -> 'app_metadata' ->> 'organization_id') = substring(realtime.topic() from 6)
  )
);