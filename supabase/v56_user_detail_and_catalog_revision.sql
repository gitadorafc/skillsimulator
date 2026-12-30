-- v56: ユーザー詳細の高速化と、曲一覧の端末保存
--
-- 1) ほかのユーザーのスキル対象・登録曲を返す関数に、公式の並び順(official_order)を追加する。
--    ユーザー詳細で、並び順のためだけに全曲の一覧を読み込まなくてよくなる。
-- 2) 端末に保存した曲一覧が最新かどうかを確認する関数を追加する。
--
-- サイト 4.37.97 より先に適用する。適用後も、それ以前のサイトはそのまま動く。
-- 元に戻す場合は、サイトを 4.37.96 に戻してから v56_user_detail_and_catalog_revision_rollback.sql を実行する。

begin;
set local lock_timeout = '5s';

drop function if exists public.get_user_skill_targets(uuid, text, uuid);
drop function if exists public.get_public_user_registered_scores(uuid, text, uuid);

CREATE OR REPLACE FUNCTION public.get_user_skill_targets(p_user_id uuid, p_instrument text DEFAULT 'GF'::text, p_version_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(score_id uuid, song_id uuid, is_hot boolean, title text, part text, level numeric, achievement_rate numeric, skill numeric, fc text, play_option text, official_order numeric)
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
  achievement_rate, skill, fc, play_option, official_order
from ranked
where title_rank = 1
order by skill desc, level desc, official_order asc nulls last, title collate "C", song_id;
$function$;

CREATE OR REPLACE FUNCTION public.get_public_user_registered_scores(p_user_id uuid, p_instrument text DEFAULT 'GF'::text, p_version_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(score_id uuid, song_id uuid, is_hot boolean, title text, part text, level numeric, achievement_rate numeric, skill numeric, fc text, play_option text, updated_at timestamp with time zone, official_order numeric)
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
    us.updated_at,
    s.official_order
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
  r.updated_at,
  r.official_order
from rows r
where exists (select 1 from permission p where p.allowed)
order by r.skill desc, r.updated_at desc, r.title;
$function$;

revoke all on function public.get_user_skill_targets(uuid, text, uuid) from public, anon;
grant execute on function public.get_user_skill_targets(uuid, text, uuid) to authenticated, service_role;
revoke all on function public.get_public_user_registered_scores(uuid, text, uuid) from public, anon;
grant execute on function public.get_public_user_registered_scores(uuid, text, uuid) to authenticated, service_role;

-- 曲一覧の内容から作る値。曲名・パート・難易度・並び順・HOTのどれかが変わると値も変わる。
-- サイトは端末に保存した曲一覧が最新かどうかを、この値で確認する。
create or replace function public.get_song_catalog_revision(p_version_id uuid)
returns text
language sql
stable
set search_path to ''
as $function$
  select count(*)::text || '-' || coalesce(sum(hash_record_extended(
    row(s.title, s.part, s.level, s.initial_group, s.official_order, s.is_hot), 0
  )), 0)::text
  from public.songs s
  where s.version_id = p_version_id;
$function$;

revoke all on function public.get_song_catalog_revision(uuid) from public, anon;
grant execute on function public.get_song_catalog_revision(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
