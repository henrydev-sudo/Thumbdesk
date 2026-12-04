-- The Upload agent is removed; its records were all simulated (YouTube was never connected).
DROP TABLE "channel_uploads" CASCADE;--> statement-breakpoint
ALTER TABLE "exports" ADD COLUMN "youtube_options" jsonb DEFAULT '{"sizes":["1280x720"],"formats":["jpg"],"target":"limit"}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "exports" ADD COLUMN "hd_composite_file_id" uuid;--> statement-breakpoint
ALTER TABLE "exports" ADD CONSTRAINT "exports_hd_composite_file_id_files_id_fk" FOREIGN KEY ("hd_composite_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- The "jpg" file choice became "youtube" (several sizes and formats). Older exports made the 1280 x 720 JPG.
UPDATE "exports" SET "selected_files" = (
  SELECT jsonb_agg(CASE WHEN v = '"jpg"'::jsonb THEN '"youtube"'::jsonb ELSE v END ORDER BY i)
  FROM jsonb_array_elements("selected_files") WITH ORDINALITY AS t(v, i)
) WHERE "selected_files" @> '["jpg"]'::jsonb;
