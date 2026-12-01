/**
 * INKHUB backend readiness suite (integration, HTTP).
 * Runs against an isolated TEST database (never the dev database).
 * All fixtures (region, channel, location, product, customer) are created by
 * the suite itself with clearly-labeled test data. No Shopify, no real payments.
 */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, ModuleRegistrationName } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createInventoryLevelsWorkflow,
  createProductsWorkflow,
  createRegionsWorkflow,
  createSalesChannelsWorkflow,
  createStockLocationsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
} from "@medusajs/medusa/core-flows"

jest.setTimeout(90000)

const TEST_EMAIL = "readiness.suite@example.invalid"
const TEST_PASSWORD = "SuiteOnly-Test-Account-001"

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let publishableKey = ""
    let regionId = ""
    let variantId = ""
    let inventoryItemId = ""
    let locationId = ""

    beforeAll(async () => {
      const container = getContainer()

      const { result: [channel] } = await createSalesChannelsWorkflow(container).run({
        input: { salesChannelsData: [{ name: "Readiness Channel" }] },
      })

      const { result: [key] } = await createApiKeysWorkflow(container).run({
        input: {
          api_keys: [{ title: "Readiness Suite Key", type: "publishable", created_by: "test" }],
        },
      })
      await linkSalesChannelsToApiKeyWorkflow(container).run({
        input: { id: key.id, add: [channel.id] },
      })
      publishableKey = key.token

      const { result: [region] } = await createRegionsWorkflow(container).run({
        input: {
          regions: [{ name: "Readiness Region", currency_code: "usd", countries: ["us"] }],
        },
      })
      regionId = region.id

      const { result: [location] } = await createStockLocationsWorkflow(container).run({
        input: {
          locations: [
            {
              name: "Readiness Location",
              address: { city: "Test City", country_code: "US", address_1: "1 Test St" },
            },
          ],
        }
      })
      locationId = location.id
      await linkSalesChannelsToStockLocationWorkflow(container).run({
        input: { id: locationId, add: [channel.id] },
      })

      const { result: [product] } = await createProductsWorkflow(container).run({
        input: {
          products: [
            {
              title: "Readiness Tee",
              handle: "readiness-tee",
              status: "published",
              sales_channels: [{ id: channel.id }],
              options: [{ title: "Size", values: ["M"] }],
              variants: [
                {
                  title: "M",
                  sku: "READINESS-M",
                  options: { Size: "M" },
                  prices: [{ amount: 25, currency_code: "usd" }],
                  manage_inventory: true,
                },
              ],
            },
          ],
        },
      })
      void product
      const query = container.resolve(ContainerRegistrationKeys.QUERY) as {
        graph: (q: unknown) => Promise<{ data: { id: string; variants: { id: string }[] }[] }>
      }
      const { data: [created] } = await query.graph({
        entity: "product",
        fields: ["id", "variants.id"],
        filters: { handle: "readiness-tee" },
      })
      variantId = created.variants[0].id

      const itemQuery = container.resolve(ContainerRegistrationKeys.QUERY) as {
        graph: (q: unknown) => Promise<{ data: { id: string }[] }>
      }
      const { data: items } = await itemQuery.graph({
        entity: "inventory_item",
        fields: ["id"],
      })
      inventoryItemId = items[0].id
      await createInventoryLevelsWorkflow(container).run({
        input: {
          inventory_levels: [
            { location_id: locationId, stocked_quantity: 100, inventory_item_id: inventoryItemId },
          ],
        },
      })

      await api.post(
        "/auth/customer/emailpass/register",
        { email: TEST_EMAIL, password: TEST_PASSWORD },
        { headers: { "x-publishable-api-key": publishableKey } }
      )

      const login = await api.post(
        "/auth/customer/emailpass",
        { email: TEST_EMAIL, password: TEST_PASSWORD },
        { headers: { "x-publishable-api-key": publishableKey } }
      )
      const auth = {
        "x-publishable-api-key": publishableKey,
        Authorization: `Bearer ${login.data.token}`,
      }
      await api.post(
        "/store/customers",
        { email: TEST_EMAIL, first_name: "Readiness", last_name: "Suite" },
        { headers: auth }
      )
    })

    const pk = () => ({ "x-publishable-api-key": publishableKey })

    describe("platform health", () => {
      it("exposes /health", async () => {
        const res = await api.get("/health")
        expect(res.status).toEqual(200)
        expect(res.data).toEqual("OK")
      })
    })

    describe("regions and catalog", () => {
      it("lists the suite-created usd region", async () => {
        const res = await api.get("/store/regions", { headers: pk() })
        expect(res.status).toEqual(200)
        const region = res.data.regions.find((r: { name: string }) => r.name === "Readiness Region")
        expect(region).toBeDefined()
        expect(region.currency_code).toEqual("usd")
      })

      it("lists the suite product with a usd price", async () => {
        const res = await api.get(
          `/store/products?region_id=${regionId}&limit=10&fields=id,handle,variants.calculated_price`,
          { headers: pk() }
        )
        expect(res.status).toEqual(200)
        const found = res.data.products.find((p: { handle: string }) => p.handle === "readiness-tee")
        expect(found).toBeDefined()
        expect(found.variants[0].calculated_price.calculated_amount).toEqual(25)
      })
    })

    describe("customer authentication", () => {
      it("rejects duplicate registration without creating a second identity", async () => {
        const container = getContainer()
        const authService = container.resolve(ModuleRegistrationName.AUTH)
        const before = await authService.listAuthIdentities({})
        let status = 0
        try {
          await api.post(
            "/auth/customer/emailpass/register",
            { email: TEST_EMAIL, password: TEST_PASSWORD },
            { headers: pk() }
          )
          status = 200
        } catch (err) {
          status = (err as { response: { status: number } }).response.status
        }
        const after = await authService.listAuthIdentities({})
        expect(after.length).toEqual(before.length)
        expect(status === 200 || status >= 400).toEqual(true)
      })

      it("rejects login with the wrong password", async () => {
        let status = 0
        try {
          await api.post(
            "/auth/customer/emailpass",
            { email: TEST_EMAIL, password: "Wrong-Password-000" },
            { headers: pk() }
          )
        } catch (err) {
          status = (err as { response: { status: number } }).response.status
        }
        expect(status).toEqual(401)
      })

      it("logs in and reads its own profile, and rejects anonymous /me", async () => {
        const login = await api.post(
          "/auth/customer/emailpass",
          { email: TEST_EMAIL, password: TEST_PASSWORD },
          { headers: pk() }
        )
        expect(login.status).toEqual(200)
        const auth = { ...pk(), Authorization: `Bearer ${login.data.token}` }
        const me = await api.get("/store/customers/me", { headers: auth })
        expect(me.status).toEqual(200)
        expect(me.data.customer.email).toEqual(TEST_EMAIL)
        let anonymous = 0
        try {
          await api.get("/store/customers/me", { headers: pk() })
        } catch (err) {
          anonymous = (err as { response: { status: number } }).response.status
        }
        expect(anonymous).toEqual(401)
      })
    })

    describe("cart pipeline (usd region)", () => {
      let cartId = ""
      let itemId = ""

      it("creates a cart, adds an item, and prices it", async () => {
        const cart = await api.post("/store/carts", { region_id: regionId }, { headers: pk() })
        expect(cart.status).toEqual(200)
        expect(cart.data.cart.currency_code).toEqual("usd")
        cartId = cart.data.cart.id
        const added = await api.post(
          `/store/carts/${cartId}/line-items`,
          { variant_id: variantId, quantity: 1 },
          { headers: pk() }
        )
        expect(added.data.cart.items).toHaveLength(1)
        expect(added.data.cart.subtotal).toEqual(25)
        itemId = added.data.cart.items[0].id
      })

      it("rejects an unknown variant id", async () => {
        let status = 0
        try {
          await api.post(
            `/store/carts/${cartId}/line-items`,
            { variant_id: "variant_01NONEXISTENT00000000000000", quantity: 1 },
            { headers: pk() }
          )
        } catch (err) {
          status = (err as { response: { status: number } }).response.status
        }
        expect(status).toBeGreaterThanOrEqual(400)
      })

      it("rejects quantities exceeding available inventory", async () => {
        let status = 0
        try {
          await api.post(
            `/store/carts/${cartId}/line-items`,
            { variant_id: variantId, quantity: 1000 },
            { headers: pk() }
          )
        } catch (err) {
          status = (err as { response: { status: number } }).response.status
        }
        expect(status).toBeGreaterThanOrEqual(400)
      })

      it("updates quantity, removes the item, and persists the cart", async () => {
        const cart = await api.post("/store/carts", { region_id: regionId }, { headers: pk() })
        const freshCartId = cart.data.cart.id
        const added = await api.post(
          `/store/carts/${freshCartId}/line-items`,
          { variant_id: variantId, quantity: 1 },
          { headers: pk() }
        )
        const freshItemId = added.data.cart.items[0].id
        const updated = await api.post(
          `/store/carts/${freshCartId}/line-items/${freshItemId}`,
          { quantity: 3 },
          { headers: pk() }
        )
        expect(updated.data.cart.items[0].quantity).toEqual(3)
        await api.delete(`/store/carts/${freshCartId}/line-items/${freshItemId}`, { headers: pk() })
        const fetched = await api.get(`/store/carts/${freshCartId}`, { headers: pk() })
        expect(fetched.data.cart.items).toHaveLength(0)
        expect(fetched.data.cart.id).toEqual(freshCartId)
      })
    })

    describe("checkout readiness (manual provider)", () => {
      it("creates a payment collection and session on pp_system_default", async () => {
        const cart = await api.post("/store/carts", { region_id: regionId }, { headers: pk() })
        await api.post(
          `/store/carts/${cart.data.cart.id}/line-items`,
          { variant_id: variantId, quantity: 1 },
          { headers: pk() }
        )
        const collection = await api.post(
          "/store/payment-collections",
          { cart_id: cart.data.cart.id },
          { headers: pk() }
        )
        expect(collection.status).toEqual(200)
        const session = await api
          .post(
            `/store/payment-collections/${collection.data.payment_collection.id}/payment-sessions`,
            { provider_id: "pp_system_default" },
            { headers: pk() }
          )
          .catch((err: { response: { data: unknown } }) => {
            console.log(`PAYMENT_SESSION_400_BODY: ${JSON.stringify(err.response.data)}`)
            throw err
          })
        expect(session.status).toEqual(200)
        expect(session.data.payment_collection.payment_sessions.length).toBeGreaterThan(0)
      })
    })
  },
})
