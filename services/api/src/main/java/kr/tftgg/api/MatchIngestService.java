package kr.tftgg.api;

import jakarta.persistence.EntityManager;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import org.hibernate.Session;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class MatchIngestService {
    private final MatchRepository matches;
    private final CompositionRepository compositions;
    private final CompositionObservationRepository observations;
    private final IngestStateRepository state;
    private final JsonData json;
    private final CompositionData data;
    private final EntityManager db;
    MatchIngestService(MatchRepository matches, CompositionRepository compositions, CompositionObservationRepository observations,
                       IngestStateRepository state, JsonData json, CompositionData data, EntityManager db) {
        this.matches = matches; this.compositions = compositions; this.observations = observations; this.state = state;
        this.json = json; this.data = data; this.db = db;
    }

    private record Board(String groupId, List<String> unitIds, ApiModels.MatchParticipant participant) {}
    private record Incoming(String key, String fingerprint, ApiModels.SanitizedMatch match, List<Board> boards) {}

    @Transactional public ApiModels.IngestReceipt ingest(ApiModels.MatchBatch batch) {
        SourceData.validate(batch);
        Map<String,Incoming> incoming = prepare(batch.matches());
        IngestState locked = state.lockState();
        if (locked == null) throw ApiException.dataInconsistency();
        Set<String> existing = checkLedger(batch.platform(),incoming);
        Set<String> groupIds = new HashSet<>();
        for (Incoming game : incoming.values()) for (Board board : game.boards()) groupIds.add(board.groupId());
        Map<String,CompositionEntity> groups = new HashMap<>();
        if (!groupIds.isEmpty()) {
            for (CompositionEntity group : compositions.findAllById(groupIds)) {
                data.checkedIds(group);
                groups.put(group.id,group);
            }
        }

        // Check the state that existed before this batch. A new match must never supply
        // a missing historical statistic, even when it appears first in the request.
        List<CompositionObservation> added = new ArrayList<>();
        if (!existing.isEmpty()) checkRetries(incoming.values(),existing,groups,added);

        List<MatchEntity> newMatches = new ArrayList<>();
        List<CompositionEntity> newGroups = new ArrayList<>();
        for (Incoming game : incoming.values()) {
            if (existing.contains(game.key())) continue;
            ApiModels.SanitizedMatch match = game.match();
            MatchEntity entity = new MatchEntity();
            entity.id = game.key(); entity.platform = match.platform(); entity.matchId = match.matchId();
            entity.fingerprint = game.fingerprint(); entity.payload = json.write(match); entity.ingestedAt = Instant.now();
            newMatches.add(entity);
            for (Board board : game.boards()) {
                CompositionEntity group = groups.computeIfAbsent(board.groupId(), key -> {
                    CompositionEntity created = new CompositionEntity();
                    created.id = key; created.platform = match.platform(); created.routing = match.routing();
                    created.queueId = match.queueId(); created.setNumber = match.setNumber(); created.gameVersion = match.gameVersion();
                    created.gameType = match.gameType(); created.unitIds = json.write(board.unitIds());
                    created.unitSearch = created.unitIds.toLowerCase(Locale.ROOT);
                    newGroups.add(created);
                    return created;
                });
                int placement = board.participant().placement();
                group.sampleBoards++; group.placementSum += placement;
                if (placement == 1) group.wins++;
                if (placement <= 4) group.top4++;
                added.add(observation(game,board));
            }
        }

        // Assigned IDs are already checked under the state lock. persist avoids a second
        // existence SELECT per row from merge; loaded groups are dirty-checked by JPA.
        if (!newMatches.isEmpty() || !added.isEmpty()) db.unwrap(Session.class).setJdbcBatchSize(64);
        if (!newMatches.isEmpty()) {
            newMatches.forEach(db::persist);
            newGroups.forEach(db::persist);
            locked.lastIngestedAt = Instant.now();
            compositions.flush(); // Both foreign-key parents must exist before observations.
        }
        if (!added.isEmpty()) {
            added.forEach(db::persist);
            observations.flush();
        }
        var totals = compositions.totals();
        return new ApiModels.IngestReceipt(newMatches.size(),batch.matches().size()-newMatches.size(),totals.getBoardCount(),totals.getGroupCount());
    }

    private Map<String,Incoming> prepare(List<ApiModels.SanitizedMatch> batch) {
        Map<String,Incoming> result = new LinkedHashMap<>();
        for (ApiModels.SanitizedMatch match : batch) {
            String canonical = match.matchId().toUpperCase(Locale.ROOT);
            String fingerprint = fingerprint(match);
            Incoming other = result.get(canonical);
            if (other != null) {
                if (!other.fingerprint().equals(fingerprint)) throw ApiException.snapshotConflict();
                continue;
            }
            List<Board> boards = new ArrayList<>();
            if ("GameComplete".equals(match.providerEndOfGameResult())) {
                for (ApiModels.MatchParticipant participant : match.participants()) {
                    if (participant.units().isEmpty()) continue;
                    List<String> ids = CompositionData.unitIds(participant.units());
                    boards.add(new Board(data.id(match,ids),ids,participant));
                }
            }
            String key = JsonData.hash(json.write(List.of(match.platform(),match.matchId())));
            result.put(canonical,new Incoming(key,fingerprint,match,boards));
        }
        return result;
    }

    private Set<String> checkLedger(String platform, Map<String,Incoming> incoming) {
        if (incoming.isEmpty()) return Set.of();
        // Historical IDs kept the provider's prefix case. Query the indexed (platform,
        // match_id) pairs for all variants (at most eight), without rewriting old keys.
        Set<String> prefixes = new HashSet<>(Set.of(platform));
        for (int i=0; i<platform.length(); i++) {
            if (!Character.isLetter(platform.charAt(i))) continue;
            for (String prefix : List.copyOf(prefixes)) {
                prefixes.add(prefix.substring(0,i)+Character.toUpperCase(prefix.charAt(i))+prefix.substring(i+1));
            }
        }
        List<String> aliases = new ArrayList<>();
        for (String id : incoming.keySet()) for (String prefix : prefixes) aliases.add(prefix+id.substring(platform.length()));
        Set<String> existing = new HashSet<>();
        for (var stored : matches.ledger(platform,aliases)) {
            Incoming game = incoming.get(stored.getMatchId().toUpperCase(Locale.ROOT));
            if (!stored.getFingerprint().equals(game.fingerprint())) throw ApiException.snapshotConflict();
            if (!stored.getId().equals(game.key()) || !existing.add(game.key())) throw ApiException.dataInconsistency();
        }
        return existing;
    }

    private void checkRetries(Collection<Incoming> incoming, Set<String> existing, Map<String,CompositionEntity> groups,
                              List<CompositionObservation> added) {
        Map<String,CompositionObservation> known = new HashMap<>();
        for (CompositionObservation row : observations.findByMatchRecordIdIn(existing)) known.put(row.id,row);
        Map<String,ObservedCounts> replayed = new HashMap<>(), backfills = new HashMap<>();
        for (Incoming game : incoming) {
            if (!existing.contains(game.key())) continue;
            for (Board board : game.boards()) {
                if (!groups.containsKey(board.groupId())) throw ApiException.dataInconsistency();
                CompositionObservation expected = observation(game,board);
                replayed.computeIfAbsent(board.groupId(), ignored -> new ObservedCounts()).add(expected.placement);
                CompositionObservation row = known.remove(expected.id);
                if (row == null) {
                    added.add(expected);
                    backfills.computeIfAbsent(board.groupId(), ignored -> new ObservedCounts()).add(expected.placement);
                } else if (!row.matchRecordId.equals(expected.matchRecordId) || row.participantSlot != expected.participantSlot
                    || !row.compositionId.equals(expected.compositionId) || row.placement != expected.placement
                    || !row.unitsPayload.equals(expected.unitsPayload)
                    // SQL timestamps can round or truncate the source to microseconds.
                    || Duration.between(row.playedAt,expected.playedAt).abs().compareTo(Duration.ofNanos(1000)) >= 0) {
                    throw ApiException.dataInconsistency();
                }
            }
        }
        // Includes unexpected slots on empty boards and on non-completed matches.
        if (!known.isEmpty()) throw ApiException.dataInconsistency();
        replayed.forEach((id, counts) -> counts.check(groups.get(id)));
        if (!backfills.isEmpty()) {
            // Include observations outside this retry only when restoring missing rows.
            for (var totals : observations.observedTotals(backfills.keySet())) backfills.get(totals.getCompositionId()).include(totals);
            backfills.forEach((id, counts) -> counts.check(groups.get(id)));
        }
    }

    private static final class ObservedCounts {
        long boards, wins, top4, sum;
        void add(int placement) {
            boards++; sum += placement;
            if (placement == 1) wins++;
            if (placement <= 4) top4++;
        }
        void include(CompositionObservationRepository.ObservedTotals saved) {
            boards += saved.getBoards(); wins += saved.getWins(); top4 += saved.getTop4(); sum += saved.getPlacementSum();
        }
        void check(CompositionEntity group) {
            CompositionData.requirePossible(group.sampleBoards-boards,group.wins-wins,group.top4-top4,group.placementSum-sum);
        }
    }

    private CompositionObservation observation(Incoming game, Board board) {
        ApiModels.MatchParticipant participant = board.participant();
        CompositionObservation row = new CompositionObservation();
        row.id = data.observationId(game.key(),participant.slot());
        row.matchRecordId = game.key(); row.participantSlot = participant.slot(); row.compositionId = board.groupId();
        row.placement = participant.placement(); row.unitsPayload = json.write(participant.units()); row.playedAt = game.match().playedAt();
        return row;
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
