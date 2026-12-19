CREATE TABLE "appointments" (
	"id" serial PRIMARY KEY,
	"code" text NOT NULL UNIQUE,
	"business_id" text NOT NULL,
	"service_id" text NOT NULL,
	"date" date NOT NULL,
	"start_minute" integer NOT NULL,
	"duration_minutes" integer NOT NULL,
	"customer_name" text NOT NULL,
	"customer_email" text NOT NULL,
	"customer_phone" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'confirmed' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "appointments_business_date_idx" ON "appointments" ("business_id","date") WHERE "status" = 'confirmed';