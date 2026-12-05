ALTER TABLE "channels" ADD COLUMN "identity" jsonb;--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "default_standard_id" uuid;--> statement-breakpoint
ALTER TABLE "channels" ADD CONSTRAINT "channels_default_standard_id_standards_id_fk" FOREIGN KEY ("default_standard_id") REFERENCES "public"."standards"("id") ON DELETE no action ON UPDATE no action;