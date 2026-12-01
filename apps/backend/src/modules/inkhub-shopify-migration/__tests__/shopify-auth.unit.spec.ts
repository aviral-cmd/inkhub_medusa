/**
 * Unit tests for Shopify Client Credentials Grant (mocked fetch only).
 * No real network calls. Fake credentials throughout.
 * Note: this file is excluded from `medusa build` via tsconfig.json.
 */
import {
  clearShopifyTokenCacheForTests,
  getShopifyAccessToken,
  loadShopifyConfig,
  shopifyGraphqlUrl,
  shopifyQuery,
  shopifyTokenUrl,
} from "../shopify-client"

const FAKE_ENV = {
  SHOPIFY_STORE_DOMAIN: "test-store.myshopify.com",
  SHOPIFY_CLIENT_ID: "test-client-id",
  SHOPIFY_CLIENT_SECRET: "test-client-secret-value-xyz",
  SHOPIFY_API_VERSION: "2026-10",
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => body,
  } as unknown as Response
}

function statusResponse(status: number, retryAfter: string | null = null): Response {
  return {
    ok: false,
    status,
    headers: { get: () => retryAfter },
    json: async () => ({}),
  } as unknown as Response
}

beforeEach(() => {
  clearShopifyTokenCacheForTests()
})

describe("loadShopifyConfig", () => {
  test("accepts client-credentials env", () => {
    const config = loadShopifyConfig({ ...FAKE_ENV } as NodeJS.ProcessEnv)
    expect(config.storeDomain).toBe("test-store.myshopify.com")
    expect(config.clientId).toBe("test-client-id")
    expect(config.apiVersion).toBe("2026-10")
  })

  test("rejects missing client secret without echoing values", () => {
    const { SHOPIFY_CLIENT_SECRET: _drop, ...rest } = FAKE_ENV
    void _drop
    expect(() => loadShopifyConfig({ ...rest } as NodeJS.ProcessEnv)).toThrow(
      "SHOPIFY_CLIENT_SECRET is not set"
    )
  })

  test("rejects missing client id", () => {
    const { SHOPIFY_CLIENT_ID: _drop, ...rest } = FAKE_ENV
    void _drop
    expect(() => loadShopifyConfig({ ...rest } as NodeJS.ProcessEnv)).toThrow(
      "SHOPIFY_CLIENT_ID is not set"
    )
  })

  test("rejects non-myshopify domain", () => {
    expect(() =>
      loadShopifyConfig({ ...FAKE_ENV, SHOPIFY_STORE_DOMAIN: "https://evil.example.com/x" } as NodeJS.ProcessEnv)
    ).toThrow("must be a *.myshopify.com host")
  })

  test("rejects unsupported api version", () => {
    expect(() =>
      loadShopifyConfig({ ...FAKE_ENV, SHOPIFY_API_VERSION: "2020-01" } as NodeJS.ProcessEnv)
    ).toThrow("is not supported")
  })

  test("does not rely on SHOPIFY_ADMIN_ACCESS_TOKEN", () => {
    const config = loadShopifyConfig({
      ...FAKE_ENV,
      SHOPIFY_ADMIN_ACCESS_TOKEN: "ignored-legacy-value",
    } as NodeJS.ProcessEnv)
    expect((config as Record<string, unknown>).accessToken).toBeUndefined()
  })
})

describe("urls", () => {
  test("token url uses https store domain", () => {
    expect(shopifyTokenUrl({ storeDomain: "test-store.myshopify.com" })).toBe(
      "https://test-store.myshopify.com/admin/oauth/access_token"
    )
  })

  test("graphql url pins api version", () => {
    expect(
      shopifyGraphqlUrl({ storeDomain: "test-store.myshopify.com", apiVersion: "2026-10" })
    ).toBe("https://test-store.myshopify.com/admin/api/2026-10/graphql.json")
  })
})

describe("getShopifyAccessToken", () => {
  test("acquires token with client-credentials form body", async () => {
    const seen: { url: string; body: string; contentType: string | null }[] = []
    const fetchFn = async (url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      seen.push({ url, body: String(init?.body), contentType: headers.get("Content-Type") })
      return jsonResponse({ access_token: "tok_abc", scope: "read_products", expires_in: 86399 })
    }

    const config = loadShopifyConfig({ ...FAKE_ENV } as NodeJS.ProcessEnv)
    const token = await getShopifyAccessToken(config, fetchFn as typeof fetch)
    expect(token).toBe("tok_abc")
    expect(seen).toHaveLength(1)
    expect(seen[0].url).toContain("/admin/oauth/access_token")
    expect(seen[0].contentType).toBe("application/x-www-form-urlencoded")
    expect(seen[0].body).toContain("grant_type=client_credentials")
    expect(seen[0].body).toContain("client_id=test-client-id")
    expect(seen[0].body).not.toContain("scope=")
  })

  test("caches token until shortly before expiry", async () => {
    let calls = 0
    const fetchFn = async () => {
      calls += 1
      return jsonResponse({ access_token: `tok_${calls}`, expires_in: 86399 })
    }
    const config = loadShopifyConfig({ ...FAKE_ENV } as NodeJS.ProcessEnv)
    const first = await getShopifyAccessToken(config, fetchFn as typeof fetch)
    const second = await getShopifyAccessToken(config, fetchFn as typeof fetch)
    expect(first).toBe(second)
    expect(calls).toBe(1)
  })

  test("refreshes when close to expiry", async () => {
    let calls = 0
    const fetchFn = async () => {
      calls += 1
      return jsonResponse({ access_token: `tok_${calls}`, expires_in: 100 })
    }
    const config = loadShopifyConfig({ ...FAKE_ENV } as NodeJS.ProcessEnv)
    let now = 1_000_000
    const first = await getShopifyAccessToken(config, fetchFn as typeof fetch, () => now)
    now += 100 * 1000 - 30 * 1000
    const second = await getShopifyAccessToken(config, fetchFn as typeof fetch, () => now)
    expect(second).not.toBe(first)
    expect(calls).toBe(2)
  })

  test("failed authentication never exposes the secret", async () => {
    const fetchFn = async () => statusResponse(401)
    const config = loadShopifyConfig({ ...FAKE_ENV } as NodeJS.ProcessEnv)
    await expect(getShopifyAccessToken(config, fetchFn as typeof fetch)).rejects.toThrow(
      "check client ID/secret"
    )
    try {
      await getShopifyAccessToken(config, fetchFn as typeof fetch)
    } catch (err) {
      expect(String((err as Error).message)).not.toContain("test-client-secret-value-xyz")
      expect(String((err as Error).message)).not.toContain("test-client-id")
    }
  })
})

describe("shopifyQuery", () => {
  test("refuses mutations without network calls", async () => {
    let calls = 0
    const fetchFn = async () => {
      calls += 1
      return jsonResponse({ data: {} })
    }
    const config = loadShopifyConfig({ ...FAKE_ENV } as NodeJS.ProcessEnv)
    await expect(
      shopifyQuery(config, "mutation Evil { shopUpdate { id } }", {}, undefined, fetchFn as typeof fetch)
    ).rejects.toThrow("read-only")
    expect(calls).toBe(0)
  })

  test("retries once with a fresh token after a 401", async () => {
    const calls: string[] = []
    const fetchFn = async (url: string) => {
      calls.push(url)
      if (url.includes("/admin/oauth/access_token")) {
        return jsonResponse({ access_token: `tok_${calls.length}`, expires_in: 86399 })
      }
      if (calls.filter((u) => u.includes("graphql.json")).length === 1) {
        return statusResponse(401)
      }
      return jsonResponse({ data: { shop: { name: "Test Shop" } } })
    }
    const config = loadShopifyConfig({ ...FAKE_ENV } as NodeJS.ProcessEnv)
    const { data } = await shopifyQuery<{ shop: { name: string } }>(
      config,
      "query Probe { shop { name } }",
      {},
      undefined,
      fetchFn as typeof fetch
    )
    expect(data.shop.name).toBe("Test Shop")
    const tokenCalls = calls.filter((u) => u.includes("access_token")).length
    expect(tokenCalls).toBe(2)
  })

  test("surfaces scope errors without credentials", async () => {
    const fetchFn = async (url: string) => {
      if (url.includes("/admin/oauth/access_token")) {
        return jsonResponse({ access_token: "tok_x", expires_in: 86399 })
      }
      return statusResponse(403)
    }
    const config = loadShopifyConfig({ ...FAKE_ENV } as NodeJS.ProcessEnv)
    await expect(
      shopifyQuery(config, "query Probe { shop { name } }", {}, undefined, fetchFn as typeof fetch)
    ).rejects.toThrow("missing API scope")
  })
})
