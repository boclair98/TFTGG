package kr.tftgg.api;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest @AutoConfigureMockMvc @ActiveProfiles("test")
class ApiIntegrationTests {
    static final String INGEST="test-only-ingest-token-for-integration-tests";
    @Autowired MockMvc mvc;
    @Autowired JsonData json;
    @Autowired JdbcTemplate jdbc;
    @Autowired jakarta.persistence.EntityManagerFactory entityManagerFactory;

    @BeforeEach void clearDatabase() {
        jdbc.update("delete from deck_shares"); jdbc.update("delete from decks"); jdbc.update("delete from workspaces");
        jdbc.update("delete from composition_observations"); jdbc.update("delete from composition_stats"); jdbc.update("delete from ingested_matches");
        jdbc.update("update ingest_state set current_release_id = null, last_ingested_at = null where id = 1");
        jdbc.update("delete from catalog_entries"); jdbc.update("delete from catalog_releases");
    }

    @Test void catalogAndHealthRequireRealStorageAndProtectedIngest() throws Exception {
        mvc.perform(get("/api/health")).andExpect(status().isOk()).andExpect(jsonPath("$.database").value("UP")).andExpect(jsonPath("$.catalogReady").value(false)).andExpect(jsonPath("$.serverTime").isString());
        mvc.perform(get("/api/v1/catalog")).andExpect(status().isServiceUnavailable());
        mvc.perform(post("/api/internal/catalog").contentType(MediaType.APPLICATION_JSON).content(json.write(catalog())))
            .andExpect(status().isUnauthorized());
        importCatalog();
        mvc.perform(get("/api/v1/catalog")).andExpect(status().isOk()).andExpect(jsonPath("$.champions.length()").value(2))
            .andExpect(jsonPath("$.capabilities.gamePlannerCodes").value(false));
        mvc.perform(get("/api/health")).andExpect(jsonPath("$.catalogReady").value(true));
        ApiModels.Catalog again=catalog();
        again=new ApiModels.Catalog(again.releaseId(),again.setNumber(),again.bundleVersion(),again.locale(),again.source(),Instant.parse("2026-12-10T12:00:00Z"),again.champions(),again.items(),again.traits(),again.augments(),again.capabilities());
        mvc.perform(post("/api/internal/catalog").header("X-Ingest-Token",INGEST).contentType(MediaType.APPLICATION_JSON).content(json.write(again))).andExpect(status().isOk());
        ApiModels.Catalog changed=new ApiModels.Catalog(again.releaseId(),20,again.bundleVersion(),again.locale(),again.source(),again.fetchedAt(),again.champions(),again.items(),again.traits(),again.augments(),again.capabilities());
        mvc.perform(post("/api/internal/catalog").header("X-Ingest-Token",INGEST).contentType(MediaType.APPLICATION_JSON).content(json.write(changed))).andExpect(status().isConflict());
    }

    @Test void encodedAndMatrixPathsCannotBypassInternalAuthentication() throws Exception {
        for (String path : List.of("/api/internal/catalog","/api/%69nternal/catalog","/api;v=1/internal/catalog","/ap%69/internal/catalog")) {
            mvc.perform(post(java.net.URI.create(path)).contentType(MediaType.APPLICATION_JSON).content(json.write(catalog())))
                .andExpect(status().is4xxClientError());
        }
        assertThat(jdbc.queryForObject("select count(*) from catalog_releases",Long.class)).isZero();
        for (String path : List.of("/api/internal/matches","/api/%69nternal/matches","/api;v=1/internal/matches")) {
            mvc.perform(post(java.net.URI.create(path)).contentType(MediaType.APPLICATION_JSON).content(json.write(batch(match("KR_1","GameComplete","synthetic-build")))))
                .andExpect(status().is4xxClientError());
        }
        assertThat(jdbc.queryForObject("select count(*) from ingested_matches",Long.class)).isZero();
    }

    @Test void actualChunkedBodySizeIsBoundedWithoutContentLengthAndServerStaysHealthy() throws Exception {
        byte[] oversized=new byte[RequestBodyLimitFilter.MAX_BYTES+1]; Arrays.fill(oversized,(byte)' ');
        for (long declaredLength : new long[]{-1,2}) {
            var response=mvc.perform(context->{
                var request=new org.springframework.mock.web.MockHttpServletRequest(context) {
                    @Override public long getContentLengthLong() { return declaredLength; }
                    @Override public int getContentLength() { return (int)declaredLength; }
                };
                request.setMethod("POST"); request.setRequestURI("/api/v1/sessions");
                request.setContentType(MediaType.APPLICATION_JSON_VALUE); request.setContent(oversized);
                if(declaredLength<0) request.addHeader("Transfer-Encoding","chunked");
                return request;
            }).andReturn().getResponse();
            assertThat(response.getStatus()).isEqualTo(413);
            assertThat(response.getContentAsString()).contains("PAYLOAD_TOO_LARGE");
        }
        assertThat(jdbc.queryForObject("select count(*) from workspaces",Long.class)).isZero();
        mvc.perform(get("/api/health")).andExpect(status().isOk());
        mvc.perform(context->{
            var request=new org.springframework.mock.web.MockHttpServletRequest(context) {
                @Override public long getContentLengthLong() { return -1; }
                @Override public int getContentLength() { return -1; }
            };
            request.setMethod("POST");request.setRequestURI("/api/v1/sessions");request.setContentType(MediaType.APPLICATION_JSON_VALUE);
            request.setContent("{}".getBytes(java.nio.charset.StandardCharsets.UTF_8));request.addHeader("Transfer-Encoding","chunked");return request;
        }).andExpect(status().isCreated());
    }

    @Test void catalogHistoryRemainsReadableAndOldWorkersCannotRollBackTheActiveRelease() throws Exception {
        ApiModels.Catalog first=catalog(); importCatalog();
        ApiModels.Catalog second=releaseVariant("new-release",19,"16.25.1","ko_KR");
        mvc.perform(post("/api/internal/catalog").header("X-Ingest-Token",INGEST).contentType(MediaType.APPLICATION_JSON).content(json.write(second))).andExpect(status().isOk());
        mvc.perform(post("/api/internal/catalog").header("X-Ingest-Token",INGEST).contentType(MediaType.APPLICATION_JSON).content(json.write(first))).andExpect(status().isOk());
        for(ApiModels.Catalog old:List.of(releaseVariant("old-new-id",19,"16.23.1","ko_KR"),releaseVariant("older-set",18,"20.1.1","ko_KR"),releaseVariant("other-locale",20,"17.1.1","en_US"))) {
            mvc.perform(post("/api/internal/catalog").header("X-Ingest-Token",INGEST).contentType(MediaType.APPLICATION_JSON).content(json.write(old))).andExpect(status().isOk());
        }
        mvc.perform(get("/api/v1/catalog")).andExpect(jsonPath("$.releaseId").value("new-release"));
        mvc.perform(get("/api/v1/catalog/test-release")).andExpect(status().isOk()).andExpect(jsonPath("$.bundleVersion").value("16.24.1"));
        mvc.perform(get("/api/v1/catalog/not-present")).andExpect(status().isNotFound());
        String owner=token();createDeck(owner,"이전 릴리스로 저장하는 테스트");
        ApiModels.Catalog invalid=releaseVariant("invalid-version",19,"latest","ko_KR");
        mvc.perform(post("/api/internal/catalog").header("X-Ingest-Token",INGEST).contentType(MediaType.APPLICATION_JSON).content(json.write(invalid))).andExpect(status().isBadRequest());
    }

    @Test void onlyOwnerCanRevokeSharesAndDeckDeletionRevokesNewSnapshots() throws Exception {
        importCatalog();String owner=token(),other=token();ApiModels.Deck deck=createDeck(owner,"공유 회수 테스트");
        List<String> shares=new ArrayList<>();
        for(int index=0;index<2;index++) shares.add(json.read(mvc.perform(post("/api/v1/decks/"+deck.id()+"/share").header("Authorization","Bearer "+owner))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(),ApiModels.ShareReceipt.class).shareId());
        mvc.perform(delete("/api/v1/decks/"+deck.id()+"/shares").header("Authorization","Bearer "+other)).andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/shared-decks/"+shares.getFirst())).andExpect(status().isOk());
        mvc.perform(delete("/api/v1/decks/"+deck.id()+"/shares").header("Authorization","Bearer "+owner)).andExpect(status().isNoContent());
        for(String share:shares) mvc.perform(get("/api/v1/shared-decks/"+share)).andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/decks/"+deck.id()).header("Authorization","Bearer "+owner)).andExpect(status().isOk());
        String fresh=json.read(mvc.perform(post("/api/v1/decks/"+deck.id()+"/share").header("Authorization","Bearer "+owner))
            .andReturn().getResponse().getContentAsString(),ApiModels.ShareReceipt.class).shareId();
        mvc.perform(delete("/api/v1/decks/"+deck.id()).header("Authorization","Bearer "+owner)).andExpect(status().isNoContent());
        mvc.perform(get("/api/v1/shared-decks/"+fresh)).andExpect(status().isNotFound());
    }

    @Test void privateDecksEnforceOwnershipRevisionAndImmutableShare() throws Exception {
        importCatalog(); String owner=token(),other=token();
        ApiModels.Deck created=createDeck(owner,"첫 테스트 덱");
        mvc.perform(get("/api/v1/decks/"+created.id())).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/decks/"+created.id()).header("Authorization","Bearer "+other)).andExpect(status().isNotFound());
        mvc.perform(delete("/api/v1/decks/"+created.id()).header("Authorization","Bearer "+other)).andExpect(status().isNotFound());
        String shareResponse=mvc.perform(post("/api/v1/decks/"+created.id()+"/share").header("Authorization","Bearer "+owner))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        ApiModels.ShareReceipt share=json.read(shareResponse,ApiModels.ShareReceipt.class);
        ApiModels.DeckUpdate updated=new ApiModels.DeckUpdate("수정된 테스트 덱","수정 설명","test-release",deckInput("x").units(),1);
        mvc.perform(put("/api/v1/decks/"+created.id()).header("Authorization","Bearer "+owner).contentType(MediaType.APPLICATION_JSON).content(json.write(updated)))
            .andExpect(status().isOk()).andExpect(jsonPath("$.revision").value(2));
        mvc.perform(put("/api/v1/decks/"+created.id()).header("Authorization","Bearer "+owner).contentType(MediaType.APPLICATION_JSON).content(json.write(updated)))
            .andExpect(status().isConflict());
        mvc.perform(get("/api/v1/decks/"+created.id()).header("Authorization","Bearer "+owner)).andExpect(jsonPath("$.name").value("수정된 테스트 덱"));
        mvc.perform(get("/api/v1/shared-decks/"+share.shareId())).andExpect(status().isOk()).andExpect(jsonPath("$.name").value("첫 테스트 덱")).andExpect(jsonPath("$.revision").value(1));
        mvc.perform(delete("/api/v1/decks/"+created.id()).header("Authorization","Bearer "+owner)).andExpect(status().isNoContent());
        mvc.perform(get("/api/v1/shared-decks/"+share.shareId())).andExpect(status().isNotFound());
        List<String> hashes=jdbc.queryForList("select token_hash from workspaces",String.class);
        assertThat(hashes).allMatch(hash->hash.matches("[a-f0-9]{64}")).doesNotContain(owner,other);
    }

    @Test void anyCatalogCompositionAndPaginationWorkBeyondTenDecks() throws Exception {
        importCatalog(); String owner=token();
        for(int index=0;index<37;index++) createDeck(owner,"관측 목록 밖의 테스트 덱 "+index);
        mvc.perform(get("/api/v1/decks?page=1&size=20").header("Authorization","Bearer "+owner))
            .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(17)).andExpect(jsonPath("$.totalElements").value(37));
        List<ApiModels.DeckUnit> units=new ArrayList<>();
        for(int index=0;index<128;index++) units.add(new ApiModels.DeckUnit("instance-"+index,"Test_UnitA",4,List.of("Test_Item"),null));
        ApiModels.DeckInput input=new ApiModels.DeckInput("128개 인스턴스 테스트","표준 보드 밖 준비 기물도 보존","test-release",units);
        mvc.perform(post("/api/v1/decks").header("Authorization","Bearer "+owner).contentType(MediaType.APPLICATION_JSON).content(json.write(input)))
            .andExpect(status().isCreated()).andExpect(jsonPath("$.units.length()").value(128));
        units.add(new ApiModels.DeckUnit("over-limit","Test_UnitA",1,List.of(),null));
        mvc.perform(post("/api/v1/decks").header("Authorization","Bearer "+owner).contentType(MediaType.APPLICATION_JSON).content(json.write(input))).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/decks?size=101").header("Authorization","Bearer "+owner)).andExpect(status().isBadRequest());
    }

    @Test void deckSourceReferencesCellsUnknownFieldsAndFractionalNumbersAreRejected() throws Exception {
        importCatalog(); String owner=token();
        ApiModels.DeckInput invalid=new ApiModels.DeckInput("잘못된 덱","","test-release",List.of(new ApiModels.DeckUnit("1","not-in-catalog",1,List.of(),0)));
        mvc.perform(post("/api/v1/decks").header("Authorization","Bearer "+owner).contentType(MediaType.APPLICATION_JSON).content(json.write(invalid))).andExpect(status().isBadRequest());
        invalid=new ApiModels.DeckInput("중복 셀","","test-release",List.of(new ApiModels.DeckUnit("1","Test_UnitA",1,List.of(),0),new ApiModels.DeckUnit("2","Test_UnitB",1,List.of(),0)));
        mvc.perform(post("/api/v1/decks").header("Authorization","Bearer "+owner).contentType(MediaType.APPLICATION_JSON).content(json.write(invalid))).andExpect(status().isBadRequest());
        invalid=new ApiModels.DeckInput("없는 아이템","","test-release",List.of(new ApiModels.DeckUnit("1","Test_UnitA",1,List.of("unknown-item"),0)));
        mvc.perform(post("/api/v1/decks").header("Authorization","Bearer "+owner).contentType(MediaType.APPLICATION_JSON).content(json.write(invalid))).andExpect(status().isBadRequest());
        String extra=json.write(deckInput("테스트")).replaceFirst("\\{","{\"apiKey\":\"synthetic-never-real\",");
        mvc.perform(post("/api/v1/decks").header("Authorization","Bearer "+owner).contentType(MediaType.APPLICATION_JSON).content(extra)).andExpect(status().isBadRequest())
            .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("synthetic-never-real"))));
        String fractional=json.write(deckInput("테스트")).replace("\"starLevel\":2","\"starLevel\":1.5");
        mvc.perform(post("/api/v1/decks").header("Authorization","Bearer "+owner).contentType(MediaType.APPLICATION_JSON).content(fractional)).andExpect(status().isBadRequest());
    }

    @Test void sanitizedIngestIsIdempotentAtomicAndDoesNotExposeRawMatchIdentifiers() throws Exception {
        importCatalog(); ApiModels.SanitizedMatch first=match("KR_1","GameComplete","test-build-a");
        ingest(batch(first)).andExpect(status().isOk()).andExpect(jsonPath("$.inserted").value(1)).andExpect(jsonPath("$.boards").value(2));
        ApiModels.SanitizedMatch again=new ApiModels.SanitizedMatch(first.matchId(),first.platform(),first.routing(),first.queueId(),first.setNumber(),first.gameVersion(),first.gameType(),first.playedAt(),first.gameCreatedAt(),Instant.parse("2026-12-10T00:00:00Z"),first.providerEndOfGameResult(),first.participants());
        ingest(batch(again)).andExpect(status().isOk()).andExpect(jsonPath("$.inserted").value(0)).andExpect(jsonPath("$.duplicates").value(1)).andExpect(jsonPath("$.boards").value(2));
        ApiModels.SanitizedMatch conflict=match("KR_1","GameComplete","changed-client-build");
        ingest(batch(match("KR_2","GameComplete","test-build-a"),conflict)).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("SNAPSHOT_CONFLICT"));
        assertThat(jdbc.queryForObject("select count(*) from ingested_matches",Long.class)).isEqualTo(1);
        mvc.perform(get("/api/v1/compositions")).andExpect(status().isOk()).andExpect(jsonPath("$.dataSummary.matches").value(1))
            .andExpect(jsonPath("$.dataSummary.boards").value(2)).andExpect(jsonPath("$.coverage.completeness").value("unverified"))
            .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("KR_1"))));
        mvc.perform(get("/api/v1/compositions?unit=Test_UnitA")).andExpect(jsonPath("$.items.length()").value(1));
        mvc.perform(get("/api/v1/compositions").param("search","테스트 기물 A")).andExpect(jsonPath("$.items.length()").value(1));
        ingest(batch(match("KR_3",null,"test-build-a"))).andExpect(status().isOk()).andExpect(jsonPath("$.boards").value(2));
        ingest(batch(match("KR_4","Abort_TooFewPlayers","test-build-a"))).andExpect(status().isOk()).andExpect(jsonPath("$.boards").value(2));
        ingest(batch(match("KR_5","GameComplete","test-build-b"))).andExpect(status().isOk()).andExpect(jsonPath("$.groups").value(4));
    }

    @Test void malformedOrPrivateSourceFieldsCannotReachTheDatabase() throws Exception {
        ApiModels.SanitizedMatch match=match("KR_1","GameComplete","test-build-a");
        mvc.perform(post("/api/internal/matches").contentType(MediaType.APPLICATION_JSON).content(json.write(batch(match)))).andExpect(status().isUnauthorized());
        String contaminated=json.write(batch(match)).replaceFirst("\"slot\":0","\"puuid\":\"synthetic-private-id\",\"slot\":0");
        mvc.perform(post("/api/internal/matches").header("X-Ingest-Token",INGEST).contentType(MediaType.APPLICATION_JSON).content(contaminated)).andExpect(status().isBadRequest());
        String missing=json.write(batch(match)).replaceFirst("\"gameCreatedAt\":null,","");
        mvc.perform(post("/api/internal/matches").header("X-Ingest-Token",INGEST).contentType(MediaType.APPLICATION_JSON).content(missing)).andExpect(status().isBadRequest());
        ApiModels.SanitizedMatch foreign=match("JP1_1","GameComplete","test-build-a");
        ingest(batch(foreign)).andExpect(status().isBadRequest());
        List<ApiModels.MatchParticipant> incomplete=new ArrayList<>(match.participants()); incomplete.remove(7);
        ApiModels.SanitizedMatch seven=new ApiModels.SanitizedMatch(match.matchId(),"kr","asia",1100,19,match.gameVersion(),"standard",match.playedAt(),null,match.collectedAt(),"GameComplete",incomplete);
        ingest(batch(seven)).andExpect(status().isBadRequest());
        assertThat(jdbc.queryForObject("select count(*) from ingested_matches",Long.class)).isZero();
    }

    @Test void concurrentIdenticalIngestAndStaleEditsHaveOneWinner() throws Exception {
        ApiModels.MatchBatch batch=batch(match("KR_1","GameComplete","test-build-a"));
        ExecutorService pool=Executors.newFixedThreadPool(2);
        try {
            List<Callable<Integer>> tasks=List.of(
                ()->ingest(batch).andReturn().getResponse().getStatus(),
                ()->ingest(batch).andReturn().getResponse().getStatus());
            for(Future<Integer> result:pool.invokeAll(tasks)) assertThat(result.get()).isEqualTo(200);
        } finally { pool.shutdownNow(); }
        assertThat(jdbc.queryForObject("select count(*) from ingested_matches",Long.class)).isEqualTo(1);
        assertThat(jdbc.queryForObject("select sum(sample_boards) from composition_stats",Long.class)).isEqualTo(2);
        assertThat(jdbc.queryForObject("select count(*) from composition_observations",Long.class)).isEqualTo(2);
        importCatalog(); String owner=token(); ApiModels.Deck created=createDeck(owner,"동시 수정 테스트");
        ApiModels.DeckUpdate update=new ApiModels.DeckUpdate("같은 리비전 수정","","test-release",deckInput("x").units(),1);
        ExecutorService writers=Executors.newFixedThreadPool(2);
        try {
            Callable<Integer> edit=()->mvc.perform(put("/api/v1/decks/"+created.id()).header("Authorization","Bearer "+owner).contentType(MediaType.APPLICATION_JSON).content(json.write(update))).andReturn().getResponse().getStatus();
            List<Integer> statuses=new ArrayList<>(); for(Future<Integer> value:writers.invokeAll(List.of(edit,edit))) statuses.add(value.get());
            assertThat(statuses).containsExactlyInAnyOrder(200,409);
        } finally { writers.shutdownNow(); }
    }

    @Test void compositionRatiosAreSortedBeforePagingAndMinimumSamplesAreValidated() throws Exception {
        List<ApiModels.SanitizedMatch> fixtures=new ArrayList<>(); int nextId=100;
        for (var sample : Map.of("A",List.of(1,4,5,8),"B",List.of(4,5,5),"C",List.of(4,5),"D",List.of(4,4),"E",List.of(1)).entrySet()) {
            for(int placement:sample.getValue()) fixtures.add(boardMatch("KR_"+(nextId++),List.of(new ApiModels.MatchUnit("Sort"+sample.getKey(),2,List.of(),List.of())),placement,"2026-12-09T11:00:00Z"));
        }
        ingest(batch(fixtures.toArray(ApiModels.SanitizedMatch[]::new))).andExpect(status().isOk());
        var bySample=compositionPage("sample",0,100,1);
        assertThat(bySample.items()).extracting(ApiModels.Composition::sampleBoards).containsExactly(4L,3L,2L,2L,1L);
        assertThat(bySample.items().subList(2,4)).extracting(ApiModels.Composition::id).isSorted();
        assertThat(compositionPage("placement",0,100,1).items()).extracting(item->item.unitIds().getFirst()).containsExactly("SortE","SortD","SortA","SortC","SortB");
        assertThat(compositionPage("top4",0,100,1).items()).extracting(item->item.unitIds().getFirst()).containsExactly("SortD","SortE","SortA","SortC","SortB");
        for(String sort:List.of("sample","placement","top4")) {
            List<String> paged=new ArrayList<>();
            for(int page=0;page<3;page++) paged.addAll(compositionPage(sort,page,2,1).items().stream().map(ApiModels.Composition::id).toList());
            assertThat(paged).containsExactlyElementsOf(compositionPage(sort,0,100,1).items().stream().map(ApiModels.Composition::id).toList());
        }
        assertThat(compositionPage("placement",0,1,3).totalElements()).isEqualTo(2);
        assertThat(compositionPage("placement",1,1,3).items().getFirst().unitIds()).containsExactly("SortB");
        assertThat(compositionPage("sample",0,30,Long.MAX_VALUE).items()).isEmpty();
        for(String invalid:List.of("0","-1","1.5","9223372036854775808","not-a-number")) {
            mvc.perform(get("/api/v1/compositions").param("minSamples",invalid)).andExpect(status().isBadRequest());
        }
        mvc.perform(get("/api/v1/compositions").param("sort","wins")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/compositions").param("search","%")).andExpect(jsonPath("$.totalElements").value(0));
        mvc.perform(get("/api/v1/compositions").param("search","SortA")).andExpect(jsonPath("$.totalElements").value(1));
    }

    @Test void insightsPreserveObservedRanksStarsMissingEquipmentAndRepeatedInstances() throws Exception {
        ApiModels.SanitizedMatch first=boardMatch("KR_200",List.of(
            new ApiModels.MatchUnit("ObservedA",2,List.of("Observed_Item","Observed_Item"),List.of(999999L)),
            new ApiModels.MatchUnit("ObservedA",3,null,null)),1,"2026-12-07T11:00:00Z");
        ApiModels.SanitizedMatch second=boardMatch("KR_201",List.of(
            new ApiModels.MatchUnit("ObservedA",1,List.of(),List.of()),
            new ApiModels.MatchUnit("ObservedA",2,null,List.of(123L,123L))),5,"2026-12-08T11:00:00Z");
        ApiModels.SanitizedMatch third=boardMatch("KR_202",List.of(
            new ApiModels.MatchUnit("ObservedA",2,List.of(),List.of(123L)),
            new ApiModels.MatchUnit("ObservedA",4,null,List.of())),8,"2026-12-09T11:00:00Z");
        ingest(batch(first,second,third)).andExpect(status().isOk());
        // Neither another composition, another patch, nor incomplete result data belongs to this detail scope.
        ingest(batch(boardMatch("KR_203",List.of(new ApiModels.MatchUnit("Other",2,List.of(),List.of())),1,"2026-12-01T11:00:00Z"),
            replaceMatch(first,"KR_204","GameComplete","other-build",first.collectedAt()),
            replaceMatch(first,"KR_205",null,first.gameVersion(),first.collectedAt()),
            replaceMatch(first,"KR_206","Abort_TooFewPlayers",first.gameVersion(),first.collectedAt()))).andExpect(status().isOk());
        String compositionId=compositionPage("sample",0,100,1).items().stream().filter(item->item.sampleBoards()==3).findFirst().orElseThrow().id();
        String response=mvc.perform(get("/api/v1/compositions/"+compositionId+"/insights")).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        ApiModels.CompositionInsights details=json.read(response,ApiModels.CompositionInsights.class);
        assertThat(details.observedBoards()).isEqualTo(3);
        assertThat(details.detailCoverage()).isEqualTo(new ApiModels.DetailCoverage("complete",0));
        assertThat(details.coverage()).isEqualTo(new ApiModels.Coverage("unverified",false));
        assertThat(details.performanceValidated()).isFalse();
        assertThat(details.sampleAssessment()).isEqualTo("observed");
        assertThat(details.observationPeriod()).isEqualTo(new ApiModels.ObservationPeriod(first.playedAt(),third.playedAt()));
        assertThat(details.placements()).extracting(ApiModels.PlacementFrequency::boards).containsExactly(1L,0L,0L,0L,1L,0L,0L,1L);
        assertThat(details.placements().getFirst().rate()).isCloseTo(1.0/3,within(0.000001));
        ApiModels.ObservedUnit unit=details.units().getFirst();
        assertThat(unit.characterId()).isEqualTo("ObservedA"); assertThat(unit.sampleInstances()).isEqualTo(6);
        assertThat(unit.starLevels()).extracting(ApiModels.StarFrequency::instances).containsExactly(1L,3L,1L,1L);
        assertThat(unit.equipment().knownInstances()).isEqualTo(5); assertThat(unit.equipment().missingInstances()).isEqualTo(1);
        assertThat(unit.equipment().emptyInstances()).isEqualTo(2);
        assertThat(unit.equipment().items()).containsExactly(
            new ApiModels.EquipmentFrequency("numeric","123",2,3,0.4),new ApiModels.EquipmentFrequency("name","Observed_Item",1,2,0.2));
        assertThat(response).doesNotContain("KR_200","matchId","participantSlot","\"slot\"","puuid","999999");
        mvc.perform(get("/api/v1/compositions/missing/insights")).andExpect(status().isNotFound());
        assertThat(jdbc.queryForObject("select count(*) from composition_observations",Long.class)).isEqualTo(5);
        assertThat(jdbc.queryForList("select index_name from information_schema.indexes where table_name='COMPOSITION_OBSERVATIONS'",String.class))
            .contains("IX_OBSERVATION_COMPOSITION_ID");
        jdbc.update("delete from composition_observations where composition_id=? and match_record_id=(select id from ingested_matches where match_id=?)",compositionId,third.matchId());
        mvc.perform(get("/api/v1/compositions/"+compositionId+"/insights")).andExpect(status().isOk())
            .andExpect(jsonPath("$.observedBoards").value(2)).andExpect(jsonPath("$.detailCoverage.status").value("partial"))
            .andExpect(jsonPath("$.detailCoverage.missingBoards").value(1)).andExpect(jsonPath("$.observationPeriod.lastPlayedAt").value(second.playedAt().toString()));
        ingest(batch(third)).andExpect(status().isOk()).andExpect(jsonPath("$.duplicates").value(1));
        assertThat(jdbc.queryForObject("select sample_boards from composition_stats where id=?",Long.class,compositionId)).isEqualTo(3);
    }

    @Test void observationBackfillIsAtomicAndDoesNotRecountExistingStatistics() throws Exception {
        ApiModels.SanitizedMatch template=match("KR_300","GameComplete","synthetic-backfill");
        ApiModels.SanitizedMatch first=new ApiModels.SanitizedMatch(template.matchId(),template.platform(),template.routing(),template.queueId(),template.setNumber(),template.gameVersion(),template.gameType(),
            Instant.parse("2026-12-09T11:00:00.123456789Z"),null,template.collectedAt(),template.providerEndOfGameResult(),template.participants());
        ingest(batch(first)).andExpect(status().isOk());
        var statistics=jdbc.queryForList("select id,sample_boards,wins,top4,placement_sum from composition_stats order by id");
        String compositionId=compositionPage("sample",0,30,1).items().getFirst().id();
        jdbc.update("delete from composition_observations"); // Simulate rows collected before V3.
        mvc.perform(get("/api/v1/compositions/"+compositionId+"/insights")).andExpect(status().isOk())
            .andExpect(jsonPath("$.observedBoards").value(0)).andExpect(jsonPath("$.detailCoverage.status").value("none"))
            .andExpect(jsonPath("$.detailCoverage.missingBoards").value(1)).andExpect(jsonPath("$.placements[0].rate").isEmpty())
            .andExpect(jsonPath("$.observationPeriod.firstPlayedAt").isEmpty()).andExpect(jsonPath("$.units").isEmpty());
        ApiModels.SanitizedMatch differentCollectedAt=replaceMatch(first,first.matchId(),first.providerEndOfGameResult(),first.gameVersion(),Instant.parse("2026-12-10T12:00:00Z"));
        ingest(batch(differentCollectedAt,match("KR_301","GameComplete","synthetic-backfill"),match(first.matchId(),"GameComplete","changed-body")))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("SNAPSHOT_CONFLICT"));
        assertThat(jdbc.queryForObject("select count(*) from composition_observations",Long.class)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from ingested_matches",Long.class)).isEqualTo(1);
        assertThat(jdbc.queryForList("select id,sample_boards,wins,top4,placement_sum from composition_stats order by id")).isEqualTo(statistics);
        for(int attempt=0;attempt<2;attempt++) {
            ingest(batch(differentCollectedAt)).andExpect(status().isOk()).andExpect(jsonPath("$.inserted").value(0))
                .andExpect(jsonPath("$.duplicates").value(1)).andExpect(jsonPath("$.boards").value(2)).andExpect(jsonPath("$.groups").value(2));
            assertThat(jdbc.queryForObject("select count(*) from composition_observations",Long.class)).isEqualTo(2);
            assertThat(jdbc.queryForList("select id,sample_boards,wins,top4,placement_sum from composition_stats order by id")).isEqualTo(statistics);
        }
        mvc.perform(get("/api/v1/compositions/"+compositionId+"/insights")).andExpect(jsonPath("$.detailCoverage.status").value("complete"))
            .andExpect(jsonPath("$.sampleAssessment").value("single_board"));
        assertThatThrownBy(()->jdbc.update("insert into composition_observations(id,match_record_id,participant_slot,composition_id,placement,units_payload,played_at) select ?,match_record_id,participant_slot,composition_id,placement,units_payload,played_at from composition_observations limit 1","f".repeat(64)))
            .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
        assertThat(jdbc.queryForObject("select count(*) from composition_observations",Long.class)).isEqualTo(2);
    }

    @Test void observationWriteFailureRollsBackBackfillNewLedgerAndStatisticsTogether() throws Exception {
        ApiModels.SanitizedMatch first=match("KR_400","GameComplete","synthetic-write-failure");
        ingest(batch(first)).andExpect(status().isOk());
        jdbc.update("delete from composition_observations");
        var statistics=jdbc.queryForList("select id,sample_boards,wins,top4,placement_sum from composition_stats order by id");
        // Inject a real database write failure after the first observation can be inserted.
        jdbc.execute("alter table composition_observations add constraint synthetic_observation_failure check (placement <> 2)");
        try {
            ingest(batch(first,match("KR_401","GameComplete","synthetic-write-failure")))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("CONFLICT"));
        } finally {
            jdbc.execute("alter table composition_observations drop constraint synthetic_observation_failure");
        }
        assertThat(jdbc.queryForObject("select count(*) from composition_observations",Long.class)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from ingested_matches",Long.class)).isEqualTo(1);
        assertThat(jdbc.queryForList("select id,sample_boards,wins,top4,placement_sum from composition_stats order by id")).isEqualTo(statistics);
        ingest(batch(first)).andExpect(status().isOk()).andExpect(jsonPath("$.boards").value(2));
        assertThat(jdbc.queryForObject("select count(*) from composition_observations",Long.class)).isEqualTo(2);
    }

    @Test void deckNameSearchIsLiteralOwnedCaseInsensitiveAndPaged() throws Exception {
        importCatalog(); String owner=token(),other=token();
        for(String name:List.of("Alpha 100% saved","alpha_under_score","ALPHA\\folder","ordinary","Alpha 100% second")) createDeck(owner,name);
        createDeck(other,"Alpha 100% private");
        mvc.perform(get("/api/v1/decks").header("Authorization","Bearer "+owner).param("search","alpha").param("size","2").param("page","1"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(4)).andExpect(jsonPath("$.items.length()").value(2));
        for(var test:Map.of("%",2,"_",1,"\\",1,"  ordinary  ",1,"not found",0).entrySet()) {
            mvc.perform(get("/api/v1/decks").header("Authorization","Bearer "+owner).param("search",test.getKey()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(test.getValue()));
        }
        mvc.perform(get("/api/v1/decks").header("Authorization","Bearer "+other).param("search","%")).andExpect(jsonPath("$.totalElements").value(1));
        mvc.perform(get("/api/v1/decks").header("Authorization","Bearer "+owner).param("search","a".repeat(101))).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/decks").param("search","alpha")).andExpect(status().isUnauthorized());
    }

    @Test void emptyDatabaseAndUnverifiedResultsHaveNoInventedStatistics() throws Exception {
        var empty=compositionPage("sample",0,30,1);
        assertThat(empty.items()).isEmpty();
        assertThat(empty.dataSummary()).isEqualTo(new ApiModels.DataSummary(0,0,0,null));
        ingest(batch()).andExpect(status().isOk()).andExpect(jsonPath("$.boards").value(0)).andExpect(jsonPath("$.groups").value(0));
        ingest(batch(boardMatch("KR_500",List.of(),1,"2026-12-09T11:00:00Z"),match("KR_501","Unverified_Result","test-build")))
            .andExpect(status().isOk()).andExpect(jsonPath("$.inserted").value(2)).andExpect(jsonPath("$.boards").value(0));
        mvc.perform(get("/api/v1/compositions").param("search","테스트")).andExpect(status().isOk())
            .andExpect(jsonPath("$.dataSummary.matches").value(2)).andExpect(jsonPath("$.totalElements").value(0));
        assertThat(jdbc.queryForObject("select count(*) from composition_observations",Long.class)).isZero();
    }

    @Test void seaPlatformsFollowTheCollectionRoutingContract() {
        for(String platform:List.of("ph2","th2","sg2","tw2","vn2","oc1")) {
            assertThat(SourceData.validScope(platform,"sea",1100,19,"synthetic-test","standard")).isTrue();
            assertThat(SourceData.validScope(platform,"asia",1100,19,"synthetic-test","standard")).isFalse();
        }
    }

    @Test void inconsistentCatalogReleaseAndImageMetadataCannotActivateARelease() throws Exception {
        importCatalog();
        String body=json.write(releaseVariant("tft-set-20-17.1.1-ko_KR",20,"17.1.1","ko_KR"));
        for (String invalid : List.of(
            body.replace("tft-set-20-","tft-set-19-"),
            body.replace("20-17.1.1-","20-16.24.1-"),
            body.replace("17.1.1-ko_KR","17.1.1-en_US"),
            body.replace("\"imageUrl\":null","\"imageUrl\":\"https://ddragon.leagueoflegends.com/cdn/16.24.1/img/tft-item/test.png\""),
            body.replace("\"imageUrl\":null","\"imageUrl\":\"https://synthetic:private-marker@example.com/test.png\""))) {
            assertThat(invalid).isNotEqualTo(body);
            mvc.perform(post("/api/internal/catalog").header("X-Ingest-Token",INGEST).contentType(MediaType.APPLICATION_JSON).content(invalid))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_INPUT"))
                .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("private-marker"))));
        }
        mvc.perform(get("/api/v1/catalog")).andExpect(jsonPath("$.releaseId").value("test-release"));
        assertThat(jdbc.queryForObject("select count(*) from catalog_releases",Long.class)).isEqualTo(1);
        mvc.perform(post("/api/internal/catalog").header("X-Ingest-Token",INGEST).contentType(MediaType.APPLICATION_JSON).content(body))
            .andExpect(status().isOk());
        mvc.perform(get("/api/v1/catalog")).andExpect(jsonPath("$.releaseId").value("tft-set-20-17.1.1-ko_KR"));
    }

    @Test void activeNameSearchDoesNotRelabelOtherSetsAndBuildsStayDistinct() throws Exception {
        importCatalog();
        var current=boardMatch("KR_510",List.of(new ApiModels.MatchUnit("Test_UnitA",2,null,null)),2,"2026-12-09T11:00:00Z");
        String build="Version 16.24.123.1 (Dec 9 2026/05:00:00) [PUBLIC] <Releases/16.24>";
        var nextBuild=replaceMatch(current,"KR_511","GameComplete",build,current.collectedAt());
        var previousSet=new ApiModels.SanitizedMatch("KR_512","kr","asia",1100,18,build,"standard",current.playedAt(),null,
            current.collectedAt(),"GameComplete",current.participants());
        ingest(batch(current,nextBuild,previousSet)).andExpect(status().isOk()).andExpect(jsonPath("$.groups").value(3));
        mvc.perform(get("/api/v1/compositions").param("search","테스트 기물 A")).andExpect(status().isOk())
            .andExpect(jsonPath("$.totalElements").value(2)).andExpect(jsonPath("$.items[0].setNumber").value(19))
            .andExpect(jsonPath("$.items[1].setNumber").value(19)).andExpect(jsonPath("$.dataSummary.groups").value(3));
        mvc.perform(get("/api/v1/compositions").param("unit","Test_UnitA")).andExpect(jsonPath("$.totalElements").value(3));
        for (var group : compositionPage("sample",0,30,1).items()) {
            mvc.perform(get("/api/v1/compositions/"+group.id()+"/insights")).andExpect(status().isOk())
                .andExpect(jsonPath("$.observedBoards").value(1)).andExpect(jsonPath("$.composition.gameVersion").value(group.gameVersion()))
                .andExpect(jsonPath("$.composition.setNumber").value(group.setNumber()));
        }
    }

    @Test void ambiguousJsonPrivateValuesAndInconsistentTimesRejectTheWholeBatch() throws Exception {
        var good=match("KR_520","GameComplete","test-build");
        var bad=match("KR_521","GameComplete","other-build");
        String envelope=json.write(batch(good,bad)), source=json.write(bad);
        for (String invalid : List.of(
            source.replace("\"queueId\":1100","\"queueId\":1160,\"queueId\":1100"),
            source.replace("\"slot\":0","\"slot\":null"),
            source.replace("\"Test_UnitA\"","123"),
            source.replace("\"itemNames\":[]","\"itemNames\":[true]"),
            source.replace("\"itemIds\":[]","\"itemIds\":[9007199254740992]"),
            source.replace("Test_UnitA","synthetic-player#TAG"),
            source.replace("Test_UnitA","x".repeat(78)),
            source.replace("\"itemNames\":[]","\"itemNames\":[\"KR_521\"]"),
            source.replace("other-build","RGAPI-synthetic-marker"),
            source.replace("other-build","build\\nsynthetic-marker"),
            source.replace("GameComplete","puuid=synthetic-marker"),
            source.replace(json.write(bad.playedAt()),String.valueOf(bad.playedAt().getEpochSecond())),
            source.replace("\"gameCreatedAt\":null","\"gameCreatedAt\":\"2026-12-09T11:00:01Z\""),
            source.replace(json.write(bad.collectedAt()),"\"2026-12-09T10:59:59Z\""),
            source.replace(json.write(bad.collectedAt()),"\"2101-01-01T00:00:00Z\""))) {
            String request=envelope.replace(source,invalid);
            assertThat(request).isNotEqualTo(envelope);
            mvc.perform(post("/api/internal/matches").header("X-Ingest-Token",INGEST).contentType(MediaType.APPLICATION_JSON).content(request))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_INPUT"))
                .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("synthetic-marker"))));
        }
        mvc.perform(post("/api/internal/matches").header("X-Ingest-Token",INGEST).contentType(MediaType.APPLICATION_JSON).content(envelope+" {}"))
            .andExpect(status().isBadRequest());
        assertThat(compositionPage("sample",0,30,1).dataSummary()).isEqualTo(new ApiModels.DataSummary(0,0,0,null));
    }

    @Test void sourceErrorsIdentifyOnlyTheInvalidMatchWhileEnvelopeErrorsStayUnscoped() throws Exception {
        var good=match("KR_525","GameComplete","test-build");
        var bad=boardMatch("KR_526",List.of(new ApiModels.MatchUnit("bad id",2,List.of(),List.of())),1,"2026-12-01T11:00:00Z");
        for (var input : List.of(batch(bad),batch(good,bad))) {
            ingest(input).andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_INPUT"))
                .andExpect(jsonPath("$.details.fields[0]").value("matches["+(input.matches().size()-1)+"]"))
                .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("bad id"))));
        }
        ingest(new ApiModels.MatchBatch(1,"kr","europe",List.of(good),List.of()))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.details.fields").doesNotExist());
        assertThat(compositionPage("sample",0,30,1).dataSummary()).isEqualTo(new ApiModels.DataSummary(0,0,0,null));
    }

    @Test void repeatedSnapshotsCountOnceAndCaseAliasesCannotBypassDeduplicationOrExclusion() throws Exception {
        var first=match("Kr_530","GameComplete","first-build");
        var retry=replaceMatch(first,first.matchId(),"GameComplete",first.gameVersion(),first.collectedAt().plusSeconds(60));
        ingest(new ApiModels.MatchBatch(1,"kr","asia",List.of(first,retry),List.of("JP1_1")))
            .andExpect(status().isOk()).andExpect(jsonPath("$.inserted").value(1))
            .andExpect(jsonPath("$.duplicates").value(1)).andExpect(jsonPath("$.boards").value(2));
        var before=compositionPage("sample",0,30,1).dataSummary();
        ingest(batch(retry,first)).andExpect(status().isOk()).andExpect(jsonPath("$.duplicates").value(2));
        ingest(batch(match("KR_530","GameComplete","first-build"))).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("SNAPSHOT_CONFLICT"));
        ingest(new ApiModels.MatchBatch(1,"kr","asia",List.of(first),List.of("kr_530"))).andExpect(status().isBadRequest());
        ingest(new ApiModels.MatchBatch(1,"kr","asia",List.of(),List.of("JP1_2","jp1_2"))).andExpect(status().isBadRequest());
        assertThat(compositionPage("sample",0,30,1).dataSummary()).isEqualTo(before);
        assertThat(jdbc.queryForObject("select count(*) from composition_observations",Long.class)).isEqualTo(2);
    }

    @Test void newBoardsCannotMaskMissingHistoricalStatisticsInEitherBatchOrder() throws Exception {
        var old=match("KR_540","GameComplete","same-build");
        var fresh=match("KR_541","GameComplete","same-build");
        ingest(batch(old)).andExpect(status().isOk());
        jdbc.update("delete from composition_observations");
        jdbc.update("delete from composition_stats");
        for (var input : List.of(batch(fresh,old),batch(old,fresh))) {
            ingest(input).andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.code").value("DATA_INCONSISTENCY"));
        }
        assertThat(jdbc.queryForObject("select count(*) from ingested_matches",Long.class)).isEqualTo(1);
        assertThat(jdbc.queryForObject("select count(*) from composition_stats",Long.class)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from composition_observations",Long.class)).isZero();
    }

    @Test void impossiblePartialCoverageAndOverfillingLegacyRowsAreRejected() throws Exception {
        var first=boardMatch("KR_550",List.of(new ApiModels.MatchUnit("Test_UnitA",2,null,null)),1,"2026-12-09T11:00:00Z");
        var second=replaceMatch(first,"KR_551","GameComplete",first.gameVersion(),first.collectedAt());
        ingest(batch(first,second)).andExpect(status().isOk());
        String id=compositionPage("sample",0,30,1).items().getFirst().id();
        jdbc.update("delete from composition_observations where match_record_id=(select id from ingested_matches where match_id=?)",first.matchId());
        jdbc.update("update composition_observations set placement=2");
        mvc.perform(get("/api/v1/compositions/"+id+"/insights")).andExpect(status().isServiceUnavailable())
            .andExpect(jsonPath("$.code").value("DATA_INCONSISTENCY"));
        jdbc.update("update composition_observations set placement=1");
        jdbc.update("update composition_stats set sample_boards=1, wins=1, top4=1, placement_sum=1");
        ingest(batch(first)).andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.code").value("DATA_INCONSISTENCY"));
        assertThat(jdbc.queryForObject("select count(*) from composition_observations",Long.class)).isEqualTo(1);
    }

    @Test void legacyPaddingRemainsReadableWithoutAdmittingNewPaddedIds() throws Exception {
        var unit=new ApiModels.MatchUnit("Test_UnitA",2,List.of("DA_Deathblade"),List.of());
        var game=boardMatch("KR_559",List.of(unit),1,"2026-12-09T11:00:00Z");
        var padded=new ApiModels.MatchUnit("Test_UnitA ",2,List.of("DA_Deathblade "),List.of());
        ingest(batch(boardMatch("KR_558",List.of(padded),1,"2026-12-09T11:00:00Z"))).andExpect(status().isBadRequest());
        ingest(batch(game)).andExpect(status().isOk());
        String old=compositionPage("sample",0,30,1).items().getFirst().id();
        String version=game.gameVersion()+" ";
        String id=JsonData.hash(json.write(List.of("kr","asia",1100,19,version,"standard",List.of(padded.characterId()))));
        // Check the old payload first, then simulate a pre-observation aggregate.
        jdbc.update("update composition_observations set units_payload=?",json.write(List.of(
            new ApiModels.MatchUnit("Test_UnitA",2,padded.itemNames(),List.of()))));
        mvc.perform(get("/api/v1/compositions/"+old+"/insights")).andExpect(status().isOk());
        jdbc.update("delete from composition_observations");
        jdbc.update("update composition_stats set id=?, game_version=?, unit_ids=?",id,version,json.write(List.of(padded.characterId())));
        var restored=compositionPage("sample",0,30,1).items().getFirst();
        assertThat(restored.id()).isEqualTo(id);
        assertThat(restored.unitIds()).containsExactly("Test_UnitA ");
        mvc.perform(get("/api/v1/compositions/"+id+"/insights")).andExpect(status().isOk());
    }

    @Test void corruptObservationOrScopeCannotBePublishedAsComplete() throws Exception {
        var unit=new ApiModels.MatchUnit("Test_UnitA",2,List.of(),List.of());
        var game=boardMatch("KR_560",List.of(unit,unit),1,"2026-12-09T11:00:00Z");
        ingest(batch(game)).andExpect(status().isOk());
        String path="/api/v1/compositions/"+compositionPage("sample",0,30,1).items().getFirst().id();
        String original=json.write(List.of(unit,unit));
        for (String invalid : List.of("not-json","null","[null,null]",json.write(List.of(unit)),
            original.replaceFirst("Test_UnitA","OtherUnit"),original.replace("\"starLevel\":2","\"starLevel\":0"),
            original.replace("\"itemNames\":[]","\"itemNames\":[\"synthetic-player#TAG\"]"))) {
            jdbc.update("update composition_observations set units_payload=?",invalid);
            mvc.perform(get(path+"/insights")).andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("DATA_INCONSISTENCY"))
                .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("synthetic-player"))));
        }
        jdbc.update("update composition_observations set units_payload=?, placement=2",original);
        mvc.perform(get(path+"/insights")).andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.code").value("DATA_INCONSISTENCY"));
        jdbc.update("update composition_observations set placement=1, played_at=?",game.playedAt().minusSeconds(1));
        ingest(batch(game)).andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.code").value("DATA_INCONSISTENCY"));
        jdbc.update("update composition_observations set played_at=?",game.playedAt());
        jdbc.update("update composition_stats set set_number=20");
        for (String endpoint : List.of("/api/v1/compositions",path,path+"/insights")) {
            mvc.perform(get(endpoint)).andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.code").value("DATA_INCONSISTENCY"));
        }
    }

    @Test void observationReassignedToAnAbortedGameIsNotPublishedOrIgnoredOnRetry() throws Exception {
        var complete=boardMatch("KR_570",List.of(new ApiModels.MatchUnit("Test_UnitA",1,null,null)),1,"2026-12-09T11:00:00Z");
        var aborted=replaceMatch(complete,"KR_571","Abort_TooFewPlayers",complete.gameVersion(),complete.collectedAt());
        ingest(batch(complete,aborted)).andExpect(status().isOk()).andExpect(jsonPath("$.boards").value(1));
        String id=compositionPage("sample",0,30,1).items().getFirst().id();
        jdbc.update("update composition_observations set match_record_id=(select id from ingested_matches where match_id=?)",aborted.matchId());
        mvc.perform(get("/api/v1/compositions/"+id+"/insights")).andExpect(status().isServiceUnavailable())
            .andExpect(jsonPath("$.code").value("DATA_INCONSISTENCY"));
        ingest(batch(aborted)).andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.code").value("DATA_INCONSISTENCY"));
        assertThat(jdbc.queryForObject("select count(*) from composition_observations",Long.class)).isEqualTo(1);
    }

    @Test void batchIngestAndRetryDoNotPrepareOneStatementPerGameOrBoard() throws Exception {
        var games=new ArrayList<ApiModels.SanitizedMatch>();
        for (int i=0; i<40; i++) games.add(match("KR_"+(600+i),"GameComplete","build-"+i));
        var input=batch(games.toArray(ApiModels.SanitizedMatch[]::new));
        var stats=entityManagerFactory.unwrap(org.hibernate.SessionFactory.class).getStatistics();
        boolean wasEnabled=stats.isStatisticsEnabled();
        stats.setStatisticsEnabled(true);
        try {
            for (int inserted : List.of(40,0)) {
                long before=stats.getPrepareStatementCount();
                ingest(input).andExpect(status().isOk()).andExpect(jsonPath("$.inserted").value(inserted))
                    .andExpect(jsonPath("$.boards").value(80)).andExpect(jsonPath("$.groups").value(80));
                assertThat(stats.getPrepareStatementCount()-before).as("prepared statements for 40 matches and 80 groups").isBetween(1L,19L);
            }
        } finally {
            stats.setStatisticsEnabled(wasEnabled);
        }
    }

    private ApiModels.CompositionPage compositionPage(String sort,int page,int size,long minSamples) throws Exception {
        String response=mvc.perform(get("/api/v1/compositions").param("sort",sort).param("page",String.valueOf(page)).param("size",String.valueOf(size)).param("minSamples",String.valueOf(minSamples)))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return json.read(response,ApiModels.CompositionPage.class);
    }
    private ApiModels.SanitizedMatch boardMatch(String id,List<ApiModels.MatchUnit> units,int placement,String playedAt) {
        List<ApiModels.MatchParticipant> participants=new ArrayList<>();
        for(int slot=0;slot<8;slot++) participants.add(new ApiModels.MatchParticipant(slot,slot==0?placement:slot==placement-1?1:slot+1,slot==0?units:List.of()));
        return new ApiModels.SanitizedMatch(id,"kr","asia",1100,19,"synthetic-insights","standard",Instant.parse(playedAt),null,Instant.parse("2026-12-10T12:00:00Z"),"GameComplete",participants);
    }
    private ApiModels.SanitizedMatch replaceMatch(ApiModels.SanitizedMatch match,String id,String result,String build,Instant collectedAt) {
        return new ApiModels.SanitizedMatch(id,match.platform(),match.routing(),match.queueId(),match.setNumber(),build,match.gameType(),match.playedAt(),match.gameCreatedAt(),collectedAt,result,match.participants());
    }

    private ApiModels.Catalog catalog() {
        return new ApiModels.Catalog("test-release",19,"16.24.1","ko_KR","synthetic-test-fixture",Instant.parse("2026-12-09T12:00:00Z"),
            List.of(new ApiModels.Champion("Test_UnitA","테스트 기물 A",1,null),new ApiModels.Champion("Test_UnitB","테스트 기물 B",2,null)),
            List.of(new ApiModels.Item("Test_Item","테스트 아이템",null)),List.of(),List.of(),new ApiModels.Capabilities(false,false));
    }
    private ApiModels.Catalog releaseVariant(String id,int set,String version,String locale) {
        ApiModels.Catalog template=catalog();return new ApiModels.Catalog(id,set,version,locale,template.source(),template.fetchedAt(),template.champions(),template.items(),template.traits(),template.augments(),template.capabilities());
    }
    private void importCatalog() throws Exception { mvc.perform(post("/api/internal/catalog").header("X-Ingest-Token",INGEST).contentType(MediaType.APPLICATION_JSON).content(json.write(catalog()))).andExpect(status().isOk()); }
    private String token() throws Exception {
        String response=mvc.perform(post("/api/v1/sessions").contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isCreated()).andExpect(header().string("Cache-Control","no-store")).andReturn().getResponse().getContentAsString();
        return json.read(response,ApiModels.Session.class).token();
    }
    private ApiModels.DeckInput deckInput(String name) { return new ApiModels.DeckInput(name,"테스트 설명","test-release",List.of(new ApiModels.DeckUnit("instance-a","Test_UnitA",2,List.of("Test_Item"),0),new ApiModels.DeckUnit("instance-b","Test_UnitA",1,List.of(),null))); }
    private ApiModels.Deck createDeck(String owner,String name) throws Exception {
        return json.read(mvc.perform(post("/api/v1/decks").header("Authorization","Bearer "+owner).contentType(MediaType.APPLICATION_JSON).content(json.write(deckInput(name)))).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(),ApiModels.Deck.class);
    }
    private ApiModels.MatchBatch batch(ApiModels.SanitizedMatch... matches) { return new ApiModels.MatchBatch(1,"kr","asia",List.of(matches),List.of()); }
    private org.springframework.test.web.servlet.ResultActions ingest(ApiModels.MatchBatch batch) throws Exception { return mvc.perform(post("/api/internal/matches").header("X-Ingest-Token",INGEST).contentType(MediaType.APPLICATION_JSON).content(json.write(batch))); }
    private ApiModels.SanitizedMatch match(String id,String result,String build) {
        List<ApiModels.MatchParticipant> participants=new ArrayList<>();
        for(int slot=0;slot<8;slot++) participants.add(new ApiModels.MatchParticipant(slot,slot+1,slot<2?List.of(new ApiModels.MatchUnit(slot==0?"Test_UnitA":"Test_UnitB",2,List.of(),List.of())):List.of()));
        return new ApiModels.SanitizedMatch(id,"kr","asia",1100,19,build,"standard",Instant.parse("2026-12-09T11:00:00Z"),null,Instant.parse("2026-12-09T12:00:00Z"),result,participants);
    }
}
