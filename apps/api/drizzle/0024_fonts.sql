-- Fonts an organisation uploads (the file stays in files, stored once with its sha256) and a
-- channel's named text styles. Both are removed by setting deleted_at. No data change: designs,
-- identities and templates keep their fonts; bundled fonts need no row.
CREATE TABLE "channel_text_styles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"name" text NOT NULL,
	"style" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "org_fonts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"family" text NOT NULL,
	"postscript_name" text NOT NULL,
	"format" text NOT NULL,
	"facts" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "channel_text_styles" ADD CONSTRAINT "channel_text_styles_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_text_styles" ADD CONSTRAINT "channel_text_styles_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_text_styles" ADD CONSTRAINT "channel_text_styles_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_fonts" ADD CONSTRAINT "org_fonts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_fonts" ADD CONSTRAINT "org_fonts_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_fonts" ADD CONSTRAINT "org_fonts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "channel_text_styles_name_unique" ON "channel_text_styles" USING btree ("channel_id",lower("name")) WHERE "channel_text_styles"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "org_fonts_file_unique" ON "org_fonts" USING btree ("organization_id","file_id") WHERE "org_fonts"."deleted_at" IS NULL;