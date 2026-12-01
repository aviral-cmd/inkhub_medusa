import { Module } from "@medusajs/framework/utils"
import InkhubShopifyMigrationService from "./service"

export const INKHUB_SHOPIFY_MIGRATION_MODULE = "inkhubShopifyMigration"

export default Module(INKHUB_SHOPIFY_MIGRATION_MODULE, {
  service: InkhubShopifyMigrationService,
})
