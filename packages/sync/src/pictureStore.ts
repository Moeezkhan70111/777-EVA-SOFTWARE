// THE CLOUD'S PICTURE STORE (owner, 29 Nov 2026: the Pictures page, cloud 045). A picture's record travels like every
// leased record; its files (the picture and its thumbnail) are kept in the private storage bucket "pictures", put there
// by the computer that added the picture and fetched by every other one. Signed in as this computer's device account,
// through the bucket's own policies: any device may read, and only the computer holding PICTURES may write (MASTER_DATA until cloud 066).
//
// Bytes, not JSON, so this does not go through requestJson. A rejected token is thrown away and the request tried once
// more with a fresh one, as the transport does (authedRequest).

import type { SupabaseDeviceAuth } from "./supabaseAuth.js";

export const PICTURE_BUCKET = "pictures";

export interface PictureStoreOptions {
  readonly url: string;
  readonly anonKey: string;
  readonly auth: Pick<SupabaseDeviceAuth, "accessToken" | "signOut">;
  readonly timeoutMs?: number;
  /** A test passes its own. */
  readonly fetch?: typeof fetch;
}

/** What a download found: the bytes, or that the store has no such file yet. */
export type PictureDownload = { found: true; bytes: Uint8Array } | { found: false };

export class PictureStore {
  constructor(private readonly options: PictureStoreOptions) {}

  /** Puts a file in the store. Putting the same file twice is fine: the second replaces the first with the same bytes. */
  async upload(objectPath: string, bytes: Uint8Array, contentType: string): Promise<void> {
    const response = await this.request("POST", objectPath, { body: bytes, contentType, upsert: true });
    if (!response.ok) throw new Error(`The picture store refused ${objectPath}: ${response.status} ${await safeText(response)}`);
  }

  /** Fetches a file, or says the store does not have it (yet: it may still be on its way from the computer that added it). */
  async download(objectPath: string): Promise<PictureDownload> {
    const response = await this.request("GET", objectPath);
    if (response.status === 404 || response.status === 400) return { found: false };
    if (!response.ok) throw new Error(`The picture store did not give ${objectPath}: ${response.status} ${await safeText(response)}`);
    return { found: true, bytes: new Uint8Array(await response.arrayBuffer()) };
  }

  private async request(method: "GET" | "POST", objectPath: string, send?: { body: Uint8Array; contentType: string; upsert: boolean }): Promise<Response> {
    const doFetch = this.options.fetch ?? fetch;
    const url = `${this.options.url.replace(/\/+$/, "")}/storage/v1/object/${PICTURE_BUCKET}/${encodePath(objectPath)}`;
    let retried = false;
    for (;;) {
      const headers: Record<string, string> = { apikey: this.options.anonKey, authorization: `Bearer ${await this.options.auth.accessToken()}` };
      if (send) { headers["content-type"] = send.contentType; headers["x-upsert"] = send.upsert ? "true" : "false"; }
      const response = await doFetch(url, { method, headers, body: send ? new Uint8Array(send.body) : undefined, signal: AbortSignal.timeout(this.options.timeoutMs ?? 60_000) });
      if (response.status !== 401 || retried) return response;
      this.options.auth.signOut();
      retried = true;
    }
  }
}

/** Only plain names reach here (an id and an extension), but each part is encoded all the same. */
const encodePath = (objectPath: string): string => objectPath.split("/").map(encodeURIComponent).join("/");

const safeText = async (response: Response): Promise<string> => {
  try { return (await response.text()).slice(0, 200); } catch { return ""; }
};
