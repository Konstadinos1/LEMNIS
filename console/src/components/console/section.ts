import type { OpResult, Persona, Protocol28State } from '../../runtime/protocol28Store';

export interface Notice {
  ok: boolean;
  text: string;
}

/** Save the outcome of an operation and tell the user about it. Returns whether it was allowed. */
export type RunOp = <T extends { state: Protocol28State }>(
  result: OpResult<T>,
  describe: (value: T) => string | Notice,
) => boolean;

export interface SectionProps {
  state: Protocol28State;
  persona: Persona;
  run: RunOp;
}
