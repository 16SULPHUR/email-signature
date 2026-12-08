import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "tracked_emails" ADD COLUMN IF NOT EXISTS "body_html" text;
  ALTER TABLE "tracked_emails" ADD COLUMN IF NOT EXISTS "attachments" jsonb;`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "tracked_emails" DROP COLUMN IF EXISTS "attachments";
  ALTER TABLE "tracked_emails" DROP COLUMN IF EXISTS "body_html";`)
}
