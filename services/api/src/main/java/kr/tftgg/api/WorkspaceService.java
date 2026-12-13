package kr.tftgg.api;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class WorkspaceService {
    private final WorkspaceRepository repository;
    private final SecureRandom random = new SecureRandom();
    WorkspaceService(WorkspaceRepository repository) { this.repository = repository; }
    @Transactional public ApiModels.Session create() {
        byte[] bytes = new byte[32]; random.nextBytes(bytes);
        String token = "tftgg_" + Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        Workspace workspace = new Workspace();
        workspace.id = UUID.randomUUID().toString(); workspace.tokenHash = JsonData.hash(token); workspace.createdAt = Instant.now();
        repository.save(workspace);
        return new ApiModels.Session(token, workspace.id);
    }
    @Transactional(readOnly=true) public String requireOwner(String authorization) {
        if (authorization == null || authorization.length() > 150 || !authorization.startsWith("Bearer ")) throw ApiException.unauthorized();
        String token = authorization.substring(7);
        if (!token.matches("[A-Za-z0-9_-]{32,128}")) throw ApiException.unauthorized();
        return repository.findByTokenHash(JsonData.hash(token)).orElseThrow(ApiException::unauthorized).id;
    }
}
