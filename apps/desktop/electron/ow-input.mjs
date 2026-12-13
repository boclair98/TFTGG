// Shared by local examples and the main-process listener. Never retain GEP packets.
export const TFT = 28164;
const object = x => x && typeof x === 'object' && !Array.isArray(x);
const validId = x => typeof x === 'string' && /^DA_[A-Za-z0-9_+.-]{1,96}$/.test(x);
function decode(raw) {
  if (typeof raw !== 'string') return raw;
  if (raw.length > 131072) return null;
  try { return JSON.parse(raw); } catch { return null; }
}
function pieces(data, capacity) {
  if (!object(data) || Object.keys(data).length > capacity) return null;
  const units = [];
  for (const [slot, piece] of Object.entries(data)) {
    const index = /^cell_([1-9]\d?)$/.exec(slot)?.[1];
    if (!index || Number(index) > capacity || !object(piece) || !validId(piece.name)
      || !/^[1-4]$/.test(String(piece.level))) return null;
    const items = [piece.item_1, piece.item_2, piece.item_3].filter(id => id !== '' && id != null);
    if (!items.every(validId)) return null;
    units.push({ id:piece.name, stars:Number(piece.level), items });
  }
  return units;
}
function ownItems(rows, player) {
  if (!player || !Array.isArray(rows) || rows.length > 32) return null;
  const matches = rows.filter(row => row?.summoner === player.name && row.tag_line === player.tag);
  if (matches.length !== 1 || !Array.isArray(matches[0].bench_items)) return null;
  const ids = [];
  for (const entry of matches[0].bench_items) {
    if (!validId(entry?.name) || !Number.isSafeInteger(entry.count) || entry.count < 1 || entry.count + ids.length > 128) return null;
    for (let i=0; i<entry.count; i++) ids.push(entry.name);
  }
  return ids;
}
export function createInventory() {
  let player = null, board = null, bench = null, loose = null;
  return {
    reset() { board = bench = loose = null; },
    accept(packet) {
      if (packet?.gameId !== TFT || packet.category !== packet.feature) return;
      const key = packet.feature + '/' + packet.key;
      switch (key) {
        case 'summoner_info/player_info': {
          const value = decode(packet.value);
          const next = typeof value?.gameName === 'string' && value.gameName.trim() && value.gameName.length <= 64
            && typeof value.tagLine === 'string' && value.tagLine.trim() && value.tagLine.length <= 16
            ? {name:value.gameName, tag:value.tagLine} : null;
          if (player && (player.name !== next?.name || player.tag !== next?.tag)) board = bench = loose = null;
          player = next;
          break;
        }
        case 'board/board_pieces': board = pieces(decode(packet.value), 28); break;
        case 'bench/bench_pieces': bench = pieces(decode(packet.value), 9); break;
        case 'bench/item_bench': loose = ownItems(decode(packet.value), player); break;
      }
    },
    snapshot() {
      if (!board) return null;
      return structuredClone({board, bench, loose});
    }
  };
}
