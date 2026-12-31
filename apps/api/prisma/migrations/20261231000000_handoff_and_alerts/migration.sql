-- AlterTable
ALTER TABLE "orders"
ADD COLUMN "pickup_code" TEXT,
ADD COLUMN "delivery_code" TEXT,
ADD COLUMN "prep_time_minutes" INTEGER,
ADD COLUMN "cod_confirmed" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "leakage_alerts" (
    "id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_role" "Role" NOT NULL,
    "source" TEXT NOT NULL,
    "target_id" TEXT,
    "snippet" TEXT NOT NULL,
    "matched_pattern" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leakage_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "leakage_alerts_created_at_idx" ON "leakage_alerts"("created_at");
