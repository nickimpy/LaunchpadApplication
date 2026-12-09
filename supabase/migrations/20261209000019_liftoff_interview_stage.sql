-- LiftOff: "Interview stage" status + Master's-degree template (2026-12-09). Idempotent.
--
-- "Interview stage" sits between Reviewed and Interview scheduled: the
-- applicant is moving to interviews but no time is set yet.

alter table public.liftoff_applications drop constraint if exists liftoff_applications_status_check;
alter table public.liftoff_applications add constraint liftoff_applications_status_check
  check (status in ('applied', 'reviewed', 'interview_stage', 'interview_scheduled', 'interviewed',
                    'offer', 'waitlisted', 'denied'));

insert into public.liftoff_email_templates (name, subject, body)
select 'Not eligible — advanced degree',
       'Your LiftOff application',
       E'Hi {{first_name}},\n\nThank you for applying to LiftOff and for your interest in Launchpad Philly.\n\nLiftOff is designed for young adults who haven''t yet completed a graduate degree, so applicants who hold a Master''s degree or higher aren''t eligible for the program. Because your application shows an advanced degree, we aren''t able to move it forward.\n\nIf we''ve got that wrong, just reply to this email and let us know — we''re happy to take another look.\n\nWe wish you all the best in your career.\n\nThe LiftOff team at Launchpad Philly'
where not exists (
  select 1 from public.liftoff_email_templates where name = 'Not eligible — advanced degree'
);
