-- Accept both server-selected prices, including verification of orders created before expiry.
begin;
alter table public.payment_orders drop constraint if exists payment_orders_amount_check;
alter table public.payment_orders add constraint payment_orders_amount_check
  check (amount in (149900, 29980));
commit;
