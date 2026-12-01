-- CreateTable
CREATE TABLE "payment_delays" (
    "id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "missed_date" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "new_date" TIMESTAMP(3) NOT NULL,
    "recorded_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_delays_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_delays_invoice_id_idx" ON "payment_delays"("invoice_id");

-- AddForeignKey
ALTER TABLE "payment_delays" ADD CONSTRAINT "payment_delays_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_delays" ADD CONSTRAINT "payment_delays_recorded_by_user_id_fkey" FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
