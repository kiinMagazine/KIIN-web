-- 13: Recomendación mundial (/mundo). Catálogo de artistas emergentes, enlaces, historial por cuenta.
-- Aditiva: solo crea tablas, tipos y funciones nuevas; no toca las existentes. Reversa: 13_mundo_down.sql.
-- El catálogo lo escribe scripts/mundo/actualizar.mjs (conexión directa, solo local por candado).
-- El navegador nunca lee las tablas del catálogo: no hay permisos de tabla para anon/authenticated;
-- todo pasa por funciones security definer que devuelven resultados acotados.
begin;

create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;

-- Normaliza texto para buscar: minúsculas y sin acentos. Inmutable para poder indexarlo.
create function public.mundo_norm(t text) returns text language sql immutable parallel safe set search_path=public,extensions,pg_temp as
$$ select lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(t,''))) $$;

create type public.mundo_state as enum ('activo','despego','fuera');
create type public.mundo_entry_rule as enum ('base','diez_anios','p85');
create type public.mundo_platform as enum ('spotify','youtube','tiktok','bandcamp','soundcloud','apple_music');
create type public.mundo_link_source as enum ('musicbrainz','wikidata');
create type public.mundo_link_status as enum ('sin_verificar','verificado','fallo','oculto');
create type public.mundo_run_status as enum ('en_curso','completa','cancelada','fallida');

create table public.mundo_genres (
  slug text primary key check(slug ~ '^[a-z]{2,20}$'),
  name_es text not null check(length(name_es) between 2 and 40),
  phrase_es text not null check(length(phrase_es) between 2 and 40),
  sort smallint not null
);
-- Tabla editable de equivalencias: etiqueta de MusicBrainz o Last.fm (minúsculas) → género KIIN.
create table public.mundo_genre_tags (
  tag text primary key check(tag=lower(tag) and length(tag) between 1 and 80),
  genre text not null references public.mundo_genres(slug) on delete cascade
);
create index mundo_genre_tags_genre on public.mundo_genre_tags(genre);

create table public.mundo_countries (
  iso char(2) primary key check(iso ~ '^[A-Z]{2}$'),
  name_es text not null,
  name_en text not null,
  lon double precision not null check(lon between -180 and 180),
  lat double precision not null check(lat between -90 and 90),
  is_target boolean not null default false,   -- uno de los 30 países con meta de 30 artistas
  as_point boolean not null default false     -- no aparece en el mapa 110m: se dibuja como punto
);

create table public.artists (
  mbid uuid primary key,
  name text not null check(length(trim(name)) between 1 and 300),
  country char(2) not null references public.mundo_countries(iso) on delete restrict,
  kind text not null check(kind in ('person','group')),
  disambiguation text not null default '' check(length(disambiguation)<=300),
  first_release date not null,
  last_release date not null,
  last_release_title text not null check(length(last_release_title) between 1 and 500),
  last_release_precision smallint not null check(last_release_precision between 1 and 3), -- 1 año, 2 mes, 3 día
  last_release_kind text,
  genres text[] not null default '{}',
  wikidata text check(wikidata ~ '^Q[0-9]+$'),
  -- Popularidad: NULL = sin dato (no es cero).
  lb_listens bigint check(lb_listens>=0),
  lb_users bigint check(lb_users>=0),
  lf_listeners bigint check(lf_listeners>=0),
  lf_playcount bigint check(lf_playcount>=0),
  growth_score real check(growth_score between 0 and 1), -- NULL hasta tener 4 semanas de datos
  growing boolean not null default false,
  state public.mundo_state not null default 'activo',
  entry_rule public.mundo_entry_rule not null default 'base',
  kiin_pick boolean not null default false,
  first_seen_at timestamptz not null default now(),
  first_seen_run bigint not null,               -- actualización en la que entró (la carga inicial no cuenta como «Nuevo»)
  last_seen_run bigint not null,
  state_changed_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search_name text generated always as (public.mundo_norm(name)) stored,
  check(last_release>=first_release),
  check(not growing or growth_score is not null)
);
create index artists_country_state on public.artists(country,state);
create index artists_search_trgm on public.artists using gin(search_name extensions.gin_trgm_ops);
create index artists_genres on public.artists using gin(genres);

create table public.artist_links (
  artist uuid not null references public.artists(mbid) on delete cascade,
  platform public.mundo_platform not null,
  url text not null check(url ~ '^https://[^/\s@:]+(/\S*)?$' and length(url)<=300), -- sin credenciales (user:pass@) antes del dominio
  source public.mundo_link_source not null,
  status public.mundo_link_status not null default 'sin_verificar',
  consecutive_failures smallint not null default 0 check(consecutive_failures>=0),
  last_failure_on date,
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(artist,platform),
  check(status<>'oculto' or consecutive_failures>=2)
);
create index artist_links_check on public.artist_links(last_checked_at nulls first);

create table public.artist_snapshots (
  artist uuid not null references public.artists(mbid) on delete cascade,
  taken_on date not null,
  lb_listens bigint check(lb_listens>=0),
  lb_users bigint check(lb_users>=0),
  lf_listeners bigint check(lf_listeners>=0),
  lf_playcount bigint check(lf_playcount>=0),
  primary key(artist,taken_on)
);

create table public.mundo_runs (
  id bigserial primary key,
  dump text not null check(dump ~ '^[0-9]{8}-[0-9]{6}$'),
  status public.mundo_run_status not null default 'en_curso',
  stage text not null default 'inicio',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  added int not null default 0 check(added>=0),
  total int not null default 0 check(total>=0),
  report jsonb not null default '{}'::jsonb, -- informe libre: ampliaciones por país, avisos
  check((status='en_curso')=(finished_at is null))
);
-- Solo una actualización a la vez.
create unique index mundo_runs_one_running on public.mundo_runs((true)) where status='en_curso';
alter table public.artists add constraint artists_run foreign key(last_seen_run) references public.mundo_runs(id) on delete restrict;
alter table public.artists add constraint artists_first_run foreign key(first_seen_run) references public.mundo_runs(id) on delete restrict;
create index artists_first_run on public.artists(first_seen_run);
create index artists_last_run on public.artists(last_seen_run);

-- Pesos configurables del orden dentro de lo no visto. Una sola fila.
create table public.mundo_config (
  id boolean primary key default true check(id),
  w_genre real not null default .45 check(w_genre>=0),
  w_like real not null default .20 check(w_like>=0),
  w_growth real not null default .15 check(w_growth>=0),
  w_novelty real not null default .15 check(w_novelty>=0),
  w_kiin real not null default .05 check(w_kiin>=0),
  top_n smallint not null default 8 check(top_n between 1 and 50),
  explore_every smallint not null default 5 check(explore_every between 2 and 50),
  check(abs(w_genre+w_like+w_growth+w_novelty+w_kiin-1)<0.001)
);
insert into public.mundo_config default values;

-- ── Datos de cada cuenta ──
create table public.mundo_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  genres text[] not null default '{}' check(cardinality(genres)<=30),
  surprises int not null default 0 check(surprises>=0),
  updated_at timestamptz not null default now()
);
-- Vuelta actual por país (al agotar un país y volver a empezar, sube en 1).
create table public.mundo_rounds (
  user_id uuid not null references auth.users(id) on delete cascade,
  country char(2) not null references public.mundo_countries(iso) on delete cascade,
  round smallint not null default 1 check(round>=1),
  primary key(user_id,country)
);
create table public.mundo_views (
  user_id uuid not null references auth.users(id) on delete cascade,
  artist uuid not null references public.artists(mbid) on delete cascade,
  country char(2) not null references public.mundo_countries(iso) on delete cascade,
  round smallint not null default 1 check(round>=1),
  first_seen_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),
  primary key(user_id,artist),
  check(seen_at>=first_seen_at)
);
create index mundo_views_user_country on public.mundo_views(user_id,country,seen_at desc);
create index mundo_views_artist on public.mundo_views(artist);
create table public.mundo_reactions (
  user_id uuid not null references auth.users(id) on delete cascade,
  artist uuid not null references public.artists(mbid) on delete cascade,
  value smallint not null check(value in (-1,1)),
  updated_at timestamptz not null default now(),
  primary key(user_id,artist)
);
create index mundo_reactions_artist on public.mundo_reactions(artist);

-- ── RLS: activado en todas las tablas nuevas ──
alter table public.mundo_genres enable row level security;
alter table public.mundo_genre_tags enable row level security;
alter table public.mundo_countries enable row level security;
alter table public.artists enable row level security;
alter table public.artist_links enable row level security;
alter table public.artist_snapshots enable row level security;
alter table public.mundo_runs enable row level security;
alter table public.mundo_config enable row level security;
alter table public.mundo_prefs enable row level security;
alter table public.mundo_rounds enable row level security;
alter table public.mundo_views enable row level security;
alter table public.mundo_reactions enable row level security;
revoke all on public.mundo_genres,public.mundo_genre_tags,public.mundo_countries,public.artists,public.artist_links,public.artist_snapshots,public.mundo_runs,public.mundo_config,public.mundo_prefs,public.mundo_rounds,public.mundo_views,public.mundo_reactions from anon,authenticated;
-- Cada quien lee solo lo suyo. Las escrituras pasan por funciones (validan y mantienen invariantes).
grant select on public.mundo_prefs,public.mundo_rounds,public.mundo_views,public.mundo_reactions to authenticated;
create policy mundo_prefs_own on public.mundo_prefs for select to authenticated using(user_id=(select auth.uid()));
create policy mundo_rounds_own on public.mundo_rounds for select to authenticated using(user_id=(select auth.uid()));
create policy mundo_views_own on public.mundo_views for select to authenticated using(user_id=(select auth.uid()));
create policy mundo_reactions_own on public.mundo_reactions for select to authenticated using(user_id=(select auth.uid()));

-- ── Utilidades ──
create function public.mundo_date_text(d date,prec smallint) returns text language sql immutable set search_path=public,pg_temp as $$
  select case prec
    when 3 then extract(day from d)::int||' de '||(array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month from d)::int]||' de '||extract(year from d)::int
    when 2 then (array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month from d)::int]||' de '||extract(year from d)::int
    else extract(year from d)::int::text end
$$;
-- «a», «a y b», «a, b y c»
create function public.mundo_list(items text[]) returns text language sql immutable set search_path=public,pg_temp as $$
  select case when cardinality(items)=0 then '' when cardinality(items)=1 then items[1]
    else array_to_string(items[1:cardinality(items)-1],', ')||' y '||items[cardinality(items)] end
$$;
create function public.mundo_jaccard(a text[],b text[]) returns real language sql immutable set search_path=public,pg_temp as $$
  select case when cardinality(a)=0 or cardinality(b)=0 then null else
    (select count(*) from (select unnest(a) intersect select unnest(b)) i)::real /
    (select count(*) from (select unnest(a) union select unnest(b)) u)::real end
$$;
-- Número pseudoaleatorio reproducible en [0,1) a partir de un texto (mismo pedido → misma respuesta).
create function public.mundo_rand(seed text) returns double precision language sql immutable set search_path=public,pg_temp as $$
  select ('x'||substr(md5(seed),1,8))::bit(32)::bigint/4294967296.0
$$;

-- «Nuevo»: entró hace menos de 30 días en una actualización posterior a la carga inicial.
create function public.mundo_is_new(a public.artists) returns boolean language sql stable set search_path=public,pg_temp as $$
  select a.first_seen_at>now()-interval '30 days' and a.first_seen_run>(select coalesce(min(id),a.first_seen_run) from public.mundo_runs where status='completa')
$$;

create function public.mundo_label(a public.artists) returns text language sql stable set search_path=public,pg_temp as $$
  select case
    when a.state='despego' then 'Ya despegó'
    when public.mundo_is_new(a) then 'Nuevo'
    when a.growing then 'En crecimiento'
    when a.entry_rule='base' then 'Emergente'
    else 'Por descubrir' end
$$;

create function public.mundo_links(p_artist uuid) returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('platform',l.platform,'url',l.url,'verified',l.status='verificado') order by array_position(array['spotify','youtube','bandcamp','soundcloud','apple_music','tiktok']::text[],l.platform::text)),'[]'::jsonb)
  from public.artist_links l where l.artist=p_artist and l.status<>'oculto'
$$;

-- Tarjeta pública de un artista (sin datos de quien la pide).
create function public.mundo_card(p_artist uuid) returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  select jsonb_build_object(
    'mbid',a.mbid,'name',a.name,'country',a.country,'country_es',c.name_es,'label',public.mundo_label(a),'state',a.state,
    'disambiguation',nullif(a.disambiguation,''),
    'genres',coalesce((select jsonb_agg(jsonb_build_object('slug',g.slug,'name',g.name_es) order by g.sort) from public.mundo_genres g where g.slug=any(a.genres)),'[]'::jsonb),
    'last_release',jsonb_build_object('title',a.last_release_title,'kind',a.last_release_kind,'date',a.last_release,'date_text',public.mundo_date_text(a.last_release,a.last_release_precision)),
    'links',public.mundo_links(a.mbid),
    'sources',jsonb_build_object('musicbrainz','https://musicbrainz.org/artist/'||a.mbid,'wikidata',case when a.wikidata is null then null else 'https://www.wikidata.org/wiki/'||a.wikidata end,'listenbrainz',a.lb_users is not null,'lastfm',a.lf_listeners is not null))
  from public.artists a join public.mundo_countries c on c.iso=a.country where a.mbid=p_artist
$$;

-- ── Resumen público: cuántos hay por país y la última actualización ──
create function public.mundo_overview() returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  select jsonb_build_object(
    'countries',coalesce((select jsonb_agg(jsonb_build_object('iso',x.country,'n',x.n)) from (select country,count(*) n from public.artists where state='activo' group by country having count(*)>=5) x),'[]'::jsonb),
    'points',coalesce((select jsonb_agg(jsonb_build_object('iso',iso,'es',name_es,'en',name_en,'c',jsonb_build_array(lon,lat))) from public.mundo_countries where as_point),'[]'::jsonb),
    'total',(select count(*) from public.artists where state='activo'),
    'last_update',(select jsonb_build_object('at',finished_at,'added',added,'total',total,'dump',dump) from public.mundo_runs where status='completa' order by id desc limit 1))
$$;

-- ── Gustos de quien pide (cuenta o parámetros del navegador) ──
-- Devuelve {genero: peso} con peso > 0. Señales: géneros elegidos (1), «Me late» (.5), historial de KIIN (.3), «No es lo mío» (-.5).
create function public.mundo_taste(p_genres text[],p_likes uuid[],p_dislikes uuid[],p_history uuid[]) returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce(jsonb_object_agg(g,w),'{}'::jsonb) from (
    select g,sum(w) w from (
      select unnest(p_genres) g,1.0 w
      union all select unnest(a.genres),.5 from public.artists a where a.mbid=any(p_likes)
      union all select unnest(a.genres),.3 from public.artists a where a.mbid=any(p_history)
      union all select unnest(a.genres),-.5 from public.artists a where a.mbid=any(p_dislikes)
    ) s where g in (select slug from public.mundo_genres) group by g having sum(w)>0) t
$$;

-- Artistas del catálogo que aparecen en el título de publicaciones de KIIN que la cuenta abrió, guardó o le gustaron.
create function public.mundo_kiin_history(p_user uuid) returns uuid[] language sql stable security definer set search_path=public,pg_temp as $$
  with p as (
    select public.mundo_norm(title) t from public.posts where id in (
      select post_id from public.post_likes where user_id=p_user
      union select post_id from public.post_saves where user_id=p_user
      union (select post_id from public.post_views where user_id=p_user order by last_viewed_at desc limit 50))
  )
  select coalesce(array_agg(distinct a.mbid),'{}') from public.artists a join p on p.t ~ ('(^|[^a-z0-9])'||regexp_replace(a.search_name,'([.^$*+?()\[\]{}|\\-])','\\\1','g')||'([^a-z0-9]|$)')
  where length(a.search_name)>=4 and exists(select 1 from p)
$$;

-- ── Recomendación: la decide el servidor ──
-- Modos: pais (tocar o buscar un país), otro («Otro de {país}»), sorpresa, genero (buscar un género).
-- Con cuenta: lee y escribe el historial. Sin cuenta: el navegador manda lo que ya vio (p_seen) y sus gustos.
-- Doble toque: con cuenta, un candado por persona serializa los pedidos y, si en los últimos 2 s ya se eligió
-- a alguien distinto del que se ve en pantalla (p_current), se devuelve ese mismo. Sin cuenta, la elección es
-- reproducible: el mismo pedido da el mismo artista.
create function public.mundo_recommend(
  p_mode text default 'pais',p_country text default null,p_current uuid default null,p_genre text default null,
  p_restart boolean default false,p_seen uuid[] default '{}',p_prefer uuid[] default '{}',
  p_genres text[] default '{}',p_likes uuid[] default '{}',p_dislikes uuid[] default '{}',p_surprise_n int default 0
) returns jsonb language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=(select auth.uid());
  cfg public.mundo_config;
  v_country char(2):=upper(nullif(p_country,''));
  v_seen uuid[]:='{}'; v_prefer uuid[]:='{}'; v_genres text[]; v_likes uuid[]; v_dislikes uuid[]; v_hist uuid[]:='{}';
  v_surprises int; v_round smallint:=1; v_taste jsonb; v_habit text[]; v_maxw real; v_explore boolean:=false;
  v_kiin_any boolean; v_pick uuid; v_reason text; v_seed text; v_total int; v_seen_n int; v_restarting boolean:=false;
  r record; v_card jsonb; v_like_name text; v_best_like real; v_match text[];
begin
  if p_mode not in ('pais','otro','sorpresa','genero') then raise exception 'Modo no válido' using errcode='22023'; end if;
  if coalesce(cardinality(p_seen),0)>1500 or coalesce(cardinality(p_prefer),0)>1500 or coalesce(cardinality(p_likes),0)>500
     or coalesce(cardinality(p_dislikes),0)>500 or coalesce(cardinality(p_genres),0)>30 then raise exception 'Demasiados datos' using errcode='22023'; end if;
  if p_mode in ('pais','otro') and (v_country is null or not exists(select 1 from public.mundo_countries where iso=v_country)) then raise exception 'País no válido' using errcode='22023'; end if;
  if p_mode='genero' and not exists(select 1 from public.mundo_genres where slug=p_genre) then raise exception 'Género no válido' using errcode='22023'; end if;
  select * into cfg from public.mundo_config;

  if uid is not null then
    perform pg_advisory_xact_lock(hashtext('mundo:'||uid::text));
    -- Doble toque: devolver lo que el pedido gemelo ya eligió.
    select v.artist into v_pick from public.mundo_views v
      where v.user_id=uid and v.seen_at>now()-interval '2 seconds' and v.artist is distinct from p_current
        and (p_mode in ('sorpresa','genero') or v.country=v_country)
      order by v.seen_at desc limit 1;
    if v_pick is not null then
      select count(*) filter (where a.state='activo'),count(*) filter (where a.state='activo' and v.user_id is not null)
        into v_total,v_seen_n
        from public.artists a left join public.mundo_views v on v.user_id=uid and v.artist=a.mbid
          and v.round>=coalesce((select round from public.mundo_rounds where user_id=uid and country=a.country),1)
        where a.country=(select country from public.artists where mbid=v_pick);
      return public.mundo_card(v_pick)||jsonb_build_object('reason','Ya te lo mostramos en este momento.','mode',p_mode,'seen',v_seen_n,'total',v_total,'repeat',true);
    end if;
    select coalesce(genres,'{}'),coalesce(surprises,0) into v_genres,v_surprises from public.mundo_prefs where user_id=uid;
    v_genres:=coalesce(v_genres,'{}'); v_surprises:=coalesce(v_surprises,0);
    select coalesce(array_agg(artist) filter (where value=1),'{}'),coalesce(array_agg(artist) filter (where value=-1),'{}') into v_likes,v_dislikes from public.mundo_reactions where user_id=uid;
    v_hist:=public.mundo_kiin_history(uid);
    if v_country is not null then
      v_round:=coalesce((select round from public.mundo_rounds where user_id=uid and country=v_country),1);
    end if;
  else
    v_genres:=coalesce(p_genres,'{}'); v_likes:=coalesce(p_likes,'{}'); v_dislikes:=coalesce(p_dislikes,'{}');
    v_seen:=coalesce(p_seen,'{}'); v_prefer:=coalesce(p_prefer,'{}'); v_surprises:=greatest(coalesce(p_surprise_n,0),0);
  end if;

  v_taste:=public.mundo_taste(v_genres,v_likes,v_dislikes,v_hist);
  select coalesce(array_agg(k order by (v_taste->>k)::real desc),'{}'),max((v_taste->>k)::real) into v_habit,v_maxw from jsonb_object_keys(v_taste) k;
  v_kiin_any:=exists(select 1 from public.artists where kiin_pick and state='activo');
  if p_mode='sorpresa' and cardinality(v_habit)>0 and (v_surprises+1)%cfg.explore_every=0 then v_explore:=true; end if;

  -- Candidatos no vistos (en la vuelta actual) y su puntuación.
  if to_regclass('pg_temp.mundo_cand') is null then
    create temporary table mundo_cand(mbid uuid,country char(2),score real,aff real,lk real,lk_name text,nov real,gr real,prev_seen timestamptz,match text[]) on commit drop;
  end if;
  truncate pg_temp.mundo_cand;
  <<build>> loop
    insert into pg_temp.mundo_cand
    select a.mbid,a.country,
      ( coalesce(cfg.w_genre*s.aff,0)+coalesce(cfg.w_like*s.lk,0)+coalesce(cfg.w_growth*a.growth_score,0)+cfg.w_novelty*s.nov+coalesce(cfg.w_kiin*s.kp,0) )
      / nullif( (case when s.aff is null then 0 else cfg.w_genre end)+(case when s.lk is null then 0 else cfg.w_like end)
               +(case when a.growth_score is null then 0 else cfg.w_growth end)+cfg.w_novelty+(case when s.kp is null then 0 else cfg.w_kiin end),0),
      s.aff,s.lk,s.lk_name,s.nov,a.growth_score,v.seen_at,
      array(select g from unnest(a.genres) g where v_taste ? g)
    from public.artists a
    left join public.mundo_views v on uid is not null and v.user_id=uid and v.artist=a.mbid
    left join public.mundo_rounds rd on uid is not null and rd.user_id=uid and rd.country=a.country
    cross join lateral (select
        -- Señal ausente del lado de la persona (sin gustos / sin «Me late») → su peso se reparte.
        -- Si la persona sí tiene gustos y el artista no tiene género, no hay evidencia de coincidencia: cuenta 0.
        case when v_maxw is null then null when cardinality(a.genres)=0 then 0
             else greatest(0,least(1,(select coalesce(sum((v_taste->>g)::real),0) from unnest(a.genres) g)/(v_maxw*sqrt(cardinality(a.genres))))) end aff,
        case when cardinality(v_likes)=0 then null
             else coalesce((select max(public.mundo_jaccard(a.genres,l.genres)) from public.artists l where l.mbid=any(v_likes)),0) end lk,
        (select l.name from public.artists l where l.mbid=any(v_likes) and cardinality(l.genres)>0 order by public.mundo_jaccard(a.genres,l.genres) desc nulls last,l.mbid limit 1) lk_name,
        case when public.mundo_is_new(a) then 1.0
             else greatest(0,1-(current_date-a.last_release)/730.0) end::real nov,
        case when v_kiin_any then a.kiin_pick::int::real end kp) s
    where a.state='activo'
      and not (a.mbid=any(v_dislikes))
      and (p_mode not in ('pais','otro') or a.country=v_country)
      and (p_mode<>'sorpresa' or a.country is distinct from (select country from public.artists where mbid=p_current))
      and (p_mode<>'genero' or p_genre=any(a.genres))
      and (not v_explore or (cardinality(a.genres)>0 and not a.genres && v_habit))
      and (case when uid is not null then (v.user_id is null or v.round<coalesce(rd.round,1)+(case when v_restarting then 1 else 0 end))
                else not (a.mbid=any(v_seen)) end);
    exit build when exists(select 1 from pg_temp.mundo_cand);
    if v_explore then v_explore:=false; continue build; end if;  -- no hay nada fuera de sus géneros: sorpresa normal
    if p_restart and p_mode in ('pais','otro') and uid is not null and not v_restarting then v_restarting:=true; continue build; end if;
    exit build;
  end loop;

  -- País: total y vistos de esta vuelta.
  if v_country is not null then
    select count(*) into v_total from public.artists where country=v_country and state='activo';
    if uid is not null then
      select count(*) into v_seen_n from public.mundo_views v join public.artists a on a.mbid=v.artist
        where v.user_id=uid and v.country=v_country and a.state='activo' and v.round>=v_round;
    else
      select count(*) into v_seen_n from public.artists where country=v_country and state='activo' and mbid=any(v_seen);
    end if;
  end if;

  if not exists(select 1 from pg_temp.mundo_cand) then
    if p_mode in ('pais','otro') then
      return jsonb_build_object('exhausted',true,'country',v_country,'country_es',(select name_es from public.mundo_countries where iso=v_country),
        'total',v_total,'seen',v_seen_n,
        'nearest',(select jsonb_build_object('iso',c.iso,'es',c.name_es) from public.mundo_countries c
          join (select country from public.artists where state='activo' group by country having count(*)>=5) x on x.country=c.iso
          cross join (select lon,lat from public.mundo_countries where iso=v_country) o
          where c.iso<>v_country
            and (uid is not null or exists(select 1 from public.artists a where a.country=c.iso and a.state='activo' and not (a.mbid=any(v_seen))))
          order by acos(least(1,greatest(-1,sin(radians(o.lat))*sin(radians(c.lat))+cos(radians(o.lat))*cos(radians(c.lat))*cos(radians(c.lon-o.lon))))) limit 1));
    end if;
    return jsonb_build_object('exhausted',true,'mode',p_mode);
  end if;

  v_seed:=coalesce(uid::text,'anon:'||md5(array_to_string(array(select x::text from unnest(v_seen) x order by 1),',')))||'|'||p_mode||'|'||coalesce(v_country,'')||'|'||coalesce(p_genre,'')||'|'||coalesce(p_current::text,'')||'|'||v_surprises||'|'||(select count(*) from pg_temp.mundo_cand);

  if v_restarting or (uid is null and cardinality(v_prefer)>0 and p_mode in ('pais','otro')) then
    -- Nueva vuelta: primero lo que vio hace más tiempo.
    select c.mbid into v_pick from pg_temp.mundo_cand c
      order by case when uid is not null then c.prev_seen end asc nulls first,
               case when uid is null then array_position(v_prefer,c.mbid) end asc nulls first, c.score desc nulls last, c.mbid limit 1;
  else
    if p_mode='sorpresa' then
      -- Primero un país al azar (entre los que tienen candidatos), luego lo mejor de ese país.
      select country into v_country from (select distinct country from pg_temp.mundo_cand) k
        order by public.mundo_rand(v_seed||'|pais|'||country) limit 1;
      delete from pg_temp.mundo_cand where country<>v_country;
    end if;
    -- Sorteo entre los mejores: el primero pesa top_n, el segundo top_n-1, …
    with top as (
      select mbid,row_number() over (order by score desc nulls last,public.mundo_rand(v_seed||mbid::text)) rk from pg_temp.mundo_cand
      order by score desc nulls last,public.mundo_rand(v_seed||mbid::text) limit cfg.top_n),
    w as (select mbid,rk,(cfg.top_n+1-rk)::real wt,sum((cfg.top_n+1-rk)::real) over (order by rk) cum,sum((cfg.top_n+1-rk)::real) over () tot from top)
    select mbid into v_pick from w where cum>=public.mundo_rand(v_seed||'|sorteo')*tot order by rk limit 1;
  end if;

  select * into r from pg_temp.mundo_cand where mbid=v_pick;
  v_country:=r.country;

  -- Motivo con señales reales.
  if v_explore then
    v_reason:=format('Para salir de lo de siempre: sueles ir por %s, y esto es %s.',
      public.mundo_list(array(select g.phrase_es from public.mundo_genres g where g.slug=any(v_habit[1:3]) order by array_position(v_habit,g.slug))),
      public.mundo_list(array(select g.phrase_es from public.mundo_genres g join public.artists a on g.slug=any(a.genres) where a.mbid=v_pick order by g.sort limit 2)));
  elsif v_restarting or (uid is null and cardinality(v_prefer)>0 and p_mode in ('pais','otro')) then
    v_reason:='Volviste a empezar: es de los que viste hace más tiempo.';
  else
    v_reason:=concat_ws(' ',
      case when p_mode='genero' then format('Buscaste %s.',(select phrase_es from public.mundo_genres where slug=p_genre)) end,
      case when cardinality(r.match)>0 then format('Coincide con tu gusto por %s.',public.mundo_list(array(select g.phrase_es from public.mundo_genres g where g.slug=any(r.match) order by g.sort limit 3))) end,
      case when r.lk is not null and r.lk>=.34 and r.lk_name is not null then format('Se parece a %s, que te latió.',r.lk_name) end,
      case when r.nov=1 then 'Entró al catálogo hace menos de 30 días.' end,
      case when r.gr is not null and r.gr>=.5 then format('Sus oyentes crecen más rápido que la mediana de %s.',(select name_es from public.mundo_countries where iso=r.country)) end);
    if v_reason='' then
      -- Sin coincidencias de gusto, lo que más pesa es la novedad del último lanzamiento.
      v_reason:=case
        when v_maxw is null then format('Aún no eliges tus géneros, así que va por novedad: está entre lo más reciente de %s que no has visto.',(select name_es from public.mundo_countries where iso=r.country))
        else format('No coincide con tus géneros; sale por novedad entre lo que no has visto de %s.',(select name_es from public.mundo_countries where iso=r.country)) end;
    end if;
  end if;

  -- Registrar (con cuenta).
  if uid is not null then
    if v_restarting then
      insert into public.mundo_rounds(user_id,country,round) values(uid,v_country,2)
        on conflict(user_id,country) do update set round=public.mundo_rounds.round+1;
    end if;
    v_round:=coalesce((select round from public.mundo_rounds where user_id=uid and country=v_country),1);
    insert into public.mundo_views(user_id,artist,country,round) values(uid,v_pick,v_country,v_round)
      on conflict(user_id,artist) do update set round=excluded.round,seen_at=greatest(now(),public.mundo_views.first_seen_at);
    if p_mode='sorpresa' then
      insert into public.mundo_prefs(user_id,surprises) values(uid,1) on conflict(user_id) do update set surprises=public.mundo_prefs.surprises+1,updated_at=now();
    end if;
    select count(*) into v_total from public.artists where country=v_country and state='activo';
    select count(*) into v_seen_n from public.mundo_views v join public.artists a on a.mbid=v.artist
      where v.user_id=uid and v.country=v_country and a.state='activo' and v.round>=v_round;
  else
    select count(*) into v_total from public.artists where country=v_country and state='activo';
    select count(*) into v_seen_n from public.artists where country=v_country and state='activo' and (mbid=any(v_seen) or mbid=v_pick);
  end if;

  return public.mundo_card(v_pick)||jsonb_build_object('reason',v_reason,'mode',p_mode,'explore',v_explore,'seen',v_seen_n,'total',v_total,
    'surprise_n',case when p_mode='sorpresa' then v_surprises+1 else v_surprises end,'restarted',v_restarting);
end;$$;

-- Un artista concreto (buscado por nombre). Si ya despegó, se dice y se ofrecen emergentes parecidos.
create function public.mundo_artist(p_artist uuid,p_seen uuid[] default '{}') returns jsonb language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare uid uuid:=(select auth.uid()); a public.artists; v_total int; v_seen int; v_round smallint;
begin
  if coalesce(cardinality(p_seen),0)>1500 then raise exception 'Demasiados datos' using errcode='22023'; end if;
  select * into a from public.artists where mbid=p_artist;
  if not found then return null; end if;
  select count(*) into v_total from public.artists where country=a.country and state='activo';
  if a.state='activo' and uid is not null then
    v_round:=coalesce((select round from public.mundo_rounds where user_id=uid and country=a.country),1);
    insert into public.mundo_views(user_id,artist,country,round) values(uid,a.mbid,a.country,v_round)
      on conflict(user_id,artist) do update set round=excluded.round,seen_at=now();
    select count(*) into v_seen from public.mundo_views v join public.artists x on x.mbid=v.artist where v.user_id=uid and v.country=a.country and x.state='activo' and v.round>=v_round;
  else
    select count(*) into v_seen from public.artists where country=a.country and state='activo' and (mbid=any(p_seen) or mbid=a.mbid);
  end if;
  return public.mundo_card(a.mbid)||jsonb_build_object('mode','artista','total',v_total,'seen',v_seen,
    'reason',case when a.state='despego' then 'Ya despegó: superó el umbral de popularidad de KIIN y dejamos de recomendarlo.' else 'Lo buscaste por su nombre.' end,
    'similar',case when a.state<>'activo' then coalesce((select jsonb_agg(jsonb_build_object('mbid',s.mbid,'name',s.name,'country',s.country,'country_es',c.name_es)) from (
        select x.mbid,x.name,x.country from public.artists x where x.state='activo' and x.mbid<>a.mbid and (x.genres && a.genres or x.country=a.country)
        order by (x.country=a.country) desc,coalesce(public.mundo_jaccard(x.genres,a.genres),0) desc,x.mbid limit 4) s join public.mundo_countries c on c.iso=s.country),'[]'::jsonb) end);
end;$$;

-- Búsqueda tolerante a errores: países (español e inglés), artistas y géneros.
create function public.mundo_search(q text) returns jsonb language plpgsql stable security definer set search_path=public,extensions,pg_temp as $$
declare n text:=public.mundo_norm(trim(left(coalesce(q,''),60)));
begin
  if length(n)<2 then return jsonb_build_object('countries','[]'::jsonb,'artists','[]'::jsonb,'genres','[]'::jsonb); end if;
  return jsonb_build_object(
    'countries',coalesce((select jsonb_agg(jsonb_build_object('iso',iso,'es',name_es,'n',cnt) order by sc desc,cnt desc) from (select * from (
      select c.iso,c.name_es,(select count(*) from public.artists a where a.country=c.iso and a.state='activo') cnt,
        greatest(similarity(public.mundo_norm(c.name_es),n),similarity(public.mundo_norm(c.name_en),n),
          case when public.mundo_norm(c.name_es) like n||'%' or public.mundo_norm(c.name_en) like n||'%' then 1 else 0 end,
          word_similarity(n,public.mundo_norm(c.name_es)),word_similarity(n,public.mundo_norm(c.name_en))) sc
      from public.mundo_countries c) x0 where sc>=.45 order by sc desc,cnt desc limit 6) x),'[]'::jsonb),
    'artists',coalesce((select jsonb_agg(jsonb_build_object('mbid',mbid,'name',name,'country',country,'country_es',country_es,'state',state) order by sc desc) from (
      select a.mbid,a.name,a.country,c.name_es country_es,a.state,greatest(similarity(a.search_name,n),case when a.search_name like n||'%' then 1 else 0 end) sc
      from public.artists a join public.mundo_countries c on c.iso=a.country
      where a.state<>'fuera' and (a.search_name % n or a.search_name like n||'%')
      order by sc desc,a.mbid limit 6) y),'[]'::jsonb),
    'genres',coalesce((select jsonb_agg(jsonb_build_object('slug',slug,'name',name_es,'n',cnt) order by sc desc) from (select * from (
      select g.slug,g.name_es,(select count(*) from public.artists a where a.state='activo' and g.slug=any(a.genres)) cnt,
        greatest(similarity(public.mundo_norm(g.name_es),n),word_similarity(n,public.mundo_norm(g.name_es)),
          coalesce((select max(similarity(t.tag,n)) from public.mundo_genre_tags t where t.genre=g.slug),0)) sc
      from public.mundo_genres g) z0 where sc>=.45 and cnt>0 order by sc desc limit 3) z),'[]'::jsonb));
end;$$;

-- Lista de géneros con cuántos artistas activos tienen.
create function public.mundo_genre_list() returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug',g.slug,'name',g.name_es) order by g.sort),'[]'::jsonb) from public.mundo_genres g
$$;

-- ── Acciones de cuenta ──
create function public.mundo_react(p_artist uuid,p_value smallint) returns void language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare uid uuid:=(select auth.uid());
begin
  if uid is null then raise exception 'Inicia sesión' using errcode='42501'; end if;
  if p_value not in (-1,0,1) then raise exception 'Valor no válido' using errcode='22023'; end if;
  if p_value=0 then delete from public.mundo_reactions where user_id=uid and artist=p_artist; return; end if;
  insert into public.mundo_reactions(user_id,artist,value) values(uid,p_artist,p_value)
    on conflict(user_id,artist) do update set value=excluded.value,updated_at=now();
end;$$;

create function public.mundo_set_genres(p_genres text[]) returns void language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare uid uuid:=(select auth.uid()); v text[];
begin
  if uid is null then raise exception 'Inicia sesión' using errcode='42501'; end if;
  v:=array(select distinct g from unnest(coalesce(p_genres,'{}')) g where g in (select slug from public.mundo_genres));
  insert into public.mundo_prefs(user_id,genres) values(uid,v) on conflict(user_id) do update set genres=excluded.genres,updated_at=now();
end;$$;

-- Al iniciar sesión: junta el historial del navegador con el de la cuenta sin duplicar (la clave primaria lo impide).
-- p_views: [{"a": mbid, "t": epoch_ms}]. Si ya existía, se conserva la primera vez vista más antigua.
create function public.mundo_merge(p_views jsonb,p_likes uuid[],p_dislikes uuid[],p_genres text[]) returns jsonb language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare uid uuid:=(select auth.uid()); n int;
begin
  if uid is null then raise exception 'Inicia sesión' using errcode='42501'; end if;
  if jsonb_typeof(coalesce(p_views,'[]'::jsonb))<>'array' or jsonb_array_length(coalesce(p_views,'[]'::jsonb))>3000
     or coalesce(cardinality(p_likes),0)>500 or coalesce(cardinality(p_dislikes),0)>500 then raise exception 'Demasiados datos' using errcode='22023'; end if;
  with src as (
    select (e->>'a')::uuid a,least(now(),to_timestamp(greatest(0,coalesce((e->>'t')::double precision,0))/1000.0)) t
    from jsonb_array_elements(coalesce(p_views,'[]'::jsonb)) e where (e->>'a') ~ '^[0-9a-f-]{36}$'),
  ins as (
    insert into public.mundo_views(user_id,artist,country,round,first_seen_at,seen_at)
    select uid,x.mbid,x.country,coalesce(rd.round,1),min(s.t),max(s.t) from src s join public.artists x on x.mbid=s.a
      left join public.mundo_rounds rd on rd.user_id=uid and rd.country=x.country group by x.mbid,x.country,rd.round
    on conflict(user_id,artist) do update set first_seen_at=least(public.mundo_views.first_seen_at,excluded.first_seen_at),
      seen_at=greatest(public.mundo_views.seen_at,excluded.seen_at)
    returning 1)
  select count(*) into n from ins;
  insert into public.mundo_reactions(user_id,artist,value)
    select uid,x.mbid,1 from public.artists x where x.mbid=any(coalesce(p_likes,'{}')) on conflict do nothing;
  insert into public.mundo_reactions(user_id,artist,value)
    select uid,x.mbid,-1 from public.artists x where x.mbid=any(coalesce(p_dislikes,'{}')) and not x.mbid=any(coalesce(p_likes,'{}')) on conflict do nothing;
  insert into public.mundo_prefs(user_id,genres)
    values(uid,array(select distinct g from unnest(coalesce(p_genres,'{}')) g where g in (select slug from public.mundo_genres)))
    on conflict(user_id) do update set genres=array(select distinct g from unnest(public.mundo_prefs.genres||excluded.genres) g),updated_at=now();
  return jsonb_build_object('views',n);
end;$$;

-- Estado de la cuenta para la interfaz: géneros, reacciones y vueltas por país.
create function public.mundo_my_state() returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  select case when (select auth.uid()) is null then null else jsonb_build_object(
    'genres',coalesce((select genres from public.mundo_prefs where user_id=(select auth.uid())),'{}'),
    'likes',coalesce((select jsonb_agg(artist) from public.mundo_reactions where user_id=(select auth.uid()) and value=1),'[]'::jsonb),
    'dislikes',coalesce((select jsonb_agg(artist) from public.mundo_reactions where user_id=(select auth.uid()) and value=-1),'[]'::jsonb)) end
$$;

-- «Tu mapa»: países descubiertos y artistas vistos en cada uno, con sus enlaces.
-- Con cuenta sale de la base; sin cuenta, de la lista que guarda el navegador (acotada).
create function public.mundo_my_map(p_ids uuid[] default '{}') returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=(select auth.uid()); v uuid[];
begin
  if coalesce(cardinality(p_ids),0)>3000 then raise exception 'Demasiados datos' using errcode='22023'; end if;
  if uid is not null then v:=array(select artist from public.mundo_views where user_id=uid order by seen_at desc limit 3000);
  else v:=coalesce(p_ids,'{}'); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('iso',c.iso,'es',c.name_es,'total',(select count(*) from public.artists t where t.country=c.iso and t.state='activo'),'artists',x.arts) order by c.name_es)
    from (select a.country,jsonb_agg(jsonb_build_object('mbid',a.mbid,'name',a.name,'label',public.mundo_label(a),'links',public.mundo_links(a.mbid)) order by a.name) arts
          from public.artists a where a.mbid=any(v) group by a.country) x join public.mundo_countries c on c.iso=x.country),'[]'::jsonb);
end;$$;

create function public.mundo_forget() returns void language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare uid uuid:=(select auth.uid());
begin
  if uid is null then raise exception 'Inicia sesión' using errcode='42501'; end if;
  delete from public.mundo_views where user_id=uid;
  delete from public.mundo_rounds where user_id=uid;
  delete from public.mundo_reactions where user_id=uid;
end;$$;

-- Permisos de funciones: nada por defecto; solo las públicas a anon y authenticated.
revoke all on function public.mundo_norm(text),public.mundo_date_text(date,smallint),public.mundo_list(text[]),public.mundo_jaccard(text[],text[]),public.mundo_rand(text),
  public.mundo_is_new(public.artists),public.mundo_label(public.artists),public.mundo_links(uuid),public.mundo_card(uuid),public.mundo_overview(),public.mundo_taste(text[],uuid[],uuid[],uuid[]),
  public.mundo_kiin_history(uuid),public.mundo_recommend(text,text,uuid,text,boolean,uuid[],uuid[],text[],uuid[],uuid[],int),public.mundo_artist(uuid,uuid[]),
  public.mundo_search(text),public.mundo_genre_list(),public.mundo_react(uuid,smallint),public.mundo_set_genres(text[]),public.mundo_merge(jsonb,uuid[],uuid[],text[]),
  public.mundo_my_state(),public.mundo_my_map(uuid[]),public.mundo_forget() from public,anon,authenticated;
grant execute on function public.mundo_overview(),public.mundo_recommend(text,text,uuid,text,boolean,uuid[],uuid[],text[],uuid[],uuid[],int),public.mundo_artist(uuid,uuid[]),
  public.mundo_search(text),public.mundo_genre_list(),public.mundo_my_map(uuid[]),public.mundo_my_state() to anon,authenticated;
grant execute on function public.mundo_react(uuid,smallint),public.mundo_set_genres(text[]),public.mundo_merge(jsonb,uuid[],uuid[],text[]),public.mundo_forget() to authenticated;
-- mundo_norm se usa en la columna generada; debe poder evaluarse al leer/escribir como dueño.
grant execute on function public.mundo_norm(text) to anon,authenticated;

commit;
