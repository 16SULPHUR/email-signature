import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  CREATE TABLE IF NOT EXISTS "mail_files" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  	"name" varchar(200) NOT NULL,
  	"mime" varchar(120) NOT NULL,
  	"size" integer NOT NULL,
  	"data" bytea NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  CREATE INDEX IF NOT EXISTS "mail_files_user_idx" ON "mail_files" USING btree ("user_id");
  CREATE TABLE IF NOT EXISTS "mail_templates" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  	"name" varchar(120) NOT NULL,
  	"subject" varchar(300) NOT NULL DEFAULT '',
  	"html" text NOT NULL DEFAULT '',
  	"file_ids" integer[] NOT NULL DEFAULT '{}',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  CREATE INDEX IF NOT EXISTS "mail_templates_user_idx" ON "mail_templates" USING btree ("user_id");`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  DROP TABLE IF EXISTS "mail_templates" CASCADE;
  DROP TABLE IF EXISTS "mail_files" CASCADE;`)
}
