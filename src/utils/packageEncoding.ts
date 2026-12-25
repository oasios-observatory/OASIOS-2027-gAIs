import type { PackageMetadataV1 } from "./reproductionLevels.ts";

export function canonicalJson(value: unknown) {
  return JSON.stringify(value, (_, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
      : item
  );
}
export async function portablePackage(
  manifest: unknown,
  options?: { metadata?: PackageMetadataV1 },
){
  const body = options?.metadata
    ? { schema_version: "oasios-package-v1", manifest, metadata: options.metadata }
    : { schema_version: "oasios-package-v1", manifest };
  const bytes=new TextEncoder().encode(canonicalJson(body));
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  return {...body,sha256:Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("")};
}
