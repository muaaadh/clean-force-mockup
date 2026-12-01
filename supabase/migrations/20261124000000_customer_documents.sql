-- Customers read their own invoices, and quotes once they are sent.
create policy "own documents" on public.documents for select to authenticated
  using (customer_id = (select public.my_customer_id()) and (kind = 'invoice' or status <> 'draft'));
