-- Reversa de 13_mundo.sql. DESTRUCTIVA: borra el catálogo y el historial de /mundo. Solo con aprobación explícita.
begin;
drop function if exists public.mundo_forget(),public.mundo_my_map(uuid[]),public.mundo_my_state(),public.mundo_merge(jsonb,uuid[],uuid[],text[]),
  public.mundo_set_genres(text[]),public.mundo_react(uuid,smallint),public.mundo_genre_list(),public.mundo_search(text),public.mundo_artist(uuid,uuid[]),
  public.mundo_recommend(text,text,uuid,text,boolean,uuid[],uuid[],text[],uuid[],uuid[],int),public.mundo_kiin_history(uuid),public.mundo_taste(text[],uuid[],uuid[],uuid[]),
  public.mundo_overview(),public.mundo_card(uuid),public.mundo_links(uuid),public.mundo_label(public.artists),public.mundo_is_new(public.artists),public.mundo_rand(text),public.mundo_jaccard(text[],text[]),
  public.mundo_list(text[]),public.mundo_date_text(date,smallint);
drop table if exists public.mundo_reactions,public.mundo_views,public.mundo_rounds,public.mundo_prefs,public.mundo_config,public.artist_snapshots,public.artist_links,public.artists,public.mundo_runs,public.mundo_countries,public.mundo_genre_tags,public.mundo_genres;
drop type if exists public.mundo_run_status,public.mundo_link_status,public.mundo_link_source,public.mundo_platform,public.mundo_entry_rule,public.mundo_state;
drop function if exists public.mundo_norm(text);
commit;
