-- v55_performance.sql を適用する前の状態に戻す。

begin;
set local lock_timeout = '5s';

create index if not exists songs_version_title_part_idx on public.songs using btree (version_id, title, part);
create index if not exists songs_version_initial_order_idx on public.songs using btree (version_id, initial_group, official_order, title);
create index if not exists songs_is_hot_idx on public.songs using btree (is_hot);
create index if not exists user_activity_days_date_idx on public.user_activity_days using btree (activity_date desc, user_id);
drop index if exists public.songs_version_catalog_idx;

alter function public.get_skill_target_rankings(text, uuid, numeric, numeric) reset work_mem;

CREATE OR REPLACE FUNCTION public.list_user_summaries(p_search text DEFAULT ''::text, p_instrument text DEFAULT 'GF'::text, p_version_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(user_id uuid, username text, gf_skill numeric, dm_skill numeric, last_recorded_at timestamp with time zone, is_favorite boolean, is_self boolean)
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
    us.user_id,
    s.title,
    s.is_hot,
    case when s.part like '%-D' then 'DM' else 'GF' end as instrument,
    trunc((s.level * 20 * us.achievement_rate / 100.0)::numeric, 2) as skill,
    us.updated_at
  from public.user_scores us
  join public.songs s on s.id = us.song_id
  cross join target_version tv
  where s.version_id = tv.id
    and s.title !~* '\(CLASSIC\)[[:space:]]*$'
),
best_part as (
  select *,
    row_number() over (
      partition by user_id, instrument, title
      order by skill desc, updated_at desc
    ) as title_rank
  from scored
),
type_ranked as (
  select *,
    row_number() over (
      partition by user_id, instrument, is_hot
      order by skill desc, title
    ) as type_rank
  from best_part
  where title_rank = 1
),
totals as (
  select
    user_id,
    coalesce(sum(skill) filter (
      where instrument = 'GF' and type_rank <= 25
    ), 0)::numeric as gf_skill,
    coalesce(sum(skill) filter (
      where instrument = 'DM' and type_rank <= 25
    ), 0)::numeric as dm_skill
  from type_ranked
  group by user_id
),
last_records as (
  select
    us.user_id,
    max(us.updated_at) as last_recorded_at
  from public.user_scores us
  left join public.songs s on s.id = us.song_id
  left join public.song_requests sr on sr.id = us.song_request_id
  cross join target_version tv
  where coalesce(s.version_id, sr.version_id) = tv.id
  group by us.user_id
)
select
  p.id,
  p.username,
  coalesce(t.gf_skill, 0)::numeric,
  coalesce(t.dm_skill, 0)::numeric,
  lr.last_recorded_at,
  exists (
    select 1
    from public.user_favorites f
    where f.user_id = auth.uid()
      and f.favorite_user_id = p.id
      and f.instrument = case
        when upper(coalesce(p_instrument,'GF')) = 'DM' then 'DM'
        else 'GF'
      end
  ) as is_favorite,
  p.id = auth.uid() as is_self
from public.profiles p
left join totals t on t.user_id = p.id
left join last_records lr on lr.user_id = p.id
where p.username <> 'admin'
  and (
    coalesce(p_search,'') = ''
    or p.username like '%' || p_search || '%'
  )
order by coalesce(t.gf_skill,0) desc, p.username;
$function$

;

commit;
