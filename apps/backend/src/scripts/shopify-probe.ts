/**
 * Read-only Shopify connectivity probe. No imports, no writes, no PII.
 * Run: pnpm exec medusa exec ./src/scripts/shopify-probe.ts
 * Credentials come only from apps/backend/.env (gitignored). This script never
 * prints tokens and never retrieves customers or orders.
 */
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { INKHUB_SHOPIFY_MIGRATION_MODULE } from "../modules/inkhub-shopify-migration"

export default async function shopifyProbe({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)

  let service: {
    getEndpoint: () => Promise<string>
    getApiVersion: () => Promise<string>
    query: <TData>(query: string, variables?: Record<string, unknown>) => Promise<TData>
    probeWithProducts: () => Promise<{
      shopName: string
      apiVersion: string
      firstProductId: string | null
      throttle: unknown
    }>
  }
  try {
    service = container.resolve(INKHUB_SHOPIFY_MIGRATION_MODULE)
  } catch (err) {
    logger.error("Shopify module not registered. Check medusa-config.ts.")
    throw err
  }

  let endpoint = "unknown"
  try {
    endpoint = await service.getEndpoint()
  } catch (err) {
    logger.error(`Shopify config error: ${(err as Error).message}`)
    logger.info("Add to apps/backend/.env in your own terminal:")
    logger.info("SHOPIFY_STORE_DOMAIN=your-store.myshopify.com")
    logger.info("SHOPIFY_CLIENT_ID=<from Shopify Dev Dashboard app settings>")
    logger.info("SHOPIFY_CLIENT_SECRET=<from Shopify Dev Dashboard app settings>")
    logger.info("SHOPIFY_API_VERSION=2026-10")
    throw err
  }

  logger.info(`Probing ${endpoint} (token hidden)`)
  const result = await service.probeWithProducts()
  logger.info(
    `Shopify probe OK shop="${result.shopName}" apiVersion=${result.apiVersion} hasProducts=${result.firstProductId !== null}`
  )

  try {
    const scopes = await service.query<{
      currentAppInstallation: { accessScopes: { handle: string }[] }
    }>("{ currentAppInstallation { accessScopes { handle } } }")
    const handles = (scopes.currentAppInstallation.accessScopes ?? []).map((s) => s.handle)
    logger.info(`Granted scopes (${handles.length}): ${handles.join(", ")}`)
  } catch (err) {
    logger.warn(`Scope check unavailable: ${(err as Error).message}`)
  }
}
