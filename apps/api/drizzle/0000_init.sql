CREATE TABLE "ab_test_days" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"ab_test_id" uuid NOT NULL,
	"day" integer NOT NULL,
	"option_id" uuid NOT NULL,
	"impressions" integer NOT NULL,
	"ctr_bp" integer NOT NULL,
	"watch_time_share_bp" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ab_tests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"project_id" uuid NOT NULL,
	"method" text NOT NULL,
	"option_a_id" uuid NOT NULL,
	"option_b_id" uuid NOT NULL,
	"duration_days" integer NOT NULL,
	"status" text NOT NULL,
	"is_simulated" boolean NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"winner_option_id" uuid
);
--> statement-breakpoint
CREATE TABLE "agent_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"project_id" uuid NOT NULL,
	"agent_id" text NOT NULL,
	"team_run_id" uuid,
	"option_id" uuid,
	"status" text NOT NULL,
	"input" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"output" jsonb,
	"result_note" text,
	"proposal" jsonb,
	"decision" text,
	"decided_by" uuid,
	"error_message" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "benchmarks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"project_id" uuid NOT NULL,
	"source" text NOT NULL,
	"label" text NOT NULL,
	"thumbnail_file_id" uuid NOT NULL,
	"metric_kind" text NOT NULL,
	"metric_value_bp" integer NOT NULL,
	"score_total" integer,
	"rubric_version" integer,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "channel_uploads" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"project_id" uuid NOT NULL,
	"export_id" uuid NOT NULL,
	"youtube_video_id" text,
	"status" text NOT NULL,
	"is_simulated" boolean NOT NULL,
	"error_message" text
);
--> statement-breakpoint
CREATE TABLE "channels" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"name" text NOT NULL,
	"youtube_channel_id" text,
	"style_notes" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "design_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"project_id" uuid NOT NULL,
	"option_id" uuid,
	"seq" integer NOT NULL,
	"actor_type" text NOT NULL,
	"actor_user_id" uuid,
	"agent_id" text,
	"action" text NOT NULL,
	"summary" text NOT NULL,
	"patch" jsonb,
	"document_after" jsonb,
	"approved_by" uuid,
	"document_version" integer,
	"prev_hash" text NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "design_events_agent_has_id" CHECK ("design_events"."actor_type" <> 'agent' OR "design_events"."agent_id" IS NOT NULL),
	CONSTRAINT "design_events_user_has_id" CHECK ("design_events"."actor_type" <> 'user' OR "design_events"."actor_user_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "design_options" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"project_id" uuid NOT NULL,
	"label" text NOT NULL,
	"document" jsonb NOT NULL,
	"document_version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evaluations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"option_id" uuid NOT NULL,
	"document_version" integer NOT NULL,
	"rubric_version" integer NOT NULL,
	"criteria" jsonb NOT NULL,
	"total" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"project_id" uuid NOT NULL,
	"option_id" uuid NOT NULL,
	"psd_options" jsonb NOT NULL,
	"selected_files" jsonb NOT NULL,
	"composite_file_id" uuid NOT NULL,
	"psd_file_id" uuid,
	"team_run_id" uuid,
	"contents" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"manifest" jsonb,
	"zip_file_id" uuid,
	"zip_file_name" text,
	"status" text NOT NULL,
	"error_message" text
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"storage_key" text NOT NULL,
	"mime_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"sha256" text NOT NULL,
	"width" integer,
	"height" integer
);
--> statement-breakpoint
CREATE TABLE "idea_references" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"project_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"learn_note" text NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "idea_references_learn_note_present" CHECK (length(trim("idea_references"."learn_note")) > 0)
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"channel_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"video_title" text DEFAULT '' NOT NULL,
	"youtube_video_id" text,
	"brief" jsonb,
	"selected_option_id" uuid,
	"approved_at" timestamp with time zone,
	"approved_by" uuid,
	"approved_option_id" uuid,
	"approved_document_version" integer,
	"created_by" uuid NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "source_images" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"project_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"layer_kind" text NOT NULL,
	"original_file_name" text NOT NULL,
	"cutout_file_id" uuid,
	"mask_file_id" uuid,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "team_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"project_id" uuid NOT NULL,
	"team" text NOT NULL,
	"option_id" uuid,
	"status" text NOT NULL,
	"current_agent_id" text,
	"run_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"proposal" jsonb,
	"decision" text,
	"decided_by" uuid,
	"error_message" text,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"name" text NOT NULL,
	"initials" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ab_test_days" ADD CONSTRAINT "ab_test_days_ab_test_id_ab_tests_id_fk" FOREIGN KEY ("ab_test_id") REFERENCES "public"."ab_tests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ab_test_days" ADD CONSTRAINT "ab_test_days_option_id_design_options_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."design_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ab_tests" ADD CONSTRAINT "ab_tests_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ab_tests" ADD CONSTRAINT "ab_tests_option_a_id_design_options_id_fk" FOREIGN KEY ("option_a_id") REFERENCES "public"."design_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ab_tests" ADD CONSTRAINT "ab_tests_option_b_id_design_options_id_fk" FOREIGN KEY ("option_b_id") REFERENCES "public"."design_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ab_tests" ADD CONSTRAINT "ab_tests_winner_option_id_design_options_id_fk" FOREIGN KEY ("winner_option_id") REFERENCES "public"."design_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_team_run_id_team_runs_id_fk" FOREIGN KEY ("team_run_id") REFERENCES "public"."team_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_option_id_design_options_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."design_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "benchmarks" ADD CONSTRAINT "benchmarks_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "benchmarks" ADD CONSTRAINT "benchmarks_thumbnail_file_id_files_id_fk" FOREIGN KEY ("thumbnail_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_uploads" ADD CONSTRAINT "channel_uploads_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_uploads" ADD CONSTRAINT "channel_uploads_export_id_exports_id_fk" FOREIGN KEY ("export_id") REFERENCES "public"."exports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_events" ADD CONSTRAINT "design_events_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_events" ADD CONSTRAINT "design_events_option_id_design_options_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."design_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_events" ADD CONSTRAINT "design_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_events" ADD CONSTRAINT "design_events_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_options" ADD CONSTRAINT "design_options_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluations" ADD CONSTRAINT "evaluations_option_id_design_options_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."design_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exports" ADD CONSTRAINT "exports_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exports" ADD CONSTRAINT "exports_option_id_design_options_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."design_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exports" ADD CONSTRAINT "exports_composite_file_id_files_id_fk" FOREIGN KEY ("composite_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exports" ADD CONSTRAINT "exports_psd_file_id_files_id_fk" FOREIGN KEY ("psd_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exports" ADD CONSTRAINT "exports_team_run_id_team_runs_id_fk" FOREIGN KEY ("team_run_id") REFERENCES "public"."team_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exports" ADD CONSTRAINT "exports_zip_file_id_files_id_fk" FOREIGN KEY ("zip_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idea_references" ADD CONSTRAINT "idea_references_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idea_references" ADD CONSTRAINT "idea_references_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_images" ADD CONSTRAINT "source_images_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_images" ADD CONSTRAINT "source_images_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_images" ADD CONSTRAINT "source_images_cutout_file_id_files_id_fk" FOREIGN KEY ("cutout_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_images" ADD CONSTRAINT "source_images_mask_file_id_files_id_fk" FOREIGN KEY ("mask_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_runs" ADD CONSTRAINT "team_runs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_runs" ADD CONSTRAINT "team_runs_option_id_design_options_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."design_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_runs" ADD CONSTRAINT "team_runs_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ab_test_days_unique" ON "ab_test_days" USING btree ("ab_test_id","day","option_id");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_runs_one_running" ON "agent_runs" USING btree ("project_id") WHERE "agent_runs"."status" = 'running';--> statement-breakpoint
CREATE INDEX "agent_runs_project_idx" ON "agent_runs" USING btree ("project_id","agent_id");--> statement-breakpoint
CREATE INDEX "benchmarks_project_idx" ON "benchmarks" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "design_events_project_seq_unique" ON "design_events" USING btree ("project_id","seq");--> statement-breakpoint
CREATE UNIQUE INDEX "design_options_project_label_unique" ON "design_options" USING btree ("project_id","label");--> statement-breakpoint
CREATE INDEX "evaluations_option_idx" ON "evaluations" USING btree ("option_id");--> statement-breakpoint
CREATE UNIQUE INDEX "files_sha256_mime_unique" ON "files" USING btree ("sha256","mime_type");--> statement-breakpoint
CREATE INDEX "source_images_project_idx" ON "source_images" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "team_runs_one_running" ON "team_runs" USING btree ("project_id") WHERE "team_runs"."status" = 'running';