-- 他のユーザーの成績は、「登録曲を公開」がOFFならスキル対象（HOT / OTHER 各25曲）だけを返す。
begin;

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
),
visible as (
  -- スキル対象はHOT / OTHERの上位25曲。それより下は、本人か「登録曲を公開」がONの人の分だけ返す。
  select b.*,
         rank() over(
           partition by b.is_hot
           order by b.skill desc, b.level desc, b.official_order asc nulls last
         ) as type_rank
  from ranked b
  where b.title_rank = 1
)
select
  score_id, song_id, is_hot, title, part, level,
  achievement_rate, skill, fc, play_option, official_order
from visible
where type_rank <= 25
   or p_user_id = (select auth.uid())
   or exists (
     select 1 from public.profiles p
     where p.id = p_user_id and p.registration_public
   )
order by skill desc, level desc, official_order asc nulls last, title collate "C", song_id;
$function$;

-- 使っていない古い2引数版は、画面から呼べないようにする。
revoke execute on function public.get_user_skill_targets(uuid, text) from public, anon, authenticated;

-- ユーザーが自分のプロフィールで変えられる列から、idと登録日時を外す。
revoke update on public.profiles from anon, authenticated;
grant update (username, registration_public, x_public, x_id, tutorial_completed, registration_public_notice_pending)
  on public.profiles to authenticated;

commit;
