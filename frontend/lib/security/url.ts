// Defense-in-depth URL guard. The miner uses the provider's web-search tool
// rather than app-side fetching, which removes most SSRF surface — but any
// future fetch node should call this first.

const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\])/i;

export function normalizeOrgUrl(input: string): string {
  let url = input.trim();
  if (!/^https?:\/\//i.test(url)) url = "https://" + url;
  const u = new URL(url); // throws on malformed → caller maps to validation error
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new Error("Only http(s) URLs are allowed.");
  }
  if (PRIVATE_HOST.test(u.hostname)) {
    throw new Error("Private or loopback hosts are not allowed.");
  }
  return u.toString();
}

export function orgHost(input: string): string {
  return new URL(normalizeOrgUrl(input)).hostname.replace(/^www\./, "");
}
