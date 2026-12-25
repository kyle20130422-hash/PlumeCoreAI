create or replace function public.pca_refund_discussion(
  p_user_id uuid,
  p_discussions integer default 1,
  p_model_calls integer default 6
)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.pca_usage
  set discussions = greatest(0, discussions - greatest(0, p_discussions)),
      model_calls = greatest(0, model_calls - greatest(0, p_model_calls)),
      updated_at = now()
  where user_id = p_user_id
    and usage_date = (now() at time zone 'utc')::date;
$$;

revoke all on function public.pca_refund_discussion(uuid, integer, integer)
  from public, anon, authenticated;
grant execute on function public.pca_refund_discussion(uuid, integer, integer)
  to service_role;