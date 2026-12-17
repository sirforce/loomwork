/**
 * The persistent player's state as a Vue ref (shared/loomwork/player.ts holds the store). Server renders see the
 * store's current state; in the browser the ref follows every change while the component is mounted.
 */
import { onBeforeUnmount, onMounted, shallowRef } from 'vue';
import { player, type PlayerState } from '../../shared/loomwork/player';

export function usePlayer() {
  const state = shallowRef<PlayerState>(player.getState());
  let stop: (() => void) | undefined;
  onMounted(() => {
    stop = player.subscribe((s) => (state.value = s));
  });
  onBeforeUnmount(() => stop?.());
  return { state, dispatch: player.dispatch };
}
