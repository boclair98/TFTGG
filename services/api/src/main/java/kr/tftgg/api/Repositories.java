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
    @Query("""
        select r.setNumber as setNumber, e.externalId as externalId
        from CatalogRelease r, CatalogEntry e
        where r.id = :releaseId and e.releaseId = r.id and e.kind = 'champion' and locate(:term, lower(e.name)) > 0
        """)
    List<ChampionNameMatch> championNames(String releaseId, String term);
    interface ChampionNameMatch {
        int getSetNumber();
        String getExternalId();
    }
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
interface MatchRepository extends JpaRepository<MatchEntity,String> {
    @Query("""
        select m.id as id, m.matchId as matchId, m.fingerprint as fingerprint
        from MatchEntity m where m.platform = :platform and m.matchId in :matchIds
        """)
    List<LedgerEntry> ledger(String platform, Collection<String> matchIds);
    interface LedgerEntry {
        String getId();
        String getMatchId();
        String getFingerprint();
    }
}
interface CompositionRepository extends JpaRepository<CompositionEntity,String>, JpaSpecificationExecutor<CompositionEntity> {
    @Query("select coalesce(sum(c.sampleBoards), 0) as boardCount, count(c) as groupCount from CompositionEntity c")
    Totals totals();
    interface Totals {
        long getBoardCount();
        long getGroupCount();
    }
}
interface CompositionObservationRepository extends JpaRepository<CompositionObservation,String> {
    List<CompositionObservation> findByMatchRecordIdIn(Collection<String> matchRecordIds);
    @Query("""
        select o.compositionId as compositionId, count(o) as boards, sum(o.placement) as placementSum,
            sum(case when o.placement = 1 then 1 else 0 end) as wins,
            sum(case when o.placement <= 4 then 1 else 0 end) as top4
        from CompositionObservation o where o.compositionId in :ids group by o.compositionId
        """)
    List<ObservedTotals> observedTotals(Collection<String> ids);
    interface ObservedTotals {
        String getCompositionId();
        long getBoards();
        long getPlacementSum();
        long getWins();
        long getTop4();
    }
    @Query("""
        select o.id as id, o.matchRecordId as matchRecordId, o.participantSlot as participantSlot,
            o.placement as placement, o.unitsPayload as unitsPayload, o.playedAt as playedAt
        from CompositionObservation o where o.compositionId = :compositionId order by o.id
        """)
    @QueryHints({@QueryHint(name="org.hibernate.fetchSize",value="256"), @QueryHint(name="org.hibernate.readOnly",value="true")})
    Stream<BoardObservation> streamByCompositionId(String compositionId);
    interface BoardObservation {
        String getId();
        String getMatchRecordId();
        int getParticipantSlot();
        int getPlacement();
        String getUnitsPayload();
        Instant getPlayedAt();
    }
}
interface IngestStateRepository extends JpaRepository<IngestState,Integer> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from IngestState s where s.id = 1") IngestState lockState();
}
