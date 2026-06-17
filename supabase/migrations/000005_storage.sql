insert into storage.buckets (id, name, public)
values ('experience-videos', 'experience-videos', false)
on conflict (id) do nothing;

drop policy if exists "Organization members can read signed assets" on storage.objects;
create policy "Organization members can read signed assets"
on storage.objects
for select
to authenticated
using (bucket_id = 'experience-videos');

-- TODO: tighten object path authorization once the owned dashboard upload flow
-- and org path conventions are ported from poetics-pods.