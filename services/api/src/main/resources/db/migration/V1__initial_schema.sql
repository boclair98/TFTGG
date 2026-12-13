create table catalog_releases (
  id varchar(160) primary key,
  set_number integer not null check (set_number > 0),
  bundle_version varchar(80) not null,
  locale varchar(20) not null,
  source varchar(200) not null,
  fetched_at timestamp with time zone not null,
  payload text not null,
  fingerprint varchar(64) not null
);
create table catalog_entries (
  id varchar(64) primary key,
  release_id varchar(160) not null references catalog_releases(id),
  kind varchar(20) not null,
  external_id varchar(160) not null,
  name varchar(200) not null,
  unique (release_id, kind, external_id)
);
create index ix_catalog_entry_release_kind on catalog_entries(release_id, kind);
create table workspaces (
  id varchar(36) primary key,
  token_hash varchar(64) not null unique,
  created_at timestamp with time zone not null
);
create table decks (
  id varchar(36) primary key,
  workspace_id varchar(36) not null references workspaces(id),
  release_id varchar(160) not null references catalog_releases(id),
  name varchar(120) not null,
  payload text not null,
  revision bigint not null check (revision >= 1),
  created_at timestamp with time zone not null,
  updated_at timestamp with time zone not null
);
create index ix_decks_owner_updated on decks(workspace_id, updated_at, id);
create table deck_shares (
  id varchar(36) primary key,
  workspace_id varchar(36) not null references workspaces(id),
  snapshot text not null,
  created_at timestamp with time zone not null
);
create table ingested_matches (
  id varchar(64) primary key,
  platform varchar(20) not null,
  match_id varchar(100) not null,
  fingerprint varchar(64) not null,
  payload text not null,
  ingested_at timestamp with time zone not null,
  unique (platform, match_id)
);
create table composition_stats (
  id varchar(64) primary key,
  platform varchar(20) not null,
  routing varchar(20) not null,
  queue_id integer not null check (queue_id = 1100),
  set_number integer not null,
  game_version varchar(200) not null,
  game_type varchar(100) not null,
  unit_ids text not null,
  unit_search text not null,
  sample_boards bigint not null check (sample_boards > 0),
  wins bigint not null check (wins >= 0),
  top4 bigint not null check (top4 >= 0),
  placement_sum bigint not null check (placement_sum >= 1)
);
create index ix_composition_samples on composition_stats(sample_boards, id);
create table ingest_state (
  id integer primary key,
  current_release_id varchar(160) references catalog_releases(id),
  last_ingested_at timestamp with time zone
);
insert into ingest_state(id) values (1);
