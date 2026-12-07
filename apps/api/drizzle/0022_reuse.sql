-- Reusing earlier work (docs/12 #2, #4, #5, #6): the channel's asset shelf, a project started from
-- an earlier design, and where a source image came from (video frame, channel asset, earlier
-- project). Additive only: existing rows keep working, every new column is nullable.
CREATE TABLE "channel_assets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"file_id" uuid NOT NULL,
	"original_file_name" text NOT NULL,
	"cutout_file_id" uuid,
	"mask_file_id" uuid,
	"cutout_method" text,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "copied_from_project_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "copied_from_option_id" uuid;--> statement-breakpoint
ALTER TABLE "source_images" ADD COLUMN "origin_note" text;--> statement-breakpoint
ALTER TABLE "source_images" ADD COLUMN "copied_from_project_id" uuid;--> statement-breakpoint
ALTER TABLE "source_images" ADD COLUMN "channel_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "channel_assets" ADD CONSTRAINT "channel_assets_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_assets" ADD CONSTRAINT "channel_assets_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_assets" ADD CONSTRAINT "channel_assets_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_assets" ADD CONSTRAINT "channel_assets_cutout_file_id_files_id_fk" FOREIGN KEY ("cutout_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_assets" ADD CONSTRAINT "channel_assets_mask_file_id_files_id_fk" FOREIGN KEY ("mask_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "channel_assets_channel_idx" ON "channel_assets" USING btree ("channel_id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_copied_from_project_id_projects_id_fk" FOREIGN KEY ("copied_from_project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_images" ADD CONSTRAINT "source_images_copied_from_project_id_projects_id_fk" FOREIGN KEY ("copied_from_project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_images" ADD CONSTRAINT "source_images_channel_asset_id_channel_assets_id_fk" FOREIGN KEY ("channel_asset_id") REFERENCES "public"."channel_assets"("id") ON DELETE no action ON UPDATE no action;