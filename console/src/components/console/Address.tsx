/** Where a running container answers. Services without a public port have no address. */
export function Address({ uri }: { uri: string | null }) {
  return uri === null ? 'Only your own services can reach it' : <code>{uri}</code>;
}
