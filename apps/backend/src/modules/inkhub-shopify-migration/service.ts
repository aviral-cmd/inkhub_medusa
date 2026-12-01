import { MedusaService } from "@medusajs/framework/utils"
import {
  loadShopifyConfig,
  paginate,
  shopifyGraphqlUrl,
  shopifyQuery,
  type ShopifyConfig,
  type ShopifyThrottle,
} from "./shopify-client"

// No data models in Part 5 (connection foundation only).
// Mapping tables arrive in Phase D with db:generate + db:migrate.
class InkhubShopifyMigrationService extends MedusaService({}) {
  private config_: ShopifyConfig | null = null

  private config(): ShopifyConfig {
    if (!this.config_) {
      this.config_ = loadShopifyConfig(process.env)
    }
    return this.config_
  }

  async getEndpoint(): Promise<string> {
    const config = this.config()
    return shopifyGraphqlUrl({ storeDomain: config.storeDomain, apiVersion: config.apiVersion })
  }

  async getApiVersion(): Promise<string> {
    return this.config().apiVersion
  }

  async query<TData>(query: string, variables: Record<string, unknown> = {}): Promise<TData> {
    const config = this.config()
    const { data } = await shopifyQuery<TData>(config, query, variables)
    return data
  }

  async probe(): Promise<{
    shopName: string
    apiVersion: string
    throttle: ShopifyThrottle
  }> {
    const config = this.config()
    const { data, throttle } = await shopifyQuery<{ shop: { name: string } }>(
      config,
      "query Probe { shop { name } }"
    )
    return { shopName: data.shop.name, apiVersion: config.apiVersion, throttle }
  }

  async probeWithProducts(): Promise<{
    shopName: string
    apiVersion: string
    firstProductId: string | null
    throttle: ShopifyThrottle
  }> {
    const config = this.config()
    const { data, throttle } = await shopifyQuery<{
      shop: { name: string }
      products: { edges: { node: { id: string } }[] }
    }>(
      config,
      "query ProbeWithProducts { shop { name } products(first: 1) { edges { node { id } } } }"
    )
    return {
      shopName: data.shop.name,
      apiVersion: config.apiVersion,
      firstProductId: data.products.edges[0]?.node.id ?? null,
      throttle,
    }
  }

  async paginate<TNode>(
    fetcher: (after: string | null) => Promise<{
      nodes: TNode[]
      endCursor: string | null
      hasNextPage: boolean
      throttle: ShopifyThrottle
    }>
  ): Promise<{ nodes: TNode[]; pages: number }> {
    return paginate(fetcher)
  }
}

export default InkhubShopifyMigrationService
