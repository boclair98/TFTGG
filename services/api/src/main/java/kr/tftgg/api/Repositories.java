package kr.tftgg.api;

import jakarta.persistence.LockModeType;
import jakarta.persistence.QueryHint;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.stream.Stream;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.*;

interface CatalogRepository extends JpaRepository<CatalogRelease,String> {}
interface CatalogEntryRepository extends JpaRepository<CatalogEntry,String> {
    List<CatalogEntry> findByReleaseIdAndKind(String releaseId, String kind);
}
interface WorkspaceRepository extends JpaRepository<Workspace,String> {
    Optional<Workspace> findByTokenHash(String tokenHash);
}
interface DeckRepository extends JpaRepository<DeckEntity,String>, JpaSpecificationExecutor<DeckEntity> {
    Page<DeckEntity> findByWorkspaceId(String workspaceId, Pageable pageable);
    Optional<DeckEntity> findByIdAndWorkspaceId(String id, String workspaceId);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select d from DeckEntity d where d.id = :id and d.workspaceId = :workspaceId")
    Optional<DeckEntity> lockOwned(String id, String workspaceId);
}
interface ShareRepository extends JpaRepository<ShareEntity,String> {
    @Modifying
    @Query("delete from ShareEntity s where s.sourceDeckId = :sourceDeckId and s.workspaceId = :workspaceId")
    int revokeOwned(String sourceDeckId, String workspaceId);
}
interface MatchRepository extends JpaRepository<MatchEntity,String> {}
interface CompositionRepository extends JpaRepository<CompositionEntity,String>, JpaSpecificationExecutor<CompositionEntity> {
    @Query("select coalesce(sum(c.sampleBoards), 0) from CompositionEntity c") long totalBoards();
}
interface CompositionObservationRepository extends JpaRepository<CompositionObservation,String> {
    List<CompositionObservation> findByMatchRecordIdIn(Collection<String> matchRecordIds);
    @Query("select o.placement as placement, o.unitsPayload as unitsPayload, o.playedAt as playedAt from CompositionObservation o where o.compositionId = :compositionId order by o.id")
    @QueryHints({@QueryHint(name="org.hibernate.fetchSize",value="256"), @QueryHint(name="org.hibernate.readOnly",value="true")})
    Stream<BoardObservation> streamByCompositionId(String compositionId);
    interface BoardObservation {
        int getPlacement();
        String getUnitsPayload();
        Instant getPlayedAt();
    }
}
interface IngestStateRepository extends JpaRepository<IngestState,Integer> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from IngestState s where s.id = 1") IngestState lockState();
}
