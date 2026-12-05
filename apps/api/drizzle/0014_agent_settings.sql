CREATE TABLE "agent_settings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"agent_id" text NOT NULL,
	"version" integer NOT NULL,
	"mode" text NOT NULL,
	"text_model" text,
	"image_model" text,
	"instructions" text DEFAULT '' NOT NULL,
	"examples" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "settings_version" integer;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_settings_agent_version" ON "agent_settings" USING btree ("agent_id","version");