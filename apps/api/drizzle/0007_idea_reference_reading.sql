ALTER TABLE "idea_references" DROP CONSTRAINT "idea_references_learn_note_present";--> statement-breakpoint
ALTER TABLE "idea_references" ALTER COLUMN "learn_note" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "benchmarks" ADD COLUMN "idea_reference_id" uuid;--> statement-breakpoint
ALTER TABLE "idea_references" ADD COLUMN "youtube_video_id" text;--> statement-breakpoint
ALTER TABLE "idea_references" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "idea_references" ADD COLUMN "channel_title" text;--> statement-breakpoint
ALTER TABLE "idea_references" ADD COLUMN "idea" jsonb;--> statement-breakpoint
ALTER TABLE "benchmarks" ADD CONSTRAINT "benchmarks_idea_reference_id_idea_references_id_fk" FOREIGN KEY ("idea_reference_id") REFERENCES "public"."idea_references"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idea_references_project_idx" ON "idea_references" USING btree ("project_id");