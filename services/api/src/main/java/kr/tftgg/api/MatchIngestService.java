package kr.tftgg.api;

import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class MatchIngestService {
    private static final Map<String,String> REGIONS = Map.ofEntries(
        Map.entry("kr","asia"), Map.entry("jp1","asia"), Map.entry("na1","americas"), Map.entry("br1","americas"),
        Map.entry("la1","americas"), Map.entry("la2","americas"), Map.entry("euw1","europe"), Map.entry("eun1","europe"),
        Map.entry("tr1","europe"), Map.entry("ru","europe"), Map.entry("me1","europe"),
        Map.entry("oc1","sea"), Map.entry("sg2","sea"), Map.entry("tw2","sea"), Map.entry("vn2","sea"));
    private final MatchRepository matches;
    private final CompositionRepository compositions;
    private final CompositionObservationRepository observations;
    private final IngestStateRepository state;
    private final JsonData json;
    MatchIngestService(MatchRepository matches, CompositionRepository compositions, CompositionObservationRepository observations, IngestStateRepository state, JsonData json) {
        this.matches = matches; this.compositions = compositions; this.observations = observations; this.state = state; this.json = json;
    }
    @Transactional public ApiModels.IngestReceipt ingest(ApiModels.MatchBatch batch) {
        if (!Objects.equals(REGIONS.get(batch.platform()), batch.routing())) throw ApiException.invalid("플랫폼과 라우팅 조합이 일치하지 않습니다.");
        if (new HashSet<>(batch.excludedMatchIds()).size() != batch.excludedMatchIds().size()) throw ApiException.invalid("제외 경기 ID가 중복됐습니다.");
        for (String id : batch.excludedMatchIds()) if (!id.matches("[A-Za-z][A-Za-z0-9]*_\\d+")) throw ApiException.invalid("제외 경기 ID 형식이 올바르지 않습니다.");
        Set<String> excluded = new HashSet<>(batch.excludedMatchIds());
        for (ApiModels.SanitizedMatch match : batch.matches()) {
            validate(match, batch.platform(), batch.routing());
            if (excluded.contains(match.matchId())) throw ApiException.invalid("제외 경기와 저장 경기가 충돌합니다.");
        }
        IngestState locked = state.lockState();
        int inserted = 0, duplicates = 0;
        Map<String,CompositionEntity> touched = new HashMap<>();
        List<String> matchKeys = batch.matches().stream().map(this::matchKey).distinct().toList();
        Map<String,CompositionObservation> knownObservations = new HashMap<>();
        if (!matchKeys.isEmpty()) {
            for (CompositionObservation observation : observations.findByMatchRecordIdIn(matchKeys)) {
                knownObservations.put(observation.id, observation);
            }
        }
        List<CompositionObservation> addedObservations = new ArrayList<>();
        for (ApiModels.SanitizedMatch match : batch.matches()) {
            String matchKey = matchKey(match);
            String fingerprint = fingerprint(match);
            MatchEntity existing = matches.findById(matchKey).orElse(null);
            boolean newMatch = existing == null;
            if (existing != null) {
                if (!existing.fingerprint.equals(fingerprint)) throw ApiException.snapshotConflict();
                duplicates++;
            } else {
                MatchEntity entity = new MatchEntity(); entity.id = matchKey; entity.platform = match.platform(); entity.matchId = match.matchId();
                entity.fingerprint = fingerprint; entity.payload = json.write(match); entity.ingestedAt = Instant.now();
                matches.saveAndFlush(entity); inserted++;
            }
            if (!"GameComplete".equals(match.providerEndOfGameResult())) continue;
            for (ApiModels.MatchParticipant participant : match.participants()) {
                if (participant.units().isEmpty()) continue;
                List<String> unitIds = participant.units().stream().map(ApiModels.MatchUnit::characterId).sorted().toList();
                String key = JsonData.hash(json.write(List.of(match.platform(), match.routing(), match.queueId(), match.setNumber(), match.gameVersion(), match.gameType(), unitIds)));
                CompositionEntity composition = touched.get(key);
                if (composition == null) {
                    composition = compositions.findById(key).orElse(null);
                    if (composition == null) {
                        // A duplicate ledger row already contributed to statistics in an older version.
                        // Missing statistics here indicate corruption, not permission to count it again.
                        if (!newMatch) throw ApiException.dataInconsistency();
                        composition = new CompositionEntity(); composition.id = key; composition.platform = match.platform(); composition.routing = match.routing();
                        composition.queueId = match.queueId(); composition.setNumber = match.setNumber(); composition.gameVersion = match.gameVersion();
                        composition.gameType = match.gameType(); composition.unitIds = json.write(unitIds); composition.unitSearch = json.write(unitIds).toLowerCase(Locale.ROOT);
                    }
                    touched.put(key, composition);
                }
                if (newMatch) {
                    composition.sampleBoards++; composition.placementSum += participant.placement();
                    if (participant.placement() == 1) composition.wins++;
                    if (participant.placement() <= 4) composition.top4++;
                }
                String observationId = JsonData.hash(json.write(List.of(matchKey, participant.slot())));
                String unitsPayload = json.write(participant.units());
                CompositionObservation observation = knownObservations.get(observationId);
                if (observation != null) {
                    if (!observation.matchRecordId.equals(matchKey) || observation.participantSlot != participant.slot()
                        || !observation.compositionId.equals(key) || observation.placement != participant.placement()
                        || !observation.unitsPayload.equals(unitsPayload)) {
                        throw ApiException.dataInconsistency();
                    }
                    // The ledger fingerprint already verifies source timestamps. A SQL timestamp
                    // may round sub-microsecond precision, so comparing it to source Instant here
                    // would reject a valid retry without any source snapshot change.
                } else {
                    observation = new CompositionObservation(); observation.id = observationId; observation.matchRecordId = matchKey;
                    observation.participantSlot = participant.slot(); observation.compositionId = key; observation.placement = participant.placement();
                    observation.unitsPayload = unitsPayload; observation.playedAt = match.playedAt();
                    knownObservations.put(observationId, observation); addedObservations.add(observation);
                }
            }
        }
        compositions.saveAllAndFlush(touched.values());
        observations.saveAllAndFlush(addedObservations);
        if (inserted > 0) { locked.lastIngestedAt = Instant.now(); state.saveAndFlush(locked); }
        return new ApiModels.IngestReceipt(inserted, duplicates, compositions.totalBoards(), compositions.count());
    }
    private String matchKey(ApiModels.SanitizedMatch match) { return JsonData.hash(json.write(List.of(match.platform(), match.matchId()))); }
    private void validate(ApiModels.SanitizedMatch match, String platform, String routing) {
        if (!match.platform().equals(platform) || !match.routing().equals(routing)
            || !match.matchId().matches("[A-Za-z][A-Za-z0-9]*_\\d+")
            || !match.matchId().split("_")[0].equalsIgnoreCase(platform)) throw ApiException.invalid("경기 ID와 수집 지역이 일치하지 않습니다.");
        if (match.queueId() != 1100) throw ApiException.invalid("표준 랭크 큐 1100만 적재할 수 있습니다.");
        Instant firstSupported=Instant.parse("2019-01-01T00:00:00Z"), lastSupported=Instant.parse("2100-01-01T00:00:00Z");
        if (match.playedAt().isBefore(firstSupported) || match.playedAt().isAfter(lastSupported)
            || (match.gameCreatedAt()!=null && (match.gameCreatedAt().isBefore(firstSupported) || match.gameCreatedAt().isAfter(lastSupported)))) {
            throw ApiException.invalid("경기 시각이 지원 범위를 벗어났습니다.");
        }
        Set<Integer> slots = new HashSet<>(), placements = new HashSet<>();
        for (ApiModels.MatchParticipant participant : match.participants()) {
            if (!slots.add(participant.slot()) || !placements.add(participant.placement())) throw ApiException.invalid("경기 참가자 슬롯 또는 순위가 중복됐습니다.");
        }
        if (slots.size() != 8 || placements.size() != 8) throw ApiException.invalid("8명 경기의 슬롯과 순위가 모두 필요합니다.");
    }
    private String fingerprint(ApiModels.SanitizedMatch match) {
        Map<String,Object> snapshot = new LinkedHashMap<>();
        snapshot.put("matchId",match.matchId()); snapshot.put("platform",match.platform()); snapshot.put("routing",match.routing());
        snapshot.put("queueId",match.queueId()); snapshot.put("setNumber",match.setNumber()); snapshot.put("gameVersion",match.gameVersion());
        snapshot.put("gameType",match.gameType()); snapshot.put("playedAt",match.playedAt()); snapshot.put("gameCreatedAt",match.gameCreatedAt());
        snapshot.put("providerEndOfGameResult",match.providerEndOfGameResult()); snapshot.put("participants",match.participants());
        return JsonData.hash(json.write(snapshot));
    }
}
