import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(
    sql`ALTER TABLE "scheduled_emails" ADD COLUMN IF NOT EXISTS "attempts" integer DEFAULT 0 NOT NULL;`,
  )
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`ALTER TABLE "scheduled_emails" DROP COLUMN IF EXISTS "attempts";`)
}
