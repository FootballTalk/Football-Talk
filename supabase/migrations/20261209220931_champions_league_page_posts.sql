create table private.champions_league_page_posts (
  post_key text primary key,
  buffer_post_id text,
  claimed_at timestamptz not null default now()
);
alter table private.champions_league_page_posts enable row level security;
revoke all on private.champions_league_page_posts from public, anon, authenticated;

create function public.ft_champions_league_page_post(
  p_secret text, p_key text, p_action text, p_buffer_id text default null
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

  if p_key is null or p_key !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}:(fixtures|full-time|half-time:[0-9]{10})$' then
    raise exception 'Invalid post key' using errcode = '22023';
  end if;

  case p_action
    when 'claim' then
      insert into private.champions_league_page_posts (post_key)
      values (p_key) on conflict (post_key) do nothing;
    when 'posted' then
      if nullif(btrim(p_buffer_id), '') is null then
        raise exception 'Buffer post ID required' using errcode = '22023';
      end if;
      update private.champions_league_page_posts
      set buffer_post_id = p_buffer_id
      where post_key = p_key and buffer_post_id is null;
    when 'release' then
      delete from private.champions_league_page_posts
      where post_key = p_key and buffer_post_id is null;
    else
      raise exception 'Invalid post action' using errcode = '22023';
  end case;

  return found;
end;
$function$;

revoke all on function public.ft_champions_league_page_post(text, text, text, text) from public, anon, authenticated;
grant execute on function public.ft_champions_league_page_post(text, text, text, text) to anon;
notify pgrst, 'reload schema';
