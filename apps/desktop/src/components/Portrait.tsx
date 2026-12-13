import { useState } from 'react';
import type { CatalogEntry } from '../types';
import { riotArt, riotArtRelease, shimmersArt } from '../tft-art.generated';

export function Portrait({ entry, className = '', fallback = '?', eager = false, variant = 'square', releaseId, hideFallback = false }:
  { entry?: CatalogEntry; className?: string; fallback?: string; eager?: boolean; variant?: 'square' | 'splash'; releaseId?: string; hideFallback?: boolean }) {
  const [loadedSource, setLoadedSource] = useState('');
  const [failedSources, setFailedSources] = useState<Set<string>>(() => new Set());
  const remoteSource = entry?.imageUrl || '';
  const art = remoteSource ? riotArt.get(remoteSource) : undefined;
  const specialIcon = !remoteSource && releaseId === riotArtRelease && entry?.id === 'DA_AllThatShimmers+' ? shimmersArt : undefined;
  const splash = variant === 'splash' ? art?.splash : undefined;
  const source = [splash, art?.icon, specialIcon, remoteSource].find(value => value && !failedSources.has(value));
  const loaded = Boolean(source && loadedSource === source);
  const monogram = Array.from(entry?.name || fallback).slice(0, 2).join('');
  return <span className={`portrait portrait--${variant} ${loaded ? 'is-loaded' : ''} ${className}`} aria-hidden="true">
    {!hideFallback && <span className="portrait-fallback">{monogram}</span>}
    {source && <img key={source} className={loaded ? 'is-loaded' : ''} data-wide={splash === source || undefined}
      src={source} alt="" draggable={false} loading={eager ? 'eager' : 'lazy'} decoding="async" referrerPolicy="no-referrer"
      onLoad={() => setLoadedSource(source)} onError={() => setFailedSources(previous => new Set([...previous, source]))} />}
  </span>;
}
