-- YTD is measured against opening_balance, but nothing ever moved it forward
-- when the year turned: on Jan 1 the app kept comparing the new year's balance
-- with LAST year's opening, while the contribution count (which is Jan-1
-- anchored) reset to zero — so YTD reported the whole prior year's growth as
-- if it happened in the new one.
--
-- opening_balance_year records which year opening_balance belongs to, and
-- roll_opening_balances() sets it to the last recorded close before Jan 1
-- (the same figure tsp.gov uses as the year's opening balance). It runs daily
-- from pg_cron, including holidays, so the rollover never waits on a market day.

alter table public.tsp_profiles
  add column if not exists opening_balance_year integer;

comment on column public.tsp_profiles.opening_balance_year is
  'Calendar year opening_balance is the Jan 1 balance for. When it is behind the current year, roll_opening_balances() replaces opening_balance with the prior year''s last daily_balances close.';

create or replace function public.roll_opening_balances()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  yr integer := extract(year from (now() at time zone 'America/New_York'))::integer;
  n integer;
begin
  update public.tsp_profiles p
     set opening_balance = c.balance,
         opening_balance_excl_loan = null,
         opening_balance_year = yr
    from (
      select distinct on (db.profile_id) db.profile_id, db.balance
        from public.daily_balances db
       where db.date < make_date(yr, 1, 1)
       order by db.profile_id, db.date desc
    ) c
   where c.profile_id = p.id
     and coalesce(p.opening_balance_year, 0) < yr
     and c.balance > 0;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Profiles already on the current year's opening keep it.
update public.tsp_profiles
   set opening_balance_year = extract(year from (now() at time zone 'America/New_York'))::integer
 where opening_balance_year is null
   and created_date >= date_trunc('year', now() at time zone 'America/New_York');

select public.roll_opening_balances();

select cron.schedule('roll-opening-balances', '5 5 * * *', $$select public.roll_opening_balances();$$);
