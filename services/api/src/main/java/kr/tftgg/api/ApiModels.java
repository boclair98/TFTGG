package kr.tftgg.api;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import tools.jackson.databind.annotation.JsonDeserialize;

public final class ApiModels {
    private ApiModels() {}
    public record EmptyInput() {}
    public record Session(String token, String workspaceId) {}
    public record ApiError(String code, String message, Map<String, Object> details) {}
    public record PageResult<T>(List<T> items, int page, int size, long totalElements, int totalPages) {}
    public record Capabilities(@JsonProperty(required=true) boolean synergyRules,
        @JsonProperty(required=true) boolean gamePlannerCodes) {}
    public record Champion(@NotBlank @Size(max=160) String id, @NotBlank @Size(max=200) String name,
        @Min(0) Integer cost, @Size(max=2048) String imageUrl) {}
    public record Item(@NotBlank @Size(max=160) String id, @NotBlank @Size(max=200) String name,
        @Size(max=2048) String imageUrl) {}
    public record Augment(@NotBlank @Size(max=160) String id, @NotBlank @Size(max=200) String name,
        @Size(max=2048) String imageUrl, @Size(max=20000) String description) {}
    public record Catalog(@NotBlank @Size(max=160) String releaseId, @Min(1) int setNumber,
        @NotBlank @Size(max=80) String bundleVersion, @NotBlank @Size(max=20) String locale,
        @NotBlank @Size(max=200) String source, @NotNull @JsonDeserialize(using=JsonData.UtcInstant.class) Instant fetchedAt,
        @NotEmpty @Size(max=2000) List<@NotNull @Valid Champion> champions,
        @NotEmpty @Size(max=5000) List<@NotNull @Valid Item> items,
        @NotNull @Size(max=2000) List<@NotNull @Valid Item> traits,
        @NotNull @Size(max=5000) List<@NotNull @Valid Augment> augments,
        @NotNull @Valid Capabilities capabilities) {}
    public record CatalogReceipt(String releaseId, int champions, int items, int traits, int augments) {}
    public record DeckUnit(@NotBlank @Size(max=160) String instanceId,
        @NotBlank @Size(max=160) String characterId, @Min(1) @Max(4) int starLevel,
        @NotNull @Size(max=16) List<@NotBlank @Size(max=160) String> itemIds,
        @Min(0) @Max(27) Integer cell) {}
    public record DeckInput(@NotBlank @Size(max=120) String name,
        @NotNull @Size(max=10000) String notes, @NotBlank @Size(max=160) String releaseId,
        @NotNull @Size(max=128) List<@NotNull @Valid DeckUnit> units) {}
    public record DeckUpdate(@NotBlank @Size(max=120) String name,
        @NotNull @Size(max=10000) String notes, @NotBlank @Size(max=160) String releaseId,
        @NotNull @Size(max=128) List<@NotNull @Valid DeckUnit> units, @Min(1) long revision) {
        public DeckInput input() { return new DeckInput(name, notes, releaseId, units); }
    }
    public record Deck(String name, String notes, String releaseId, List<DeckUnit> units,
        String id, long revision, Instant createdAt, Instant updatedAt) {}
    public record ShareReceipt(String shareId, String shareCode) {}
    static final int MAX_OBSERVED_UNITS=128, MAX_OBSERVED_STAR=20, MAX_OBSERVED_ITEMS=32, MAX_OBSERVED_ID_LENGTH=160;
    static final long MAX_NUMERIC_ITEM_ID=9_007_199_254_740_991L; // Collector's Number.MAX_SAFE_INTEGER
    public record MatchUnit(@JsonProperty(required=true) @NotBlank @Size(max=MAX_OBSERVED_ID_LENGTH) String characterId,
        @JsonProperty(required=true) @Min(1) @Max(MAX_OBSERVED_STAR) int starLevel,
        @JsonProperty(required=true) @Size(max=MAX_OBSERVED_ITEMS) List<@NotBlank @Size(max=MAX_OBSERVED_ID_LENGTH) String> itemNames,
        @JsonProperty(required=true) @Size(max=MAX_OBSERVED_ITEMS) List<@NotNull @Min(0) @Max(MAX_NUMERIC_ITEM_ID) Long> itemIds) {}
    public record MatchParticipant(@JsonProperty(required=true) @Min(0) @Max(7) int slot,
        @JsonProperty(required=true) @Min(1) @Max(8) int placement,
        @JsonProperty(required=true) @NotNull @Size(max=MAX_OBSERVED_UNITS) List<@NotNull @Valid MatchUnit> units) {}
    public record SanitizedMatch(@JsonProperty(required=true) @NotBlank @Size(max=100) String matchId,
        @JsonProperty(required=true) @NotBlank @Size(max=20) String platform,
        @JsonProperty(required=true) @NotBlank @Size(max=20) String routing,
        @JsonProperty(required=true) int queueId, @JsonProperty(required=true) @Min(1) int setNumber,
        @JsonProperty(required=true) @NotBlank @Size(max=200) String gameVersion,
        @JsonProperty(required=true) @NotBlank @Size(max=100) String gameType,
        @JsonProperty(required=true) @NotNull @JsonDeserialize(using=JsonData.UtcInstant.class) Instant playedAt,
        @JsonProperty(required=true) @JsonDeserialize(using=JsonData.UtcInstant.class) Instant gameCreatedAt,
        @JsonProperty(required=true) @NotNull @JsonDeserialize(using=JsonData.UtcInstant.class) Instant collectedAt,
        @JsonProperty(required=true) @Size(max=200) String providerEndOfGameResult,
        @JsonProperty(required=true) @NotNull @Size(min=8,max=8) List<@NotNull @Valid MatchParticipant> participants) {}
    public record MatchBatch(@Min(1) @Max(1) int schemaVersion,
        @NotBlank @Size(max=20) String platform, @NotBlank @Size(max=20) String routing,
        @NotNull @Size(max=1000) List<@NotNull @Valid SanitizedMatch> matches,
        @NotNull @Size(max=100000) List<@NotBlank @Size(max=100) String> excludedMatchIds) {}
    public record IngestReceipt(int inserted, int duplicates, long boards, long groups) {}
    public record Composition(String id, List<String> unitIds, long sampleBoards, double averagePlacement,
        double winRate, double top4Rate, String platform, int queueId, int setNumber,
        String gameVersion, String gameType) {}
    public record Coverage(String completeness, boolean representativePopulation) {}
    public record DataSummary(long matches, long boards, long groups, Instant lastIngestedAt) {}
    public record CompositionPage(List<Composition> items, int page, int size, long totalElements,
        int totalPages, Coverage coverage, DataSummary dataSummary) {}
    public record DetailCoverage(String status, long missingBoards) {}
    public record ObservationPeriod(Instant firstPlayedAt, Instant lastPlayedAt) {}
    public record PlacementFrequency(int placement, long boards, Double rate) {}
    public record StarFrequency(int starLevel, long instances, double rate) {}
    public record EquipmentFrequency(String idType, String itemId, long instances, long occurrences, double rate) {}
    public record ObservedEquipment(long knownInstances, long missingInstances, long emptyInstances,
        List<EquipmentFrequency> items) {}
    public record ObservedUnit(String characterId, long sampleInstances, List<StarFrequency> starLevels,
        ObservedEquipment equipment) {}
    public record CompositionInsights(Composition composition, long observedBoards, DetailCoverage detailCoverage,
        Coverage coverage, String sampleAssessment, boolean performanceValidated, ObservationPeriod observationPeriod,
        List<PlacementFrequency> placements, List<ObservedUnit> units) {}
    public record Health(String status, String database, boolean catalogReady, Instant serverTime) {}
}
