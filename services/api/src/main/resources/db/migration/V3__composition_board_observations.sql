create table composition_observations (
  id varchar(64) primary key,
  match_record_id varchar(64) not null references ingested_matches(id),
  participant_slot integer not null check (participant_slot between 0 and 7),
  composition_id varchar(64) not null references composition_stats(id),
  placement integer not null check (placement between 1 and 8),
  units_payload text not null,
  played_at timestamp with time zone not null,
  unique (match_record_id, participant_slot)
);
create index ix_observation_composition_id on composition_observations(composition_id, id);
