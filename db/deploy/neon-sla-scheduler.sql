create extension if not exists pg_cron;

select cron.schedule(
  'weilu-service-sla-events',
  '* * * * *',
  $job$
    select app.advance_due_dispatch_invitations(clock_timestamp(), 1000);
    select app.advance_service_sla_events(clock_timestamp(), 1000);
    select app.deliver_pending_service_request_notifications(
      clock_timestamp(), 1000
    );
  $job$
);

select jobid, jobname, schedule, active, command
from cron.job
where jobname = 'weilu-service-sla-events';

-- 生产冒烟：首次分钟边界后，以下查询必须出现 succeeded；failed 需阻断发布。
select runid, status, return_message, start_time, end_time
from cron.job_run_details
where jobid = (
  select jobid from cron.job where jobname = 'weilu-service-sla-events'
)
order by start_time desc
limit 10;
