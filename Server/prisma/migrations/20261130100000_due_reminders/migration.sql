-- AlterTable
ALTER TABLE "invoices" ADD COLUMN "next_payment_date" TIMESTAMP(3),
ADD COLUMN "reminder_notified_for" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN "deadline_notified_for" TIMESTAMP(3);
