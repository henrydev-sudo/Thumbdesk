ALTER TABLE "benchmarks" ADD COLUMN "youtube_video_id" text;--> statement-breakpoint
ALTER TABLE "benchmarks" ADD COLUMN "channel_title" text;--> statement-breakpoint
ALTER TABLE "benchmarks" ADD COLUMN "view_count" bigint;--> statement-breakpoint
ALTER TABLE "benchmarks" ADD COLUMN "is_simulated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Every benchmark stored so far came from the fake research agent: label it as made up.
UPDATE "benchmarks" SET "is_simulated" = true;
