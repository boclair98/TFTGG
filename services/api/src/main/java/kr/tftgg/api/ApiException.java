package kr.tftgg.api;

import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;

class ApiException extends RuntimeException {
    final HttpStatus status;
    final String code;
    final Map<String,Object> details;
    ApiException(HttpStatus status, String code, String message) {
        this(status, code, message, Map.of());
    }
    private ApiException(HttpStatus status, String code, String message, Map<String,Object> details) {
        super(message); this.status = status; this.code = code; this.details = details;
    }
    static ApiException invalidMatch(int index, String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, "INVALID_INPUT", message, Map.of("fields", List.of("matches["+index+"]")));
    }
    static ApiException invalid(String message) { return new ApiException(HttpStatus.BAD_REQUEST, "INVALID_INPUT", message); }
    static ApiException unauthorized() { return new ApiException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", "유효한 작업공간 또는 적재 인증이 필요합니다."); }
    static ApiException missing() { return new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "요청한 항목을 찾을 수 없습니다."); }
    static ApiException conflict(String message) { return new ApiException(HttpStatus.CONFLICT, "CONFLICT", message); }
    static ApiException snapshotConflict() { return new ApiException(HttpStatus.CONFLICT, "SNAPSHOT_CONFLICT", "이미 저장된 경기 ID와 다른 본문이 전달됐습니다."); }
    static ApiException notReady() { return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "CATALOG_NOT_READY", "카탈로그 데이터가 아직 준비되지 않았습니다."); }
    static ApiException dataInconsistency() { return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "DATA_INCONSISTENCY", "저장된 통계와 관측 상세가 일치하지 않습니다. 데이터 점검 후 다시 시도하세요."); }
}
