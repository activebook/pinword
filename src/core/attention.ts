import type { RevealMode } from './schema';

export interface AttentionSnapshot {
  readonly revealMode: RevealMode;
  readonly scrollDeltaPx: number;
  readonly userClickedSinceStart: boolean;
  readonly elapsedMs: number;
}

export type RevealAction = 'auto_open' | 'show_ready_pill';

export const ATTENTION_SCROLL_THRESHOLD_PX = 120;

export function decideRevealAction(snapshot: AttentionSnapshot): RevealAction {
  switch (snapshot.revealMode) {
    case 'always_open':
      return 'auto_open';
    case 'pill_only':
      return 'show_ready_pill';
    case 'attention_aware':
      if (
        Math.abs(snapshot.scrollDeltaPx) > ATTENTION_SCROLL_THRESHOLD_PX ||
        snapshot.userClickedSinceStart
      ) {
        return 'show_ready_pill';
      }
      return 'auto_open';
    default: {
      const _exhaustive: never = snapshot.revealMode;
      return _exhaustive;
    }
  }
}
