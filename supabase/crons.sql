-- Scheduled syncs (was convex/crons.ts). __FN__ and __KEY__ are filled in by the deploy workflow.
select cron.unschedule(jobname) from cron.job where jobname like 'dash:%';
select cron.schedule('dash:' || j.fn, j.every, format(
  $c$select net.http_post(url := %L, headers := jsonb_build_object('content-type', 'application/json', 'x-internal-key', %L), body := '{}'::jsonb, timeout_milliseconds := 10000)$c$,
  '__FN__/cron/' || j.fn, '__KEY__'))
from (values
  ('ghl.syncAll',            '*/10 * * * *'),  -- GHL appointments (webhook does the fast path)
  ('meta.syncAll',           '*/30 * * * *'),  -- Meta ad accounts
  ('hiringSync.run',         '*/15 * * * *'),  -- hiring applications
  ('hiring.matchInterviews', '*/15 * * * *'),  -- booked interviews
  ('b2bSync.run',            '*/15 * * * *'),  -- B2B sheets
  ('calls.syncAll',          '*/10 * * * *')   -- call activity
) as j(fn, every);
