-- A customer can send the link of a whole SHEIN cart instead of single items.
-- Karen then enters the items, which may have no link of their own.
ALTER TABLE "orders" ADD COLUMN "cart_url" TEXT;

ALTER TABLE "order_items" ADD COLUMN "description" TEXT;

-- Written by hand: Prisma cannot describe CHECK constraints in schema.prisma.
ALTER TABLE "order_items"
    -- Something has to say what the item is.
    ADD CONSTRAINT "order_items_link_or_description_check" CHECK ("shein_url" IS NOT NULL OR "description" IS NOT NULL);
