package kr.tftgg.api;

import jakarta.persistence.criteria.Predicate;
import java.time.Instant;
import java.util.*;
import java.util.stream.Stream;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;

@Service
class CompositionService {
    private final CompositionRepository compositions;
    private final MatchRepository matches;
    private final IngestStateRepository state;
    private final CatalogEntryRepository catalogEntries;
    private final CompositionObservationRepository observations;
    private final JsonData json;
    CompositionService(CompositionRepository compositions, MatchRepository matches, IngestStateRepository state, CatalogEntryRepository catalogEntries, CompositionObservationRepository observations, JsonData json) {
        this.compositions = compositions; this.matches = matches; this.state = state; this.catalogEntries = catalogEntries; this.observations = observations; this.json = json;
    }
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ) public ApiModels.CompositionPage list(int page, int size, String search, String unit, String sort, long minSamples) {
        if (search.length() > 100 || unit.length() > 160) throw ApiException.invalid("검색 조건이 너무 깁니다.");
        if (!Set.of("sample","placement","top4").contains(sort) || minSamples < 1) throw ApiException.invalid("정렬은 sample·placement·top4, 최소 표본은 1 이상의 정수여야 합니다.");
        Pageable paging = DeckService.paging(page,size,Sort.unsorted());
        String term = search.trim().toLowerCase(Locale.ROOT), exactUnit = unit.trim();
        List<String> namedIds = new ArrayList<>();
        IngestState summary = state.findById(1).orElseThrow(ApiException::notReady);
        if (!term.isEmpty() && summary.currentReleaseId != null) {
            for (CatalogEntry entry : catalogEntries.findByReleaseIdAndKind(summary.currentReleaseId, "champion")) {
                if (entry.name.toLowerCase(Locale.ROOT).contains(term)) namedIds.add(entry.externalId);
            }
        }
        Specification<CompositionEntity> filter = (root, query, builder) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(builder.greaterThanOrEqualTo(root.get("sampleBoards"), minSamples));
            if (!term.isEmpty()) {
                List<Predicate> alternatives = new ArrayList<>();
                alternatives.add(builder.like(root.get("unitSearch"), "%" + escape(term) + "%", '\\'));
                for (String id : namedIds) alternatives.add(builder.like(root.get("unitIds"), "%" + escape(json.write(id)) + "%", '\\'));
                predicates.add(builder.or(alternatives.toArray(Predicate[]::new)));
            }
            if (!exactUnit.isEmpty()) predicates.add(builder.like(root.get("unitIds"), "%" + escape(json.write(exactUnit)) + "%", '\\'));
            // Apply ratio sorting in the database before LIMIT/OFFSET. Cast before division
            // so PostgreSQL cannot truncate fractional placement or top-four rates.
            if (query.getResultType() != Long.class && query.getResultType() != long.class) {
                var samples = root.<Long>get("sampleBoards");
                var bySamples = builder.desc(samples);
                var byId = builder.asc(root.get("id"));
                if (sort.equals("placement")) query.orderBy(builder.asc(builder.quot(builder.toDouble(root.get("placementSum")),samples)),bySamples,byId);
                else if (sort.equals("top4")) query.orderBy(builder.desc(builder.quot(builder.toDouble(root.get("top4")),samples)),bySamples,byId);
                else query.orderBy(bySamples,byId);
            }
            return builder.and(predicates.toArray(Predicate[]::new));
        };
        Page<CompositionEntity> result = compositions.findAll(filter, paging);
        return new ApiModels.CompositionPage(result.stream().map(this::toDto).toList(), page, size, result.getTotalElements(), result.getTotalPages(),
            new ApiModels.Coverage("unverified",false), new ApiModels.DataSummary(matches.count(),compositions.totalBoards(),compositions.count(),summary.lastIngestedAt));
    }
    @Transactional(readOnly=true) public ApiModels.Composition get(String id) { return toDto(compositions.findById(id).orElseThrow(ApiException::missing)); }
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ) public ApiModels.CompositionInsights insights(String id) {
        CompositionEntity composition = compositions.findById(id).orElseThrow(ApiException::missing);
        long observedBoards = 0;
        long[] placements = new long[8];
        Map<String,UnitCounts> units = new TreeMap<>();
        Instant first = null, last = null;
        // The query is scoped to one composition, covered by (composition_id,id).
        // Projection streaming avoids retaining an entity or board list for every sample.
        try (Stream<CompositionObservationRepository.BoardObservation> stream = observations.streamByCompositionId(id)) {
            for (var iterator = stream.iterator(); iterator.hasNext();) {
                var board = iterator.next();
                observedBoards++; placements[board.getPlacement()-1]++;
                Instant playedAt = board.getPlayedAt();
                if (first == null || playedAt.isBefore(first)) first = playedAt;
                if (last == null || playedAt.isAfter(last)) last = playedAt;
                for (ApiModels.MatchUnit unit : json.readMatchUnits(board.getUnitsPayload())) {
                    units.computeIfAbsent(unit.characterId(), ignored -> new UnitCounts()).add(unit);
                }
            }
        }
        if (observedBoards > composition.sampleBoards) throw ApiException.dataInconsistency();
        List<ApiModels.PlacementFrequency> placementFrequencies = new ArrayList<>();
        for (int placement=1; placement<=8; placement++) placementFrequencies.add(new ApiModels.PlacementFrequency(placement,placements[placement-1],
            observedBoards == 0 ? null : (double)placements[placement-1]/observedBoards));
        long missing = composition.sampleBoards-observedBoards;
        String status = observedBoards == 0 ? "none" : missing == 0 ? "complete" : "partial";
        return new ApiModels.CompositionInsights(toDto(composition),observedBoards,new ApiModels.DetailCoverage(status,missing),
            new ApiModels.Coverage("unverified",false),observedBoards == 0 ? "none" : observedBoards == 1 ? "single_board" : "observed",false,
            new ApiModels.ObservationPeriod(first,last),placementFrequencies,
            units.entrySet().stream().map(entry -> entry.getValue().toDto(entry.getKey())).toList());
    }
    private ApiModels.Composition toDto(CompositionEntity entity) {
        return new ApiModels.Composition(entity.id,json.readStrings(entity.unitIds),entity.sampleBoards,
            (double)entity.placementSum/entity.sampleBoards,(double)entity.wins/entity.sampleBoards,(double)entity.top4/entity.sampleBoards,
            entity.platform,entity.queueId,entity.setNumber,entity.gameVersion,entity.gameType);
    }
    private static String escape(String value) { return value.replace("\\","\\\\").replace("%","\\%").replace("_","\\_"); }

    private record EquipmentKey(String idType, String itemId) {}
    private static final class ItemCounts { long instances, occurrences; }
    private static final class UnitCounts {
        long instances, knownEquipment, missingEquipment, emptyEquipment;
        final Map<Integer,Long> stars = new TreeMap<>();
        final Map<EquipmentKey,ItemCounts> items = new HashMap<>();
        void add(ApiModels.MatchUnit unit) {
            instances++; stars.merge(unit.starLevel(),1L,Long::sum);
            if (unit.itemNames() == null && unit.itemIds() == null) { missingEquipment++; return; }
            knownEquipment++;
            List<EquipmentKey> equipped;
            if (unit.itemNames() != null && !unit.itemNames().isEmpty()) equipped = unit.itemNames().stream().map(item -> new EquipmentKey("name",item)).toList();
            else if (unit.itemIds() != null && !unit.itemIds().isEmpty()) equipped = unit.itemIds().stream().map(item -> new EquipmentKey("numeric",item.toString())).toList();
            else { emptyEquipment++; return; }
            Map<EquipmentKey,Long> perInstance = new HashMap<>();
            equipped.forEach(item -> perInstance.merge(item,1L,Long::sum));
            perInstance.forEach((key,count) -> { ItemCounts totals = items.computeIfAbsent(key,ignored -> new ItemCounts()); totals.instances++; totals.occurrences+=count; });
        }
        ApiModels.ObservedUnit toDto(String id) {
            var starsDto = stars.entrySet().stream().map(entry -> new ApiModels.StarFrequency(entry.getKey(),entry.getValue(),(double)entry.getValue()/instances)).toList();
            var itemsDto = items.entrySet().stream().map(entry -> new ApiModels.EquipmentFrequency(entry.getKey().idType(),entry.getKey().itemId(),
                entry.getValue().instances,entry.getValue().occurrences,(double)entry.getValue().instances/knownEquipment))
                .sorted(Comparator.comparingLong(ApiModels.EquipmentFrequency::instances).reversed()
                    .thenComparing(Comparator.comparingLong(ApiModels.EquipmentFrequency::occurrences).reversed())
                    .thenComparing(ApiModels.EquipmentFrequency::idType).thenComparing(ApiModels.EquipmentFrequency::itemId)).toList();
            return new ApiModels.ObservedUnit(id,instances,starsDto,new ApiModels.ObservedEquipment(knownEquipment,missingEquipment,emptyEquipment,itemsDto));
        }
    }
}
