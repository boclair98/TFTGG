package kr.tftgg.api;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.jackson.autoconfigure.JsonMapperBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.config.annotation.*;
import tools.jackson.core.StreamReadFeature;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.cfg.CoercionAction;
import tools.jackson.databind.cfg.CoercionInputShape;
import tools.jackson.databind.type.LogicalType;

@Configuration
class WebConfiguration implements WebMvcConfigurer {
    private final byte[] ingestHash;
    WebConfiguration(@Value("${tftgg.ingest-token}") String ingestToken) {
        if (ingestToken == null || ingestToken.length() < 32) throw new IllegalStateException("TFTGG_INGEST_TOKEN은 32자 이상으로 설정해야 합니다.");
        this.ingestHash = JsonData.hash(ingestToken).getBytes(StandardCharsets.US_ASCII);
    }
    @Bean JsonMapperBuilderCustomizer strictInput() {
        // Reject ambiguous snapshots before binding the records. In particular, Jackson's
        // scalar coercion switch alone doesn't prevent numbers becoming identifier strings.
        return builder -> builder.enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS, DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
            .withCoercionConfig(LogicalType.Textual, config -> {
                config.setCoercion(CoercionInputShape.Integer, CoercionAction.Fail);
                config.setCoercion(CoercionInputShape.Float, CoercionAction.Fail);
                config.setCoercion(CoercionInputShape.Boolean, CoercionAction.Fail);
            });
    }
    @Override public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/**")
            .allowedOrigins("http://127.0.0.1:5173", "http://localhost:5173")
            .allowedMethods("GET", "POST", "PUT", "DELETE", "OPTIONS")
            .allowedHeaders("Authorization", "Content-Type")
            .maxAge(600);
    }
    @Override public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new HandlerInterceptor() {
            @Override public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
                // Tokens and revocable/private snapshots must not remain in HTTP caches.
                response.setHeader("Cache-Control","no-store");
                // Authenticate the actual mapped operation, not an untrusted raw URL string.
                if (handler instanceof HandlerMethod method && method.hasMethodAnnotation(InternalIngest.class)) {
                    String provided = request.getHeader("X-Ingest-Token");
                    if (provided == null || provided.length() > 512
                        || !MessageDigest.isEqual(ingestHash, JsonData.hash(provided).getBytes(StandardCharsets.US_ASCII))) {
                        throw ApiException.unauthorized();
                    }
                }
                return true;
            }
        }).addPathPatterns("/**");
    }
}
