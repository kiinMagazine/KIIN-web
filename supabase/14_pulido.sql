-- 14: pulido visual (2026-12-29).
-- 1) Nombre en alfabeto latino para artistas cuyo nombre usa otra escritura (la tarjeta de /mundo lo usa como título).
--    Sale de MusicBrainz (alias en alfabeto latino o nombre de orden) o, si no hay, del nombre en Spotify. Nunca se inventa: null si no hay.
-- 2) Reportes de «país incorrecto» desde la tarjeta: una fila por artista (tamaño acotado) y un aviso al panel por artista.
-- Reversión: 14_pulido_down.sql. Aplicar una sola vez, después de 13.
begin;

alter table public.artists add column if not exists name_latin text check(name_latin is null or char_length(name_latin) between 1 and 300);
comment on column public.artists.name_latin is 'Nombre en alfabeto latino tomado de MusicBrainz o Spotify (scripts/mundo/nombres-latinos.mjs). Null si la fuente no lo tiene.';

create or replace function public.mundo_card(p_artist uuid) returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  select jsonb_build_object(
    'mbid',a.mbid,'name',a.name,'name_latin',a.name_latin,'country',a.country,'country_es',c.name_es,'label',public.mundo_label(a),'state',a.state,
    'disambiguation',nullif(a.disambiguation,''),
    'genres',coalesce((select jsonb_agg(jsonb_build_object('slug',g.slug,'name',g.name_es) order by g.sort) from public.mundo_genres g where g.slug=any(a.genres)),'[]'::jsonb),
    'last_release',jsonb_build_object('title',a.last_release_title,'kind',a.last_release_kind,'date',a.last_release,'date_text',public.mundo_date_text(a.last_release,a.last_release_precision)),
    'links',public.mundo_links(a.mbid),
    'sources',jsonb_build_object('musicbrainz','https://musicbrainz.org/artist/'||a.mbid,'wikidata',case when a.wikidata is null then null else 'https://www.wikidata.org/wiki/'||a.wikidata end,'listenbrainz',a.lb_users is not null,'lastfm',a.lf_listeners is not null))
  from public.artists a join public.mundo_countries c on c.iso=a.country where a.mbid=p_artist
$$;

create or replace function public.mundo_my_map(p_ids uuid[] default '{}') returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=(select auth.uid()); v uuid[];
begin
  if coalesce(cardinality(p_ids),0)>3000 then raise exception 'Demasiados datos' using errcode='22023'; end if;
  if uid is not null then v:=array(select artist from public.mundo_views where user_id=uid order by seen_at desc limit 3000);
  else v:=coalesce(p_ids,'{}'); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('iso',c.iso,'es',c.name_es,'total',(select count(*) from public.artists t where t.country=c.iso and t.state='activo'),'artists',x.arts) order by c.name_es)
    from (select a.country,jsonb_agg(jsonb_build_object('mbid',a.mbid,'name',a.name,'name_latin',a.name_latin,'label',public.mundo_label(a),'links',public.mundo_links(a.mbid)) order by a.name) arts
          from public.artists a where a.mbid=any(v) group by a.country) x join public.mundo_countries c on c.iso=x.country),'[]'::jsonb);
end;$$;

create table public.mundo_country_reports(
  artist uuid primary key references public.artists(mbid) on delete cascade,
  reports integer not null default 1 check(reports between 1 and 100000),
  last_note text not null default '' check(char_length(last_note)<=280),
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);
alter table public.mundo_country_reports enable row level security;
-- Nadie escribe directo: solo la función. El equipo lo lee desde el panel.
create policy mundo_country_reports_admin_read on public.mundo_country_reports for select to authenticated using (public.is_admin());
-- El navegador no lee ni escribe la tabla directo (la RLS ya lo impide; esto lo refuerza, como en el catálogo de la 13).
revoke all on public.mundo_country_reports from anon;
revoke insert,update,delete,truncate,references,trigger on public.mundo_country_reports from authenticated;

create function public.mundo_report_country(p_artist uuid,p_note text default '') returns void language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare v_name text; v_country text; v_note text:=left(btrim(coalesce(p_note,'')),280);
begin
  select a.name,c.name_es into v_name,v_country from public.artists a join public.mundo_countries c on c.iso=a.country where a.mbid=p_artist;
  if not found then raise exception 'Artista no encontrado' using errcode='22023'; end if;
  insert into public.mundo_country_reports as r(artist,last_note) values(p_artist,v_note)
    on conflict(artist) do update set reports=least(r.reports+1,100000),last_note=case when excluded.last_note<>'' then excluded.last_note else r.last_note end,last_at=now();
  -- Un aviso por artista y administrador (dedupe): reportes repetidos no llenan las notificaciones.
  insert into public.notifications(recipient_id,code,message,dedupe_key)
    select user_id,'mundo_pais',left(format('Mundo: revisar el país de «%s» (aparece en %s).%s',v_name,v_country,case when v_note<>'' then ' Nota: '||left(v_note,140) else '' end),300),'mundo-pais-'||p_artist
    from public.admins
    on conflict(recipient_id,dedupe_key) do nothing;
end;$$;
revoke all on function public.mundo_report_country(uuid,text) from public;
grant execute on function public.mundo_report_country(uuid,text) to anon,authenticated;

commit;
