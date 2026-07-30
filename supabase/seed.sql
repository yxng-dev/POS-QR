insert into public.restaurant_tables (number) values ('01'), ('02'), ('03'), ('04'), ('05'), ('06'), ('07'), ('08') on conflict do nothing;
insert into public.categories (id, name, sort_order) values
  ('10000000-0000-0000-0000-000000000001', 'Món đặc trưng', 1),
  ('10000000-0000-0000-0000-000000000002', 'Món chính', 2),
  ('10000000-0000-0000-0000-000000000003', 'Đồ uống', 3)
on conflict do nothing;
insert into public.menu_items (category_id, name, price, description, image_url) values
  ('10000000-0000-0000-0000-000000000001', 'Phở bò Mộc', 79000, 'Nước dùng ủ 12 giờ, bò tái, gầu mềm và rau thơm.', 'https://images.unsplash.com/photo-1582878826629-29b7ad1cdc43?auto=format&fit=crop&w=900&q=80'),
  ('10000000-0000-0000-0000-000000000001', 'Cơm gà nướng', 85000, 'Gà nướng sả, cơm lá dứa và rau củ theo mùa.', 'https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?auto=format&fit=crop&w=900&q=80'),
  ('10000000-0000-0000-0000-000000000002', 'Bún chả Hà Nội', 75000, 'Thịt nướng than, nước chấm chua ngọt và rau sống.', 'https://images.unsplash.com/photo-1529692236671-f1f6cf9683ba?auto=format&fit=crop&w=900&q=80'),
  ('10000000-0000-0000-0000-000000000003', 'Cà phê sữa đá', 39000, 'Cà phê rang đậm, sữa đặc và đá viên.', 'https://images.unsplash.com/photo-1592663527359-cf6642f54cff?auto=format&fit=crop&w=900&q=80');
