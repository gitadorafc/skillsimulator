-- 曲名を1つ指定して、その曲がスキル対象（HOT・OTHERそれぞれ上位25曲）に入っているプレイヤーを返す。
-- 対象の選び方と同点時の順番は、ユーザー詳細画面（js/skill-targets.js）と同じ。
-- スキル対象はユーザー詳細で全員に公開済みの情報なので、対象外の登録曲は返さない。
-- 元に戻すとき: drop function public.get_skill_target_players(text, text, uuid);
begin;

create or replace function public.get_skill_target_players(
  p_title text,
  p_instrument text default 'GF',
  p_version_id uuid default null
)
returns table(
  user_id uuid,
  username text,
  part text,
  level numeric,
  achievement_rate numeric,
  skill numeric,
  fc text,
  play_option text,
  target_rank integer,
  is_hot boolean,
  total_skill numeric,
  is_self boolean
)
language sql
stable security definer
set search_path to ''
set work_mem to '16MB'
as $function$
with version_songs as materialized (
  select
    s.id, s.title, s.part, s.level, s.is_hot, s.official_order,
    (s.level * 100)::int as level_cents,
    dense_rank() over (order by s.title collate "C")::int as title_no,
    s.title = p_title as is_wanted
  from public.songs s
  where s.version_id = coalesce(
      p_version_id,
      (select gv.id from public.game_versions gv
       where gv.is_current = true order by gv.sort_order desc limit 1)
    )
    and s.title !~* '\(CLASSIC\)[[:space:]]*$'
    and case when upper(coalesce(p_instrument, 'GF')) = 'DM'
      then s.part like '%-D'
      else s.part like '%-G' or s.part like '%-B'
    end
),
-- その曲を登録している人だけを計算の対象にする。
candidates as materialized (
  select distinct us.user_id
  from public.user_scores us
  where us.song_id in (select vs.id from version_songs vs where vs.is_wanted)
    and not exists (
      select 1 from public.system_accounts sa
      where sa.user_id = us.user_id and sa.exclude_from_aggregates = true
    )
),
scored as (
  select
    us.user_id, us.id as score_id, vs.id as song_id,
    vs.title_no, vs.is_hot, vs.is_wanted, vs.level_cents, vs.official_order,
    -- list_user_summaries と同じ整数計算（level * 20 * 達成率 / 100 の小数2桁切り捨て）。
    vs.level_cents * (us.achievement_rate * 100)::int / 500 as skill_cents
  from public.user_scores us
  join candidates c on c.user_id = us.user_id
  join version_songs vs on vs.id = us.song_id
),
best_title as (
  select distinct on (sc.user_id, sc.title_no) sc.*
  from scored sc
  order by sc.user_id, sc.title_no, sc.skill_cents desc, sc.level_cents desc,
    sc.official_order asc nulls last, sc.song_id
),
ranked as (
  select b.*,
    row_number() over (
      partition by b.user_id, b.is_hot
      order by b.skill_cents desc, b.level_cents desc,
        b.official_order asc nulls last, b.title_no
    )::int as type_rank
  from best_title b
),
totals as (
  select r.user_id, sum(r.skill_cents) as total_cents
  from ranked r
  where r.type_rank <= 25
  group by r.user_id
)
select
  p.id, p.username, vs.part, vs.level, us.achievement_rate,
  round(r.skill_cents / 100.0, 2), us.fc, us.play_option,
  r.type_rank, r.is_hot, round(t.total_cents / 100.0, 2),
  p.id = (select auth.uid())
from ranked r
join totals t on t.user_id = r.user_id
join version_songs vs on vs.id = r.song_id
join public.user_scores us on us.id = r.score_id
join public.profiles p on p.id = r.user_id
where r.is_wanted
  and r.type_rank <= 25
  and p.username <> 'admin'
order by r.skill_cents desc, t.total_cents desc, p.username;
$function$;

revoke all on function public.get_skill_target_players(text, text, uuid) from public, anon;
grant execute on function public.get_skill_target_players(text, text, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
