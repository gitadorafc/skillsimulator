-- 公式サイトからの同期の保存（sync_skill_records）を速くする。保存される内容は変わらない。
-- 1. 前のバージョンのオプションとコメントは、新しく登録する曲のときだけ、索引を使って探す。
--    これまでは登録済みの曲でも、1曲ごとに本人の全スコアを調べていた。
-- 2. GFの初期オプションを付ける処理も、本人の全スコアの曲名を1曲ごとに変換せず、索引から探す。
-- 元に戻すとき: v62_sync_speed_rollback.sql

create index if not exists songs_lower_title_part_idx on public.songs (lower(title), part);

-- 前のバージョンの同じ曲・同じパートから引き継ぐオプションとコメント。必ず1行返す。
create or replace function public.get_previous_score_carryover(
  p_user_id uuid, p_version_id uuid, p_title text, p_part text
)
returns table(play_option text, private_comment text)
language plpgsql
stable
set search_path to ''
as $function$
declare
  v_sort_order public.game_versions.sort_order%type;
begin
  select gv.sort_order into v_sort_order from public.game_versions gv where gv.id = p_version_id;

  select found.play_option, found.private_comment
  into play_option, private_comment
  from (
    select us.play_option, us.private_comment, us.updated_at, gv.sort_order
    from public.songs s
    join public.game_versions gv on gv.id = s.version_id
    join public.user_scores us on us.user_id = p_user_id and us.song_id = s.id
    where lower(s.title) = lower(p_title) and s.part = p_part and gv.sort_order < v_sort_order
    union all
    select us.play_option, us.private_comment, us.updated_at, gv.sort_order
    from public.user_scores us
    -- 依頼中のスコアは少ないので、1件ずつidで引く（offset 0は、依頼を全部読む計画を防ぐため）。
    cross join lateral (
      select sr.title, sr.part, sr.version_id
      from public.song_requests sr
      where sr.id = us.song_request_id
      offset 0
    ) r
    join public.game_versions gv on gv.id = r.version_id
    where us.user_id = p_user_id and us.song_request_id is not null
      and lower(r.title) = lower(p_title) and r.part = p_part and gv.sort_order < v_sort_order
  ) found
  order by found.sort_order desc, found.updated_at desc
  limit 1;

  if p_part like '%-D' then
    play_option := case when play_option = 'BASS_MIRROR' then 'BASS_MIRROR' else 'NORMAL' end;
  elsif play_option is null or play_option not in ('NORMAL','RAN','SRA','RAN+','SRA+') then
    play_option := 'NORMAL';
  end if;
  return next;
end;
$function$;

revoke all on function public.get_previous_score_carryover(uuid, uuid, text, text) from public, anon, authenticated;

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
            select previous.play_option, previous.private_comment
            into v_previous_option, v_previous_comment
            from public.get_previous_score_carryover(v_uid, p_version_id, v_title, v_part) previous;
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
          select previous.play_option, previous.private_comment
          into v_previous_option, v_previous_comment
          from public.get_previous_score_carryover(v_uid, p_version_id, v_title, v_part) previous;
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
          select previous.play_option, previous.private_comment
          into v_previous_option, v_previous_comment
          from public.get_previous_score_carryover(v_uid, p_version_id, v_title, v_part) previous;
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
        from public.songs previous_song
        join public.game_versions previous_version on previous_version.id = previous_song.version_id
        join public.user_scores previous_score
          on previous_score.user_id = v_uid and previous_score.song_id = previous_song.id
        where previous_version.sort_order < target_version.sort_order
          and previous_song.part = current_song.part
          -- v3の一致で索引から探し、従来どおりv2の一致で決める。
          and public.normalize_song_title_for_sync_v3(previous_song.title) =
              public.normalize_song_title_for_sync_v3(current_song.title)
          and public.normalize_song_title_for_sync_v2(previous_song.title) =
              public.normalize_song_title_for_sync_v2(current_song.title)
      )
      and not exists (
        select 1
        from public.user_scores previous_score
        join public.song_requests previous_request on previous_request.id = previous_score.song_request_id
        join public.game_versions previous_version on previous_version.id = previous_request.version_id
        where previous_score.user_id = v_uid
          and previous_score.song_request_id is not null
          and previous_version.sort_order < target_version.sort_order
          and previous_request.part = current_song.part
          and public.normalize_song_title_for_sync_v2(previous_request.title) =
              public.normalize_song_title_for_sync_v2(current_song.title)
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
        from public.songs previous_song
        join public.game_versions previous_version on previous_version.id = previous_song.version_id
        join public.user_scores previous_score
          on previous_score.user_id = v_uid and previous_score.song_id = previous_song.id
        where previous_version.sort_order < target_version.sort_order
          and previous_song.part = current_request.part
          -- v3の一致で索引から探し、従来どおりv2の一致で決める。
          and public.normalize_song_title_for_sync_v3(previous_song.title) =
              public.normalize_song_title_for_sync_v3(current_request.title)
          and public.normalize_song_title_for_sync_v2(previous_song.title) =
              public.normalize_song_title_for_sync_v2(current_request.title)
      )
      and not exists (
        select 1
        from public.user_scores previous_score
        join public.song_requests previous_request on previous_request.id = previous_score.song_request_id
        join public.game_versions previous_version on previous_version.id = previous_request.version_id
        where previous_score.user_id = v_uid
          and previous_score.song_request_id is not null
          and previous_version.sort_order < target_version.sort_order
          and previous_request.part = current_request.part
          and public.normalize_song_title_for_sync_v2(previous_request.title) =
              public.normalize_song_title_for_sync_v2(current_request.title)
      );
  end if;

  return query select v_saved, v_requested, v_skipped, v_pending;
end;
$function$;
