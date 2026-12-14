create table public.facebook_news_stories (
  id text primary key check (id ~ '^[a-f0-9]{24}$'),
  story jsonb not null
);

alter table public.facebook_news_stories enable row level security;
revoke all on public.facebook_news_stories from public, anon, authenticated;
grant select on public.facebook_news_stories to anon, authenticated;
create policy facebook_news_stories_read on public.facebook_news_stories
  for select to anon, authenticated using (true);

create function public.ft_archive_facebook_news(p_secret text, p_stories jsonb)
returns integer
language plpgsql
security definer
set search_path = pg_catalog
as $function$
begin
  if p_secret is null or not exists (
    select 1 from private.newsletter_dispatch_config
    where singleton and secret_hash = encode(extensions.digest(convert_to(p_secret, 'UTF8'), 'sha256'), 'hex')
  ) then
    raise exception 'Unauthorized' using errcode = '42501';
  end if;

  if p_stories is null or jsonb_typeof(p_stories) <> 'array' or jsonb_array_length(p_stories) not between 1 and 5 then
    raise exception 'Expected one to five stories' using errcode = '22023';
  end if;

  insert into public.facebook_news_stories (id, story)
    select id, story from jsonb_to_recordset(p_stories) as item(id text, story jsonb)
    on conflict (id) do update set story = excluded.story;

  return jsonb_array_length(p_stories);
end;
$function$;

revoke all on function public.ft_archive_facebook_news(text, jsonb) from public, anon, authenticated;
grant execute on function public.ft_archive_facebook_news(text, jsonb) to anon;
notify pgrst, 'reload schema';
