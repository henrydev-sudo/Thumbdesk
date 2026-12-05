CREATE TABLE "standard_templates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"standard_id" uuid NOT NULL,
	"name" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"layout" jsonb NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "template_id" uuid;--> statement-breakpoint
ALTER TABLE "standard_templates" ADD CONSTRAINT "standard_templates_standard_id_standards_id_fk" FOREIGN KEY ("standard_id") REFERENCES "public"."standards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "standard_templates_standard_idx" ON "standard_templates" USING btree ("standard_id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_template_id_standard_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."standard_templates"("id") ON DELETE no action ON UPDATE no action;