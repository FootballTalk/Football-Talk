create table public.matchday_updates (
  update_key text primary key,
  match_date date not null,
  competition text not null,
  stage text not null check (stage in ('fixtures', 'half-time', 'full-time')),
  lines text[] not null check (cardinality(lines) between 1 and 100),
  published_at timestamptz not null default now()
);

create index matchday_updates_recent
  on public.matchday_updates (match_date desc, published_at desc);

alter table public.matchday_updates enable row level security;
revoke all on public.matchday_updates from public, anon, authenticated;
grant select on public.matchday_updates to anon, authenticated;
create policy matchday_updates_read on public.matchday_updates for select to anon, authenticated
  using (match_date between (now() at time zone 'Europe/London')::date - 1
                        and (now() at time zone 'Europe/London')::date + 1);

create function public.ft_publish_matchday_update(
  p_secret text, p_key text, p_match_date date, p_competition text, p_stage text, p_lines text[]
)
returns boolean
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

  insert into public.matchday_updates (update_key, match_date, competition, stage, lines)
  values (p_key, p_match_date, p_competition, p_stage, p_lines)
  on conflict (update_key) do nothing;
  return found;
end;
$function$;

revoke all on function public.ft_publish_matchday_update(text, text, date, text, text, text[]) from public, anon, authenticated;
grant execute on function public.ft_publish_matchday_update(text, text, date, text, text, text[]) to anon;
notify pgrst, 'reload schema';
