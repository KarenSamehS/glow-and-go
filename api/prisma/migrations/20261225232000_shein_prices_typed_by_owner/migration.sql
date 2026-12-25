-- Customers no longer type SHEIN's prices. Karen looks them up from the links, so
-- an item has none until then. Prices that are already saved stay as they are.
-- AlterTable
ALTER TABLE "order_items" ALTER COLUMN "original_price_aed" DROP NOT NULL,
ALTER COLUMN "discounted_price_aed" DROP NOT NULL;

