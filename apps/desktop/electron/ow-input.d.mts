export const TFT: 28164;
export interface Piece { id: string; stars: number; items: string[] }
export interface Inventory { board: Piece[]; bench: Piece[] | null; loose: string[] | null }
export function createInventory(): {
  reset(): void;
  accept(packet: unknown): void;
  snapshot(): Inventory | null;
};
