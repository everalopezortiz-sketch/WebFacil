create function public.list_booking_treatment_followups(
  p_user_id uuid, p_limit integer, p_offset integer, p_alerts_only boolean
) returns jsonb language sql stable security invoker set search_path = ''
as $$
  with clock as (
    select (now() at time zone public.webfacil_booking_timezone(p_user_id))::date as today
  ), pending as (
    select r.id, r.customer_name, r.customer_phone, r.due_on, r.notes, r.status,
      case when r.due_on < clock.today then 'overdue'
           when r.due_on = clock.today then 'today'
           when r.due_on = clock.today + 1 then 'tomorrow'
           else 'future' end as kind
    from public.booking_treatment_reminders r cross join clock
    left join public.booking_service_sales s on s.id = r.sale_id and s.user_id = r.user_id
    where r.user_id = p_user_id and r.status in ('pending', 'contacted')
      and (r.sale_id is null or s.status <> 'voided')
      and (not p_alerts_only or r.due_on <= clock.today + 1)
  ), page as (
    select * from pending order by due_on, id
    limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0)
  )
  select jsonb_build_object(
    'total', count(*),
    'overdueCount', count(*) filter (where kind = 'overdue'),
    'todayCount', count(*) filter (where kind = 'today'),
    'tomorrowCount', count(*) filter (where kind = 'tomorrow'),
    'reminders', (select coalesce(jsonb_agg(to_jsonb(page) order by due_on, id), '[]'::jsonb) from page)
  ) from pending;
$$;

revoke all on function public.list_booking_treatment_followups(uuid, integer, integer, boolean)
  from public, anon, authenticated;
grant execute on function public.list_booking_treatment_followups(uuid, integer, integer, boolean) to service_role;

-- Keep the existing dashboard contract and use one calendar rule for both views.
create or replace function public.get_booking_treatment_reminders(p_user_id uuid, p_limit integer)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select public.list_booking_treatment_followups(p_user_id, p_limit, 0, true);
$$;
