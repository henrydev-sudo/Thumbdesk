CREATE TABLE "standard_references" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"standard_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"label" text NOT NULL,
	"channel_title" text,
	"view_count" bigint,
	"ctr_bp" integer,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "standard_versions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"standard_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"criteria" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "standards" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "benchmarks" ALTER COLUMN "metric_kind" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "benchmarks" ALTER COLUMN "metric_value_bp" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "benchmarks" ADD COLUMN "criteria" jsonb;--> statement-breakpoint
ALTER TABLE "benchmarks" ADD COLUMN "standard_version_id" uuid;--> statement-breakpoint
ALTER TABLE "benchmarks" ADD COLUMN "standard_reference_id" uuid;--> statement-breakpoint
ALTER TABLE "evaluations" ADD COLUMN "standard_version_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "standard_id" uuid;--> statement-breakpoint
ALTER TABLE "standard_references" ADD CONSTRAINT "standard_references_standard_id_standards_id_fk" FOREIGN KEY ("standard_id") REFERENCES "public"."standards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_references" ADD CONSTRAINT "standard_references_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_versions" ADD CONSTRAINT "standard_versions_standard_id_standards_id_fk" FOREIGN KEY ("standard_id") REFERENCES "public"."standards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "standard_references_standard_idx" ON "standard_references" USING btree ("standard_id");--> statement-breakpoint
CREATE UNIQUE INDEX "standard_versions_unique" ON "standard_versions" USING btree ("standard_id","version");--> statement-breakpoint
ALTER TABLE "benchmarks" ADD CONSTRAINT "benchmarks_standard_version_id_standard_versions_id_fk" FOREIGN KEY ("standard_version_id") REFERENCES "public"."standard_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "benchmarks" ADD CONSTRAINT "benchmarks_standard_reference_id_standard_references_id_fk" FOREIGN KEY ("standard_reference_id") REFERENCES "public"."standard_references"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluations" ADD CONSTRAINT "evaluations_standard_version_id_standard_versions_id_fk" FOREIGN KEY ("standard_version_id") REFERENCES "public"."standard_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_standard_id_standards_id_fk" FOREIGN KEY ("standard_id") REFERENCES "public"."standards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- A standard version is what an evaluation was scored on: it never changes once written.
CREATE OR REPLACE FUNCTION standard_versions_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'standard_versions rows are immutable: % is not allowed', TG_OP;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER standard_versions_no_update_delete
  BEFORE UPDATE OR DELETE ON standard_versions
  FOR EACH ROW EXECUTE FUNCTION standard_versions_immutable();
