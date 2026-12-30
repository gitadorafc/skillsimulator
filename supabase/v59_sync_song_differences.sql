-- 公式サイト同期で見つかった曲データとの違い（難易度・HOT / OTHER）を管理画面へ知らせる。
-- ・違いがある譜面のスコアは、承認か却下までそのプレイヤーの「保留中」にする。登録済みのスコアは変えない。
-- ・依頼はプレイヤーごとの行のまま持ち、管理画面では同じ譜面の依頼を1件にまとめて、まとめて処理する。
-- ・却下した違いは曲データが変わらない限り、もう知らせない。
-- 元に戻すとき: v59_sync_song_differences_rollback.sql
begin;

alter table public.song_requests
  add column proposed_is_hot boolean,
  add column rejected_level numeric,
  add column rejected_is_hot boolean;
comment on column public.song_requests.proposed_is_hot is '公式のHOT / OTHER。曲データと違うときだけ入る。';
comment on column public.song_requests.rejected_level is '却下したときの曲データの難易度。同じ違いを再び知らせないために使う。';

create index song_requests_current_song_idx on public.song_requests (current_song_id)
  where current_song_id is not null;

-- 1人分の依頼を片付ける。保留中のスコアを正式な譜面へ移し、依頼を承認済み・却下済みにする。
create function public.settle_song_request(p_request_id uuid, p_song_id uuid, p_status text)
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
      reviewed_at = now(),
      reviewed_by = auth.uid(),
      rejected_level = case when p_status = 'rejected' then s.level end,
      rejected_is_hot = case when p_status = 'rejected' then s.is_hot end
  from public.songs s
  where r.id = p_request_id and s.id = p_song_id;
end;
$function$;

-- 管理画面で1件にまとめる単位。難易度の違いは譜面ごと、HOT / OTHERだけの違いは曲ごと。
create function public.song_request_group_key(r public.song_requests)
returns text
language sql
stable
set search_path to ''
as $function$
  select case
    when r.request_type = 'new_song' then
      concat_ws('|', 'new', r.version_id, r.part, public.normalize_song_title_for_sync_v3(r.title))
    when r.proposed_is_hot is not null
      and r.proposed_level = (select s.level from public.songs s where s.id = r.current_song_id)
      then concat_ws('|', 'hot', r.version_id, r.title)
    else concat_ws('|', 'level', r.current_song_id)
  end;
$function$;

-- 同じ1件にまとまっている、確認待ちの依頼すべて。
create function public.song_request_group(p_request_id uuid)
returns setof public.song_requests
language sql
stable
security definer
set search_path to ''
as $function$
  select r.*
  from public.song_requests picked
  join public.song_requests r
    on r.version_id = picked.version_id
   and r.request_type = picked.request_type
   and r.status = 'pending'
   and public.song_request_group_key(r) = public.song_request_group_key(picked)
  where picked.id = p_request_id and picked.status = 'pending';
$function$;

create function public.admin_list_song_requests(p_search text default '')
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
      'current_level', s.level,
      'current_is_hot', s.is_hot,
      'proposed_is_hot', g.proposed_is_hot,
      'reporters', g.reporters,
      'waiting_count', g.waiting_count
    ) order by r.created_at, r.id)
    from grouped g
    join public.song_requests r on r.id = g.id
    join levels l using (group_key)
    join public.game_versions gv on gv.id = r.version_id
    left join public.songs s on s.id = r.current_song_id
  ), '[]'::jsonb);
end;
$function$;

-- まとまっている依頼をすべて承認する。p_is_hot が null のときは HOT / OTHER を変えない。
create function public.admin_approve_song_requests(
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
  v_title text := nullif(public.canonicalize_song_title_spacing(p_title), '');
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

  if r.request_type = 'level_correction' then
    v_song_id := r.current_song_id;
    -- HOT / OTHERだけの違いでは、難易度は変えない。
    if split_part(public.song_request_group_key(r), '|', 1) = 'level' then
      update public.songs set level = v_level where id = v_song_id and level <> v_level;
    end if;
    select s.title into v_song_title from public.songs s where s.id = v_song_id;
  else
    if v_title is null then
      raise exception '承認する曲名を入力してください。';
    end if;
    insert into public.songs as s (version_id, is_hot, title, part, level)
    values (
      r.version_id,
      coalesce(p_is_hot, false) or exists (
        select 1 from public.songs same
        where same.version_id = r.version_id and same.title = v_title and same.is_hot
      ),
      v_title, p_part, v_level
    )
    on conflict (version_id, title, part) do update set level = excluded.level
    returning s.id, s.title into v_song_id, v_song_title;
  end if;

  if p_is_hot is not null and (p_is_hot or r.request_type = 'level_correction') then
    update public.songs set is_hot = p_is_hot
    where version_id = r.version_id and title = v_song_title and is_hot <> p_is_hot;
  end if;

  -- 曲データの変更で片付いた依頼もあるので、残っているものだけ処理する。
  for r in select * from public.song_requests where id = any(v_ids) and status = 'pending'
  loop
    if r.request_type = 'new_song' then
      perform public.settle_song_request(r.id, v_song_id, 'approved');
    else
      perform public.settle_song_request(r.id, r.current_song_id, 'approved');
    end if;
  end loop;
  return v_song_id;
end;
$function$;

-- まとまっている依頼をすべて却下する。違いの報告では、保留中のスコアを今の曲データのまま登録する。
-- 曲データにない譜面の依頼では、登録先がないためスコアも消える。
create function public.admin_reject_song_requests(p_request_id uuid)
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

  for r in select * from public.song_request_group(p_request_id)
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

-- 公開直後に古い画面のまま操作しても、同じ処理になるようにする。
create or replace function public.approve_song_request(p_request_id uuid, p_level numeric, p_is_hot boolean default false)
returns uuid
language sql
security definer
set search_path to ''
as $function$
  select public.admin_approve_song_requests(r.id, r.title, r.part, p_level, nullif(p_is_hot, false))
  from public.song_requests r where r.id = p_request_id;
$function$;

create or replace function public.approve_song_request_with_title(p_request_id uuid, p_title text, p_level numeric, p_is_hot boolean default false)
returns uuid
language sql
security definer
set search_path to ''
as $function$
  select public.admin_approve_song_requests(r.id, p_title, r.part, p_level, nullif(p_is_hot, false))
  from public.song_requests r where r.id = p_request_id;
$function$;

create or replace function public.reject_song_request(p_request_id uuid)
returns boolean
language sql
security definer
set search_path to ''
as $function$
  select public.admin_reject_song_requests(p_request_id);
$function$;

revoke all on function public.settle_song_request(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.song_request_group_key(public.song_requests) from public, anon, authenticated;
revoke all on function public.song_request_group(uuid) from public, anon, authenticated;
revoke all on function public.admin_list_song_requests(text) from public, anon;
revoke all on function public.admin_approve_song_requests(uuid, text, text, numeric, boolean) from public, anon;
revoke all on function public.admin_reject_song_requests(uuid) from public, anon;
grant execute on function public.admin_list_song_requests(text) to authenticated, service_role;
grant execute on function public.admin_approve_song_requests(uuid, text, text, numeric, boolean) to authenticated, service_role;
grant execute on function public.admin_reject_song_requests(uuid) to authenticated, service_role;

-- 同期。違いがある譜面を保留にし、件数を pending_count で返す。
drop function public.sync_skill_records(jsonb, uuid, text);
drop function public.sync_skill_records_v34_base(jsonb, uuid, text);
drop function public.sync_skill_records(jsonb, uuid);

CREATE OR REPLACE FUNCTION public.sync_skill_records(p_records jsonb, p_version_id uuid)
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
        -- 公式の値と曲データの違い。管理者が却下した違いは、曲データが変わらない限り違いとみなさない。
        -- is_hot は、公式のHOT / OTHER別ページから取得したときだけ入っている。
        v_is_hot := (v_item->>'is_hot')::boolean;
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
          and (
            (r.request_type = 'level_correction' and r.current_song_id = v_song_id)
            or (r.request_type = 'new_song' and r.version_id = p_version_id
              and r.part = v_part and r.title = v_title)
          );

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
          and lower(sr.title) = lower(v_title)
          and sr.part = v_part
          and sr.status = 'pending'
          and sr.request_type = 'new_song'
        order by sr.created_at desc
        limit 1;

        if v_request_id is null then
          insert into public.song_requests(
            requester_id, version_id,
            title, part, proposed_level,
            status, request_type
          )
          values (
            v_uid, p_version_id,
            v_title, v_part, v_level,
            'pending', 'new_song'
          )
          returning id into v_request_id;
        else
          update public.song_requests
          set proposed_level = v_level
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

CREATE OR REPLACE FUNCTION public.sync_skill_records_v34_base(p_records jsonb, p_version_id uuid, p_default_gf_option text)
 RETURNS TABLE(saved_count integer, requested_count integer, skipped_count integer, pending_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_started_at timestamptz := transaction_timestamp();
  v_default_option text := upper(coalesce(nullif(p_default_gf_option, ''), 'NORMAL'));
  v_saved integer := 0;
  v_requested integer := 0;
  v_skipped integer := 0;
  v_pending integer := 0;
begin
  if v_uid is null then raise exception 'ログインが必要です。'; end if;
  if v_default_option not in ('NORMAL','RAN','SRA','RAN+','SRA+') then
    v_default_option := 'NORMAL';
  end if;

  select result.saved_count, result.requested_count, result.skipped_count, result.pending_count
  into v_saved, v_requested, v_skipped, v_pending
  from public.sync_skill_records(p_records, p_version_id) result;

  if v_default_option <> 'NORMAL' then
    update public.user_scores us
    set play_option = v_default_option
    from public.songs current_song, public.game_versions target_version
    where us.user_id = v_uid
      and us.song_id = current_song.id
      and current_song.version_id = p_version_id
      and target_version.id = p_version_id
      and current_song.part not like '%-D'
      and us.created_at >= v_started_at
      and coalesce(nullif(us.play_option, ''), 'NORMAL') = 'NORMAL'
      and not exists (
        select 1
        from public.user_scores previous_score
        left join public.songs previous_song on previous_song.id = previous_score.song_id
        left join public.song_requests previous_request on previous_request.id = previous_score.song_request_id
        join public.game_versions previous_version
          on previous_version.id = coalesce(previous_song.version_id, previous_request.version_id)
        where previous_score.user_id = v_uid
          and previous_score.id <> us.id
          and previous_version.sort_order < target_version.sort_order
          and public.normalize_song_title_for_sync_v2(
                coalesce(previous_song.title, previous_request.title)
              ) = public.normalize_song_title_for_sync_v2(current_song.title)
          and coalesce(previous_song.part, previous_request.part) = current_song.part
      );

    update public.user_scores us
    set play_option = v_default_option
    from public.song_requests current_request, public.game_versions target_version
    where us.user_id = v_uid
      and us.song_request_id = current_request.id
      and current_request.version_id = p_version_id
      and target_version.id = p_version_id
      and current_request.part not like '%-D'
      and us.created_at >= v_started_at
      and coalesce(nullif(us.play_option, ''), 'NORMAL') = 'NORMAL'
      and not exists (
        select 1
        from public.user_scores previous_score
        left join public.songs previous_song on previous_song.id = previous_score.song_id
        left join public.song_requests previous_request on previous_request.id = previous_score.song_request_id
        join public.game_versions previous_version
          on previous_version.id = coalesce(previous_song.version_id, previous_request.version_id)
        where previous_score.user_id = v_uid
          and previous_score.id <> us.id
          and previous_version.sort_order < target_version.sort_order
          and public.normalize_song_title_for_sync_v2(
                coalesce(previous_song.title, previous_request.title)
              ) = public.normalize_song_title_for_sync_v2(current_request.title)
          and coalesce(previous_song.part, previous_request.part) = current_request.part
      );
  end if;

  return query select v_saved, v_requested, v_skipped, v_pending;
end;
$function$;

CREATE OR REPLACE FUNCTION public.sync_skill_records(p_records jsonb, p_version_id uuid, p_default_gf_option text)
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
        when matched.title is null then input_row.value
        else jsonb_set(input_row.value, '{title}', to_jsonb(matched.title), true)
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
  ) matched on true;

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

revoke all on function public.sync_skill_records(jsonb, uuid) from public, anon;
revoke all on function public.sync_skill_records(jsonb, uuid, text) from public, anon;
revoke all on function public.sync_skill_records_v34_base(jsonb, uuid, text) from public, anon, authenticated;
grant execute on function public.sync_skill_records(jsonb, uuid) to authenticated, service_role;
grant execute on function public.sync_skill_records(jsonb, uuid, text) to authenticated, service_role;
grant execute on function public.sync_skill_records_v34_base(jsonb, uuid, text) to service_role;

-- 保留中のスコアにも、曲データのHOTと並び順を使う。
create or replace view public.my_score_details with (security_invoker=true) as  SELECT us.id AS score_id,
    us.user_id,
    us.song_id,
    us.song_request_id,
    COALESCE(s.is_hot, sr.proposed_is_hot, reported.is_hot, false) AS is_hot,
    COALESCE(s.title, sr.title) AS title,
    COALESCE(s.part, sr.part) AS part,
    COALESCE(s.level, sr.proposed_level) AS level,
    us.achievement_rate,
    us.fc,
    us.play_option,
    trunc((((COALESCE(s.level, sr.proposed_level) * (20)::numeric) * us.achievement_rate) / 100.0), 2) AS skill,
    (us.song_request_id IS NOT NULL) AS pending_master,
    sr.status AS request_status,
    us.created_at,
    us.updated_at,
    COALESCE(s.version_id, sr.version_id) AS version_id,
    gv.name AS version_name,
    COALESCE(s.official_order, reported.official_order) AS official_order
   FROM ((((public.user_scores us
     LEFT JOIN public.songs s ON ((s.id = us.song_id)))
     LEFT JOIN public.song_requests sr ON ((sr.id = us.song_request_id)))
     LEFT JOIN public.songs reported ON ((reported.id = sr.current_song_id)))
     LEFT JOIN public.game_versions gv ON ((gv.id = COALESCE(s.version_id, sr.version_id))))
  WHERE (us.user_id = auth.uid());

-- 曲マスターを直接直したときも、内容が一致した依頼を片付ける。
create function public.settle_song_requests_after_update()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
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

create trigger songs_settle_requests_after_update
after update of level, is_hot on public.songs
for each row
when (old.level is distinct from new.level or old.is_hot is distinct from new.is_hot)
execute function public.settle_song_requests_after_update();

create function public.settle_song_requests_after_insert()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if exists (select 1 from public.song_requests where status = 'pending' and request_type = 'new_song') then
    perform public.settle_song_request(r.id, n.id, 'approved')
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

create trigger songs_settle_requests_after_insert
after insert on public.songs
referencing new table as new_songs
for each statement
execute function public.settle_song_requests_after_insert();

revoke all on function public.settle_song_requests_after_update() from public, anon, authenticated;
revoke all on function public.settle_song_requests_after_insert() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
