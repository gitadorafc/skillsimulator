-- v55: データベースの効率化(表示内容・データは変えない)
--
-- 1) 曲一覧の取得(1,000件ずつのページ取得)を、専用インデックスだけで読めるようにする
-- 2) ユーザー一覧の集計を、曲名の文字列ではなく番号と整数で行う(結果は同じ)
-- 3) 集計がディスクに書き出されないよう、集計関数2つだけ作業メモリを増やす
-- 4) 使われていない・重複しているインデックスを削除する
--
-- 元に戻す場合は v55_performance_rollback.sql を実行する。

begin;
set local lock_timeout = '5s';

create index if not exists songs_version_catalog_idx
  on public.songs (version_id, id)
  include (title, part, level, initial_group, official_order, is_hot);

create or replace function public.list_user_summaries(
  p_search text default ''::text,
  p_instrument text default 'GF'::text,
  p_version_id uuid default null::uuid
)
returns table(user_id uuid, username text, gf_skill numeric, dm_skill numeric, last_recorded_at timestamp with time zone, is_favorite boolean, is_self boolean)
language sql
stable security definer
set search_path to ''
set work_mem to '16MB'
as $function$
with target_version as materialized (
  select coalesce(
    p_version_id,
    (select gv.id
     from public.game_versions gv
     where gv.is_current = true
     order by gv.sort_order desc
     limit 1)
  ) as id
),
-- 曲名の判定と番号付けは、スコアごとではなく譜面ごとに1回だけ行う。
version_songs as materialized (
  select
    s.id,
    s.is_hot,
    (s.level * 100)::int as level_cents,
    s.part like '%-D' as is_dm,
    dense_rank() over (order by s.title collate "C")::int as title_no,
    s.title !~* '\(CLASSIC\)[[:space:]]*$' as counts_for_skill
  from public.songs s
  where s.version_id = (select id from target_version)
),
-- level と達成率は小数2桁なので、level * 20 * 達成率 / 100 の小数2桁切り捨ては
-- 整数の (level_cents * rate_cents / 500) と一致する。
scored as materialized (
  select
    us.user_id,
    vs.title_no,
    vs.is_hot,
    vs.is_dm,
    vs.counts_for_skill,
    vs.level_cents * (us.achievement_rate * 100)::int / 500 as skill_cents,
    us.updated_at
  from public.user_scores us
  join version_songs vs on vs.id = us.song_id
),
best_title as (
  select user_id, is_dm, is_hot, title_no, max(skill_cents) as skill_cents
  from scored
  where counts_for_skill
  group by user_id, is_dm, is_hot, title_no
),
ranked as (
  select user_id, is_dm, skill_cents,
    row_number() over (
      partition by user_id, is_dm, is_hot
      order by skill_cents desc
    ) as type_rank
  from best_title
),
totals as (
  select
    user_id,
    coalesce(sum(skill_cents) filter (where not is_dm), 0) as gf_cents,
    coalesce(sum(skill_cents) filter (where is_dm), 0) as dm_cents
  from ranked
  where type_rank <= 25
  group by user_id
),
last_records as (
  select r.user_id, max(r.updated_at) as last_recorded_at
  from (
    select user_id, updated_at from scored
    union all
    select us.user_id, us.updated_at
    from public.song_requests sr
    join public.user_scores us on us.song_request_id = sr.id
    where us.song_id is null
      and sr.version_id = (select id from target_version)
  ) r
  group by r.user_id
)
select
  p.id,
  p.username,
  round(coalesce(t.gf_cents, 0) / 100.0, 2),
  round(coalesce(t.dm_cents, 0) / 100.0, 2),
  lr.last_recorded_at,
  exists (
    select 1
    from public.user_favorites f
    where f.user_id = (select auth.uid())
      and f.favorite_user_id = p.id
      and f.instrument = case
        when upper(coalesce(p_instrument, 'GF')) = 'DM' then 'DM'
        else 'GF'
      end
  ) as is_favorite,
  p.id = (select auth.uid()) as is_self
from public.profiles p
left join totals t on t.user_id = p.id
left join last_records lr on lr.user_id = p.id
where p.username <> 'admin'
  and (
    coalesce(p_search, '') = ''
    or p.username like '%' || p_search || '%'
  )
order by coalesce(t.gf_cents, 0) desc, p.username;
$function$;

alter function public.get_skill_target_rankings(text, uuid, numeric, numeric)
  set work_mem to '16MB';

-- songs_version_title_part_key(一意制約)と同じ列のため不要
drop index if exists public.songs_version_title_part_idx;
-- 使用実績なし(songs_is_hot_idx は songs_version_hot_idx で代用できる)
drop index if exists public.songs_version_initial_order_idx;
drop index if exists public.songs_is_hot_idx;
drop index if exists public.user_activity_days_date_idx;

commit;
