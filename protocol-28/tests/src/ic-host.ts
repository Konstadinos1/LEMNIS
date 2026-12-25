/**
 * A minimal in-process Internet Computer host for tests.
 *
 * It loads the real compiled canister Wasm and implements the slice of the IC
 * System API (`ic0`) that Protocol 28 uses, so a test can call a canister as an
 * owner, an attacker or the anonymous principal and see what the code really does.
 *
 * Not emulated: consensus, certification, instruction limits, inter-canister calls.
 * A canister that reaches for one of those fails loudly instead of passing quietly.
 */

import { IDL } from '@icp-sdk/core/candid';
import { Principal } from '@icp-sdk/core/principal';
import { START_EXPORT, detachStart } from './wasm-start';

const WASM_PAGE_BYTES = 65_536;
const CANISTER_STATUS_RUNNING = 1;
const START_TIME_NS = 1_790_000_000_000_000_000n; // fixed clock: runs are reproducible
const NS_PER_SECOND = 1_000_000_000n;
const INITIAL_CYCLES = 10_000_000_000_000n;

type WasmFn = (...args: never[]) => unknown;

interface CallContext {
  arg: Uint8Array;
  caller: Uint8Array;
  cyclesAvailable: bigint;
  cyclesAccepted: bigint;
  replyChunks: Uint8Array[];
  settled: 'open' | 'reply' | 'reject';
  rejectMessage: string;
}

export interface CallOptions {
  caller: Principal;
  /** Cycles attached to the call, as another canister could do. */
  cycles?: bigint;
}

/** The canister trapped: on a real subnet the whole call would be rolled back. */
export class CanisterTrap extends Error {}

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

export class TestCanister {
  readonly principal = Principal.fromText('rrkah-fqaaa-aaaaa-aaaaq-cai');
  /** Cycles the canister kept from the most recent call. */
  lastCyclesAccepted = 0n;

  private readonly methods: Map<string, IDL.FuncClass>;
  private readonly controllers: Set<string>;
  private instance!: WebAssembly.Instance;
  private stable = new Uint8Array(0);
  private balance = INITIAL_CYCLES;
  private now = START_TIME_NS;
  private context: CallContext | undefined;
  private poisoned = false;

  constructor(wasm: Uint8Array, idlFactory: IDL.InterfaceFactory, controllers: Principal[]) {
    this.controllers = new Set(controllers.map((c) => c.toText()));
    this.methods = new Map(idlFactory({ IDL })._fields);
    this.instance = this.instantiate(wasm);
    this.runStart();
    this.run('canister_init', this.newContext(controllers[0], IDL.encode([], [])));
  }

  /** Names of the public methods the compiled canister really exports. */
  exportedMethods(): string[] {
    return Object.keys(this.instance.exports)
      .map((name) => /^canister_(?:update|query) ([A-Za-z]\w*)$/.exec(name)?.[1])
      .filter((name): name is string => name !== undefined)
      .sort();
  }

  /** Names of the methods described by the Candid bindings under test. */
  boundMethods(): string[] {
    return [...this.methods.keys()].sort();
  }

  advanceSeconds(seconds: number): void {
    this.now += BigInt(seconds) * NS_PER_SECOND;
  }

  /** Call a public method and return its decoded reply. */
  call<T>(method: string, args: unknown[], options: CallOptions): T {
    const func = this.methods.get(method);
    if (!func) throw new Error(`No Candid binding for method "${method}"`);
    const kind = func.annotations.includes('query') ? 'query' : 'update';
    const context = this.newContext(options.caller, IDL.encode(func.argTypes, args as never[]), options.cycles);
    // The IC throws away everything a query changes, so this host does too.
    const before = kind === 'query' ? this.snapshotMemory() : undefined;
    this.run(`canister_${kind} ${method}`, context);
    if (before) this.restoreMemory(before);
    this.lastCyclesAccepted = context.cyclesAccepted;
    if (context.settled !== 'reply') {
      throw new Error(`${method} did not reply: ${context.rejectMessage || 'no response'}`);
    }
    return IDL.decode(func.retTypes, concat(context.replyChunks))[0] as T;
  }

  /** Install new code over the same canister, keeping its memory as the IC does. */
  upgrade(wasm: Uint8Array): void {
    const admin = Principal.fromText([...this.controllers][0]);
    this.run('canister_pre_upgrade', this.newContext(admin, new Uint8Array()));
    const retained = this.snapshotMemory();
    this.instance = this.instantiate(wasm);
    // Enhanced orthogonal persistence: main memory survives the upgrade as it was.
    const missing = retained.length - this.memory().buffer.byteLength;
    if (missing > 0) this.memory().grow(BigInt(missing / WASM_PAGE_BYTES) as unknown as number);
    this.restoreMemory(retained);
    this.runStart();
    this.run('canister_post_upgrade', this.newContext(admin, IDL.encode([], [])));
  }

  private newContext(caller: Principal, arg: Uint8Array, cycles = 0n): CallContext {
    return {
      arg,
      caller: caller.toUint8Array(),
      cyclesAvailable: cycles,
      cyclesAccepted: 0n,
      replyChunks: [],
      settled: 'open',
      rejectMessage: '',
    };
  }

  private runStart(): void {
    const start = this.instance.exports[START_EXPORT] as WasmFn | undefined;
    start?.();
  }

  private run(entry: string, context: CallContext): void {
    if (this.poisoned) throw new Error('Canister trapped earlier; its state is no longer trustworthy');
    const fn = this.instance.exports[entry] as WasmFn | undefined;
    if (!fn) throw new Error(`The canister does not export "${entry}"`);
    this.context = context;
    this.now += 1n; // time always moves between messages
    try {
      fn();
    } catch (err) {
      this.poisoned = true;
      throw err instanceof CanisterTrap ? err : new CanisterTrap(String(err));
    } finally {
      this.context = undefined;
    }
  }

  private memory(): WebAssembly.Memory {
    return this.instance.exports.mem as WebAssembly.Memory;
  }

  private snapshotMemory(): Uint8Array {
    return new Uint8Array(this.memory().buffer).slice();
  }

  private restoreMemory(snapshot: Uint8Array): void {
    new Uint8Array(this.memory().buffer).set(snapshot);
  }

  private ctx(): CallContext {
    if (!this.context) throw new Error('System API used outside of a call');
    return this.context;
  }

  private read(src: bigint, size: bigint): Uint8Array {
    return new Uint8Array(this.memory().buffer, Number(src), Number(size)).slice();
  }

  private readText(src: bigint, size: bigint): string {
    return new TextDecoder().decode(this.read(src, size));
  }

  private write(dst: bigint, source: Uint8Array, offset = 0n, size = BigInt(source.length)): void {
    const part = source.subarray(Number(offset), Number(offset + size));
    new Uint8Array(this.memory().buffer).set(part, Number(dst));
  }

  private write128(dst: bigint, value: bigint): void {
    const view = new DataView(this.memory().buffer);
    view.setBigUint64(Number(dst), value & 0xffff_ffff_ffff_ffffn, true);
    view.setBigUint64(Number(dst) + 8, value >> 64n, true);
  }

  private acceptCycles(maxHigh: bigint, maxLow: bigint, dst: bigint): void {
    const context = this.ctx();
    const max = (BigInt.asUintN(64, maxHigh) << 64n) | BigInt.asUintN(64, maxLow);
    const accepted = max < context.cyclesAvailable ? max : context.cyclesAvailable;
    context.cyclesAvailable -= accepted;
    context.cyclesAccepted += accepted;
    this.balance += accepted;
    this.write128(dst, accepted);
  }

  private growStable(pages: bigint): bigint {
    const previous = BigInt(this.stable.length / WASM_PAGE_BYTES);
    const next = new Uint8Array(this.stable.length + Number(pages) * WASM_PAGE_BYTES);
    next.set(this.stable);
    this.stable = next;
    return previous;
  }

  private instantiate(wasm: Uint8Array): WebAssembly.Instance {
    const module = new WebAssembly.Module(detachStart(wasm) as BufferSource);
    const ic0: Record<string, unknown> = {
      msg_arg_data_size: () => BigInt(this.ctx().arg.length),
      msg_arg_data_copy: (dst: bigint, off: bigint, n: bigint) => this.write(dst, this.ctx().arg, off, n),
      msg_caller_size: () => BigInt(this.ctx().caller.length),
      msg_caller_copy: (dst: bigint, off: bigint, n: bigint) => this.write(dst, this.ctx().caller, off, n),
      msg_reply_data_append: (src: bigint, n: bigint) => void this.ctx().replyChunks.push(this.read(src, n)),
      msg_reply: () => void (this.ctx().settled = 'reply'),
      msg_reject: (src: bigint, n: bigint) => {
        this.ctx().settled = 'reject';
        this.ctx().rejectMessage = this.readText(src, n);
      },
      msg_cycles_available128: (dst: bigint) => this.write128(dst, this.ctx().cyclesAvailable),
      msg_cycles_refunded128: (dst: bigint) => this.write128(dst, 0n),
      msg_cycles_accept128: (high: bigint, low: bigint, dst: bigint) => this.acceptCycles(high, low, dst),
      canister_self_size: () => BigInt(this.principal.toUint8Array().length),
      canister_self_copy: (dst: bigint, off: bigint, n: bigint) => this.write(dst, this.principal.toUint8Array(), off, n),
      canister_cycle_balance128: (dst: bigint) => this.write128(dst, this.balance),
      canister_status: () => CANISTER_STATUS_RUNNING,
      is_controller: (src: bigint, n: bigint) =>
        this.controllers.has(Principal.fromUint8Array(this.read(src, n)).toText()) ? 1 : 0,
      time: () => this.now,
      performance_counter: () => 0n,
      global_timer_set: () => 0n,
      debug_print: () => undefined,
      trap: (src: bigint, n: bigint) => {
        throw new CanisterTrap(this.readText(src, n));
      },
      stable64_size: () => BigInt(this.stable.length / WASM_PAGE_BYTES),
      stable64_grow: (pages: bigint) => this.growStable(pages),
      stable64_read: (dst: bigint, off: bigint, n: bigint) => this.write(dst, this.stable, off, n),
      stable64_write: (off: bigint, src: bigint, n: bigint) => this.stable.set(this.read(src, n), Number(off)),
    };
    for (const { module: ns, name } of WebAssembly.Module.imports(module)) {
      if (ns === 'ic0' && !(name in ic0)) {
        ic0[name] = () => {
          throw new CanisterTrap(`ic0.${name} is not emulated by the test host`);
        };
      }
    }
    return new WebAssembly.Instance(module, { ic0 } as WebAssembly.Imports);
  }
}
