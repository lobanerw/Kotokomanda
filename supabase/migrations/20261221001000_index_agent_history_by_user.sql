create index agent_runs_user_created_idx on public.agent_runs(user_id, created_at desc);
create index audit_reviews_user_created_idx on public.audit_reviews(user_id, created_at desc);
