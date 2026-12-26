-- AlterTable
-- An order that Karen adds may have no phone. The customer then cannot track it.
ALTER TABLE "orders" ALTER COLUMN "contact_phone" DROP NOT NULL;
