package kr.tftgg.api;

import jakarta.persistence.*;
import java.time.Instant;

@Entity @Table(name="catalog_releases")
class CatalogRelease {
    @Id @Column(length=160) String id;
    @Column(name="set_number",nullable=false) int setNumber;
    @Column(name="bundle_version",nullable=false,length=80) String bundleVersion;
    @Column(nullable=false,length=20) String locale;
    @Column(nullable=false,length=200) String source;
    @Column(name="fetched_at",nullable=false) Instant fetchedAt;
    @Column(nullable=false,columnDefinition="text") String payload;
    @Column(nullable=false,length=64) String fingerprint;
}
@Entity @Table(name="catalog_entries",uniqueConstraints=@UniqueConstraint(columnNames={"release_id","kind","external_id"}))
class CatalogEntry {
    @Id @Column(length=64) String id;
    @Column(name="release_id",nullable=false,length=160) String releaseId;
    @Column(nullable=false,length=20) String kind;
    @Column(name="external_id",nullable=false,length=160) String externalId;
    @Column(nullable=false,length=200) String name;
}
@Entity @Table(name="workspaces")
class Workspace {
    @Id @Column(length=36) String id;
    @Column(name="token_hash",nullable=false,unique=true,length=64) String tokenHash;
    @Column(name="created_at",nullable=false) Instant createdAt;
}
@Entity @Table(name="decks")
class DeckEntity {
    @Id @Column(length=36) String id;
    @Column(name="workspace_id",nullable=false,length=36) String workspaceId;
    @Column(name="release_id",nullable=false,length=160) String releaseId;
    @Column(nullable=false,length=120) String name;
    @Column(nullable=false,columnDefinition="text") String payload;
    @Column(nullable=false) long revision;
    @Column(name="created_at",nullable=false) Instant createdAt;
    @Column(name="updated_at",nullable=false) Instant updatedAt;
}
@Entity @Table(name="deck_shares")
class ShareEntity {
    @Id @Column(length=36) String id;
    @Column(name="workspace_id",nullable=false,length=36) String workspaceId;
    @Column(name="source_deck_id",length=36) String sourceDeckId;
    @Column(nullable=false,columnDefinition="text") String snapshot;
    @Column(name="created_at",nullable=false) Instant createdAt;
}
@Entity @Table(name="ingested_matches",uniqueConstraints=@UniqueConstraint(columnNames={"platform","match_id"}))
class MatchEntity {
    @Id @Column(length=64) String id;
    @Column(nullable=false,length=20) String platform;
    @Column(name="match_id",nullable=false,length=100) String matchId;
    @Column(nullable=false,length=64) String fingerprint;
    @Column(nullable=false,columnDefinition="text") String payload;
    @Column(name="ingested_at",nullable=false) Instant ingestedAt;
}
@Entity @Table(name="composition_stats")
class CompositionEntity {
    @Id @Column(length=64) String id;
    @Column(nullable=false,length=20) String platform;
    @Column(nullable=false,length=20) String routing;
    @Column(name="queue_id",nullable=false) int queueId;
    @Column(name="set_number",nullable=false) int setNumber;
    @Column(name="game_version",nullable=false,length=200) String gameVersion;
    @Column(name="game_type",nullable=false,length=100) String gameType;
    @Column(name="unit_ids",nullable=false,columnDefinition="text") String unitIds;
    @Column(name="unit_search",nullable=false,columnDefinition="text") String unitSearch;
    @Column(name="sample_boards",nullable=false) long sampleBoards;
    @Column(nullable=false) long wins;
    @Column(nullable=false) long top4;
    @Column(name="placement_sum",nullable=false) long placementSum;
}
@Entity @Table(name="composition_observations",uniqueConstraints=@UniqueConstraint(columnNames={"match_record_id","participant_slot"}))
class CompositionObservation {
    @Id @Column(length=64) String id;
    @Column(name="match_record_id",nullable=false,length=64) String matchRecordId;
    @Column(name="participant_slot",nullable=false) int participantSlot;
    @Column(name="composition_id",nullable=false,length=64) String compositionId;
    @Column(nullable=false) int placement;
    @Column(name="units_payload",nullable=false,columnDefinition="text") String unitsPayload;
    @Column(name="played_at",nullable=false) Instant playedAt;
}
@Entity @Table(name="ingest_state")
class IngestState {
    @Id Integer id;
    @Column(name="current_release_id",length=160) String currentReleaseId;
    @Column(name="last_ingested_at") Instant lastIngestedAt;
}
