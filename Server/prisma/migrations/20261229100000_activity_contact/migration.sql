-- Who was spoken to when a call, visit, meeting or mail is logged. Optional,
-- so every existing activity stays valid; cleared if the contact is deleted.
ALTER TABLE "activities" ADD COLUMN "contact_id" TEXT;
CREATE INDEX "activities_contact_id_idx" ON "activities"("contact_id");
ALTER TABLE "activities" ADD CONSTRAINT "activities_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
