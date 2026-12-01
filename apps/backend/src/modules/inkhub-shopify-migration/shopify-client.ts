/**
 * Secure Shopify Admin GraphQL client (read-only) with Client Credentials Grant.
 * No writes, no mutations, no credential/token logging. Pure functions for testability.
 * Timeouts, pagination, rate-limit awareness, retry, and error handling live here.
 * Medusa-specific wiring lives in service.ts.
 *
 * Auth (per Shopify client-credentials-grant docs):
 * POST https://{storeDomain}/admin/oauth/access_token with
 * application/x-www-form-urlencoded { grant_type=client_credentials,
 * client_id, client_secret }. Response: { access_token, scope, expires_in }
 * where expires_in is 86399 (24h). Tokens are cached in server memory and
 * refreshed shortly before expiry. No scope parameter is sent (Shopify ignores
 * it; the token carries the store's granted scopes).
 */

export type ShopifyConfig = {
  storeDomain: string
  clientId: string
  clientSecret: string
  apiVersion: string
}

export type ShopifyThrottle = {
  currentlyAvailable?: number
  restoreRate?: number
  maximumAvailable?: number
} | null

export type ShopifyPage<TNode> = {
  nodes: TNode[]
  endCursor: string | null
  hasNextPage: boolean
  throttle: ShopifyThrottle
}

const SUPPORTED_API_VERSIONS = ["2026-01", "2026-04", "2026-07", "2026-10"]
const DEFAULT_API_VERSION = "2026-10"
const REQUEST_TIMEOUT_MS = 30000
const MAX_RETRIES = 5
const BASE_DELAY_MS = 1000
const PAGE_SIZE = 250
const TOKEN_REFRESH_SKEW_MS = 60000
const DEFAULT_TOKEN_TTL_MS = 86399 * 1000

type FetchFn = typeof fetch

type TokenCache = {
  token: string
  expiresAt: number
}

let tokenCache: TokenCache | null = null
let tokenRequest: Promise<string> | null = null

/** Test-only: resets the in-memory token cache. Never exposes token values. */
export function clearShopifyTokenCacheForTests(): void {
  tokenCache = null
  tokenRequest = null
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function backoffDelay(attempt: number): Promise<number> {
  const capped = Math.min(attempt, 4)
  const jitter = Math.random() * 250
  return Promise.resolve(BASE_DELAY_MS * 2 ** capped + jitter)
}

/**
 * Reads and validates Shopify config from env. Never returns values in errors
 * beyond field names. Throws if anything is missing or malformed.
 */
export function loadShopifyConfig(env: NodeJS.ProcessEnv = process.env): ShopifyConfig {
  const storeDomain = (env.SHOPIFY_STORE_DOMAIN ?? "").trim()
  const clientId = (env.SHOPIFY_CLIENT_ID ?? "").trim()
  const clientSecret = (env.SHOPIFY_CLIENT_SECRET ?? "").trim()
  const apiVersion = (env.SHOPIFY_API_VERSION ?? DEFAULT_API_VERSION).trim()

  if (!storeDomain) {
    throw new Error("SHOPIFY_STORE_DOMAIN is not set")
  }
  if (!/^[a-z0-9-]+\.myshopify\.com$/i.test(storeDomain)) {
    throw new Error("SHOPIFY_STORE_DOMAIN must be a *.myshopify.com host (no https, no path)")
  }
  if (!clientId) {
    throw new Error("SHOPIFY_CLIENT_ID is not set")
  }
  if (!clientSecret) {
    throw new Error("SHOPIFY_CLIENT_SECRET is not set")
  }
  if (!SUPPORTED_API_VERSIONS.includes(apiVersion)) {
    throw new Error(
      `SHOPIFY_API_VERSION ${apiVersion} is not supported (expected one of ${SUPPORTED_API_VERSIONS.join(", ")})`
    )
  }

  return { storeDomain, clientId, clientSecret, apiVersion }
}

export function shopifyGraphqlUrl(config: Pick<ShopifyConfig, "storeDomain" | "apiVersion">): string {
  return `https://${config.storeDomain}/admin/api/${config.apiVersion}/graphql.json`
}

export function shopifyTokenUrl(config: Pick<ShopifyConfig, "storeDomain">): string {
  return `https://${config.storeDomain}/admin/oauth/access_token`
}

function assertReadOnly(query: string): void {
  if (/\bmutation\b/i.test(query)) {
    throw new Error("Refusing to execute a mutation: connector is read-only")
  }
}

async function requestShopifyToken(
  config: ShopifyConfig,
  fetchFn: FetchFn = fetch,
  nowFn: () => number = Date.now
): Promise<string> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const res = await fetchFn(shopifyTokenUrl(config), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: config.clientId,
        client_secret: config.clientSecret,
      }),
      signal: controller.signal,
    })

    if (res.status === 401 || res.status === 403) {
      throw new Error("Shopify token request denied: check client ID/secret and app installation")
    }
    if (!res.ok) {
      throw new Error(`Shopify token request failed with status ${res.status}`)
    }

    const body = (await res.json()) as { access_token?: unknown; expires_in?: unknown }
    if (typeof body.access_token !== "string" || !body.access_token) {
      throw new Error("Shopify token response missing access_token")
    }
    const ttlMs =
      typeof body.expires_in === "number" && body.expires_in > 0
        ? body.expires_in * 1000
        : DEFAULT_TOKEN_TTL_MS
    tokenCache = { token: body.access_token, expiresAt: nowFn() + ttlMs }
    return tokenCache.token
  } finally {
    clearTimeout(timeout)
  }
}

/**
 * Returns a cached access token, acquiring/refreshing via Client Credentials
 * Grant when missing or close to expiry. Concurrent callers share one inflight
 * request. Never logs credentials, tokens, or request bodies.
 */
export async function getShopifyAccessToken(
  config: ShopifyConfig,
  fetchFn: FetchFn = fetch,
  nowFn: () => number = Date.now
): Promise<string> {
  if (tokenCache && nowFn() < tokenCache.expiresAt - TOKEN_REFRESH_SKEW_MS) {
    return tokenCache.token
  }
  if (!tokenRequest) {
    tokenRequest = requestShopifyToken(config, fetchFn, nowFn).finally(() => {
      tokenRequest = null
    })
  }
  return tokenRequest
}

/** Test-only: forces the next token use to re-authenticate. */
export function invalidateShopifyTokenForTests(): void {
  tokenCache = null
}

export type ShopifyGraphqlResponse<TData> = {
  data?: TData
  errors?: { message: string }[]
  extensions?: {
    cost?: {
      throttleStatus?: {
        currentlyAvailable?: number
        restoreRate?: number
        maximumAvailable?: number
      }
    }
  }
}

function extractThrottle<TData>(body: ShopifyGraphqlResponse<TData>): ShopifyThrottle {
  return body.extensions?.cost?.throttleStatus ?? null
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599)
}

/**
 * Minimal read-only GraphQL query with timeout, retry, and throttle awareness.
 * Acquires the access token via Client Credentials Grant (cached). On a 401
 * from the API, the cached token is invalidated once and the request retried
 * with a fresh token. Never logs credentials or tokens.
 */
export async function shopifyQuery<TData>(
  config: ShopifyConfig,
  query: string,
  variables: Record<string, unknown> = {},
  logger?: { warn: (msg: string) => void },
  fetchFn: FetchFn = fetch
): Promise<{ data: TData; throttle: ShopifyThrottle }> {
  assertReadOnly(query)

  const url = shopifyGraphqlUrl(config)
  let lastError: Error | null = null
  let refreshedForAuth = false

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

    try {
      const token = await getShopifyAccessToken(config, fetchFn)
      const res = await fetchFn(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": token,
        },
        body: JSON.stringify({ query, variables }),
        signal: controller.signal,
      })

      if (res.status === 401 && !refreshedForAuth) {
        refreshedForAuth = true
        tokenCache = null
        continue
      }
      if (res.status === 401) {
        throw new Error("Shopify responded 401: re-authentication failed (check app installation)")
      }
      if (res.status === 403) {
        throw new Error("Shopify responded 403: missing API scope for this query (check custom app scopes)")
      }
      if (res.status === 429 || res.status >= 500) {
        const retryAfter = res.headers.get("Retry-After")
        const parsed = retryAfter ? Number(retryAfter) : NaN
        const waitMs = Number.isFinite(parsed) ? parsed * 1000 : await backoffDelay(attempt)
        logger?.warn(`shopify throttled status=${res.status} attempt=${attempt} waitMs=${Math.round(waitMs)}`)
        if (attempt < MAX_RETRIES && isRetryableStatus(res.status)) {
          await sleep(waitMs)
          continue
        }
        throw new Error(`Shopify responded ${res.status} after ${attempt + 1} attempts`)
      }
      if (!res.ok) {
        throw new Error(`Shopify responded ${res.status}`)
      }

      const body = (await res.json()) as ShopifyGraphqlResponse<TData>
      const throttle = extractThrottle(body)

      if (body.errors?.length) {
        const messages = body.errors.map((e) => e.message).join("; ")
        if (/access denied|not authorized|forbidden/i.test(messages)) {
          throw new Error(`Shopify access denied: ${messages.slice(0, 300)}`)
        }
        throw new Error(`Shopify GraphQL errors: ${messages.slice(0, 500)}`)
      }
      if (body.data === undefined) {
        throw new Error("Shopify returned no data and no errors")
      }

      return { data: body.data, throttle }
    } catch (err) {
      lastError = err as Error
      const message = lastError.message ?? ""
      const isAbort = (err as Error).name === "AbortError"
      const retryable =
        isAbort || /network|fetch failed|ECONNRESET|ETIMEDOUT|throttled|responded (429|5\d\d)/i.test(message)

      if (!retryable || attempt >= MAX_RETRIES) {
        break
      }
      const waitMs = await backoffDelay(attempt)
      logger?.warn(`shopify retry attempt=${attempt} waitMs=${Math.round(waitMs)} reason=${message.slice(0, 120)}`)
      await sleep(waitMs)
    } finally {
      clearTimeout(timeout)
    }
  }

  throw lastError ?? new Error("Shopify query failed")
}

/**
 * Cursor-paginates a connection field. The fetcher receives (after | null) and
 * must return nodes + pageInfo + throttle. Stops when hasNextPage is false.
 */
export async function paginate<TNode>(
  fetcher: (after: string | null) => Promise<ShopifyPage<TNode>>,
  logger?: { warn: (msg: string) => void }
): Promise<{ nodes: TNode[]; pages: number }> {
  const nodes: TNode[] = []
  let after: string | null = null
  let pages = 0

  for (;;) {
    const page = await fetcher(after)
    nodes.push(...page.nodes)
    pages += 1

    if (page.throttle?.currentlyAvailable !== undefined && page.throttle.currentlyAvailable < 100) {
      logger?.warn(`shopify throttle low available=${page.throttle.currentlyAvailable}, pausing 1s`)
      await sleep(1000)
    }
    if (!page.hasNextPage) {
      break
    }
    after = page.endCursor
    if (pages > 400) {
      throw new Error("Pagination exceeded 400 pages, aborting to avoid runaway reads")
    }
  }

  return { nodes, pages }
}

export const SHOPIFY_LIMITS = {
  pageSize: PAGE_SIZE,
  requestTimeoutMs: REQUEST_TIMEOUT_MS,
  maxRetries: MAX_RETRIES,
  supportedApiVersions: SUPPORTED_API_VERSIONS,
  defaultApiVersion: DEFAULT_API_VERSION,
  tokenRefreshSkewMs: TOKEN_REFRESH_SKEW_MS,
}
