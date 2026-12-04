ALTER TABLE "source_images" ADD COLUMN "cutout_method" text;--> statement-breakpoint
-- Every mask made before this column existed came from the simulated cutout agent.
UPDATE "source_images" SET "cutout_method" = 'simulated', "updated_at" = now(), "updated_by" = 'system' WHERE "mask_file_id" IS NOT NULL AND "cutout_method" IS NULL;
