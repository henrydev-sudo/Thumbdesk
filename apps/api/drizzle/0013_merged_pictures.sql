CREATE TABLE "merged_pictures" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"project_id" uuid NOT NULL,
	"option_id" uuid NOT NULL,
	"layer_id" text NOT NULL,
	"layer_kind" text NOT NULL,
	"from_file_id" uuid,
	"mask_file_id" uuid,
	"result_file_id" uuid NOT NULL,
	"marks_merged" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "merged_pictures" ADD CONSTRAINT "merged_pictures_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merged_pictures" ADD CONSTRAINT "merged_pictures_option_id_design_options_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."design_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merged_pictures" ADD CONSTRAINT "merged_pictures_from_file_id_files_id_fk" FOREIGN KEY ("from_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merged_pictures" ADD CONSTRAINT "merged_pictures_mask_file_id_files_id_fk" FOREIGN KEY ("mask_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merged_pictures" ADD CONSTRAINT "merged_pictures_result_file_id_files_id_fk" FOREIGN KEY ("result_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "merged_pictures_option_idx" ON "merged_pictures" USING btree ("option_id");