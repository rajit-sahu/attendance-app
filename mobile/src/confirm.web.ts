// "Are you sure?" dialog in the browser version (online demo): the browser's own confirm box.
import type { ConfirmOptions } from './confirm';

export function confirmAction({ title, message }: ConfirmOptions): Promise<boolean> {
  return Promise.resolve(globalThis.confirm(`${title}\n\n${message}`));
}
