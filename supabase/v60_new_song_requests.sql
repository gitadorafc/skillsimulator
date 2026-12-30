-- 新曲が曲マスターに載る前に同期されたときの動きを直す。v59 の続き。
-- ・新規の依頼を、譜面ごとではなく曲ごとに1件へまとめ、譜面をまとめて承認・却下できるようにする。
-- ・同期で分かったHOT / OTHERを依頼に残す。
-- ・曲名を直して承認したあと、公式の曲名で同期しても同じ依頼が繰り返されないようにする。
-- ・手入力やCSVで登録した値が公式と違うときは、違いの確認待ちとして残す。
-- 元に戻すとき: v60_new_song_requests_rollback.sql
begin;

alter table public.song_requests add column from_sync boolean not null default false;
comment on column public.song_requests.from_sync is '公式サイト同期で届いた依頼。難易度と曲名は公式の値。';

create or replace function public.settle_song_request(p_request_id uuid, p_song_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  w public.user_scores%rowtype;
  e public.user_scores%rowtype;
  v_rate numeric;
begin
  for w in select * from public.user_scores where song_request_id = p_request_id for update
  loop
    select * into e
    from public.user_scores
    where user_id = w.user_id and song_id = p_song_id
    for update;

    if not found then
      update public.user_scores
      set song_id = p_song_id, song_request_id = null
      where id = w.id;
      continue;
    end if;

    -- 保留のあとに本人がもっと高い達成率へ直していたら、そちらを残す。
    v_rate := case
      when e.updated_at > w.updated_at then greatest(e.achievement_rate, w.achievement_rate)
      else w.achievement_rate
    end;
    update public.user_scores
    set achievement_rate = v_rate,
        fc = case when v_rate = 100 then 'EXC' else coalesce(nullif(w.fc, 'EXC'), nullif(e.fc, 'EXC')) end,
        private_comment = coalesce(e.private_comment, w.private_comment)
    where id = e.id;
    insert into public.user_score_tags (user_score_id, tag_id)
      select e.id, t.tag_id from public.user_score_tags t where t.user_score_id = w.id
      on conflict do nothing;
    delete from public.user_scores where id = w.id;
  end loop;

  update public.song_requests r
  set status = p_status,
      -- 直した曲名で承認しても、次の同期で同じ曲と分かるように残す。
      current_song_id = p_song_id,
      reviewed_at = now(),
      reviewed_by = auth.uid(),
      rejected_level = case when p_status = 'rejected' then s.level end,
      rejected_is_hot = case when p_status = 'rejected' then s.is_hot end
  from public.songs s
  where r.id = p_request_id and s.id = p_song_id;
end;
$function$;

-- 曲名の、大文字小文字・全角半角・空白・記号の違いを除いた形。似た曲名の案内だけに使う。
create function public.loose_song_title(p_title text)
returns text
language sql
immutable
set search_path to ''
as $function$
  select regexp_replace(lower(normalize(coalesce(p_title, ''), nfkc)), '[[:space:][:punct:]～〜・！？、。「」『』]', '', 'g');
$function$;

-- 曲が登録されたので、登録前の依頼をその曲につなぐ。
-- 同期で届いた公式の値と、登録された値が違うときは、違いの確認待ちとして残す。
create function public.link_new_song_request(p_request_id uuid, p_song_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  r public.song_requests%rowtype;
  s public.songs%rowtype;
begin
  select * into r from public.song_requests
  where id = p_request_id and status = 'pending' and request_type = 'new_song';
  if not found then return; end if;
  select * into s from public.songs where id = p_song_id;

  if r.from_sync
    and (r.proposed_level <> s.level or r.proposed_is_hot <> s.is_hot)
    and not exists (
      select 1 from public.song_requests other
      where other.requester_id = r.requester_id and other.current_song_id = s.id
        and other.status = 'pending' and other.request_type = 'level_correction'
    )
  then
    update public.song_requests
    set request_type = 'level_correction',
        current_song_id = s.id,
        title = s.title,
        proposed_is_hot = case when r.proposed_is_hot <> s.is_hot then r.proposed_is_hot end
    where id = r.id;
  else
    perform public.settle_song_request(r.id, s.id, 'approved');
  end if;
end;
$function$;

-- 新規の依頼を、曲ごとにまとめて承認する。
-- p_charts: [{"part": 届いた譜面, "to_part": 登録する譜面, "level": 難易度}]。書かなかった譜面は依頼のまま残す。
create function public.admin_approve_new_song(
  p_request_id uuid, p_title text, p_charts jsonb, p_is_hot boolean default null
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  r public.song_requests%rowtype;
  v_group public.song_requests[];
  v_member public.song_requests;
  v_chart record;
  v_same public.songs%rowtype;
  v_song_id uuid;
  v_title text := nullif(public.canonicalize_song_title_spacing(p_title), '');
begin
  if not public.is_admin() then
    raise exception '管理者権限がありません。';
  end if;
  if v_title is null then
    raise exception '承認する曲名を入力してください。';
  end if;

  select * into r from public.song_requests where id = p_request_id;
  if found then
    perform pg_advisory_xact_lock(hashtext('song_requests'), hashtext(r.version_id::text));
  end if;
  select array_agg(g) into v_group from public.song_request_group(p_request_id) g where g.request_type = 'new_song';
  if v_group is null then
    raise exception '対象の登録依頼が見つかりません。';
  end if;
  if (select count(*) = 0 or count(distinct c.to_part) < count(*)
      from jsonb_to_recordset(p_charts) c(part text, to_part text, level numeric)) then
    raise exception '承認する譜面を選び、パートが重ならないようにしてください。';
  end if;

  for v_chart in
    select c.part, c.to_part, trunc(c.level, 2) as level
    from jsonb_to_recordset(p_charts) c(part text, to_part text, level numeric)
  loop
    if v_chart.level is null or v_chart.level <= 0 or v_chart.level > 9.99 then
      raise exception '難易度は0.01～9.99の範囲で入力してください。';
    end if;
    -- 同じ曲の譜面がすでにあれば、HOT・頭文字・並び順をそろえる。
    select * into v_same from public.songs s
    where s.version_id = r.version_id and s.title = v_title
    order by (s.official_order is null), s.id limit 1;

    insert into public.songs as s (version_id, title, part, level, is_hot, initial_group, official_order)
    values (r.version_id, v_title, v_chart.to_part, v_chart.level,
      coalesce(p_is_hot, false) or coalesce(v_same.is_hot, false), v_same.initial_group, v_same.official_order)
    on conflict (version_id, title, part) do update set level = excluded.level
    returning s.id into v_song_id;

    foreach v_member in array v_group
    loop
      -- 曲の追加と同時に片付いた依頼は飛ばす。
      if v_member.part = v_chart.part and exists (
        select 1 from public.song_requests q where q.id = v_member.id and q.status = 'pending'
      ) then
        perform public.settle_song_request(v_member.id, v_song_id, 'approved');
      end if;
    end loop;
  end loop;

  if p_is_hot then
    update public.songs set is_hot = true
    where version_id = r.version_id and title = v_title and not is_hot;
  end if;
  return v_song_id;
end;
$function$;

revoke all on function public.loose_song_title(text) from public, anon, authenticated;
revoke all on function public.link_new_song_request(uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_approve_new_song(uuid, text, jsonb, boolean) from public, anon;
grant execute on function public.admin_approve_new_song(uuid, text, jsonb, boolean) to authenticated, service_role;

create or replace function public.song_request_group_key(r public.song_requests)
returns text
language sql
stable
set search_path to ''
as $function$
  select case
    when r.request_type = 'new_song' then
      concat_ws('|', 'new', r.version_id, public.normalize_song_title_for_sync_v3(r.title))
    when r.proposed_is_hot is not null
      and r.proposed_level = (select s.level from public.songs s where s.id = r.current_song_id)
      then concat_ws('|', 'hot', r.version_id, r.title)
    else concat_ws('|', 'level', r.current_song_id)
  end;
$function$;

create or replace function public.admin_list_song_requests(p_search text default '')
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not public.is_admin() then
    raise exception '管理者権限がありません。';
  end if;

  return coalesce((
    with pending as materialized (
      select r.*, public.song_request_group_key(r) as group_key, p.username,
        exists (select 1 from public.user_scores us where us.song_request_id = r.id) as has_waiting_score
      from public.song_requests r
      join public.profiles p on p.id = r.requester_id
      where r.status = 'pending'
        and (coalesce(p_search, '') = '' or strpos(lower(r.title), lower(p_search)) > 0)
    ),
    levels as (
      select group_key, jsonb_agg(jsonb_build_object('level', proposed_level, 'count', n)
        order by n desc, latest desc) as list
      from (
        select group_key, proposed_level, count(distinct requester_id) as n, max(created_at) as latest
        from pending group by group_key, proposed_level
      ) counted
      group by group_key
    ),
    charts as (
      select group_key, jsonb_agg(jsonb_build_object('part', part, 'levels', list) order by part) as list
      from (
        select group_key, part, jsonb_agg(jsonb_build_object('level', proposed_level, 'count', n)
          order by n desc, latest desc) as list
        from (
          select group_key, part, proposed_level, count(distinct requester_id) as n, max(created_at) as latest
          from pending group by group_key, part, proposed_level
        ) counted
        group by group_key, part
      ) by_part
      group by group_key
    ),
    grouped as (
      select group_key,
        (array_agg(p.id order by p.created_at, p.id))[1] as id,
        array_agg(distinct p.part) as parts,
        array_agg(distinct p.username) as reporters,
        count(distinct p.requester_id) filter (where p.has_waiting_score) as waiting_count,
        (array_agg(p.proposed_is_hot order by p.created_at desc)
          filter (where p.proposed_is_hot is not null))[1] as proposed_is_hot
      from pending p
      group by group_key
    )
    select jsonb_agg(jsonb_build_object(
      'id', r.id,
      'kind', split_part(g.group_key, '|', 1),
      'title', r.title,
      'part', r.part,
      'parts', g.parts,
      'version_name', gv.name,
      'created_at', r.created_at,
      'levels', l.list,
      'charts', c.list,
      -- 新規の依頼で、曲そのものは曲データにあるとき（譜面だけの追加）。
      'song_exists', exists (
        select 1 from public.songs same where same.version_id = r.version_id and same.title = r.title
      ),
      -- 大文字小文字・全角半角・記号だけが違う曲。同じ曲かどうかは管理者が決める。
      'similar_titles', case when r.request_type = 'new_song' then (
        select jsonb_agg(distinct near.title)
        from public.songs near
        where near.version_id = r.version_id
          and near.title <> r.title
          and public.loose_song_title(r.title) <> ''
          and public.loose_song_title(near.title) = public.loose_song_title(r.title)
      ) end,
      'current_level', s.level,
      'current_is_hot', s.is_hot,
      'proposed_is_hot', g.proposed_is_hot,
      'reporters', g.reporters,
      'waiting_count', g.waiting_count
    ) order by r.created_at, r.id)
    from grouped g
    join public.song_requests r on r.id = g.id
    join levels l using (group_key)
    join charts c using (group_key)
    join public.game_versions gv on gv.id = r.version_id
    left join public.songs s on s.id = r.current_song_id
  ), '[]'::jsonb);
end;
$function$;

create or replace function public.admin_approve_song_requests(
  p_request_id uuid, p_title text, p_part text, p_level numeric, p_is_hot boolean default null
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  r public.song_requests%rowtype;
  v_ids uuid[];
  v_song_id uuid;
  v_song_title text;
  v_level numeric := trunc(p_level, 2);
begin
  if not public.is_admin() then
    raise exception '管理者権限がありません。';
  end if;
  if v_level is null or v_level <= 0 or v_level > 9.99 then
    raise exception '難易度は0.01～9.99の範囲で入力してください。';
  end if;

  select * into r from public.song_requests where id = p_request_id;
  if found then
    perform pg_advisory_xact_lock(hashtext('song_requests'), hashtext(r.version_id::text));
  end if;
  select array_agg(g.id) into v_ids from public.song_request_group(p_request_id) g;
  if v_ids is null then
    raise exception '対象の登録依頼が見つかりません。';
  end if;

  -- 新規の依頼は曲ごとにまとまっているので、admin_approve_new_song を使う。
  if r.request_type <> 'level_correction' then
    raise exception '管理画面が古くなっています。ページを更新してください。';
  end if;
  v_song_id := r.current_song_id;
  -- HOT / OTHERだけの違いでは、難易度は変えない。
  if split_part(public.song_request_group_key(r), '|', 1) = 'level' then
    update public.songs set level = v_level where id = v_song_id and level <> v_level;
  end if;
  select s.title into v_song_title from public.songs s where s.id = v_song_id;

  if p_is_hot is not null then
    update public.songs set is_hot = p_is_hot
    where version_id = r.version_id and title = v_song_title and is_hot <> p_is_hot;
  end if;

  -- 曲データの変更で片付いた依頼もあるので、残っているものだけ処理する。
  for r in select * from public.song_requests where id = any(v_ids) and status = 'pending'
  loop
    perform public.settle_song_request(r.id, r.current_song_id, 'approved');
  end loop;
  return v_song_id;
end;
$function$;

drop function public.admin_reject_song_requests(uuid);
create or replace function public.admin_reject_song_requests(p_request_id uuid, p_parts text[] default null)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  r public.song_requests%rowtype;
  v_found boolean := false;
begin
  if not public.is_admin() then
    raise exception '管理者権限がありません。';
  end if;

  select * into r from public.song_requests where id = p_request_id;
  if found then
    perform pg_advisory_xact_lock(hashtext('song_requests'), hashtext(r.version_id::text));
  end if;

  -- p_parts は新規の依頼で、一部の譜面だけを却下するときに使う。
  for r in select * from public.song_request_group(p_request_id) g where p_parts is null or g.part = any(p_parts)
  loop
    v_found := true;
    if r.request_type = 'new_song' then
      delete from public.user_scores where song_request_id = r.id;
      update public.song_requests
      set status = 'rejected', reviewed_at = now(), reviewed_by = auth.uid()
      where id = r.id;
    else
      perform public.settle_song_request(r.id, r.current_song_id, 'rejected');
    end if;
  end loop;

  if not v_found then
    raise exception '対象の登録依頼が見つかりません。';
  end if;
  return true;
end;
$function$;
revoke all on function public.admin_reject_song_requests(uuid, text[]) from public, anon;
grant execute on function public.admin_reject_song_requests(uuid, text[]) to authenticated, service_role;

create or replace function public.sync_skill_records(p_records jsonb, p_version_id uuid)
 RETURNS TABLE(saved_count integer, requested_count integer, skipped_count integer, pending_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_item jsonb;
  v_title text;
  v_part text;
  v_rate numeric;
  v_level numeric;
  v_song_id uuid;
  v_request_id uuid;
  v_previous_option text;
  v_previous_comment text;
  v_updated integer;
  v_saved integer := 0;
  v_requested integer := 0;
  v_skipped integer := 0;
  v_pending integer := 0;
  v_is_hot boolean;
  v_official_title text;
  v_song public.songs%rowtype;
  v_own public.user_scores%rowtype;
  v_level_claim boolean;
  v_hot_claim boolean;
begin
  if v_uid is null then
    raise exception 'ログインが必要です。';
  end if;

  if p_version_id is null
     or not exists (
       select 1
       from public.game_versions gv
       where gv.id = p_version_id
     )
  then
    raise exception 'GITADORAバージョンが不正です。';
  end if;

  if p_records is null or jsonb_typeof(p_records) <> 'array' then
    raise exception '同期データの形式が不正です。';
  end if;

  if jsonb_array_length(p_records) > 120 then
    raise exception '一度に同期できる件数は120件までです。';
  end if;

  -- 承認・却下と同時に走っても、処理済みの違いを保留に戻さない。
  perform pg_advisory_xact_lock_shared(hashtext('song_requests'), hashtext(p_version_id::text));

  for v_item in select value from jsonb_array_elements(p_records)
  loop
    begin
      v_title := btrim(coalesce(v_item->>'title',''));
      v_part := coalesce(v_item->>'part','');
      v_rate := nullif(v_item->>'rate','')::numeric;
      v_level := nullif(v_item->>'level','')::numeric;

      if v_title = ''
         or v_part not in (
           'BSC-G','ADV-G','EXT-G','MAS-G',
           'BSC-B','ADV-B','EXT-B','MAS-B',
           'BSC-D','ADV-D','EXT-D','MAS-D'
         )
         or v_rate is null or v_rate < 0 or v_rate > 100
         or v_level is null or v_level <= 0 or v_level > 99.99
      then
        v_skipped := v_skipped + 1;
        continue;
      end if;

      v_rate := trunc(v_rate, 2);
      v_level := trunc(v_level, 2);
      v_is_hot := (v_item->>'is_hot')::boolean;
      v_official_title := coalesce(v_item->>'official_title', v_title);
      v_song_id := null;
      v_request_id := null;
      v_previous_option := 'NORMAL';
      v_previous_comment := null;

      select
        case
          when v_part like '%-D' then
            case
              when us.play_option = 'BASS_MIRROR' then 'BASS_MIRROR'
              else 'NORMAL'
            end
          else coalesce(nullif(us.play_option, ''), 'NORMAL')
        end,
        us.private_comment
      into v_previous_option, v_previous_comment
      from public.user_scores us
      left join public.songs previous_song
        on previous_song.id = us.song_id
      left join public.song_requests previous_request
        on previous_request.id = us.song_request_id
      join public.game_versions previous_version
        on previous_version.id =
           coalesce(previous_song.version_id, previous_request.version_id)
      join public.game_versions target_version
        on target_version.id = p_version_id
      where us.user_id = v_uid
        and lower(coalesce(previous_song.title, previous_request.title)) =
            lower(v_title)
        and coalesce(previous_song.part, previous_request.part) = v_part
        and previous_version.sort_order < target_version.sort_order
      order by previous_version.sort_order desc, us.updated_at desc
      limit 1;

      v_previous_option := coalesce(v_previous_option, 'NORMAL');
      if v_part like '%-D' then
        if v_previous_option <> 'BASS_MIRROR' then
          v_previous_option := 'NORMAL';
        end if;
      elsif v_previous_option not in ('NORMAL','RAN','SRA','RAN+','SRA+') then
        v_previous_option := 'NORMAL';
      end if;

      select s.*
      into v_song
      from public.songs s
      where s.version_id = p_version_id
        and s.title = v_title
        and s.part = v_part
      limit 1;
      v_song_id := v_song.id;

      if v_song_id is not null then
        -- 曲が登録される前の依頼が残っていれば、この曲につなぐ。
        perform public.link_new_song_request(r.id, v_song_id)
        from public.song_requests r
        where r.requester_id = v_uid
          and r.version_id = p_version_id
          and r.part = v_part
          and r.status = 'pending'
          and r.request_type = 'new_song'
          and public.normalize_song_title_for_sync_v3(r.title) in (
            public.normalize_song_title_for_sync_v3(v_title),
            public.normalize_song_title_for_sync_v3(v_official_title)
          );

        -- 公式の値と曲データの違い。管理者が却下した違いは、曲データが変わらない限り違いとみなさない。
        -- is_hot は、公式のHOT / OTHER別ページから取得したときだけ入っている。
        v_level_claim := v_level <> v_song.level and not exists (
          select 1 from public.song_requests r
          where r.current_song_id = v_song_id
            and r.request_type = 'level_correction'
            and r.status = 'rejected'
            and r.proposed_level = v_level
            and r.rejected_level = v_song.level
        );
        v_hot_claim := v_is_hot is not null and v_is_hot <> v_song.is_hot and not exists (
          select 1
          from public.song_requests r
          join public.songs rs on rs.id = r.current_song_id
          where rs.version_id = p_version_id
            and rs.title = v_song.title
            and r.request_type = 'level_correction'
            and r.status = 'rejected'
            and r.proposed_is_hot = v_is_hot
            and r.rejected_is_hot = v_song.is_hot
        );

        select * into v_own
        from public.user_scores us
        where us.user_id = v_uid and us.song_id = v_song_id;

        if v_level_claim or v_hot_claim then
          insert into public.song_requests as sr (
            requester_id, version_id, title, part, proposed_level, proposed_is_hot,
            status, request_type, current_song_id
          )
          values (
            v_uid, p_version_id, v_song.title, v_part,
            case when v_level_claim then v_level else v_song.level end,
            case when v_hot_claim then v_is_hot end,
            'pending', 'level_correction', v_song_id
          )
          on conflict (requester_id, current_song_id)
            where status = 'pending' and request_type = 'level_correction'
          do update set
            title = excluded.title,
            proposed_level = excluded.proposed_level,
            proposed_is_hot = coalesce(
              excluded.proposed_is_hot,
              case when v_is_hot is null then sr.proposed_is_hot end
            )
          returning sr.id into v_request_id;

          -- 登録済みのスコアはそのまま残す。達成率も同じなら、保留にするスコアはない。
          if v_own.achievement_rate = v_rate then
            delete from public.user_scores
            where user_id = v_uid and song_request_id = v_request_id;
            v_saved := v_saved + 1;
            continue;
          end if;

          update public.user_scores
          set
            achievement_rate = v_rate,
            fc = case
              when v_rate = 100.00 then 'EXC'
              when fc = 'EXC' then null
              else fc
            end
          where user_id = v_uid
            and song_request_id = v_request_id;

          get diagnostics v_updated = row_count;

          if v_updated = 0 then
            insert into public.user_scores(
              user_id, song_id, song_request_id,
              achievement_rate, fc, play_option, private_comment
            )
            values (
              v_uid, null, v_request_id, v_rate,
              case
                when v_rate = 100.00 then 'EXC'
                when v_own.fc = 'EXC' then null
                else v_own.fc
              end,
              coalesce(v_own.play_option, v_previous_option),
              case when v_own.id is null then v_previous_comment end
            );
          end if;

          v_pending := v_pending + 1;
          continue;
        end if;

        -- 違いがなくなったら、保留にしていた自分のスコアを正式なスコアへ戻してから保存する。
        perform public.settle_song_request(r.id, v_song_id, 'approved')
        from public.song_requests r
        where r.requester_id = v_uid
          and r.status = 'pending'
          and r.request_type = 'level_correction'
          and r.current_song_id = v_song_id;

        update public.user_scores
        set
          achievement_rate = v_rate,
          fc = case
            when v_rate = 100.00 then 'EXC'
            when fc = 'EXC' then null
            else fc
          end,
          play_option = case
            when v_part like '%-D' then
              case
                when play_option = 'BASS_MIRROR' then 'BASS_MIRROR'
                else 'NORMAL'
              end
            else play_option
          end,
          updated_at = now()
        where user_id = v_uid
          and song_id = v_song_id;

        get diagnostics v_updated = row_count;

        if v_updated = 0 then
          insert into public.user_scores(
            user_id, song_id, song_request_id,
            achievement_rate, fc, play_option, private_comment
          )
          values (
            v_uid, v_song_id, null,
            v_rate,
            case when v_rate = 100.00 then 'EXC' else null end,
            v_previous_option,
            v_previous_comment
          );
        end if;

        v_saved := v_saved + 1;
      else
        select sr.id
        into v_request_id
        from public.song_requests sr
        where sr.requester_id = v_uid
          and sr.version_id = p_version_id
          and public.normalize_song_title_for_sync_v3(sr.title) = public.normalize_song_title_for_sync_v3(v_title)
          and sr.part = v_part
          and sr.status = 'pending'
          and sr.request_type = 'new_song'
        order by sr.created_at desc
        limit 1;

        if v_request_id is null then
          insert into public.song_requests(
            requester_id, version_id,
            title, part, proposed_level, proposed_is_hot,
            status, request_type, from_sync
          )
          values (
            v_uid, p_version_id,
            v_title, v_part, v_level, v_is_hot,
            'pending', 'new_song', true
          )
          returning id into v_request_id;
        else
          update public.song_requests
          set proposed_level = v_level,
              proposed_is_hot = coalesce(v_is_hot, proposed_is_hot),
              from_sync = true
          where id = v_request_id;
        end if;

        update public.user_scores
        set
          achievement_rate = v_rate,
          fc = case
            when v_rate = 100.00 then 'EXC'
            when fc = 'EXC' then null
            else fc
          end,
          play_option = case
            when v_part like '%-D' then
              case
                when play_option = 'BASS_MIRROR' then 'BASS_MIRROR'
                else 'NORMAL'
              end
            else play_option
          end,
          updated_at = now()
        where user_id = v_uid
          and song_request_id = v_request_id;

        get diagnostics v_updated = row_count;

        if v_updated = 0 then
          insert into public.user_scores(
            user_id, song_id, song_request_id,
            achievement_rate, fc, play_option, private_comment
          )
          values (
            v_uid, null, v_request_id,
            v_rate,
            case when v_rate = 100.00 then 'EXC' else null end,
            v_previous_option,
            v_previous_comment
          );
        end if;

        v_requested := v_requested + 1;
      end if;

    exception
      when others then
        v_skipped := v_skipped + 1;
    end;
  end loop;

  return query
  select v_saved, v_requested, v_skipped, v_pending;
end;
$function$;

create or replace function public.sync_skill_records(p_records jsonb, p_version_id uuid, p_default_gf_option text)
 RETURNS TABLE(saved_count integer, requested_count integer, skipped_count integer, pending_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_records jsonb;
begin
  if p_records is null or jsonb_typeof(p_records) <> 'array' then
    raise exception '同期データの形式が不正です。';
  end if;

  if jsonb_array_length(p_records) > 120 then
    raise exception '一度に同期できる件数は120件までです。';
  end if;

  -- 入力側の正規化キーは各行につき1回だけ作成する。
  -- 曲マスター側は songs_version_part_sync_title_v3_idx から検索する。
  select coalesce(
    jsonb_agg(
      case
        when coalesce(matched.title, renamed.title) is null then input_row.value
        else input_row.value || jsonb_build_object(
          'title', coalesce(matched.title, renamed.title), 'official_title', input_row.original_title
        )
      end
      order by input_row.ordinality
    ),
    '[]'::jsonb
  )
  into v_records
  from (
    select
      item.value,
      item.ordinality,
      item.value->>'part' as part,
      item.value->>'title' as original_title,
      public.normalize_song_title_for_sync_v3(item.value->>'title') as title_key
    from jsonb_array_elements(p_records) with ordinality item(value, ordinality)
  ) input_row
  left join lateral (
    select s.title
    from public.songs s
    where s.version_id = p_version_id
      and s.part = input_row.part
      and public.normalize_song_title_for_sync_v3(s.title) = input_row.title_key
    order by
      case when s.title = input_row.original_title then 0 else 1 end,
      s.id
    limit 1
  ) matched on true
  -- 管理者が曲名を直して承認した曲は、公式の曲名で届いても同じ曲とみなす。
  left join lateral (
    select s.title
    from public.song_requests r
    join public.songs s on s.id = r.current_song_id
    where matched.title is null
      and r.version_id = p_version_id
      and r.request_type = 'new_song'
      and r.status = 'approved'
      and r.from_sync
      and public.normalize_song_title_for_sync_v3(r.title) = input_row.title_key
    order by r.reviewed_at desc
    limit 1
  ) renamed on true;

  -- 既存の保存処理を呼び出し、FC・オプション・コメントの維持、
  -- 前VERSIONからの引き継ぎ、登録依頼の作成をそのまま利用する。
  return query
  select *
  from public.sync_skill_records_v34_base(
    v_records,
    p_version_id,
    p_default_gf_option
  );
end;
$function$;

create or replace function public.settle_song_requests_after_update()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if old.title is distinct from new.title then
    perform public.link_new_song_request(r.id, new.id)
    from public.song_requests r
    where r.version_id = new.version_id
      and r.part = new.part
      and r.status = 'pending'
      and r.request_type = 'new_song'
      and public.normalize_song_title_for_sync_v3(r.title) = public.normalize_song_title_for_sync_v3(new.title);
  end if;

  perform public.settle_song_request(r.id, new.id, 'approved')
  from public.song_requests r
  where r.current_song_id = new.id
    and r.status = 'pending'
    and r.request_type = 'level_correction'
    and r.proposed_level = new.level
    and (r.proposed_is_hot is null or r.proposed_is_hot = new.is_hot);
  return null;
end;
$function$;

drop trigger songs_settle_requests_after_update on public.songs;
create trigger songs_settle_requests_after_update
after update of title, level, is_hot on public.songs
for each row
when (old.title is distinct from new.title or old.level is distinct from new.level or old.is_hot is distinct from new.is_hot)
execute function public.settle_song_requests_after_update();

create or replace function public.settle_song_requests_after_insert()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if exists (select 1 from public.song_requests where status = 'pending' and request_type = 'new_song') then
    perform public.link_new_song_request(r.id, n.id)
    from public.song_requests r
    join new_songs n
      on n.version_id = r.version_id
     and n.part = r.part
     and public.normalize_song_title_for_sync_v3(n.title) = public.normalize_song_title_for_sync_v3(r.title)
    where r.status = 'pending' and r.request_type = 'new_song';
  end if;
  return null;
end;
$function$;

notify pgrst, 'reload schema';
commit;
