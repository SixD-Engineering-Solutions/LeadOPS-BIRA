-- CreateTable
CREATE TABLE "meetings" (
    "id" TEXT NOT NULL,
    "person_name" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "designation" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "city" TEXT,
    "country" TEXT,
    "event_name" TEXT,
    "meeting_type" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Identified',
    "scheduled_at" TIMESTAMP(3),
    "venue" TEXT,
    "notes" TEXT,
    "next_action" TEXT,
    "next_action_date" TIMESTAMP(3),
    "owner_user_id" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "meetings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "meetings_owner_user_id_idx" ON "meetings"("owner_user_id");

-- CreateIndex
CREATE INDEX "meetings_status_idx" ON "meetings"("status");

-- CreateIndex
CREATE INDEX "meetings_deleted_at_idx" ON "meetings"("deleted_at");

-- AddForeignKey
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
