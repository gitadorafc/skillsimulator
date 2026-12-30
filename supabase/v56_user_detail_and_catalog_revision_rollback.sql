-- v56 を適用する前の状態に戻す。先にサイトを 4.37.96 に戻すこと。

begin;
set local lock_timeout = '5s';

drop function if exists public.get_user_skill_targets(uuid, text, uuid);
drop function if exists public.get_public_user_registered_scores(uuid, text, uuid);

CREATE OR REPLACE FUNCTION public.get_user_skill_targets(p_user_id uuid, p_instrument text DEFAULT 'GF'::text, p_version_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(score_id uuid, song_id uuid, is_hot boolean, title text, part text, level numeric, achievement_rate numeric, skill numeric, fc text, play_option text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
with target_version as (
  select coalesce(
    p_version_id,
    (select gv.id
     from public.game_versions gv
     where gv.is_current = true
     order by gv.sort_order desc
     limit 1)
  ) as id
),
scored as (
  select
    us.id as score_id,
    us.song_id,
    s.is_hot,
    s.title,
    s.part,
    s.level,
    s.official_order,
    us.achievement_rate,
    trunc((s.level * 20 * us.achievement_rate / 100.0)::numeric, 2) as skill,
    us.fc,
    us.play_option,
    us.updated_at
  from public.user_scores us
  join public.songs s on s.id = us.song_id
  cross join target_version tv
  where us.user_id = p_user_id
    and s.version_id = tv.id
    and s.title !~* '\(CLASSIC\)[[:space:]]*$'
    and (
      (upper(coalesce(p_instrument,'GF')) = 'DM' and s.part like '%-D')
      or
      (upper(coalesce(p_instrument,'GF')) <> 'DM' and (s.part like '%-G' or s.part like '%-B'))
    )
),
ranked as (
  select *,
    row_number() over(
      partition by title
      order by skill desc, level desc, official_order asc nulls last, updated_at desc, song_id
    ) as title_rank
  from scored
)
select
  score_id, song_id, is_hot, title, part, level,
  achievement_rate, skill, fc, play_option
from ranked
where title_rank = 1
order by skill desc, level desc, official_order asc nulls last, title collate "C", song_id;
$function$;

CREATE OR REPLACE FUNCTION public.get_public_user_registered_scores(p_user_id uuid, p_instrument text DEFAULT 'GF'::text, p_version_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(score_id uuid, song_id uuid, is_hot boolean, title text, part text, level numeric, achievement_rate numeric, skill numeric, fc text, play_option text, updated_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
with target_version as (
  select coalesce(
    p_version_id,
    (
      select gv.id
      from public.game_versions gv
      where gv.is_current = true
      order by gv.sort_order desc
      limit 1
    )
  ) as id
),
permission as (
  select
    (
      p_user_id = auth.uid()
      or coalesce(p.registration_public, false)
    ) as allowed
  from public.profiles p
  where p.id = p_user_id
),
rows as (
  select
    us.id as score_id,
    us.song_id,
    s.is_hot,
    s.title,
    s.part,
    s.level,
    us.achievement_rate,
    trunc((s.level * 20 * us.achievement_rate / 100.0)::numeric, 2) as skill,
    us.fc,
    us.play_option,
    us.updated_at
  from public.user_scores us
  join public.songs s on s.id = us.song_id
  cross join target_version tv
  where us.user_id = p_user_id
    and s.version_id = tv.id
    and (
      (upper(coalesce(p_instrument,'GF')) = 'DM' and s.part like '%-D')
      or
      (upper(coalesce(p_instrument,'GF')) <> 'DM' and (s.part like '%-G' or s.part like '%-B'))
    )
)
select
  r.score_id,
  r.song_id,
  r.is_hot,
  r.title,
  r.part,
  r.level,
  r.achievement_rate,
  r.skill,
  r.fc,
  r.play_option,
  r.updated_at
from rows r
where exists (select 1 from permission p where p.allowed)
order by r.skill desc, r.updated_at desc, r.title;
$function$;

revoke all on function public.get_user_skill_targets(uuid, text, uuid) from public, anon;
grant execute on function public.get_user_skill_targets(uuid, text, uuid) to authenticated, service_role;
revoke all on function public.get_public_user_registered_scores(uuid, text, uuid) from public, anon;
grant execute on function public.get_public_user_registered_scores(uuid, text, uuid) to authenticated, service_role;

drop function if exists public.get_song_catalog_revision(uuid);

notify pgrst, 'reload schema';

commit;
