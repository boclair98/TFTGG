type IconName = 'board' | 'folder' | 'search' | 'settings' | 'plus' | 'arrow' | 'check' | 'close' | 'copy' | 'share' | 'download' | 'upload' | 'undo' | 'redo' | 'trash' | 'external' | 'refresh' | 'info' | 'note' | 'chevron' | 'book' | 'mirror';
const paths: Record<IconName, string> = {
  board: 'M4 3h5v5H4zM13 3h7v5h-7zM4 12h7v8H4zM15 12h5v8h-5z',
  folder: 'M3 6h7l2 2h9v12H3zM3 6V4h7l2 2',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13M16 16l5 5',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M10 3h4l1 3 3 1 3 3v4l-3 1-1 3-3 3h-4l-1-3-3-1-3-3v-4l3-1 1-3z',
  plus: 'M12 5v14M5 12h14', arrow: 'M5 12h14M13 6l6 6-6 6',
  check: 'M5 12l4 4L19 6', close: 'M6 6l12 12M18 6 6 18',
  copy: 'M8 8h12v13H8zM16 8V3H3v13h5',
  share: 'M16 3h5v5M21 3 10 14M10 5H3v16h16v-8',
  download: 'M12 3v12M7 10l5 5 5-5M4 16v5h16v-5',
  upload: 'M12 17V5M7 10l5-5 5 5M4 17v4h16v-4',
  undo: 'M8 5 3 10l5 5M3 10h10a7 7 0 0 1 7 7',
  redo: 'm16 5 5 5-5 5M21 10H11a7 7 0 0 0-7 7',
  trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
  external: 'M14 3h7v7M21 3 10 14M10 5H3v16h16v-8',
  refresh: 'M20 8a8 8 0 0 0-14-3L3 8M3 3v5h5M4 16a8 8 0 0 0 14 3l3-3M21 21v-5h-5',
  info: 'M12 17v-5M12 7v1M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20',
  note: 'M5 3h14v18H5zM8 8h8M8 12h8M8 16h5',
  chevron: 'm6 9 6 6 6-6',
  book: 'M12 5v16M12 5C8 2 4 3 2 4v15c4-2 7-1 10 2M12 5c4-3 8-2 10-1v15c-4-2-7-1-10 2',
  mirror: 'M12 3v3M12 9v6M12 18v3M8 6 2 12l6 6zM16 6l6 6-6 6z',
};
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
