-- AlterTable
ALTER TABLE "payout_requests"
ADD COLUMN "payment_network" TEXT,
ADD COLUMN "payment_phone" TEXT,
ADD COLUMN "reference_note" TEXT;
