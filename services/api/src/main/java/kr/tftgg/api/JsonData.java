package kr.tftgg.api;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import org.springframework.stereotype.Component;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

@Component
class JsonData {
    private final JsonMapper mapper;
    JsonData(JsonMapper mapper) { this.mapper = mapper; }
    String write(Object value) { return mapper.writeValueAsString(value); }
    <T> T read(String value, Class<T> type) { return mapper.readValue(value, type); }
    List<String> readStrings(String value) { return mapper.readValue(value, new TypeReference<List<String>>() {}); }
    List<ApiModels.MatchUnit> readMatchUnits(String value) { return mapper.readValue(value, new TypeReference<List<ApiModels.MatchUnit>>() {}); }
    static String hash(String value) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))); }
        catch (java.security.NoSuchAlgorithmException exception) { throw new IllegalStateException("SHA-256을 사용할 수 없습니다."); }
    }
}
