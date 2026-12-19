CREATE TABLE "appointment_slots" (
	"business_id" text,
	"date" date,
	"minute" integer,
	"appointment_id" integer NOT NULL,
	CONSTRAINT "appointment_slots_pkey" PRIMARY KEY("business_id","date","minute")
);
--> statement-breakpoint
CREATE INDEX "appointment_slots_appointment_idx" ON "appointment_slots" ("appointment_id");--> statement-breakpoint
ALTER TABLE "appointment_slots" ADD CONSTRAINT "appointment_slots_appointment_id_appointments_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE CASCADE;