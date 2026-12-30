-- v59_sync_song_differences.sql を元に戻す。先にサイトを戻してから実行する。
-- 保留中のスコアは、今の曲データのまま正式なスコアへ戻す（失われるスコアはない）。
begin;
drop trigger songs_settle_requests_after_update on public.songs;
drop trigger songs_settle_requests_after_insert on public.songs;
select public.settle_song_request(id, current_song_id, 'rejected')
from public.song_requests where status = 'pending' and request_type = 'level_correction' and current_song_id is not null;

drop function public.sync_skill_records(jsonb, uuid, text);
drop function public.sync_skill_records_v34_base(jsonb, uuid, text);
drop function public.sync_skill_records(jsonb, uuid);

CREATE OR REPLACE FUNCTION public.sync_skill_records(p_records jsonb, p_version_id uuid)
 RETURNS TABLE(saved_count integer, requested_count integer, skipped_count integer)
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

      select s.id
      into v_song_id
      from public.songs s
      where s.version_id = p_version_id
        and s.title = v_title
        and s.part = v_part
      limit 1;

      if v_song_id is not null then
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
  select v_saved, v_requested, v_skipped;
end;
$function$;

CREATE OR REPLACE FUNCTION public.sync_skill_records_v34_base(p_records jsonb, p_version_id uuid, p_default_gf_option text)
 RETURNS TABLE(saved_count integer, requested_count integer, skipped_count integer)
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
begin
  if v_uid is null then raise exception 'ログインが必要です。'; end if;
  if v_default_option not in ('NORMAL','RAN','SRA','RAN+','SRA+') then
    v_default_option := 'NORMAL';
  end if;

  select result.saved_count, result.requested_count, result.skipped_count
  into v_saved, v_requested, v_skipped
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

  return query select v_saved, v_requested, v_skipped;
end;
$function$;

CREATE OR REPLACE FUNCTION public.sync_skill_records(p_records jsonb, p_version_id uuid, p_default_gf_option text)
 RETURNS TABLE(saved_count integer, requested_count integer, skipped_count integer)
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

CREATE OR REPLACE FUNCTION public.approve_song_request(p_request_id uuid, p_level numeric, p_is_hot boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.song_requests%rowtype;
  v_song_id uuid;
  v_existing_hot boolean := false;
  v_is_hot boolean := coalesce(p_is_hot, false);
begin
  if not public.is_admin() then
    raise exception '管理者権限がありません。';
  end if;

  -- 現行仕様: 難易度上限 9.99
  if p_level is null or p_level <= 0 or p_level > 9.99 then
    raise exception '難易度は0.01～9.99の範囲で入力してください。';
  end if;

  select *
    into r
  from public.song_requests
  where id = p_request_id
    and status = 'pending'
  for update;

  if not found then
    raise exception '対象の登録依頼が見つかりません。';
  end if;

  if coalesce(r.request_type, 'new_song') = 'level_correction' then
    if r.current_song_id is null then
      raise exception '修正対象の譜面が見つかりません。';
    end if;

    update public.songs
    set level = trunc(p_level::numeric, 2)
    where id = r.current_song_id
      and (r.version_id is null or version_id = r.version_id)
    returning id into v_song_id;

    if v_song_id is null then
      raise exception '修正対象の譜面が見つかりません。';
    end if;

    if v_is_hot then
      update public.songs
      set is_hot = true
      where (r.version_id is null or version_id = r.version_id)
        and title = r.title;
    end if;

  else
    -- 同一バージョン・同一曲名ですでにHOTなら、
    -- 新しく承認する別パートもHOTを引き継ぐ。
    select coalesce(bool_or(coalesce(s.is_hot, false)), false)
      into v_existing_hot
    from public.songs s
    where (r.version_id is null or s.version_id = r.version_id)
      and s.title = r.title;

    -- is_hot を必ず明示して INSERT する。
    -- ここが今回の主修正。
    insert into public.songs (
      version_id,
      is_hot,
      title,
      part,
      level
    )
    values (
      r.version_id,
      (v_is_hot or v_existing_hot),
      r.title,
      r.part,
      trunc(p_level::numeric, 2)
    )
    on conflict (version_id, title, part)
    do update set
      level = excluded.level,
      is_hot = coalesce(public.songs.is_hot, false) or excluded.is_hot
    returning id into v_song_id;

    if v_is_hot or v_existing_hot then
      update public.songs
      set is_hot = true
      where (r.version_id is null or version_id = r.version_id)
        and title = r.title;
    end if;

    -- 承認待ち申請に紐づいて保存されていたスコアを実曲へ接続。
    update public.user_scores
    set song_id = v_song_id,
        song_request_id = null,
        updated_at = now()
    where song_request_id = p_request_id;
  end if;

  update public.song_requests
  set status = 'approved',
      proposed_level = trunc(p_level::numeric, 2),
      reviewed_at = now(),
      reviewed_by = auth.uid()
  where id = p_request_id;

  return v_song_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.approve_song_request_with_title(p_request_id uuid, p_title text, p_level numeric, p_is_hot boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.song_requests%rowtype;
  v_song_id uuid;
  v_existing_hot boolean := false;
  v_is_hot boolean := coalesce(p_is_hot, false);
  v_title text := nullif(btrim(p_title), '');
begin
  if not public.is_admin() then
    raise exception '管理者権限がありません。';
  end if;

  if v_title is null then
    raise exception '承認する曲名を入力してください。';
  end if;

  if p_level is null or p_level <= 0 or p_level > 9.99 then
    raise exception '難易度は0.01～9.99の範囲で入力してください。';
  end if;

  select *
    into r
  from public.song_requests
  where id = p_request_id
    and status = 'pending'
  for update;

  if not found then
    raise exception '対象の登録依頼が見つかりません。';
  end if;

  if coalesce(r.request_type, 'new_song') = 'level_correction' then
    -- 難易度修正依頼は既存song_idが確定しているため曲名変更はしない。
    if r.current_song_id is null then
      raise exception '修正対象の譜面が見つかりません。';
    end if;

    update public.songs
    set level = trunc(p_level::numeric, 2)
    where id = r.current_song_id
      and (r.version_id is null or version_id = r.version_id)
    returning id into v_song_id;

    if v_song_id is null then
      raise exception '修正対象の譜面が見つかりません。';
    end if;

    if v_is_hot then
      update public.songs
      set is_hot = true
      where (r.version_id is null or version_id = r.version_id)
        and title = r.title;
    end if;

  else
    -- 修正後の正式曲名を申請にも保存する。
    update public.song_requests
    set title = v_title
    where id = p_request_id;

    -- 同名曲がすでにHOTならHOT属性を引き継ぐ。
    select coalesce(bool_or(coalesce(s.is_hot, false)), false)
      into v_existing_hot
    from public.songs s
    where (r.version_id is null or s.version_id = r.version_id)
      and s.title = v_title;

    -- 修正後タイトル + Part が既存なら新規重複を作らずその譜面へ統合。
    insert into public.songs (
      version_id,
      is_hot,
      title,
      part,
      level
    )
    values (
      r.version_id,
      (v_is_hot or v_existing_hot),
      v_title,
      r.part,
      trunc(p_level::numeric, 2)
    )
    on conflict (version_id, title, part)
    do update set
      level = excluded.level,
      is_hot = coalesce(public.songs.is_hot, false) or excluded.is_hot
    returning id into v_song_id;

    if v_is_hot or v_existing_hot then
      update public.songs
      set is_hot = true
      where (r.version_id is null or version_id = r.version_id)
        and title = v_title;
    end if;

    -- 申請と同時に保存されたユーザーのスコアを正式マスターへ接続。
    update public.user_scores
    set song_id = v_song_id,
        song_request_id = null,
        updated_at = now()
    where song_request_id = p_request_id;
  end if;

  update public.song_requests
  set status = 'approved',
      proposed_level = trunc(p_level::numeric, 2),
      reviewed_at = now(),
      reviewed_by = auth.uid()
  where id = p_request_id;

  return v_song_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.reject_song_request(p_request_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_admin() then
    raise exception '管理者権限がありません。';
  end if;

  if not exists (
    select 1
    from public.song_requests
    where id = p_request_id
      and status = 'pending'
  ) then
    raise exception '対象の登録依頼が見つかりません。';
  end if;

  delete from public.user_scores
  where song_request_id = p_request_id;

  update public.song_requests
  set
    status = 'rejected',
    reviewed_at = now(),
    reviewed_by = auth.uid()
  where id = p_request_id;

  return true;
end;
$function$;

create or replace view public.my_score_details with (security_invoker=true) as  SELECT us.id AS score_id,
    us.user_id,
    us.song_id,
    us.song_request_id,
    COALESCE(s.is_hot, false) AS is_hot,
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
    s.official_order
   FROM (((user_scores us
     LEFT JOIN songs s ON ((s.id = us.song_id)))
     LEFT JOIN song_requests sr ON ((sr.id = us.song_request_id)))
     LEFT JOIN game_versions gv ON ((gv.id = COALESCE(s.version_id, sr.version_id))))
  WHERE (us.user_id = auth.uid());

drop function public.settle_song_requests_after_update();
drop function public.settle_song_requests_after_insert();
drop function public.admin_list_song_requests(text);
drop function public.admin_approve_song_requests(uuid, text, text, numeric, boolean);
drop function public.admin_reject_song_requests(uuid);
drop function public.song_request_group(uuid);
drop function public.song_request_group_key(public.song_requests);
drop function public.settle_song_request(uuid, uuid, text);
drop index public.song_requests_current_song_idx;
alter table public.song_requests
  drop column proposed_is_hot, drop column rejected_level, drop column rejected_is_hot;
notify pgrst, 'reload schema';
commit;
