/** A font file Draw carries. `quark.json`'s `files` lists each one, and the
 * build puts it in `files/` beside the window's bundle, where the page lets
 * fonts load from: nothing is fetched from the network. */
export const packagedFont = (name: string): string =>
  new URL(`./files/${name}`, import.meta.url).href;
