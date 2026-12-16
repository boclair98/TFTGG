package kr.tftgg.api;

import java.net.URI;
import java.math.BigInteger;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class CatalogService {
    private final CatalogRepository catalogs;
    private final CatalogEntryRepository entries;
    private final IngestStateRepository state;
    private final JsonData json;
    CatalogService(CatalogRepository catalogs, CatalogEntryRepository entries, IngestStateRepository state, JsonData json) {
        this.catalogs = catalogs; this.entries = entries; this.state = state; this.json = json;
    }
    @Transactional(readOnly=true) public ApiModels.Catalog current() {
        IngestState current = state.findById(1).orElseThrow(ApiException::notReady);
        if (current.currentReleaseId == null) throw ApiException.notReady();
        return release(current.currentReleaseId);
    }
    @Transactional(readOnly=true) public ApiModels.Catalog release(String id) {
        return json.read(catalogs.findById(id).orElseThrow(ApiException::missing).payload, ApiModels.Catalog.class);
    }
    @Transactional(readOnly=true) public Set<String> ids(String releaseId, String kind) {
        Set<String> result = new HashSet<>();
        for (CatalogEntry entry : entries.findByReleaseIdAndKind(releaseId, kind)) result.add(entry.externalId);
        return result;
    }
    @Transactional public ApiModels.CatalogReceipt ingest(ApiModels.Catalog input) {
        versionParts(input.bundleVersion());
        if (input.releaseId().startsWith("tft-set-") && (!input.locale().matches("[a-z]{2}_[A-Z]{2}")
            || !input.releaseId().equals("tft-set-"+input.setNumber()+"-"+input.bundleVersion()+"-"+input.locale()))) {
            throw ApiException.invalid("카탈로그 릴리스 ID와 세트·번들 버전·언어가 일치하지 않습니다.");
        }
        if (SourceData.privateMarker(input.releaseId()) || SourceData.privateMarker(input.source())
            || SourceData.privateMarker(input.locale()) || !SourceData.supportedTime(input.fetchedAt())) {
            throw ApiException.invalid("카탈로그 출처 또는 수집 시각을 확인하세요.");
        }
        if (input.capabilities().synergyRules() || input.capabilities().gamePlannerCodes()) {
            throw ApiException.invalid("현재 카탈로그 형식에는 특성 계산·게임 플래너 매핑 규칙이 없어 해당 기능을 활성화할 수 없습니다.");
        }
        List<CatalogEntry> newEntries = new ArrayList<>();
        input.champions().forEach(item -> add(newEntries, input, "champion", item.id(), item.name(), item.imageUrl()));
        input.items().forEach(item -> add(newEntries, input, "item", item.id(), item.name(), item.imageUrl()));
        input.traits().forEach(item -> add(newEntries, input, "trait", item.id(), item.name(), item.imageUrl()));
        input.augments().forEach(item -> {
            if (SourceData.privateMarker(item.description())) throw ApiException.invalid("증강 설명에 식별 정보를 포함할 수 없습니다.");
            add(newEntries, input, "augment", item.id(), item.name(), item.imageUrl());
        });
        if (newEntries.stream().map(entry -> entry.id).distinct().count() != newEntries.size()) throw ApiException.invalid("카탈로그 종류 안에서 중복된 ID가 있습니다.");
        // fetchedAt is transport metadata; a refetch alone must not change the immutable release.
        String fingerprint = JsonData.hash(json.write(List.of(input.releaseId(), input.setNumber(), input.bundleVersion(), input.locale(), input.source(), input.champions(), input.items(), input.traits(), input.augments(), input.capabilities())));
        IngestState locked = state.lockState();
        CatalogRelease existing = catalogs.findById(input.releaseId()).orElse(null);
        if (existing != null && !existing.fingerprint.equals(fingerprint)) throw ApiException.conflict("같은 releaseId에 다른 카탈로그를 덮어쓸 수 없습니다. 새 릴리스 ID를 사용하세요.");
        if (existing == null) {
            CatalogRelease release = new CatalogRelease();
            release.id = input.releaseId(); release.setNumber = input.setNumber(); release.bundleVersion = input.bundleVersion();
            release.locale = input.locale(); release.source = input.source(); release.fetchedAt = input.fetchedAt();
            release.payload = json.write(input); release.fingerprint = fingerprint;
            catalogs.saveAndFlush(release); entries.saveAll(newEntries);
            if (locked.currentReleaseId==null || newerInCurrentLocale(input,catalogs.findById(locked.currentReleaseId).orElseThrow(ApiException::notReady))) {
                locked.currentReleaseId = input.releaseId(); state.save(locked);
            }
        }
        return new ApiModels.CatalogReceipt(input.releaseId(), input.champions().size(), input.items().size(), input.traits().size(), input.augments().size());
    }
    private boolean newerInCurrentLocale(ApiModels.Catalog input,CatalogRelease current) {
        if (!input.locale().equals(current.locale)) return false;
        if (input.setNumber()!=current.setNumber) return input.setNumber()>current.setNumber;
        List<BigInteger> candidate=versionParts(input.bundleVersion()),active=versionParts(current.bundleVersion);
        for(int index=0;index<3;index++) {
            int comparison=candidate.get(index).compareTo(active.get(index));
            if(comparison!=0) return comparison>0;
        }
        return false;
    }
    private List<BigInteger> versionParts(String version) {
        if (!version.matches("\\d+\\.\\d+\\.\\d+")) throw ApiException.invalid("카탈로그 번들 버전은 major.minor.patch 숫자 형식이어야 합니다.");
        return Arrays.stream(version.split("\\.")).map(BigInteger::new).toList();
    }
    private void add(List<CatalogEntry> list, ApiModels.Catalog input, String kind, String id, String name, String imageUrl) {
        String releaseId = input.releaseId();
        if (SourceData.privateMarker(id) || SourceData.privateMarker(name) || SourceData.privateMarker(imageUrl)) {
            throw ApiException.invalid("카탈로그 항목에 식별 정보를 포함할 수 없습니다.");
        }
        if (imageUrl != null) {
            try {
                URI uri = URI.create(imageUrl);
                if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null || uri.getRawUserInfo() != null) {
                    throw ApiException.invalid("카탈로그 이미지는 인증 정보가 없는 HTTPS 주소여야 합니다.");
                }
                if ("ddragon.leagueoflegends.com".equalsIgnoreCase(uri.getHost())
                    && !uri.normalize().getPath().startsWith("/cdn/"+input.bundleVersion()+"/img/")) {
                    throw ApiException.invalid("Data Dragon 이미지와 카탈로그의 번들 버전이 다릅니다.");
                }
            }
            catch (IllegalArgumentException exception) { throw ApiException.invalid("카탈로그 이미지 주소 형식이 올바르지 않습니다."); }
        }
        CatalogEntry entry = new CatalogEntry(); entry.id = JsonData.hash(json.write(List.of(releaseId, kind, id)));
        entry.releaseId = releaseId; entry.kind = kind; entry.externalId = id; entry.name = name; list.add(entry);
    }
}
