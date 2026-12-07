-- Every row made before organisations belongs to DIGINOVATE (made in 0018). The default only fills
-- existing rows; new rows get their organisation from the app.
DROP INDEX "agent_settings_agent_version";--> statement-breakpoint
DROP INDEX "files_sha256_mime_unique";--> statement-breakpoint
ALTER TABLE "ab_tests" ADD COLUMN "organization_id" uuid DEFAULT '01930000-0000-7000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "ab_tests" ALTER COLUMN "organization_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "agent_lessons" ADD COLUMN "organization_id" uuid DEFAULT '01930000-0000-7000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_lessons" ALTER COLUMN "organization_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "agent_settings" ADD COLUMN "organization_id" uuid DEFAULT '01930000-0000-7000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_settings" ALTER COLUMN "organization_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "benchmarks" ADD COLUMN "organization_id" uuid DEFAULT '01930000-0000-7000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "benchmarks" ALTER COLUMN "organization_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "organization_id" uuid DEFAULT '01930000-0000-7000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "channels" ALTER COLUMN "organization_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "feed_videos" ADD COLUMN "organization_id" uuid DEFAULT '01930000-0000-7000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "feed_videos" ALTER COLUMN "organization_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN "organization_id" uuid DEFAULT '01930000-0000-7000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "files" ALTER COLUMN "organization_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "organization_id" uuid DEFAULT '01930000-0000-7000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "organization_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "standard_analyses" ADD COLUMN "organization_id" uuid DEFAULT '01930000-0000-7000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "standard_analyses" ALTER COLUMN "organization_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "standard_references" ADD COLUMN "organization_id" uuid DEFAULT '01930000-0000-7000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "standard_references" ALTER COLUMN "organization_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "standard_templates" ADD COLUMN "organization_id" uuid DEFAULT '01930000-0000-7000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "standard_templates" ALTER COLUMN "organization_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "standard_versions" ADD COLUMN "organization_id" uuid DEFAULT '01930000-0000-7000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "standard_versions" ALTER COLUMN "organization_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "standards" ADD COLUMN "organization_id" uuid DEFAULT '01930000-0000-7000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "standards" ALTER COLUMN "organization_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "ab_tests" ADD CONSTRAINT "ab_tests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_lessons" ADD CONSTRAINT "agent_lessons_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_settings" ADD CONSTRAINT "agent_settings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "benchmarks" ADD CONSTRAINT "benchmarks_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channels" ADD CONSTRAINT "channels_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feed_videos" ADD CONSTRAINT "feed_videos_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_analyses" ADD CONSTRAINT "standard_analyses_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_references" ADD CONSTRAINT "standard_references_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_templates" ADD CONSTRAINT "standard_templates_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_versions" ADD CONSTRAINT "standard_versions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standards" ADD CONSTRAINT "standards_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_settings_org_agent_version" ON "agent_settings" USING btree ("organization_id","agent_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "files_org_sha256_mime_unique" ON "files" USING btree ("organization_id","sha256","mime_type");--> statement-breakpoint
CREATE INDEX "projects_organization_idx" ON "projects" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "channels_organization_idx" ON "channels" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "standards_organization_idx" ON "standards" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "agent_lessons_organization_idx" ON "agent_lessons" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "standard_analyses_organization_idx" ON "standard_analyses" USING btree ("organization_id");