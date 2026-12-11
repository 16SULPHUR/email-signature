import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "tracked_emails" ADD COLUMN IF NOT EXISTS "stage" varchar(20);
  ALTER TABLE "tracked_emails" ADD COLUMN IF NOT EXISTS "note" text;
  ALTER TABLE "tracked_emails" ADD COLUMN IF NOT EXISTS "stage_at" timestamp with time zone;
  ALTER TABLE "tracked_emails" ADD COLUMN IF NOT EXISTS "sender_ip" varchar(32);
  UPDATE "email_opens" o SET "kind" = 'self'
    FROM "tracked_emails" t
    WHERE t.id = o.tracked_id AND o.kind IN ('open', 'proxy')
      AND o.opened_at - coalesce(t.sent_at, t.created_at) < interval '60 seconds';
  UPDATE "tracked_emails" t SET
    "open_count" = c.n,
    "first_opened_at" = c.first,
    "last_opened_at" = c.last
    FROM (
      SELECT t2.id,
        count(o.*) FILTER (WHERE o.kind IN ('open', 'proxy'))::int AS n,
        min(o.opened_at) FILTER (WHERE o.kind IN ('open', 'proxy')) AS first,
        max(o.opened_at) FILTER (WHERE o.kind IN ('open', 'proxy')) AS last
      FROM "tracked_emails" t2 LEFT JOIN "email_opens" o ON o.tracked_id = t2.id
      WHERE EXISTS (SELECT 1 FROM "email_opens" s WHERE s.tracked_id = t2.id AND s.kind = 'self')
      GROUP BY t2.id
    ) c
    WHERE c.id = t.id;`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  UPDATE "email_opens" SET "kind" = CASE WHEN "device" = 'Gmail (image proxy)' THEN 'proxy' ELSE 'open' END
    WHERE "kind" = 'self';
  ALTER TABLE "tracked_emails" DROP COLUMN IF EXISTS "sender_ip";
  ALTER TABLE "tracked_emails" DROP COLUMN IF EXISTS "stage_at";
  ALTER TABLE "tracked_emails" DROP COLUMN IF EXISTS "note";
  ALTER TABLE "tracked_emails" DROP COLUMN IF EXISTS "stage";`)
}
