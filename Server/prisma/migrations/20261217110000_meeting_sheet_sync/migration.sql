-- AlterTable
ALTER TABLE "meetings" ADD COLUMN "sheet_key" TEXT,
ADD COLUMN "sheet_hash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "meetings_sheet_key_key" ON "meetings"("sheet_key");

-- CreateTable
CREATE TABLE "meeting_sync_runs" (
    "id" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "user_name" TEXT,
    "status" TEXT NOT NULL DEFAULT 'running',
    "message" TEXT,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "meeting_sync_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "meeting_sync_runs_started_at_idx" ON "meeting_sync_runs"("started_at");
