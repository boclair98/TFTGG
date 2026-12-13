package kr.tftgg.api;

import java.time.Instant;
import java.util.*;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class DeckService {
    private final DeckRepository decks;
    private final ShareRepository shares;
    private final CatalogService catalogs;
    private final JsonData json;
    DeckService(DeckRepository decks, ShareRepository shares, CatalogService catalogs, JsonData json) {
        this.decks = decks; this.shares = shares; this.catalogs = catalogs; this.json = json;
    }
    @Transactional(readOnly=true) public ApiModels.PageResult<ApiModels.Deck> list(String owner, int page, int size, String search) {
        if (search.length() > 100) throw ApiException.invalid("검색어는 100자 이하여야 합니다.");
        String term = search.trim().toLowerCase(Locale.ROOT);
        Specification<DeckEntity> filter = (root, query, builder) -> {
            var owned = builder.equal(root.get("workspaceId"), owner);
            return term.isEmpty() ? owned : builder.and(owned,
                builder.like(builder.lower(root.get("name")), "%" + escape(term) + "%", '\\'));
        };
        Page<DeckEntity> result = decks.findAll(filter, paging(page, size, Sort.by(Sort.Order.desc("updatedAt"), Sort.Order.asc("id"))));
        return new ApiModels.PageResult<>(result.map(this::toDto).getContent(), page, size, result.getTotalElements(), result.getTotalPages());
    }
    @Transactional(readOnly=true) public ApiModels.Deck get(String owner, String id) {
        return toDto(decks.findByIdAndWorkspaceId(id, owner).orElseThrow(ApiException::missing));
    }
    @Transactional public ApiModels.Deck create(String owner, ApiModels.DeckInput input) {
        validate(input);
        DeckEntity entity = new DeckEntity(); entity.id = UUID.randomUUID().toString(); entity.workspaceId = owner;
        entity.revision = 1; entity.createdAt = Instant.now(); entity.updatedAt = entity.createdAt;
        apply(entity, input); decks.save(entity); return toDto(entity);
    }
    @Transactional public ApiModels.Deck update(String owner, String id, ApiModels.DeckUpdate update) {
        DeckEntity entity = decks.lockOwned(id, owner).orElseThrow(ApiException::missing);
        if (entity.revision != update.revision()) throw ApiException.conflict("다른 창에서 수정된 덱입니다. 현재 내용을 확인한 뒤 다시 저장하세요.");
        validate(update.input()); apply(entity, update.input()); entity.revision++; entity.updatedAt = Instant.now();
        return toDto(decks.save(entity));
    }
    @Transactional public void delete(String owner, String id) {
        DeckEntity entity = decks.lockOwned(id, owner).orElseThrow(ApiException::missing); decks.delete(entity);
    }
    @Transactional public ApiModels.ShareReceipt share(String owner, String id) {
        DeckEntity deck = decks.lockOwned(id, owner).orElseThrow(ApiException::missing);
        ShareEntity share = new ShareEntity(); share.id = UUID.randomUUID().toString(); share.workspaceId = owner;
        share.sourceDeckId = deck.id;
        share.createdAt = Instant.now(); share.snapshot = json.write(toDto(deck)); shares.save(share);
        return new ApiModels.ShareReceipt(share.id, "TFTGG:" + share.id);
    }
    @Transactional(readOnly=true) public ApiModels.Deck shared(String id) {
        ShareEntity share=shares.findById(id).orElseThrow(ApiException::missing);
        // Legacy unlinked snapshots are not publicly served after revocation support.
        if (share.sourceDeckId==null) throw ApiException.missing();
        return json.read(share.snapshot, ApiModels.Deck.class);
    }
    @Transactional public void revokeShares(String owner,String id) {
        decks.lockOwned(id,owner).orElseThrow(ApiException::missing);
        shares.revokeOwned(id,owner);
    }
    private void validate(ApiModels.DeckInput input) {
        catalogs.release(input.releaseId());
        Set<String> characters = catalogs.ids(input.releaseId(), "champion"), items = catalogs.ids(input.releaseId(), "item");
        Set<String> instanceIds = new HashSet<>(); Set<Integer> cells = new HashSet<>();
        for (ApiModels.DeckUnit unit : input.units()) {
            if (!instanceIds.add(unit.instanceId())) throw ApiException.invalid("기물 인스턴스 ID가 중복됐습니다.");
            if (unit.cell() != null && !cells.add(unit.cell())) throw ApiException.invalid("같은 보드 셀에 기물을 중복 배치할 수 없습니다.");
            if (!characters.contains(unit.characterId())) throw ApiException.invalid("선택한 릴리스 카탈로그에 없는 기물입니다.");
            if (unit.itemIds().stream().anyMatch(item -> !items.contains(item))) throw ApiException.invalid("선택한 릴리스 카탈로그에 없는 아이템입니다.");
        }
    }
    private void apply(DeckEntity entity, ApiModels.DeckInput input) {
        entity.releaseId = input.releaseId(); entity.name = input.name(); entity.payload = json.write(input);
    }
    private ApiModels.Deck toDto(DeckEntity entity) {
        ApiModels.DeckInput input = json.read(entity.payload, ApiModels.DeckInput.class);
        return new ApiModels.Deck(input.name(), input.notes(), input.releaseId(), input.units(), entity.id, entity.revision, entity.createdAt, entity.updatedAt);
    }
    static Pageable paging(int page, int size, Sort sort) {
        if (page < 0 || size < 1 || size > 100) throw ApiException.invalid("페이지는 0 이상, 페이지 크기는 1~100이어야 합니다.");
        return PageRequest.of(page, size, sort);
    }
    private static String escape(String value) { return value.replace("\\","\\\\").replace("%","\\%").replace("_","\\_"); }
}
