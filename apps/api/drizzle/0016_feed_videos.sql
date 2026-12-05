CREATE TABLE "feed_videos" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"project_id" uuid NOT NULL,
	"youtube_video_id" text NOT NULL,
	"title" text,
	"channel_title" text,
	"thumbnail_file_id" uuid NOT NULL,
	"view_count" bigint,
	"published_at" timestamp with time zone,
	"source_url" text NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "feed_videos" ADD CONSTRAINT "feed_videos_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feed_videos" ADD CONSTRAINT "feed_videos_thumbnail_file_id_files_id_fk" FOREIGN KEY ("thumbnail_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "feed_videos_project_video_unique" ON "feed_videos" USING btree ("project_id","youtube_video_id") WHERE deleted_at is null;