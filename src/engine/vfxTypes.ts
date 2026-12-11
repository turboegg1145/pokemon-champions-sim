import type { SideId } from './battleState';

export interface ScenePos {
  x?: number;
  y?: number;
  z?: number;
  scale?: number;
  xscale?: number;
  yscale?: number;
  opacity?: number;
  time?: number;
  display?: string;
}

export interface SpriteData {
  url?: string;
  rawHTML?: string;
  w: number;
  h: number;
  y?: number;
  gen?: number;
  pixelated?: boolean;
}

export interface AnimData {
  anim(scene: any, args: any[]): void;
  prepareAnim?(scene: any, args: any[]): void;
  residualAnim?(scene: any, args: any[]): void;
}

export type AnimTable = { [k: string]: AnimData };

export interface SlotRef {
  side: SideId;
  slot: number; // 0 or 1
}

export interface FloatingCallout {
  id: number;
  side: SideId;
  slot: number;
  text: string;
  tone: 'damage' | 'super' | 'resist' | 'crit' | 'heal' | 'boost' | 'unboost' | 'status' | 'miss' | 'mega';
}

export type VfxEvent =
  | {
      kind: 'move';
      moveId: string;
      moveName: string;
      category: 'Physical' | 'Special' | 'Status';
      attacker: SlotRef;
      target?: SlotRef | null;
      isSpread?: boolean;
    }
  | {
      kind: 'prepare';
      moveId: string;
      moveName: string;
      attacker: SlotRef;
      target?: SlotRef | null;
    }
  | {
      kind: 'mega';
      target: SlotRef;
    }
  | {
      kind: 'switch';
      target: SlotRef;
    }
  | {
      kind: 'hit';
      target: SlotRef;
    }
  | {
      kind: 'heal';
      target: SlotRef;
    }
  | {
      kind: 'boost';
      target: SlotRef;
      isUp: boolean;
    }
  | {
      kind: 'status';
      target: SlotRef;
      status: string;
    }
  | {
      kind: 'faint';
      target: SlotRef;
    }
  | {
      kind: 'callout';
      callout: Omit<FloatingCallout, 'id'>;
    }
  | {
      kind: 'skip';
    };
