/**
 * On an upgrade the IC keeps a canister's memory and only then runs the module's
 * start function. The JavaScript API runs `start` during instantiation, before a
 * host can put the old memory back. This turns the start function into a normal
 * export, so the test host can run it at the right moment.
 */

export const START_EXPORT = '__detached_start';

const WASM_HEADER_BYTES = 8;
const EXPORT_SECTION = 7;
const START_SECTION = 8;
const EXPORT_KIND_FUNCTION = 0;

function encodeLeb(value: number): number[] {
  const out: number[] = [];
  do {
    const byte = value & 0x7f;
    value >>>= 7;
    out.push(value === 0 ? byte : byte | 0x80);
  } while (value !== 0);
  return out;
}

function decodeLeb(bytes: Uint8Array, at: number): { value: number; next: number } {
  let value = 0;
  let shift = 0;
  let next = at;
  for (;;) {
    const byte = bytes[next++];
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value: value >>> 0, next };
    shift += 7;
  }
}

interface Section {
  id: number;
  body: Uint8Array;
}

function splitSections(wasm: Uint8Array): Section[] {
  const sections: Section[] = [];
  let at = WASM_HEADER_BYTES;
  while (at < wasm.length) {
    const id = wasm[at];
    const size = decodeLeb(wasm, at + 1);
    sections.push({ id, body: wasm.subarray(size.next, size.next + size.value) });
    at = size.next + size.value;
  }
  return sections;
}

/** Remove the start section and export its function as `START_EXPORT`. */
export function detachStart(wasm: Uint8Array): Uint8Array {
  const sections = splitSections(wasm);
  const start = sections.find((s) => s.id === START_SECTION);
  if (!start) return wasm;

  const name = new TextEncoder().encode(START_EXPORT);
  const entry = [...encodeLeb(name.length), ...name, EXPORT_KIND_FUNCTION, ...start.body];
  const parts: Uint8Array[] = [wasm.subarray(0, WASM_HEADER_BYTES)];
  for (const section of sections) {
    if (section.id === START_SECTION) continue;
    let body = section.body;
    if (section.id === EXPORT_SECTION) {
      const count = decodeLeb(body, 0);
      body = Uint8Array.from([...encodeLeb(count.value + 1), ...body.subarray(count.next), ...entry]);
    }
    parts.push(Uint8Array.from([section.id, ...encodeLeb(body.length)]), body);
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
