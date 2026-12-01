-- ============================================================================
-- ChatPad Desktop Renderer OTA Storage Bucket
-- Stores Ed25519-signed Vite renderer bundles so UI/logic updates do not
-- require rebuilding or reinstalling the 82 MB Windows .exe binary.
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit)
values ('desktop-ota', 'desktop-ota', true, 52428800)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'ChatPad Desktop OTA Public Read'
  ) then
    create policy "ChatPad Desktop OTA Public Read"
      on storage.objects for select
      using (bucket_id = 'desktop-ota');
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'ChatPad Desktop OTA Upload'
  ) then
    create policy "ChatPad Desktop OTA Upload"
      on storage.objects for insert
      with check (bucket_id = 'desktop-ota');
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'ChatPad Desktop OTA Overwrite'
  ) then
    create policy "ChatPad Desktop OTA Overwrite"
      on storage.objects for update
      using (bucket_id = 'desktop-ota')
      with check (bucket_id = 'desktop-ota');
  end if;
end $$;
