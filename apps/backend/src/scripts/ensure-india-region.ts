/**
 * Ensures the India/INR region exists alongside Europe/EUR.
 * Idempotent: safe to re-run. Uses workflows only, never raw service calls.
 * Does not invent GST rates, does not change tax behavior, does not delete data.
 *
 * Run: pnpm exec medusa exec ./src/scripts/ensure-india-region.ts
 */
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  createRegionsWorkflow,
  updateRegionsWorkflow,
  updateStoresWorkflow,
} from "@medusajs/medusa/core-flows"
import { DEFAULT_REGION_STORE_POLICIES } from "../lib/region-store-policies"

export default async function ensureIndiaRegion({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const regionResult = (await query.graph({
    entity: "region",
    fields: ["id", "name", "currency_code", "automatic_taxes", "metadata"],
  })) as { data: any[] }
  const regions = regionResult.data

  const europe = regions.find((r) => r.name === "Europe")
  if (!europe) {
    throw new Error("Europe region missing, refusing to modify regions")
  }
  logger.info(`Europe region present: ${europe.id} / ${europe.currency_code}`)

  let india: any = regions.find((r) => r.name === "India")

  if (!india) {
    logger.info("India region missing, creating via createRegionsWorkflow")
    const { result } = await createRegionsWorkflow(container).run({
      input: {
        regions: [
          {
            name: "India",
            currency_code: "inr",
            countries: ["in"],
            automatic_taxes: false,
            metadata: DEFAULT_REGION_STORE_POLICIES,
          },
        ],
      },
    })
    india = (result as unknown as any[])[0]
    logger.info(`India region created: ${india.id}`)
  } else {
    logger.info(`India region present: ${india.id} / ${india.currency_code}`)
    if (india.currency_code !== "inr") {
      throw new Error(`India region has unexpected currency ${india.currency_code}, aborting`)
    }
    const metadata = (india.metadata ?? {}) as Record<string, unknown>
    const missing = Object.fromEntries(
      Object.entries(DEFAULT_REGION_STORE_POLICIES).filter(([key]) => metadata[key] === undefined)
    )
    if (Object.keys(missing).length > 0) {
      await updateRegionsWorkflow(container).run({
        input: {
          selector: { id: india.id },
          update: { metadata: { ...metadata, ...missing } },
        },
      })
      logger.info("India region metadata backfilled with store policy defaults")
    } else {
      logger.info("India region metadata already complete")
    }
  }

  const storeResult = (await query.graph({
    entity: "store",
    fields: ["id", "supported_currencies.currency_code", "supported_currencies.is_default"],
  })) as { data: any[] }
  const stores = storeResult.data
  const store = stores[0]
  if (!store) {
    throw new Error("No store found, aborting")
  }
  const codes = ((store.supported_currencies ?? []) as any[])
    .map((c) => c?.currency_code)
    .filter(Boolean)
  logger.info(`Store currencies: ${codes.join(", ")}`)

  if (!codes.includes("inr")) {
    const next = [
      ...((store.supported_currencies ?? []) as any[]).map((c) => ({
        currency_code: c!.currency_code!,
        is_default: c!.currency_code === "eur",
      })),
      { currency_code: "inr", is_default: false },
    ]
    await updateStoresWorkflow(container).run({
      input: {
        selector: { id: store.id },
        update: { supported_currencies: next },
      },
    })
    logger.info("Store updated: inr added, eur remains default")
  } else {
    logger.info("Store already supports inr")
  }

  logger.info("ensure-india-region complete")
}
