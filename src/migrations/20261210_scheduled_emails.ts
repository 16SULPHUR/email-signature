import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  CREATE TABLE IF NOT EXISTS "scheduled_emails" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  	"send_at" timestamp(3) with time zone NOT NULL,
  	"recipient_email" varchar(200) NOT NULL,
  	"recipient_name" varchar(200),
  	"subject" varchar(300) NOT NULL,
  	"body_html" text NOT NULL,
  	"signature_id" integer,
  	"status" varchar(10) DEFAULT 'pending' NOT NULL,
  	"error" varchar(300),
  	"tracked_id" varchar(16),
  	"claimed_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  CREATE INDEX IF NOT EXISTS "scheduled_emails_due_idx" ON "scheduled_emails" USING btree ("status","send_at");
  CREATE INDEX IF NOT EXISTS "scheduled_emails_user_idx" ON "scheduled_emails" USING btree ("user_id","send_at");
  CREATE TABLE IF NOT EXISTS "scheduled_email_files" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"scheduled_id" integer NOT NULL REFERENCES "scheduled_emails"("id") ON DELETE cascade,
  	"name" varchar(255) NOT NULL,
  	"mime" varchar(120) NOT NULL,
  	"data" bytea NOT NULL
  );
  CREATE INDEX IF NOT EXISTS "scheduled_email_files_idx" ON "scheduled_email_files" USING btree ("scheduled_id");`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(
    sql`DROP TABLE IF EXISTS "scheduled_email_files" CASCADE; DROP TABLE IF EXISTS "scheduled_emails" CASCADE;`,
  )
}
