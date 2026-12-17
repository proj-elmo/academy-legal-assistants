// Stand-in for the "cloudflare:workers" module when the server modules run under Node (offline analysis).
export const env = globalThis.__ALA_ENV ?? (globalThis.__ALA_ENV = {});
