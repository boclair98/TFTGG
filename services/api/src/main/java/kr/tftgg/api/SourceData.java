package kr.tftgg.api;

import java.time.Instant;
import java.util.*;
import java.util.regex.Pattern;

/** Rules shared by the ingest boundary and the public observation projections. */
final class SourceData {
    private SourceData() {}
    private static final Map<String,String> REGIONS = Map.ofEntries(
        Map.entry("kr","asia"), Map.entry("jp1","asia"), Map.entry("na1","americas"), Map.entry("br1","americas"),
        Map.entry("la1","americas"), Map.entry("la2","americas"), Map.entry("euw1","europe"), Map.entry("eun1","europe"),
        Map.entry("tr1","europe"), Map.entry("ru","europe"), Map.entry("me1","europe"),
        Map.entry("oc1","sea"), Map.entry("sg2","sea"), Map.entry("tw2","sea"), Map.entry("vn2","sea"),
        Map.entry("ph2","sea"), Map.entry("th2","sea"));
    private static final Instant FIRST = Instant.parse("2019-01-01T00:00:00Z");
    private static final Instant LAST = Instant.parse("2100-01-01T00:00:00Z");
    private static final Pattern MATCH_ID = Pattern.compile("[A-Za-z][A-Za-z0-9]*_\\d+");
    private static final Pattern GAME_ID = Pattern.compile("[A-Za-z0-9_][A-Za-z0-9_+.'-]*");
    private static final Pattern PRIVATE_MARKER = Pattern.compile(
        "(?i)RGAPI-|\\bbearer\\s|puuid|riotidgamename|riotidtagline|(?:api[_-]?key|token|authorization)\\s*[:=]"
        + "|(?<![a-z0-9])(?:" + String.join("|", REGIONS.keySet()) + ")_\\d+(?![a-z0-9])"
        + "|(?<![a-z0-9_-])[a-z0-9_-]{78}(?![a-z0-9_-])");
    private static final Pattern INVALID_TEXT = Pattern.compile("[\\p{Cc}\\p{Cf}\\p{Cs}#@]");

    static boolean privateMarker(String text) {
        return text != null && PRIVATE_MARKER.matcher(text).find();
    }
    static boolean supportedTime(Instant value) {
        return value != null && !value.isBefore(FIRST) && !value.isAfter(LAST);
    }
    static boolean validScope(String platform, String routing, int queueId, int setNumber, String version, String type) {
        return platform != null && routing != null && routing.equals(REGIONS.get(platform))
            && queueId == 1100 && setNumber > 0 && validText(version) && validId(type);
    }
    private static boolean validText(String text) {
        return text != null && !text.isBlank() && text.equals(text.strip())
            && !INVALID_TEXT.matcher(text).find() && !privateMarker(text);
    }
    static boolean validId(String value) {
        return value != null && value.length() <= ApiModels.MAX_OBSERVED_ID_LENGTH && GAME_ID.matcher(value).matches() && !privateMarker(value);
    }
    // Schema-v1 previously accepted outer spaces. Check the unpadded value
    // for safety on read only; hashes and returned IDs keep their original bytes.
    static String storedText(String value) {
        if (value == null || INVALID_TEXT.matcher(value).find()) return null;
        return value.strip();
    }
    static boolean readableId(String value) {
        return value != null && value.length() <= ApiModels.MAX_OBSERVED_ID_LENGTH && validId(storedText(value));
    }
    static boolean validUnit(ApiModels.MatchUnit unit, boolean stored) {
        if (unit == null || !(stored ? readableId(unit.characterId()) : validId(unit.characterId()))
            || unit.starLevel() < 1 || unit.starLevel() > ApiModels.MAX_OBSERVED_STAR) return false;
        if (unit.itemNames() != null) {
            if (unit.itemNames().size() > ApiModels.MAX_OBSERVED_ITEMS) return false;
            for (String name : unit.itemNames()) if (!(stored ? readableId(name) : validId(name))) return false;
        }
        if (unit.itemIds() != null) {
            if (unit.itemIds().size() > ApiModels.MAX_OBSERVED_ITEMS) return false;
            for (Long id : unit.itemIds()) if (id == null || id < 0 || id > ApiModels.MAX_NUMERIC_ITEM_ID) return false;
        }
        return true;
    }
    static void validate(ApiModels.MatchBatch batch) {
        if (!batch.routing().equals(REGIONS.get(batch.platform()))) throw ApiException.invalid("플랫폼과 라우팅 조합이 일치하지 않습니다.");
        Set<String> excluded = new HashSet<>();
        for (String id : batch.excludedMatchIds()) {
            // An out-of-platform match can legitimately be in the collector's exclusion list.
            if (!MATCH_ID.matcher(id).matches() || !excluded.add(id.toUpperCase(Locale.ROOT))) {
                throw ApiException.invalid("제외 경기 ID가 잘못됐거나 중복됐습니다.");
            }
        }
        for (int index = 0; index < batch.matches().size(); index++) {
            ApiModels.SanitizedMatch match = batch.matches().get(index);
            if (!batch.platform().equals(match.platform()) || !batch.routing().equals(match.routing())
                || !MATCH_ID.matcher(match.matchId()).matches()
                || !match.matchId().regionMatches(true, 0, batch.platform()+"_", 0, batch.platform().length()+1)
                || excluded.contains(match.matchId().toUpperCase(Locale.ROOT))) {
                throw ApiException.invalidMatch(index, "경기 ID와 수집 지역 또는 제외 목록이 일치하지 않습니다.");
            }
            if (!validScope(match.platform(),match.routing(),match.queueId(),match.setNumber(),match.gameVersion(),match.gameType())
                || (match.providerEndOfGameResult() != null && !validText(match.providerEndOfGameResult()))) {
                throw ApiException.invalidMatch(index, "경기 범위 또는 종료 상태를 확인하세요.");
            }
            if (!supportedTime(match.playedAt()) || !supportedTime(match.collectedAt())
                || match.collectedAt().isBefore(match.playedAt())
                || (match.gameCreatedAt() != null && (!supportedTime(match.gameCreatedAt()) || match.gameCreatedAt().isAfter(match.playedAt())))) {
                throw ApiException.invalidMatch(index, "경기 생성·진행·수집 시각의 범위와 순서를 확인하세요.");
            }
            Set<Integer> slots = new HashSet<>(), placements = new HashSet<>();
            for (ApiModels.MatchParticipant participant : match.participants()) {
                if (!slots.add(participant.slot()) || !placements.add(participant.placement())) {
                    throw ApiException.invalidMatch(index, "경기 참가자 슬롯 또는 순위가 중복됐습니다.");
                }
                if (!participant.units().stream().allMatch(unit -> validUnit(unit,false))) {
                    throw ApiException.invalidMatch(index, "기물 또는 장비 ID 형식을 확인하세요.");
                }
            }
            if (slots.size() != 8 || placements.size() != 8) throw ApiException.invalidMatch(index, "8명 경기의 슬롯과 순위가 모두 필요합니다.");
        }
    }
}
