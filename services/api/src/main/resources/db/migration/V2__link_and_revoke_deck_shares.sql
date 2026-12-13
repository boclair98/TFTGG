alter table deck_shares add column source_deck_id varchar(36);
alter table deck_shares add constraint fk_deck_share_source
  foreign key (source_deck_id) references decks(id) on delete cascade;
create index ix_deck_share_source on deck_shares(source_deck_id, workspace_id);
