-- v57: ライバル一覧の高速化(表示内容は変えない)
--
-- サイト 4.37.98 より先に適用する。関数を1つ追加するだけなので、それ以前のサイトには影響しない。
-- 元に戻す場合は、サイトを 4.37.97 に戻してから次を実行する。
--   drop function if exists public.get_my_rivals(uuid);

begin;

-- 自分のライバル(GF・DM)と、それぞれの合計スキルを1回で返す。
-- 以前はライバル1人につき1回ずつ get_user_skill_targets を呼び出していた。
create or replace function public.get_my_rivals(p_version_id uuid default null::uuid)
returns table(instrument text, favorite_user_id uuid, username text, sort_order smallint, total_skill numeric)
language sql
stable security definer
set search_path to ''
as $function$
  select
    f.instrument,
    f.favorite_user_id,
    p.username,
    f.sort_order,
    coalesce((
      select sum(ranked.skill)
      from (
        select t.skill, row_number() over (partition by t.is_hot order by t.skill desc) as type_rank
        from public.get_user_skill_targets(f.favorite_user_id, f.instrument, p_version_id) t
      ) ranked
      where ranked.type_rank <= 25
    ), 0)::numeric as total_skill
  from public.user_favorites f
  join public.profiles p on p.id = f.favorite_user_id
  where f.user_id = (select auth.uid())
  order by f.instrument, f.sort_order, f.created_at;
$function$;

revoke all on function public.get_my_rivals(uuid) from public, anon;
grant execute on function public.get_my_rivals(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
