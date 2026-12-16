// Minimal stand-in for the Workers runtime env in unit tests (no D1/R2 access).
export const env: Record<string, unknown> = { ENVIRONMENT: "test", APP_URL: "http://localhost:4321", EMAIL_PROVIDER: "log", PAYMENTS_MODE: "mock", ADMIN_EMAILS: "" };
