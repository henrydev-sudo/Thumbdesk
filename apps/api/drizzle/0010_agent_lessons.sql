CREATE TABLE "agent_lessons" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"channel_id" uuid,
	"standard_id" uuid,
	"agent_id" text,
	"text" text NOT NULL,
	"evidence" text DEFAULT '' NOT NULL,
	"origin" text NOT NULL,
	"status" text NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"source_project_id" uuid,
	"source_run_id" uuid,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "agent_lessons_one_scope" CHECK (("agent_lessons"."channel_id" is null) <> ("agent_lessons"."standard_id" is null))
);
--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "lesson_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_lessons" ADD CONSTRAINT "agent_lessons_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_lessons" ADD CONSTRAINT "agent_lessons_standard_id_standards_id_fk" FOREIGN KEY ("standard_id") REFERENCES "public"."standards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_lessons" ADD CONSTRAINT "agent_lessons_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_lessons" ADD CONSTRAINT "agent_lessons_source_project_id_projects_id_fk" FOREIGN KEY ("source_project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_lessons" ADD CONSTRAINT "agent_lessons_source_run_id_agent_runs_id_fk" FOREIGN KEY ("source_run_id") REFERENCES "public"."agent_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_lessons_channel_idx" ON "agent_lessons" USING btree ("channel_id");--> statement-breakpoint
CREATE INDEX "agent_lessons_standard_idx" ON "agent_lessons" USING btree ("standard_id");