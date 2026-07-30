alter table public.categories add column if not exists name_de text;
alter table public.menu_items add column if not exists name_de text;
alter table public.menu_items add column if not exists description_de text;

update public.categories set name = 'Humami Signature', name_de = 'Humami Signature' where id = '10000000-0000-0000-0000-000000000001';
update public.categories set name = 'Sushi & Sashimi', name_de = 'Sushi & Sashimi' where id = '10000000-0000-0000-0000-000000000002';
update public.categories set name = 'Đồ uống', name_de = 'Getränke' where id = '10000000-0000-0000-0000-000000000003';

update public.menu_items set name = 'Humami Omakase 8', name_de = 'Humami Omakase 8', price = 349000,
  description = '8 miếng nigiri theo lựa chọn của đầu bếp.', description_de = '8 Nigiri nach Wahl des Sushi-Meisters.',
  image_url = 'https://images.unsplash.com/photo-1579871494447-9811cf80d66c?auto=format&fit=crop&w=900&q=80'
where name = 'Phở bò Mộc';

update public.menu_items set name = 'Aburi Salmon Roll', name_de = 'Aburi Lachsrolle', price = 189000,
  description = 'Cá hồi khò, bơ, dưa leo và sốt miso.', description_de = 'Flambierter Lachs, Avocado, Gurke und Miso.',
  image_url = 'https://images.unsplash.com/photo-1617196034796-73dfa7b1fd56?auto=format&fit=crop&w=900&q=80'
where name = 'Cơm gà nướng';

update public.menu_items set name = 'Sashimi Moriawase', name_de = 'Sashimi Moriawase', price = 279000,
  description = 'Cá tươi tuyển chọn trong ngày.', description_de = 'Täglich ausgewählte Sashimi-Variation.',
  image_url = 'https://images.unsplash.com/photo-1534482421-64566f976cfa?auto=format&fit=crop&w=900&q=80'
where name = 'Bún chả Hà Nội';

update public.menu_items set name = 'Yuzu Soda', name_de = 'Yuzu-Soda', price = 69000,
  description = 'Yuzu, soda và shiso.', description_de = 'Yuzu, Soda und Shiso.',
  image_url = 'https://images.unsplash.com/photo-1544145945-f90425340c7e?auto=format&fit=crop&w=900&q=80'
where name = 'Cà phê sữa đá';
