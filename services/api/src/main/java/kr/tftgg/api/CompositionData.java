package kr.tftgg.api;

import java.util.*;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;

@Component
class CompositionData {
    private final JsonData json;
    CompositionData(JsonData json) { this.json = json; }

    static List<String> unitIds(List<ApiModels.MatchUnit> units) {
        return units.stream().map(ApiModels.MatchUnit::characterId).sorted().toList();
    }
    String id(ApiModels.SanitizedMatch match, List<String> unitIds) {
        return id(match.platform(),match.routing(),match.queueId(),match.setNumber(),match.gameVersion(),match.gameType(),unitIds);
    }
    String observationId(String matchKey, int slot) {
        return JsonData.hash(json.write(List.of(matchKey,slot)));
    }
    private String id(String platform, String routing, int queue, int set, String version, String type, List<String> unitIds) {
        // Keep the original key layout, including the exact client build and repeated units.
        return JsonData.hash(json.write(List.of(platform,routing,queue,set,version,type,unitIds)));
    }
    List<String> checkedIds(CompositionEntity group) {
        List<String> ids;
        try { ids = json.readStrings(group.unitIds); }
        catch (JacksonException malformed) { throw ApiException.dataInconsistency(); }
        if (!SourceData.validScope(group.platform,group.routing,group.queueId,group.setNumber,
                SourceData.storedText(group.gameVersion),SourceData.storedText(group.gameType))
            || ids == null || ids.isEmpty() || ids.size() > ApiModels.MAX_OBSERVED_UNITS || !ids.stream().allMatch(SourceData::readableId)
            || !ids.equals(ids.stream().sorted().toList())
            || !group.id.equals(id(group.platform,group.routing,group.queueId,group.setNumber,group.gameVersion,group.gameType,ids))
            || group.sampleBoards <= 0) throw ApiException.dataInconsistency();
        requirePossible(group.sampleBoards, group.wins, group.top4, group.placementSum);
        return ids;
    }
    List<ApiModels.MatchUnit> checkedUnits(String payload, List<String> expectedIds) {
        List<ApiModels.MatchUnit> units;
        try { units = json.readMatchUnits(payload); }
        catch (JacksonException malformed) { throw ApiException.dataInconsistency(); }
        if (units == null || units.size() != expectedIds.size()
            || !units.stream().allMatch(unit -> SourceData.validUnit(unit,true))
            || !expectedIds.equals(unitIds(units))) throw ApiException.dataInconsistency();
        return units;
    }

    // For partial coverage the unobserved boards must still be possible: wins rank 1,
    // the rest of the top four rank 2..4, and all others rank 5..8. At zero remaining
    // boards this requires exact agreement on all three statistics.
    static void requirePossible(long boards, long wins, long top4, long sum) {
        if (boards < 0 || boards > Long.MAX_VALUE / 8 || wins < 0 || wins > top4 || top4 > boards
            || sum < wins + 2*(top4-wins) + 5*(boards-top4)
            || sum > wins + 4*(top4-wins) + 8*(boards-top4)) throw ApiException.dataInconsistency();
    }
}
