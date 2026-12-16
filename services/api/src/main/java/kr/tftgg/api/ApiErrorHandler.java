package kr.tftgg.api;

import java.util.Map;
import org.springframework.http.*;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.*;

@RestControllerAdvice
class ApiErrorHandler {
    @ExceptionHandler(ApiException.class) ResponseEntity<ApiModels.ApiError> known(ApiException exception) {
        return ResponseEntity.status(exception.status).body(new ApiModels.ApiError(exception.code,exception.getMessage(),exception.details));
    }
    @ExceptionHandler(MethodArgumentNotValidException.class) ResponseEntity<ApiModels.ApiError> validation(MethodArgumentNotValidException exception) {
        return ResponseEntity.badRequest().body(new ApiModels.ApiError("INVALID_INPUT","입력 형식이나 허용 범위를 확인하세요.",
            Map.of("fields",exception.getBindingResult().getFieldErrors().stream().map(error->error.getField()).distinct().toList())));
    }
    @ExceptionHandler({org.springframework.http.converter.HttpMessageNotReadableException.class,
        org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class})
    ResponseEntity<ApiModels.ApiError> malformed(Exception exception) {
        return ResponseEntity.badRequest().body(new ApiModels.ApiError("INVALID_INPUT","JSON 필드·자료형·필수 항목을 확인하세요.",Map.of()));
    }
    @ExceptionHandler({org.springframework.web.servlet.resource.NoResourceFoundException.class,
        org.springframework.web.servlet.NoHandlerFoundException.class})
    ResponseEntity<ApiModels.ApiError> missing(Exception exception) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(new ApiModels.ApiError("NOT_FOUND","요청한 API를 찾을 수 없습니다.",Map.of()));
    }
    @ExceptionHandler(org.springframework.web.HttpRequestMethodNotSupportedException.class)
    ResponseEntity<ApiModels.ApiError> method(Exception exception) {
        return ResponseEntity.status(HttpStatus.METHOD_NOT_ALLOWED).body(new ApiModels.ApiError("METHOD_NOT_ALLOWED","지원하지 않는 요청 방식입니다.",Map.of()));
    }
    @ExceptionHandler(org.springframework.web.HttpMediaTypeNotSupportedException.class)
    ResponseEntity<ApiModels.ApiError> media(Exception exception) {
        return ResponseEntity.status(HttpStatus.UNSUPPORTED_MEDIA_TYPE).body(new ApiModels.ApiError("UNSUPPORTED_MEDIA_TYPE","JSON 형식으로 요청하세요.",Map.of()));
    }
    @ExceptionHandler({org.springframework.dao.DataIntegrityViolationException.class,
        org.springframework.orm.ObjectOptimisticLockingFailureException.class,
        org.springframework.dao.CannotAcquireLockException.class})
    ResponseEntity<ApiModels.ApiError> conflict(Exception exception) {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(new ApiModels.ApiError("CONFLICT","저장 충돌이 발생했습니다. 최신 데이터를 확인하고 다시 시도하세요.",Map.of()));
    }
    @ExceptionHandler(org.springframework.dao.DataAccessException.class) ResponseEntity<ApiModels.ApiError> database(Exception exception) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(new ApiModels.ApiError("DATABASE_UNAVAILABLE","데이터 저장소에 연결할 수 없습니다. 잠시 후 다시 시도하세요.",Map.of()));
    }
    @ExceptionHandler(Exception.class) ResponseEntity<ApiModels.ApiError> unexpected(Exception exception) {
        // Never print source payloads, Authorization headers, or exception messages.
        org.slf4j.LoggerFactory.getLogger(ApiErrorHandler.class).error("Unhandled API failure type={}",exception.getClass().getName());
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(new ApiModels.ApiError("INTERNAL_ERROR","요청을 처리하지 못했습니다. 잠시 후 다시 시도하세요.",Map.of()));
    }
}
