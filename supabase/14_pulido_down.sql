-- Reversa de 14_pulido.sql: quita reportes y nombre latino y restaura las funciones de 13_mundo.sql.
begin;
drop function if exists public.mundo_report_country(uuid,text);
drop table if exists public.mundo_country_reports;
create or replace function public.mundo_card(p_artist uuid) returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  select jsonb_build_object(
    'mbid',a.mbid,'name',a.name,'country',a.country,'country_es',c.name_es,'label',public.mundo_label(a),'state',a.state,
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
    from (select a.country,jsonb_agg(jsonb_build_object('mbid',a.mbid,'name',a.name,'label',public.mundo_label(a),'links',public.mundo_links(a.mbid)) order by a.name) arts
          from public.artists a where a.mbid=any(v) group by a.country) x join public.mundo_countries c on c.iso=x.country),'[]'::jsonb);
end;$$;
alter table public.artists drop column if exists name_latin;
commit;
