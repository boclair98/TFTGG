package kr.tftgg.api;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.HexFormat;
import java.util.List;
import org.springframework.stereotype.Component;
import tools.jackson.core.JsonParser;
import tools.jackson.core.JsonToken;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.ValueDeserializer;
import tools.jackson.databind.json.JsonMapper;

@Component
class JsonData {
    private final JsonMapper mapper;
    JsonData(JsonMapper mapper) { this.mapper = mapper; }
    String write(Object value) { return mapper.writeValueAsString(value); }
    <T> T read(String value, Class<T> type) { return mapper.readValue(value, type); }
    List<String> readStrings(String value) { return mapper.readValue(value, new TypeReference<List<String>>() {}); }
    List<ApiModels.MatchUnit> readMatchUnits(String value) { return mapper.readValue(value, new TypeReference<List<ApiModels.MatchUnit>>() {}); }
    // Source timestamps have one wire format. Numeric epochs are ambiguous (seconds vs ms).
    public static final class UtcInstant extends ValueDeserializer<Instant> {
        @Override public Instant deserialize(JsonParser parser, DeserializationContext context) {
            if (parser.hasToken(JsonToken.VALUE_STRING)) {
                try {
                    OffsetDateTime value = OffsetDateTime.parse(parser.getString());
                    if (value.getOffset().equals(ZoneOffset.UTC)) return value.toInstant();
                } catch (DateTimeParseException ignored) {
                    // Never include the source string in an error.
                }
            }
            return context.reportInputMismatch(Instant.class, "Expected an ISO 8601 UTC timestamp");
        }
    }
    static String hash(String value) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))); }
        catch (java.security.NoSuchAlgorithmException exception) { throw new IllegalStateException("SHA-256을 사용할 수 없습니다."); }
    }
}
