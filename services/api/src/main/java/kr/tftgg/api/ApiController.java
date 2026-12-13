package kr.tftgg.api;

import jakarta.validation.Valid;
import java.time.Instant;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

@RestController
class ApiController {
    private final WorkspaceService workspaces;
    private final CatalogService catalogs;
    private final DeckService decks;
    private final CompositionService compositions;
    private final MatchIngestService ingestion;
    private final IngestStateRepository state;
    private final JdbcTemplate jdbc;
    ApiController(WorkspaceService workspaces, CatalogService catalogs, DeckService decks, CompositionService compositions,
        MatchIngestService ingestion, IngestStateRepository state, JdbcTemplate jdbc) {
        this.workspaces=workspaces;this.catalogs=catalogs;this.decks=decks;this.compositions=compositions;this.ingestion=ingestion;this.state=state;this.jdbc=jdbc;
    }
    @PostMapping("/api/v1/sessions") @ResponseStatus(HttpStatus.CREATED)
    ApiModels.Session session(@RequestBody ApiModels.EmptyInput input) { return workspaces.create(); }
    @GetMapping("/api/v1/catalog") ApiModels.Catalog catalog() { return catalogs.current(); }
    @GetMapping("/api/v1/catalog/{releaseId}") ApiModels.Catalog catalogRelease(@PathVariable String releaseId) { return catalogs.release(releaseId); }
    @GetMapping("/api/v1/compositions")
    ApiModels.CompositionPage compositions(@RequestParam(defaultValue="0") int page,@RequestParam(defaultValue="30") int size,
        @RequestParam(defaultValue="") String search,@RequestParam(defaultValue="") String unit,
        @RequestParam(defaultValue="sample") String sort,@RequestParam(defaultValue="1") long minSamples) { return compositions.list(page,size,search,unit,sort,minSamples); }
    @GetMapping("/api/v1/compositions/{id}") ApiModels.Composition composition(@PathVariable String id) { return compositions.get(id); }
    @GetMapping("/api/v1/compositions/{id}/insights") ApiModels.CompositionInsights insights(@PathVariable String id) { return compositions.insights(id); }
    @GetMapping("/api/v1/decks")
    ApiModels.PageResult<ApiModels.Deck> decks(@RequestHeader(value="Authorization",required=false) String auth,
        @RequestParam(defaultValue="0") int page,@RequestParam(defaultValue="30") int size,
        @RequestParam(defaultValue="") String search) { return decks.list(workspaces.requireOwner(auth),page,size,search); }
    @GetMapping("/api/v1/decks/{id}") ApiModels.Deck deck(@RequestHeader(value="Authorization",required=false) String auth,@PathVariable String id) { return decks.get(workspaces.requireOwner(auth),id); }
    @PostMapping("/api/v1/decks") @ResponseStatus(HttpStatus.CREATED)
    ApiModels.Deck create(@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody ApiModels.DeckInput input) { return decks.create(workspaces.requireOwner(auth),input); }
    @PutMapping("/api/v1/decks/{id}")
    ApiModels.Deck update(@RequestHeader(value="Authorization",required=false) String auth,@PathVariable String id,@Valid @RequestBody ApiModels.DeckUpdate input) { return decks.update(workspaces.requireOwner(auth),id,input); }
    @DeleteMapping("/api/v1/decks/{id}") @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@RequestHeader(value="Authorization",required=false) String auth,@PathVariable String id) { decks.delete(workspaces.requireOwner(auth),id); }
    @PostMapping("/api/v1/decks/{id}/share")
    ApiModels.ShareReceipt share(@RequestHeader(value="Authorization",required=false) String auth,@PathVariable String id) { return decks.share(workspaces.requireOwner(auth),id); }
    @DeleteMapping("/api/v1/decks/{id}/shares") @ResponseStatus(HttpStatus.NO_CONTENT)
    void revokeShares(@RequestHeader(value="Authorization",required=false) String auth,@PathVariable String id) { decks.revokeShares(workspaces.requireOwner(auth),id); }
    @GetMapping("/api/v1/shared-decks/{id}") ApiModels.Deck shared(@PathVariable String id) { return decks.shared(id); }
    @PostMapping("/api/internal/catalog") @InternalIngest
    ApiModels.CatalogReceipt ingestCatalog(@Valid @RequestBody ApiModels.Catalog input) { return catalogs.ingest(input); }
    @PostMapping("/api/internal/matches") @InternalIngest
    ApiModels.IngestReceipt ingestMatches(@Valid @RequestBody ApiModels.MatchBatch input) { return ingestion.ingest(input); }
    @GetMapping("/api/health") ResponseEntity<ApiModels.Health> health() {
        try {
            jdbc.queryForObject("select 1",Integer.class);
            boolean ready=state.findById(1).map(value->value.currentReleaseId!=null).orElse(false);
            return ResponseEntity.ok(new ApiModels.Health("UP","UP",ready,Instant.now()));
        } catch (org.springframework.dao.DataAccessException exception) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(new ApiModels.Health("DOWN","DOWN",false,Instant.now()));
        }
    }
}
