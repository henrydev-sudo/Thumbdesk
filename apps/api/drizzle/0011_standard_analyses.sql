CREATE TABLE "standard_analyses" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"standard_id" uuid NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"is_simulated" boolean DEFAULT false NOT NULL,
	"reference_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"based_on_version_id" uuid NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"criteria" jsonb,
	"criteria_decision" text,
	"criteria_decided_by" text,
	"criteria_decided_at" timestamp with time zone,
	"error_message" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "standard_templates" ADD COLUMN "guide" jsonb;--> statement-breakpoint
ALTER TABLE "standard_templates" ADD COLUMN "origin" text DEFAULT 'user' NOT NULL;--> statement-breakpoint
ALTER TABLE "standard_templates" ADD COLUMN "status" text DEFAULT 'kept' NOT NULL;--> statement-breakpoint
ALTER TABLE "standard_templates" ADD COLUMN "decided_by" text;--> statement-breakpoint
ALTER TABLE "standard_templates" ADD COLUMN "decided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "standard_templates" ADD COLUMN "analysis_id" uuid;--> statement-breakpoint
ALTER TABLE "standard_templates" ADD COLUMN "source_reference_id" uuid;--> statement-breakpoint
ALTER TABLE "standard_versions" ADD COLUMN "analysis_id" uuid;--> statement-breakpoint
ALTER TABLE "standard_analyses" ADD CONSTRAINT "standard_analyses_standard_id_standards_id_fk" FOREIGN KEY ("standard_id") REFERENCES "public"."standards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_analyses" ADD CONSTRAINT "standard_analyses_based_on_version_id_standard_versions_id_fk" FOREIGN KEY ("based_on_version_id") REFERENCES "public"."standard_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "standard_analyses_standard_idx" ON "standard_analyses" USING btree ("standard_id");--> statement-breakpoint
ALTER TABLE "standard_templates" ADD CONSTRAINT "standard_templates_analysis_id_standard_analyses_id_fk" FOREIGN KEY ("analysis_id") REFERENCES "public"."standard_analyses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_templates" ADD CONSTRAINT "standard_templates_source_reference_id_standard_references_id_fk" FOREIGN KEY ("source_reference_id") REFERENCES "public"."standard_references"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_versions" ADD CONSTRAINT "standard_versions_analysis_id_standard_analyses_id_fk" FOREIGN KEY ("analysis_id") REFERENCES "public"."standard_analyses"("id") ON DELETE no action ON UPDATE no action;