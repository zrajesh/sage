/**
 * Private file store contract (security section 9: random storage names, private store, downloads
 * only through an authorized route). Keys are opaque; callers never build paths from input.
 */
export type FileStore = {
  readonly id: string;
  /** Stores bytes under a new random key and returns it. */
  put(bytes: Uint8Array): Promise<string>;
  /** Returns the bytes, or undefined if the key is unknown. */
  get(key: string): Promise<Uint8Array | undefined>;
  /** Removes the bytes; removing an unknown key is not an error. */
  remove(key: string): Promise<void>;
};
