begin;

-- Keep the same visible-menu/admin access with one SELECT policy per role.
-- Anonymous requests do not need, and cannot call, private.is_admin().
alter policy category_public_read on public.menu_categories to anon;
alter policy category_admin_read on public.menu_categories
  using (enabled or (select private.is_admin()));

alter policy availability_public_read on public.menu_availability to anon;
alter policy availability_admin_read on public.menu_availability
  using (visible or (select private.is_admin()));

alter policy item_public_read on public.menu_items to anon;
alter policy item_admin_read on public.menu_items
  using ((select private.is_admin()) or (not archived
    and exists (select 1 from public.menu_categories c where c.id = category_id and c.enabled)
    and exists (select 1 from public.menu_availability a where a.item_id = menu_items.id and a.visible)));

commit;
