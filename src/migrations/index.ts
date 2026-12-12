import * as migration_20261122_064227_initial from './20261122_064227_initial'
import * as migration_20261122_070243_submissions from './20261122_070243_submissions'
import * as migration_20261122_082859_templates from './20261122_082859_templates'
import * as migration_20261122_084419_templates from './20261122_084419_templates'
import * as migration_20261123_shared_signatures from './20261123_shared_signatures'
import * as migration_20261124_email_tracking from './20261124_email_tracking'
import * as migration_20261124_mail_compose from './20261124_mail_compose'
import * as migration_20261204_mail_templates from './20261204_mail_templates'
import * as migration_20261209_sent_body from './20261209_sent_body'
import * as migration_20261210_scheduled_emails from './20261210_scheduled_emails'
import * as migration_20261213_scheduled_attempts from './20261213_scheduled_attempts';
import * as migration_20261212_application_stage from './20261212_application_stage'

export const migrations = [
  {
    up: migration_20261122_064227_initial.up,
    down: migration_20261122_064227_initial.down,
    name: '20261122_064227_initial',
  },
  {
    up: migration_20261122_070243_submissions.up,
    down: migration_20261122_070243_submissions.down,
    name: '20261122_070243_submissions',
  },
  {
    up: migration_20261122_082859_templates.up,
    down: migration_20261122_082859_templates.down,
    name: '20261122_082859_templates',
  },
  {
    up: migration_20261122_084419_templates.up,
    down: migration_20261122_084419_templates.down,
    name: '20261122_084419_templates',
  },
  {
    up: migration_20261123_shared_signatures.up,
    down: migration_20261123_shared_signatures.down,
    name: '20261123_shared_signatures',
  },
  {
    up: migration_20261124_email_tracking.up,
    down: migration_20261124_email_tracking.down,
    name: '20261124_email_tracking',
  },
  {
    up: migration_20261124_mail_compose.up,
    down: migration_20261124_mail_compose.down,
    name: '20261124_mail_compose',
  },
  {
    up: migration_20261204_mail_templates.up,
    down: migration_20261204_mail_templates.down,
    name: '20261204_mail_templates',
  },
  {
    up: migration_20261209_sent_body.up,
    down: migration_20261209_sent_body.down,
    name: '20261209_sent_body',
  },
  {
    up: migration_20261210_scheduled_emails.up,
    down: migration_20261210_scheduled_emails.down,
    name: '20261210_scheduled_emails',
  },
  {
    up: migration_20261212_application_stage.up,
    down: migration_20261212_application_stage.down,
    name: '20261212_application_stage',
  },
  {
    up: migration_20261213_scheduled_attempts.up,
    down: migration_20261213_scheduled_attempts.down,
    name: '20261213_scheduled_attempts',
  },
]
