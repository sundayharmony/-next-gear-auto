import { logger } from "@/lib/utils/logger";

/**
 * Saved signatures used to sign court paperwork: one for Next Gear Auto LLC and one for the owner
 * personally (tickets addressed to MC rather than the company). They are drawn once in
 * Admin > Agreements and stored privately in the ticket-evidence bucket, never on a public URL.
 */
export type SignerKind = "business" | "owner";
export const SIGNER_KINDS: SignerKind[] = ["business", "owner"];

export interface Signer {
  kind: SignerKind;
  /** Name printed and used as the typed fallback signature. */
  name: string;
  /** PNG of the drawn signature, or null when none has been drawn yet. */
  image: Uint8Array | null;
}
export type Signers = Record<SignerKind, Signer>;

export const DEFAULT_SIGNER_NAMES: Record<SignerKind, string> = {
  business: "Next Gear Auto LLC",
  owner: "MC Cesar",
};

/** Same private bucket as ticket evidence (EVIDENCE_BUCKET in packet-data). */
export const SIGNATURE_BUCKET = "ticket-evidence";
export const signaturePath = (kind: SignerKind) => `signatures/${kind}.png`;
export const SIGNER_NAMES_PATH = "signatures/names.json";
export const MAX_SIGNATURE_BYTES = 512 * 1024;

export const isPng = (b: Uint8Array | null | undefined): b is Uint8Array =>
  !!b && b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

/** Signers with no drawn image (typed fallback only). */
export function defaultSigners(names: Partial<Record<SignerKind, string>> = {}): Signers {
  return {
    business: { kind: "business", name: DEFAULT_SIGNER_NAMES.business, image: null },
    owner: { kind: "owner", name: names.owner?.trim() || DEFAULT_SIGNER_NAMES.owner, image: null },
  };
}

async function downloadBytes(supabase: any, path: string): Promise<Uint8Array | null> {
  try {
    const { data, error } = await supabase.storage.from(SIGNATURE_BUCKET).download(path);
    if (error || !data) return null;
    return new Uint8Array(await data.arrayBuffer());
  } catch {
    return null;
  }
}

export async function loadSigners(supabase: any): Promise<Signers> {
  let names: Partial<Record<SignerKind, string>> = {};
  const raw = await downloadBytes(supabase, SIGNER_NAMES_PATH);
  if (raw) {
    try {
      names = JSON.parse(Buffer.from(raw).toString("utf8"));
    } catch {
      logger.warn("Saved signer names could not be read; using defaults.");
    }
  }
  const signers = defaultSigners(names);
  for (const kind of SIGNER_KINDS) {
    const img = await downloadBytes(supabase, signaturePath(kind));
    signers[kind].image = isPng(img) ? img : null;
  }
  return signers;
}

/** Just the drawn PNG for one signer, or null (none drawn, or storage unreachable). */
export async function loadSignerImage(supabase: any, kind: SignerKind): Promise<Uint8Array | null> {
  const img = await downloadBytes(supabase, signaturePath(kind));
  return isPng(img) ? img : null;
}

export async function saveSignerName(supabase: any, kind: SignerKind, name: string): Promise<void> {
  if (kind !== "owner") return; // the company name is fixed
  const raw = await downloadBytes(supabase, SIGNER_NAMES_PATH);
  let names: Partial<Record<SignerKind, string>> = {};
  try {
    if (raw) names = JSON.parse(Buffer.from(raw).toString("utf8"));
  } catch { /* start over */ }
  names.owner = name.trim().slice(0, 80);
  const { error } = await supabase.storage
    .from(SIGNATURE_BUCKET)
    .upload(SIGNER_NAMES_PATH, Buffer.from(JSON.stringify(names)), { contentType: "application/json", upsert: true });
  if (error) throw error;
}

export async function saveSignatureImage(supabase: any, kind: SignerKind, png: Uint8Array | null): Promise<void> {
  const bucket = supabase.storage.from(SIGNATURE_BUCKET);
  if (!png) {
    await bucket.remove([signaturePath(kind)]);
    return;
  }
  const { error } = await bucket.upload(signaturePath(kind), Buffer.from(png), { contentType: "image/png", upsert: true });
  if (error) throw error;
}

/** "MM/DD/YYYY" and "hh:mm AM" in New Jersey time. */
export function easternDateTime(at: Date): { date: string; time: string } {
  return {
    date: at.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "2-digit", day: "2-digit", year: "numeric" }),
    time: at.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hour12: true }),
  };
}
