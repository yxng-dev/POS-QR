-- Replace the catalog with BA_BAO_MENU.docx (2026-09-25).
-- Preserve historical line-item names and prices, but remove links to deleted menu rows.
begin;

alter table public.categories add column if not exists archived_at timestamptz;
alter table public.menu_items
  add column if not exists archived_at timestamptz,
  add column if not exists sort_order integer not null default 9999,
  add column if not exists buffet_availability text not null default 'BOTH';
alter table public.menu_items drop constraint if exists menu_items_buffet_availability_check;
alter table public.menu_items add constraint menu_items_buffet_availability_check
  check (buffet_availability in ('BOTH', 'DINNER', 'HALF', 'NONE'));

create temporary table ba_bao_categories (
  id uuid primary key, name text not null, name_de text not null, sort_order integer not null
) on commit drop;
insert into ba_bao_categories values
  ('13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, 'Buffet · Sushi', 'Buffet · Sushi', 1),
  ('ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, 'Buffet · Món nóng', 'Buffet · Warme Gerichte', 2),
  ('ad2fd18b-8cc0-5d06-b5ff-338065c3502c'::uuid, 'Buffet · Tráng miệng', 'Buffet · Dessert', 3),
  ('6c314c62-6247-5869-8713-38ac90a84aae'::uuid, 'À la carte · Khai vị', 'À la carte · Vorspeisen & Tacos', 4),
  ('ce949dc4-0605-5f9a-aa32-8502460b012d'::uuid, 'À la carte · Món chính', 'À la carte · Hauptgerichte', 5),
  ('57acfd7e-a656-59c3-852a-19b6482f8fb8'::uuid, 'Signature Sushi', 'Signature Sushi', 6),
  ('24650025-8547-5ea0-ad1a-847e9d92f81d'::uuid, 'Sushi Set', 'Sushi-Menüs', 7),
  ('368779a4-5136-53da-9db4-f86eec63a278'::uuid, 'À la carte · Tráng miệng', 'À la carte · Desserts', 8),
  ('bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Nước & nước ngọt', 'Wasser · Softdrinks · Säfte', 9),
  ('04fd1585-e871-54c5-bbc8-e7112d4db3f9'::uuid, 'Lemonade', 'Hausgemachte Limonaden', 10),
  ('01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Cocktail & Spritz', 'Cocktails & Spritz', 11),
  ('cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Rượu mạnh & Longdrink', 'Spirituosen & Longdrinks', 12),
  ('6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Bia & rượu vang', 'Bier & Wein', 13),
  ('56d71129-29d5-5405-804a-8e5f5bd2745b'::uuid, 'Sake · Trà · Cà phê', 'Sake · Tee · Kaffee', 14);

create temporary table ba_bao_items (
  id uuid primary key, category_id uuid not null, name text not null, name_de text not null,
  price integer not null, description_de text, item_type text not null,
  kitchen_category text not null, buffet_availability text not null,
  included_in_buffet boolean not null, extra_price integer not null, sort_order integer not null
) on commit drop;
insert into ba_bao_items values
  ('f3793c85-130f-570a-bfcd-d28ccf995a83'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '100. Crispy Tofu Nigiri', '100. Crispy Tofu Nigiri', 230, 'knuspriger Tofu + Spicy Mayo', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 1),
  ('164d9fb2-4640-5b79-bc0d-cb6e9a12c17c'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '101. Avocado Nigiri', '101. Avocado Nigiri', 230, 'Avocado', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 2),
  ('c948a762-0fb8-55bb-9f07-35f542f1bdfe'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '102. Inari Nigiri', '102. Inari Nigiri', 230, 'Tofutasche', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 3),
  ('9d26100b-2a32-5a94-a21e-2c4e0ed8557b'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '103. Tamago Teriyaki Nigiri', '103. Tamago Teriyaki Nigiri', 230, 'Omelett', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 4),
  ('c7799432-e157-53bd-bcbc-f1d58296e7f7'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '104. Sake Nigiri', '104. Sake Nigiri', 230, 'Lachs', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 5),
  ('579afb99-4a83-56d9-b3e1-3c98dd67aa54'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '105. Maguro Nigiri', '105. Maguro Nigiri', 250, 'Thunfisch', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 6),
  ('49686478-0879-5de9-bfc8-981368498af5'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '106. Kani Aburi Nigiri', '106. Kani Aburi Nigiri', 240, 'Surimi flambiert + Spicy Mayo', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 7),
  ('2d520b5c-200d-5aec-a4d4-ccfbda49974b'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '107. Ebi Nigiri', '107. Ebi Nigiri', 230, 'Garnelen', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 8),
  ('70039a0f-f867-549d-9a41-9e5bdfc58791'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '108. Unagi Nigiri', '108. Unagi Nigiri', 250, 'Aal gegrillt', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 9),
  ('b0f463b8-9fdc-5361-b330-5378961126ea'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '109. Kani Cheese Nigiri', '109. Kani Cheese Nigiri', 230, 'Surimi + Frischkäse', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 10),
  ('e4cd9dec-5f29-5978-8d09-33c05d71dc16'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '110. Ika Nigiri', '110. Ika Nigiri', 230, 'Tintenfisch', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 11),
  ('773fb3cf-2fbe-531b-addb-8f33da3f3a38'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '111. Tako Nigiri', '111. Tako Nigiri', 230, 'Oktopus', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 12),
  ('cf7687dd-d608-5d0f-a60c-a2c7eec8fa90'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '112. Sake Aburi', '112. Sake Aburi', 270, 'Lachs flambiert', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 13),
  ('f8a205ec-5fd4-591f-8667-0cf38717dfc2'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '113. Maguro Aburi', '113. Maguro Aburi', 270, 'Thunfisch flambiert', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 14),
  ('30249a7e-b389-51a7-a88a-1245058eae6d'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '114. Crispy Sake Nigiri', '114. Crispy Sake Nigiri', 270, 'Frittierter Nigiri mit Lachs', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 15),
  ('b8c4961b-e42e-5e95-97a8-23765dc845e0'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '115. Crispy Tuna Nigiri', '115. Crispy Tuna Nigiri', 270, 'Frittierter Nigiri mit Thunfisch', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 16),
  ('f01fa477-06d7-5e89-ace4-63c1b5185053'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '116. Sake Philadelphia', '116. Sake Philadelphia', 270, 'Frischkäse mit Lachs', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 17),
  ('1342d07a-103a-5a50-8a5c-6c60f61d9e6f'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '117. Tori Teriyaki Nigiri', '117. Tori Teriyaki Nigiri', 250, 'dünnes Chicken + Teriyaki', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 18),
  ('41c344bc-cfb3-5006-b4af-11e8957ac638'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '119. Kappa Maki', '119. Kappa Maki', 350, 'Gurke', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 19),
  ('cee26e53-5995-5611-bd2b-fb0ffaab5a4f'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '120. Paprika Maki', '120. Paprika Maki', 350, 'Paprika', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 20),
  ('5755103c-07eb-57db-a122-7d652c163263'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '121. Avocado Maki', '121. Avocado Maki', 350, 'Avocado', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 21),
  ('0a968b8c-220c-5c7f-8bcc-1d3464bac6d9'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '122. Oshinko Maki', '122. Oshinko Maki', 350, 'eingelegter Rettich', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 22),
  ('3ffb5fd8-3b5c-536f-9944-66bebb88202f'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '123. Tamago Maki', '123. Tamago Maki', 350, 'Eieromelett', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 23),
  ('7b351975-9723-5057-97d8-f017761c5059'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '124. Tofu Teriyaki Maki', '124. Tofu Teriyaki Maki', 350, 'Knuspriger Tofu mit Teriyaki', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 24),
  ('63d879e4-4829-593d-b07d-1ab17e5619d0'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '125. Cheese Maki', '125. Cheese Maki', 350, 'Frischkäse Maki', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 25),
  ('29979a56-6dfd-51a5-a1a8-52726431ce27'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '126. Rote Avocado Maki', '126. Rote Avocado Maki', 390, 'Rote-Bete-Sushireis · Avocado', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 26),
  ('c292863b-1f28-5ae0-a1d0-a4ac49ed34eb'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '127. Rote Gurken Maki', '127. Rote Gurken Maki', 350, 'Rote-Bete-Sushireis · Gurke', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 27),
  ('54f429aa-2072-5970-b874-a61b331cee0c'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '128. Kani Maki', '128. Kani Maki', 410, 'Surimi', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 28),
  ('097525e6-f670-5c16-b01c-9d4c2ddabcdf'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '129. Sake Maki', '129. Sake Maki', 410, 'Lachs', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 29),
  ('72a7b6d6-0aa6-544e-be7e-6cb7a2a37a5d'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '130. Tuna Maki', '130. Tuna Maki', 410, 'Thunfischcreme', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 30),
  ('cf834419-b6ae-5dbb-be16-c40ca569ec4a'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '131. Ebi Maki', '131. Ebi Maki', 410, 'Garnelen', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 31),
  ('82d915dd-0271-522c-ab03-9d76126f9ad1'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '132. Avocado-Lachs Maki', '132. Avocado-Lachs Maki', 410, 'Avocado und Lachs', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 32),
  ('b75c019a-529c-569f-a49b-6d05b2709094'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '133. Tekka Maki', '133. Tekka Maki', 410, 'Thunfisch', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 33),
  ('781a10da-abc1-58f1-b604-810508e8a42d'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '134. Tori Maki', '134. Tori Maki', 390, 'Hühnerfleisch', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 34),
  ('96690bc6-774c-5276-b8f2-a7eed2ae4f97'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '135. Fitness Roll', '135. Fitness Roll', 430, 'Avocado & Gurke und Salat mit Sesam', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 35),
  ('cfca4d29-7ce3-5b53-8220-e343150ddb3e'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '136. Rucola Roll', '136. Rucola Roll', 430, 'Gurke, Paprika & Frischkäse mit Rucola- Mantel', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 36),
  ('b587a5d3-aaef-5145-9a64-053a0fde7019'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '137. Rote Veggie Uramaki', '137. Rote Veggie Uramaki', 430, 'Rote-Bete-Sushireis · Avocado · Gurke · Frischkäse', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 37),
  ('4dc04604-cab1-52f3-9d7e-0adf4e25e41b'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '138. Avocado Extreme Roll', '138. Avocado Extreme Roll', 650, 'Gurke, Paprika mit Avocado umrollt', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 38),
  ('63269b52-eefd-5914-81fe-260cde55f9ee'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '139. Vegan Crunchy Tofu Roll', '139. Vegan Crunchy Tofu Roll', 450, 'Crispy Tofu, Gurke, gerösteten Zwiebeln', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 39),
  ('df662af9-830e-55b3-837c-29481e59f97d'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '140. California Roll', '140. California Roll', 430, 'Surimi & Avocado mit Massago', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 40),
  ('feaa8047-d911-59d6-9100-7ff7f2020116'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '141. Sake Avocado Roll', '141. Sake Avocado Roll', 430, 'Lachs & Avocado mit Massago', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 41),
  ('8b3cf09c-6a37-5f0f-9518-1a4ecda7f7f0'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '142. Tuna California Roll', '142. Tuna California Roll', 430, 'Thunfischcreme & Gurke mit Sesam', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 42),
  ('685c1c25-81a9-5724-b2af-37e7abc27c2e'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '143. Salmon Skin Roll', '143. Salmon Skin Roll', 430, 'Lachs gekocht mit gerösteten Zwiebeln', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 43),
  ('dda828c2-67fe-53ac-87dc-1be3809938f4'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '144. Wild Fish Roll', '144. Wild Fish Roll', 450, 'Lachs & Thunfisch mit Sesam', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 44),
  ('5dc73dcc-4fbd-544b-b0ac-8c826e351f34'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '145. Ebi Avocado Roll', '145. Ebi Avocado Roll', 450, 'Garnelen & Avocado mit Sesam', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 45),
  ('426fe0e9-e982-5386-a12f-d7622f12ec20'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '146. Ebi Tempura Roll', '146. Ebi Tempura Roll', 450, 'Frittierte Garnelen & Gurke mit Sesam', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 46),
  ('b45e60bd-26b0-5b5b-9d68-112de5da7ad4'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '147. Ebi Cheese Chili Roll', '147. Ebi Cheese Chili Roll', 450, 'Garnelen Tempura & Frischkäse mit Chili', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 47),
  ('e2d26e19-5842-5e76-b360-5b968b58a54c'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '148. Sake Cheese Roll', '148. Sake Cheese Roll', 450, 'Lachs, Gurke & Frischkäse mit gerösteten Zwiebeln', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 48),
  ('130c40fe-e9dd-57b0-8c61-22ac2d4dcfe3'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '149. Onion Sprout Roll', '149. Onion Sprout Roll', 450, 'Garnelen & Frischkäse und Zwiebelsprossen', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 49),
  ('176f5a87-aaf7-57af-a847-8bafd2e2d52d'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '150. Sake Extreme Roll', '150. Sake Extreme Roll', 650, 'Surimi, Avocado mit Lachs umrollt', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 50),
  ('fde3c99c-8edd-5167-9247-8286f6d70b2b'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '151. Maguro Extreme Roll', '151. Maguro Extreme Roll', 700, 'Surimi, Avocado mit Thunfisch umrollt', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 51),
  ('78ab77c9-b361-52d0-8c88-18518c699b41'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '152. Ebi Extreme Roll', '152. Ebi Extreme Roll', 700, 'Surimi, Avocado mit Garnelen umrollt', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 52),
  ('ee213eab-1365-56ac-a2ee-889498617467'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '153. Rote Salmon Roll', '153. Rote Salmon Roll', 490, 'Rote-Bete-Sushireis · Lachs · Avocado · Frischkäse', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 53),
  ('657622d8-c20f-59fb-9b20-51ea96e009ac'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '154. Salmon kiss Chili', '154. Salmon kiss Chili', 420, 'Lachs, Frischkäse und Chili', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 54),
  ('eecceb6f-6bac-5fb8-8af1-531573543e5d'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '155. Tuna kiss Chili', '155. Tuna kiss Chili', 490, 'Thunfisch, Frischkäse und Chili', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 55),
  ('a7ee5e2b-81f8-5bd9-80f3-46468fcb1638'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '156. Tori Roll', '156. Tori Roll', 430, 'Frittiertes Huhn & Salat mit Sesam', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 56),
  ('1689a0ac-284d-5eb4-baac-3567fce6e436'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '157. Crunchy Maki', '157. Crunchy Maki', 450, 'verschiedene Sorten', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 57),
  ('b756a98a-30c9-5eed-b86b-bb5f4fd31104'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '158. Goma Wakame Gunkan', '158. Goma Wakame Gunkan', 250, 'Grüner Seetang', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 58),
  ('eebc30f5-a1b8-5731-8fb0-c7a60a832176'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '159. Fresh Cheese Gunkan', '159. Fresh Cheese Gunkan', 300, 'Frischkäse Avocado in Gurkenstreifen umgewickelt', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 59),
  ('59b371a9-9f5b-5934-a8ac-4915e4f6735d'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '160. Tuna Gunkan', '160. Tuna Gunkan', 270, 'Thunfischcreme', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 60),
  ('f6d74837-9d23-50f7-901e-c747046dfa88'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '161. Spicy Tuna Gunkan', '161. Spicy Tuna Gunkan', 270, 'Scharfer Thunfisch', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 61),
  ('0f7e1588-2b1a-5b2c-a59f-d7c4b6abfec3'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '162. Spicy Sake Gunkan', '162. Spicy Sake Gunkan', 270, 'Scharfer Lachs', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 62),
  ('7ee86363-22bb-5d78-a733-d0a3aeca57fe'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '163. Tobiko Gunkan', '163. Tobiko Gunkan', 270, 'Fischrogen', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 63),
  ('24448bc2-9d5a-5345-ad69-6cfa2d18a73f'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '164. Ikura Gunkan', '164. Ikura Gunkan', 300, 'Lachskaviar', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 64),
  ('7b05f3ab-0c7c-5f11-88dd-d07f56053005'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '165. Spicy Tuna Gunkan', '165. Spicy Tuna Gunkan', 300, 'Scharfer Thunfisch in Gurkenstreifen umgewickelt', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 65),
  ('4294a904-044e-5067-83db-473742e88c73'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '166. Spicy Sake Gunkan', '166. Spicy Sake Gunkan', 300, 'Scharfer Lachs in Gurkenstreifen umgewickelt', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 66),
  ('55fb8d2c-81fb-56b9-af57-fc19853b9c4b'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '167. Mix Gunkan', '167. Mix Gunkan', 300, 'Lachs, Thunfisch in Gurkenstreifen umgewickelt', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 67),
  ('f476b8cc-f65a-5d81-94e5-2c64b1998e50'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '168. Spicy Tuna Spezial', '168. Spicy Tuna Spezial', 330, 'Scharfer Thunfisch in Thunfischstreifen umgewickelt', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 68),
  ('8acbad46-b967-5704-991e-27baa19fa81a'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '169. Spicy Sake Spezial', '169. Spicy Sake Spezial', 330, 'Scharfer Lachs in Lachsstreifen umgewickelt', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 69),
  ('86de73fe-4028-500d-b8b2-e570551c0161'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '170. Ikura Spezial', '170. Ikura Spezial', 330, 'Lachskaviar in Lachsstreifen umgewickelt', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 70),
  ('1cd2026e-c429-5f56-92b6-49719cb2bb79'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '171. Fresh Cheese Spezial', '171. Fresh Cheese Spezial', 330, 'Frischkäse in Lachsstreifen umgewickelt', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 71),
  ('b5a046d8-3c11-5ff9-947c-1e7cc964e67f'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '172. Veggie Temaki', '172. Veggie Temaki', 450, 'Avocado, Gurke, Paprika & Salat', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 72),
  ('6da32322-22ef-5071-acda-83cfe9bf2ba1'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '173. California Temaki', '173. California Temaki', 450, 'Surimi, Avocado & Salat', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 73),
  ('d34a4e68-9de2-5e50-87ef-c462bd9333a6'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '174. Sake Temaki', '174. Sake Temaki', 450, 'Lachs, Avocado & Salat', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 74),
  ('04f2cea5-f328-5a89-b525-af1271edb5bc'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '175. Maguro Temaki', '175. Maguro Temaki', 450, 'Thunfisch, Avocado & Salat', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 75),
  ('c1cdb882-0711-5f02-aacc-7093b616fcd5'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '176. Ebi Temaki', '176. Ebi Temaki', 450, 'Garnelen, Avocado & Salat', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 76),
  ('9dee4df2-89a6-5baa-8dbd-72ee585af01e'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '177. Sake Sashimi', '177. Sake Sashimi', 1000, 'Lachs, 4 Scheiben', 'FOOD', 'KITCHEN', 'HALF', false, 500, 77),
  ('0a95fea7-9ef4-5cc6-bead-8c43bf13902c'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '178. Maguro Sashimi', '178. Maguro Sashimi', 1200, 'Thunfisch, 4 Scheiben', 'FOOD', 'KITCHEN', 'HALF', false, 600, 78),
  ('dae03936-adaa-56a3-a7f1-a90e79d29560'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '179. Sashimi Mix', '179. Sashimi Mix', 1400, 'Lachs, Thunfisch, Garnelen; je 2 Scheiben', 'FOOD', 'KITCHEN', 'HALF', false, 700, 79),
  ('d55c38fc-9384-51a3-a544-4a4aecd83261'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '180. Sashimi Salmon Tataki', '180. Sashimi Salmon Tataki', 1200, 'leicht gegrillter Lachs, 4 Scheiben', 'FOOD', 'KITCHEN', 'HALF', false, 600, 80),
  ('778d3933-643b-5086-8ce3-d7c95b1be208'::uuid, '13e15828-dbf3-54e5-8e62-13950be7f24b'::uuid, '181. Sashimi Tuna Tataki', '181. Sashimi Tuna Tataki', 1400, 'leicht gegrillter Thunfisch, 4 Scheiben', 'FOOD', 'KITCHEN', 'HALF', false, 700, 81),
  ('69cf2c9e-d2d1-55c3-8cdc-2a3e325ce9a0'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '182. Miso Soup', '182. Miso Soup', 400, 'Sojabohnenpaste mit Tofu & Seetang', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 1),
  ('5deb3fc4-d5da-52ce-98d2-01a94d846daa'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '183. Goma Wakame', '183. Goma Wakame', 400, 'Grüner Algensalat', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 2),
  ('95b12936-a7ef-5e9e-abd5-815a3cd39066'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '184. Kimchi', '184. Kimchi', 400, 'scharf eingelegter Chinakohl', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 3),
  ('a084ca05-0039-5e17-b9dd-ac6505b36354'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '185. Avocado Salat', '185. Avocado Salat', 400, 'Salat mit Avocado', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 4),
  ('5dec3782-438f-59e5-a32c-11672b7dbde5'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '186. Edamame', '186. Edamame', 400, 'Grüne junge Sojabohnen', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 5),
  ('6b9cc318-b5c0-506f-bffa-79617defc2bc'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '187. Kyuri Tsukemono', '187. Kyuri Tsukemono', 400, 'eingelegter Gurkensalat', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 6),
  ('fc7cd51f-0ff3-5818-83d5-9d6b51dafc10'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '188. Meshi Yaki', '188. Meshi Yaki', 500, 'Gebratener Reis mit Erbsen und Karotten', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 7),
  ('43cde995-bb00-5024-ab8e-a897be71f676'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '189. Soba Yaki', '189. Soba Yaki', 500, 'Gebratene Nudeln mit Gemüse', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 8),
  ('90e01a84-cdf9-52e5-b702-f3edc67fe781'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '190. Udon Yaki', '190. Udon Yaki', 600, 'Gebratene Udon', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 9),
  ('251380fd-9c0c-5fb0-ab2a-a61b597d8e62'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '191. Gohan', '191. Gohan', 200, 'Reis', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 10),
  ('4bccb93b-3917-5b3e-8cc9-a2b217dd9dbe'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '192. Soporose Salat', '192. Soporose Salat', 200, 'Salat mit Sojaprossen + Sesam', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 11),
  ('af5de2e7-136e-51bc-9f92-083a96650a67'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '193. Curry Tofu', '193. Curry Tofu', 600, 'Curry mit Gemüse, Tofu', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 12),
  ('b13b9277-9173-52b8-a18b-878ef1b6f78f'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '194. Glasnudelsalat', '194. Glasnudelsalat', 490, 'Glasnudelsalat mit Limetten dressing,erdnuss,koriander', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 13),
  ('28fab2fc-b418-5e26-8169-6d4c5fb6e90e'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '195. Sashimi Salat', '195. Sashimi Salat', 600, 'Sashimi', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 14),
  ('8b5e860f-2526-5a1f-946b-4b7c1b2acd39'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '196. Unagi Don', '196. Unagi Don', 700, 'Aal gegrillt mit Reis', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 15),
  ('f13f69bb-37c2-5cb6-ae69-68c1fe247198'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '197. Oktopus Salat', '197. Oktopus Salat', 600, 'Oktopus', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 16),
  ('5a2b9f60-fb0e-5446-b9c7-a70d020dea36'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '198. Tori Salat', '198. Tori Salat', 500, 'Hühnerfleisch', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 17),
  ('26968062-5cc5-5077-be27-8863f78315e6'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '199. Pho Beef', '199. Pho Beef', 600, 'Vietnamesische Pho mit Rind', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 18),
  ('2be16551-50ef-56eb-bb83-45d694c32dba'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '201. Mini Springroll', '201. Mini Springroll', 350, 'Gefüllt mit versch. Gemüse (6 Stück)', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 19),
  ('2785624e-f23b-527b-81a9-97c327511dc2'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '202. Veggie Gyoza', '202. Veggie Gyoza', 500, 'Frittierte Teigtaschen mit Gemüse- LauchFüllung (6 Stück)', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 20),
  ('37cfbf81-3521-5280-aa7f-fe3b5c1e1de2'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '203. Mushroom Yaki', '203. Mushroom Yaki', 500, 'Gegrillte Pilze', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 21),
  ('89feaa06-e6f5-56a7-9912-7d5a86fb9e28'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '204. Mushrooms Yaki', '204. Mushrooms Yaki', 400, 'Champignons', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 22),
  ('c914a016-b2c6-5528-9efa-9af6e51fc8c8'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '205. Sweet potato Fry', '205. Sweet potato Fry', 450, 'Süßkartoffel Pommes', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 23),
  ('52065b02-5932-52bd-a37d-959de996be29'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '206. Veggie Tempura', '206. Veggie Tempura', 400, 'Gemüse Tempura', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 24),
  ('8c41a664-e18a-5302-a424-30791779a00d'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '207. Tofu Cubes', '207. Tofu Cubes', 400, 'Knusprige Tofuwürfel mit Teriyaki sesan', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 25),
  ('a9ec4194-c554-5abc-bec3-722796e0ca34'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '208. Gegrillte Zucchini', '208. Gegrillte Zucchini', 400, 'Gegrillte Zucchini', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 26),
  ('cfef7c92-1a41-5729-bb44-18d6eca0a2f1'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '209. Yaki Gemüse', '209. Yaki Gemüse', 350, 'gebratenes Gemüse', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 27),
  ('842b3774-1cf7-5e93-9c04-c63a9eb96c69'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '210. Ika Tempura', '210. Ika Tempura', 600, 'Frittierte Tintenfischringe (6 Stück)', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 28),
  ('7c8eb04d-c127-5622-a414-b19ab0a3ea9a'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '211. Sake Yaki', '211. Sake Yaki', 600, 'Lachs vom Teppangrill (2 Stück)', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 29),
  ('861247a9-f83c-5440-9a41-a5765171a535'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '212. Krupuk', '212. Krupuk', 250, 'Krabbenchips', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 30),
  ('45109bec-99a7-5fa8-9b0d-971abce3a006'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '213. Crab', '213. Crab', 400, 'Panierte Krabben (2 Stück)', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 31),
  ('daa6b3a3-40c8-5749-9b68-137c2259d637'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '214. Ebi Korokke', '214. Ebi Korokke', 400, 'Garnelen Krokette (2 Stück)', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 32),
  ('592010e4-9c06-5d44-b80f-fe2183405b15'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '215. Ebi Tempura', '215. Ebi Tempura', 400, 'Panierte Garnelen (2 Stück)', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 33),
  ('32ec0f48-f67b-5d39-a85d-537c7ec84847'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '216. Yaki Mussels', '216. Yaki Mussels', 400, 'Grünschalmuscheln gegrillt (2 Stück)', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 34),
  ('d2599fe3-9372-5b13-be9a-15bed3f97956'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '217. Ebi Yaki', '217. Ebi Yaki', 600, 'Gambas gegrillt, ohne Kopf mit Schale (4 Stück)', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 35),
  ('0664bfb7-27c5-58db-92b3-03a583c711c4'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '218. Ebi Yaki', '218. Ebi Yaki', 500, 'Riesengarnelen gegrillt, mit Kopf mit Schale (2 Stück)', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 36),
  ('5173387e-f9ad-5daa-998b-c894a0f5aefe'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '219. Ebi Kushi', '219. Ebi Kushi', 600, 'gegrillte Garnelenspieße (2 Stück)', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 37),
  ('f9b85c79-be83-530c-ba44-88104cf2b81c'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '220. Hotategai Kushi', '220. Hotategai Kushi', 800, 'Jakobsmuscheln gegrillt (2 Stück)', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 38),
  ('8a4dbd07-aec1-5028-8ab3-423d84ac968f'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '221. Tuna Kushi', '221. Tuna Kushi', 400, 'Thunfischspieß (1 Stück)', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 39),
  ('caf47614-9141-537e-b222-f7aa41738625'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '222. Gegrillte Rotbarschfilet', '222. Gegrillte Rotbarschfilet', 600, '(2 Stück)', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 40),
  ('c259a6c1-8f43-5334-b06b-e218e5a2c431'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '223. Heilbutt Gegrillt', '223. Heilbutt Gegrillt', 600, '(2 Stück)', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 41),
  ('f2a4b3ad-2c8f-5fdc-9100-2590f318a4fe'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '224. Gyoza Tori', '224. Gyoza Tori', 600, 'Frittierte Teigtaschen mit Hühnerfleisch (6 Stück)', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 42),
  ('48ceaac6-b2dc-51ca-a8c0-30ad82f24f26'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '225. Goma Teba', '225. Goma Teba', 400, 'Frittierte Hähnchenflügel (2 Stück)', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 43),
  ('516a3e46-d23c-5e95-a857-111f899d65e4'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '226. Panko Chicken', '226. Panko Chicken', 550, 'Frittierte Hähnchenstreifen (6 Stück)', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 44),
  ('c37df727-3511-5015-ae8f-4f492cf47f3d'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '227. Chicken Balls', '227. Chicken Balls', 600, 'Hähnchenkeulenstücke (6 Stück)', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 45),
  ('6a5b42ba-c1c1-5045-bf78-0163d9c4a971'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '228. Spare Ribs', '228. Spare Ribs', 400, 'Rippchen (2 Stück)', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 46),
  ('402bfcaa-ebd4-5606-8dd9-95b28298bbf4'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '229. Nem Ha Noi', '229. Nem Ha Noi', 250, 'Springroll mit Hähnchen Füllung (1 Stück)', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 47),
  ('79aacc14-1702-56c0-8a51-927a1d12cd0e'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '230. Ahiru No Karaage', '230. Ahiru No Karaage', 600, 'Ente knusprig gebacken', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 48),
  ('610e1e1b-fc62-5faa-9df4-bca56c67e5b4'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '231. Gyu Hirenku', '231. Gyu Hirenku', 600, 'Rinderfilet gegrillt', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 49),
  ('6d79e852-dc0c-5440-9391-116a0f5cf517'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '232. Chicken Nuggets', '232. Chicken Nuggets', 400, '4 Stück', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 50),
  ('2d3d226d-2a51-5ecb-9c1f-7339b9a30658'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '233. Sweet & Sour Pork', '233. Sweet & Sour Pork', 600, 'Knusprige Pork Wurfel mit Süß sauer sauce', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 51),
  ('8cfc169a-7936-5f9f-9ce9-c9da221cc216'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '234. Kohitsuji', '234. Kohitsuji', 400, 'Lammkotelett gegrillt (1 Stück)', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 52),
  ('55535543-f1ba-537e-9bb2-6a1e16e244cc'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '235. Yaki Tori', '235. Yaki Tori', 350, 'gegrillte Hähnchenspieße (1 Stück)', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 53),
  ('c5f37c98-421b-5f10-8936-b928e8e0cbbf'::uuid, 'ffb0c1a2-75f4-59e3-a4a5-8e2be5cc9b43'::uuid, '236. Gyu Hireniku Kushi', '236. Gyu Hireniku Kushi', 400, 'Rinderfiletspieß gegrillt (1 Stück)', 'FOOD', 'KITCHEN', 'DINNER', true, 0, 54),
  ('c72c4d09-86cc-5ee5-a66a-f0b7308f6b48'::uuid, 'ad2fd18b-8cc0-5d06-b5ff-338065c3502c'::uuid, '239. Fried Banane', '239. Fried Banane', 400, '(2 Stück)', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 1),
  ('aa4bd14f-8edb-517b-a3a5-49a006cd9ff0'::uuid, 'ad2fd18b-8cc0-5d06-b5ff-338065c3502c'::uuid, '240. Kokosball', '240. Kokosball', 400, '(2 Stück)', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 2),
  ('f68344ac-b710-575b-a29c-30092e4d17a8'::uuid, 'ad2fd18b-8cc0-5d06-b5ff-338065c3502c'::uuid, '241. Sesambällchen', '241. Sesambällchen', 400, '(2 Stück)', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 3),
  ('f03d46ec-31c9-5c2b-97ff-56f6dcd4a5cb'::uuid, 'ad2fd18b-8cc0-5d06-b5ff-338065c3502c'::uuid, '242. Bananenrolle', '242. Bananenrolle', 400, 'Banane mit sushi reis und Schokoladensoße', 'FOOD', 'KITCHEN', 'BOTH', true, 0, 4),
  ('63fcfb6a-ad44-586f-b7ce-638e8eabdb52'::uuid, 'ad2fd18b-8cc0-5d06-b5ff-338065c3502c'::uuid, '243. Schokoladeneis', '243. Schokoladeneis', 200, null, 'FOOD', 'KITCHEN', 'BOTH', true, 0, 5),
  ('bd009030-5912-5be9-9b2a-d2f3b0d3b10c'::uuid, 'ad2fd18b-8cc0-5d06-b5ff-338065c3502c'::uuid, '244. Vanilleeis', '244. Vanilleeis', 200, null, 'FOOD', 'KITCHEN', 'BOTH', true, 0, 6),
  ('feb5b5ac-5e92-53f3-b8a8-bd70b2c60ea9'::uuid, '6c314c62-6247-5869-8713-38ac90a84aae'::uuid, '1. Crispy lotus root', '1. Crispy lotus root', 850, '🌱 Knusprige Lotuswurzel · vegane Yuzu Mayo · Sesam · Frühlingszwiebel · Chili Crispy lotus root · vegan yuzu mayonnaise · sesame · spring onion · chili 🌱 Vegan', 'FOOD', 'KITCHEN', 'NONE', false, 850, 1),
  ('f33245a1-7ce6-5677-9739-07ce2ecf3869'::uuid, '6c314c62-6247-5869-8713-38ac90a84aae'::uuid, '2. CRISPY TOFU CUBES', '2. CRISPY TOFU CUBES', 950, 'Knusprige Tofuwürfel · Guacamole · Yuzu Vegan Mayo · Sesam · Frühlingszwiebel · Chili Crispy tofu cubes · guacamole · yuzu vegan mayo · sesame · spring onion · chili', 'FOOD', 'KITCHEN', 'NONE', false, 950, 2),
  ('2c6b1fce-1cc5-5a86-ba11-9c154ffef131'::uuid, '6c314c62-6247-5869-8713-38ac90a84aae'::uuid, '3. BEEF TATAKI', '3. BEEF TATAKI', 1390, 'Kurz angebratenes Rind · Ponzu · Knoblauchchips · Chili · Koriander Seared beef · ponzu · garlic chips · chili · coriander', 'FOOD', 'KITCHEN', 'NONE', false, 1390, 3),
  ('472ffe32-ba0b-5b98-97af-b82113e97083'::uuid, '6c314c62-6247-5869-8713-38ac90a84aae'::uuid, '4. SCALLOP TERIYAKI', '4. SCALLOP TERIYAKI', 1490, 'Gebratene Jakobsmuscheln · Wakame · Teriyaki · Sesam · Chiliöl Seared scallops · wakame · teriyaki · sesame · chili oil', 'FOOD', 'KITCHEN', 'NONE', false, 1490, 4),
  ('ffc27f2d-e992-5a7e-9c0d-78a609b2f4dd'::uuid, '6c314c62-6247-5869-8713-38ac90a84aae'::uuid, '5. CRISPY SOFT SHELL CRAB', '5. CRISPY SOFT SHELL CRAB', 1490, 'Knusprige Softshell-Krabbe · Wasabi-Mayonnaise · Mango-Chili-Salsa Crispy soft shell crab · wasabi mayo · mango chili salsa', 'FOOD', 'KITCHEN', 'NONE', false, 1490, 5),
  ('83bfe47a-34cb-573d-a612-4a6e92756a07'::uuid, '6c314c62-6247-5869-8713-38ac90a84aae'::uuid, '6. SALMON PONZU TACO', '6. SALMON PONZU TACO', 1290, '2 Stück Lachs · Ponzu · Edamame · Nori · Sesam Salmon · ponzu · edamame · nori · sesame', 'FOOD', 'KITCHEN', 'NONE', false, 1290, 6),
  ('6a203547-bb23-5ea3-93fa-669465e44fa9'::uuid, '6c314c62-6247-5869-8713-38ac90a84aae'::uuid, '7. CHILI CHICKEN TACO', '7. CHILI CHICKEN TACO', 1190, '2 Stück Hähnchen · Chili Mayo · Gurke · Kresse · Sesam Chicken · chili mayo · cucumber · cress · sesame', 'FOOD', 'KITCHEN', 'NONE', false, 1190, 7),
  ('3b2321d0-e8eb-572b-80df-93bd9edfe115'::uuid, '6c314c62-6247-5869-8713-38ac90a84aae'::uuid, '8. BEEF KIMCHI TACO', '8. BEEF KIMCHI TACO', 1290, '2 Stück Rind · Teriyaki · Kimchi · Gurke · Sesam Beef · teriyaki · kimchi · cucumber · sesame', 'FOOD', 'KITCHEN', 'NONE', false, 1290, 8),
  ('d388b2ba-5f6c-50fc-a282-dbdb98c79ebb'::uuid, '6c314c62-6247-5869-8713-38ac90a84aae'::uuid, '9. TACO MIX', '9. TACO MIX', 1890, '3 Stück · je 1 Salmon Ponzu, Chili Chicken & Beef Kimchi 3 pieces · one of each', 'FOOD', 'KITCHEN', 'NONE', false, 1890, 9),
  ('d008ef0e-e4f7-504c-a01e-8802203e5488'::uuid, 'ce949dc4-0605-5f9a-aa32-8502460b012d'::uuid, '10. CASHEW DUCK SIGNATURE', '10. CASHEW DUCK SIGNATURE', 2290, 'Gegrillte Entebrustfilet · Pak Choi · saisonales Gemüse · Cachew · Jasminreis · hausgemachte Hoisin-Sauce Grilled duck · pak choi · seasonal vegetables · cachew · jasmine rice · homemade hoisin sauce', 'FOOD', 'KITCHEN', 'NONE', false, 2290, 1),
  ('6dd90f03-e9c6-5ab9-9f9f-9c7777e48ae9'::uuid, 'ce949dc4-0605-5f9a-aa32-8502460b012d'::uuid, '11. BÒ LÚC LẮC · SIZZLING BEEF 🌶', '11. BÒ LÚC LẮC · SIZZLING BEEF 🌶', 2590, 'Rinderwürfel auf heißer Gusseisenplatte · Paprika · rote Zwiebel · Frühlingszwiebel · schwarzer Pfeffer · Knoblauch-Soja-Sauce · Limette · Jasminreis Vietnamese sizzling beef cubes · bell pepper · red onion · spring onion · black pepper · garlic soy sauce · lime · jasmine rice Ba Bao Signature', 'FOOD', 'KITCHEN', 'NONE', false, 2590, 2),
  ('2588242c-2107-54d9-85f2-a55f0a18efa2'::uuid, 'ce949dc4-0605-5f9a-aa32-8502460b012d'::uuid, '12. CHICKEN YAKITORI', '12. CHICKEN YAKITORI', 1990, 'Gegrilltes Hähnchen · Teriyaki-Sauce · Gemüse · Sesam · Jasminreis Grilled chicken · teriyaki · vegetables · sesame · jasmine rice', 'FOOD', 'KITCHEN', 'NONE', false, 1990, 3),
  ('91c224a1-6209-5f56-89bf-73d929bdc8b0'::uuid, 'ce949dc4-0605-5f9a-aa32-8502460b012d'::uuid, '13. SCALLOP & PRAWN TEPPAN', '13. SCALLOP & PRAWN TEPPAN', 2790, 'Jakobsmuscheln · Riesengarnelen · Pak Choi · Gemüse · Yuzu-Butter · Jasminreis Scallops · king prawns · pak choi · vegetables · yuzu butter · jasmine rice', 'FOOD', 'KITCHEN', 'NONE', false, 2790, 4),
  ('525bfb9c-63b5-5522-a7dc-3227036db7cd'::uuid, 'ce949dc4-0605-5f9a-aa32-8502460b012d'::uuid, '14. SALMON TERIYAKI', '14. SALMON TERIYAKI', 2490, 'Gegrilltes Lachsfilet · Teriyaki-Glasur · Pak Choi · Edamame · Jasminreis Grilled salmon fillet · teriyaki glaze · pak choi · edamame · jasmine rice', 'FOOD', 'KITCHEN', 'NONE', false, 2490, 5),
  ('12e7866d-77de-5e7a-9332-a5cec9be8cc8'::uuid, 'ce949dc4-0605-5f9a-aa32-8502460b012d'::uuid, '15. UMAMI CHICKEN RAMEN 🌶', '15. UMAMI CHICKEN RAMEN 🌶', 1990, 'Hähnchen · Ramen-Nudeln · cremige Curry-Erdnussbrühe · Pak Choi · Frühlingszwiebel · Chiliöl Chicken · ramen noodles · creamy curry peanut broth · pak choi · spring onion · chili oil', 'FOOD', 'KITCHEN', 'NONE', false, 1990, 6),
  ('e059fdfe-2777-57e0-a973-b2c3a492c7e2'::uuid, 'ce949dc4-0605-5f9a-aa32-8502460b012d'::uuid, '16. SESAME CRUSTED TUNA 🌶', '16. SESAME CRUSTED TUNA 🌶', 2690, 'Thunfisch im Sesammantel · Pak Choi · Edamame · Yuzu-Ponzu · Chiliöl · Jasminreis Sesame-crusted tuna · pak choi · edamame · yuzu ponzu · chili oil · jasmine rice Chef''s Recommendation', 'FOOD', 'KITCHEN', 'NONE', false, 2690, 7),
  ('85d957f5-15d8-554c-abce-c6a31631093d'::uuid, 'ce949dc4-0605-5f9a-aa32-8502460b012d'::uuid, '17. BEEF TENDERLOIN TEPPAN', '17. BEEF TENDERLOIN TEPPAN', 2990, 'Rinderfilet vom Teppan · Pfeffer-Teriyaki-Sauce · Gemüse · Knoblauchreis Teppan-grilled beef tenderloin · pepper teriyaki sauce · vegetables · garlic rice', 'FOOD', 'KITCHEN', 'NONE', false, 2990, 8),
  ('769d997c-898e-5d5c-afd0-ab70a9dd3895'::uuid, '57acfd7e-a656-59c3-852a-19b6482f8fb8'::uuid, '20. SPICY SALMON DRAGON', '20. SPICY SALMON DRAGON', 1490, 'Innen: Tempura-Garnele · Gurke Top: Avocado-Mantel · Spicy Lachstatar · Sesam · Chili Mayo Inside: tempura prawn · cucumber Top: avocado wrap · spicy salmon tartare · sesame · chili mayo', 'FOOD', 'KITCHEN', 'NONE', false, 1490, 1),
  ('131ecfe2-8a0c-5b80-8a3a-100557845465'::uuid, '57acfd7e-a656-59c3-852a-19b6482f8fb8'::uuid, '21. SPICY TUNA ROLL', '21. SPICY TUNA ROLL', 1590, 'Innen: Garnele · Avocado Top: Thunfischmantel · Sesam · Chili Mayo Inside: prawn · avocado Top: tuna wrap · sesame · chili mayo 8 Stück · 8 pieces', 'FOOD', 'KITCHEN', 'NONE', false, 1590, 2),
  ('47063e8c-576e-545a-9eb7-4de673e1d640'::uuid, '57acfd7e-a656-59c3-852a-19b6482f8fb8'::uuid, '22. SURF & TURF ROLL', '22. SURF & TURF ROLL', 1690, 'Tempura Garnele · Avocado · flambiertes Rind · Teriyaki · Spicy Mayo Tempura prawn · avocado · torched beef · teriyaki · spicy mayonnaise 8 Stück · 8 pieces', 'FOOD', 'KITCHEN', 'NONE', false, 1690, 3),
  ('55cb65f4-db34-5af9-8102-c72e20764114'::uuid, '57acfd7e-a656-59c3-852a-19b6482f8fb8'::uuid, '25. CRUNCHY SALMON', '25. CRUNCHY SALMON', 1290, 'Lachs · Avocado · Gurke · Tempura Mantel · Spicy Mayo · Teriyaki · Sesam Salmon · avocado · cucumber · tempura crunch · spicy mayo · teriyaki · sesame 6 Stück · 6 pieces', 'FOOD', 'KITCHEN', 'NONE', false, 1290, 4),
  ('fcb72c50-364b-5552-9ec9-30dcd3bf9eb4'::uuid, '57acfd7e-a656-59c3-852a-19b6482f8fb8'::uuid, '26. CRUNCHY CHICKEN', '26. CRUNCHY CHICKEN', 1190, 'Knuspriges Hähnchen · Avocado · Gurke · Tempura Mantel · Chili Mayo · Teriyaki Crispy chicken · avocado · cucumber · tempura crunch · chili mayo · teriyaki 6 Stück · 6 pieces', 'FOOD', 'KITCHEN', 'NONE', false, 1190, 5),
  ('0bdce102-234c-55f6-a638-97973182999d'::uuid, '57acfd7e-a656-59c3-852a-19b6482f8fb8'::uuid, '27. CRUNCHY EBI', '27. CRUNCHY EBI', 1390, 'Tempura-Garnele · Avocado · Gurke · Tempura Mantel · Spicy Mayo · Teriyaki · Sesam Tempura prawn · avocado · cucumber · tempura crunch · spicy mayo · teriyaki · sesame 6 Stück · 6 pieces', 'FOOD', 'KITCHEN', 'NONE', false, 1390, 6),
  ('02764343-8b29-5cf8-aede-855d7b2b8a78'::uuid, '57acfd7e-a656-59c3-852a-19b6482f8fb8'::uuid, '28. CRUNCHY VEGGIE 🌱', '28. CRUNCHY VEGGIE 🌱', 1090, 'Avocado · Gurke · Mango · Tempura Mantel · Yuzu Vegan Mayo · Sesam Avocado · cucumber · mango · tempura crunch · yuzu vegan mayo · sesame 6 Stück · 6 pieces', 'FOOD', 'KITCHEN', 'NONE', false, 1090, 7),
  ('d8f07c7d-40eb-5cb6-807d-db242e9827eb'::uuid, '24650025-8547-5ea0-ad1a-847e9d92f81d'::uuid, 'M1. Veggie Platte', 'M1. Veggie Platte', 1390, '6 Kappa Maki, 6 Avocado Maki, 3 Avocado Nigiri, 3 Gurke Nigiri', 'COMBO', 'KITCHEN', 'NONE', false, 1390, 1),
  ('aee60394-66cb-50f2-a893-b0118760226f'::uuid, '24650025-8547-5ea0-ad1a-847e9d92f81d'::uuid, 'M2. Healthy Platte', 'M2. Healthy Platte', 1590, '2 Omelett Nigiri, 2 Tofutasche Nigiri, 6 Avocado Maki, 8 Rucola Inside Out Roll', 'COMBO', 'KITCHEN', 'NONE', false, 1590, 2),
  ('b4121fc2-df48-5ec8-8276-a39e427d6792'::uuid, '24650025-8547-5ea0-ad1a-847e9d92f81d'::uuid, 'M3. Maki Mix Platte', 'M3. Maki Mix Platte', 1190, '6 Gurke Maki, 6 Lachs Maki, 6 Avocado Maki', 'COMBO', 'KITCHEN', 'NONE', false, 1190, 3),
  ('af760811-a41b-569f-be1d-6ab02bcc7dc0'::uuid, '24650025-8547-5ea0-ad1a-847e9d92f81d'::uuid, 'M4. Cali Platte', 'M4. Cali Platte', 1490, '6 Gurke Maki, 6 Lachs Maki, 8 California Inside Out Roll', 'COMBO', 'KITCHEN', 'NONE', false, 1490, 4),
  ('b5e32133-3559-5d79-93cc-333e9935278b'::uuid, '24650025-8547-5ea0-ad1a-847e9d92f81d'::uuid, 'M5. Inside Out Mix Platte', 'M5. Inside Out Mix Platte', 2090, '8 Lachs California Inside Out Roll, 8 Tori Inside Out Roll, 8 Tuna Mayo Inside Out Roll', 'COMBO', 'KITCHEN', 'NONE', false, 2090, 5),
  ('3b376b52-043e-5106-8ff1-14864b4b8728'::uuid, '24650025-8547-5ea0-ad1a-847e9d92f81d'::uuid, 'M6. Nigiri Mix Platte', 'M6. Nigiri Mix Platte', 1690, '2 Lachs Nigiri, 2 Thunfisch Nigiri, 2 Garnelen Nigiri, 2 Avocado Nigiri', 'COMBO', 'KITCHEN', 'NONE', false, 1690, 6),
  ('c6f0f51a-0aed-5170-a1d2-bfde5f4d1894'::uuid, '24650025-8547-5ea0-ad1a-847e9d92f81d'::uuid, 'M7. Salmon King Platte.', 'M7. Salmon King Platte.', 2090, '10 Lachs Nigiri', 'COMBO', 'KITCHEN', 'NONE', false, 2090, 7),
  ('b3387e6c-2163-5fe3-9d3d-2288a1d805ee'::uuid, '24650025-8547-5ea0-ad1a-847e9d92f81d'::uuid, 'M8. Salmon Lover Platte', 'M8. Salmon Lover Platte', 1590, '2 Lachs Nigiri, 6 Lachs Maki, 8 Lachs California Inside Out', 'COMBO', 'KITCHEN', 'NONE', false, 1590, 8),
  ('f32efa04-a6de-53c5-b173-05d7d5ab750f'::uuid, '24650025-8547-5ea0-ad1a-847e9d92f81d'::uuid, 'M9. Sakura Spezial Platte für 2 P.', 'M9. Sakura Spezial Platte für 2 P.', 3890, '6 Kappa Maki, 6 Avocado Maki, 6 Lachs Maki, 8 Tuna Mayo Inside Out Roll, 8 Lachs Extreme Roll, 2 Lachs Nigiri, 2 Thunfisch Nigiri, 2 Garnelen Nigiri, 2 Unagi Nigiri', 'COMBO', 'KITCHEN', 'NONE', false, 3890, 9),
  ('89204ce3-29f9-5327-b58a-6007d1eafdf4'::uuid, '24650025-8547-5ea0-ad1a-847e9d92f81d'::uuid, 'M10. Tokyo Sushi Mix Platte für 3–4  P.', 'M10. Tokyo Sushi Mix Platte für 3–4  P.', 7590, '6 Kappa Maki, 6 Avocado Maki, 6 Lachs Maki, 6 Thunfisch Maki, 8 Tori Inside Out Roll, 8 Ebi Tempura Inside Out Roll, 8 Lachs Extreme Roll, 8 Rucola Roll, 4 Lachs Nigiri, 4 Thunfisch Nigiri, 4 Garnelen Nigiri, 4 Unagi Nigiri', 'COMBO', 'KITCHEN', 'NONE', false, 7590, 10),
  ('8ffca0f2-3779-527a-b824-7d52e7d8915a'::uuid, '368779a4-5136-53da-9db4-f86eec63a278'::uuid, '21. KEM XÔI · BLACK SESAME', '21. KEM XÔI · BLACK SESAME', 890, 'Pandan-Klebreis · Schwarzes-Sesam-Eis · Kokoscreme · gerösteter Sesam · Kokoschips Pandan-Sticky rice · black sesame ice cream · coconut cream · roasted sesame · coconut chips', 'FOOD', 'KITCHEN', 'NONE', false, 890, 1),
  ('1247b85f-e534-54c5-bd87-9a7b8cd3b4ad'::uuid, '368779a4-5136-53da-9db4-f86eec63a278'::uuid, '22. SCHOKOLADEN-SOUFFLÉ', '22. SCHOKOLADEN-SOUFFLÉ', 890, 'Warmes Schokoladen-Soufflé · Vanilleeis · Obst Warm chocolate soufflé · vanilla ice cream · fruit', 'FOOD', 'KITCHEN', 'NONE', false, 890, 2),
  ('0e5c0df6-fe1a-555d-bb9b-8cba2da2624a'::uuid, '368779a4-5136-53da-9db4-f86eec63a278'::uuid, '23. MOCHI SELECTION', '23. MOCHI SELECTION', 790, 'Drei Mochi-Eissorten · Früchte Three assorted mochi ice creams · fruits', 'FOOD', 'KITCHEN', 'NONE', false, 790, 3),
  ('790b4775-426a-59dd-9a3f-e1dd995ba374'::uuid, '368779a4-5136-53da-9db4-f86eec63a278'::uuid, '24. Eisvariation 2 Kugel', '24. Eisvariation 2 Kugel', 590, '2 Kugeln Eis wahlweise Sesam, Grüntee, Mango, Schokolade, Vanille', 'FOOD', 'KITCHEN', 'NONE', false, 590, 4),
  ('60841ac9-f18b-5b06-a28b-c5adc084405d'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Mineralwasser Still 0,25 l', 'Mineralwasser Still 0,25 l', 320, null, 'DRINK', 'BAR', 'NONE', false, 320, 1),
  ('07377ad2-98d0-5aff-839b-42bb1e37e098'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Mineralwasser Still 0,75 l', 'Mineralwasser Still 0,75 l', 720, null, 'DRINK', 'BAR', 'NONE', false, 720, 2),
  ('4ef093ac-4125-5df9-b79b-a948e1a37a4e'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Mineralwasser Sprudel 0,25 l', 'Mineralwasser Sprudel 0,25 l', 320, null, 'DRINK', 'BAR', 'NONE', false, 320, 3),
  ('98136d24-ccf1-552a-9d1d-32d6d1c03bd2'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Mineralwasser Sprudel 0,75 l', 'Mineralwasser Sprudel 0,75 l', 720, null, 'DRINK', 'BAR', 'NONE', false, 720, 4),
  ('aa23155d-f5b1-57a1-807d-e47abb33066e'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Pepsi 0,3 l', 'Pepsi 0,3 l', 390, null, 'DRINK', 'BAR', 'NONE', false, 390, 5),
  ('4a778167-cc82-5794-9837-91a5575008a0'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Pepsi 0,45 l', 'Pepsi 0,45 l', 520, null, 'DRINK', 'BAR', 'NONE', false, 520, 6),
  ('7a87f0ed-83a0-57cb-ac97-e3591643659a'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Pepsi Max 0,3 l', 'Pepsi Max 0,3 l', 390, null, 'DRINK', 'BAR', 'NONE', false, 390, 7),
  ('de22876e-bd6c-5cc7-ae44-c2b7d9309d9d'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Pepsi Max 0,45 l', 'Pepsi Max 0,45 l', 520, null, 'DRINK', 'BAR', 'NONE', false, 520, 8),
  ('f8aab00c-5f70-5b14-af19-a440045625d9'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, '7UP 0,3 l', '7UP 0,3 l', 390, null, 'DRINK', 'BAR', 'NONE', false, 390, 9),
  ('6b67d225-77bc-5509-bf33-51745ef3b73b'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, '7UP 0,45 l', '7UP 0,45 l', 520, null, 'DRINK', 'BAR', 'NONE', false, 520, 10),
  ('ecec450a-5994-5cdb-957b-65c790022771'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Mirinda Orange 0,3 l', 'Mirinda Orange 0,3 l', 390, null, 'DRINK', 'BAR', 'NONE', false, 390, 11),
  ('ac6f8b3d-4031-5e02-b01b-5e288444e6cb'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Mirinda Orange 0,45 l', 'Mirinda Orange 0,45 l', 520, null, 'DRINK', 'BAR', 'NONE', false, 520, 12),
  ('e7e416a5-96b1-552d-8321-16c55d32b56d'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Schwip Schwap 0,3 l', 'Schwip Schwap 0,3 l', 390, null, 'DRINK', 'BAR', 'NONE', false, 390, 13),
  ('6e560d45-ca80-5a5f-898e-ba943b06b430'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Schwip Schwap 0,45 l', 'Schwip Schwap 0,45 l', 520, null, 'DRINK', 'BAR', 'NONE', false, 520, 14),
  ('21a7ff8c-2219-53cc-8872-bccfc2b05827'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Lycheeschorle 0,3 l', 'Lycheeschorle 0,3 l', 390, null, 'DRINK', 'BAR', 'NONE', false, 390, 15),
  ('97295a3c-5968-5a07-9f1b-756e891f783c'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Lycheeschorle 0,45 l', 'Lycheeschorle 0,45 l', 520, null, 'DRINK', 'BAR', 'NONE', false, 520, 16),
  ('a5cccd94-c6f4-5cfe-b8a7-dd509f025b20'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Rhabarberschorle 0,3 l', 'Rhabarberschorle 0,3 l', 390, null, 'DRINK', 'BAR', 'NONE', false, 390, 17),
  ('f6455f90-780c-5b34-882e-7bd8a927fa08'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Rhabarberschorle 0,45 l', 'Rhabarberschorle 0,45 l', 520, null, 'DRINK', 'BAR', 'NONE', false, 520, 18),
  ('d4303479-4159-5ada-9eff-061776285d9c'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Apfelschorle 0,3 l', 'Apfelschorle 0,3 l', 390, null, 'DRINK', 'BAR', 'NONE', false, 390, 19),
  ('84aec0e1-3402-5c57-bf7c-38a7c30353fe'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Apfelschorle 0,45 l', 'Apfelschorle 0,45 l', 520, null, 'DRINK', 'BAR', 'NONE', false, 520, 20),
  ('e40aaad8-2d97-58db-bb58-6d31a1eb7b6f'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Maracujaschorle 0,3 l', 'Maracujaschorle 0,3 l', 390, null, 'DRINK', 'BAR', 'NONE', false, 390, 21),
  ('628752f4-ee29-5b9b-9a97-f9ef6d5b1102'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Maracujaschorle 0,45 l', 'Maracujaschorle 0,45 l', 520, null, 'DRINK', 'BAR', 'NONE', false, 520, 22),
  ('a5e5cb21-bcff-5c3c-868f-c529f595e2bb'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Mangoschorle 0,3 l', 'Mangoschorle 0,3 l', 390, null, 'DRINK', 'BAR', 'NONE', false, 390, 23),
  ('86edda94-e482-5b5d-9333-83092507465d'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Mangoschorle 0,45 l', 'Mangoschorle 0,45 l', 520, null, 'DRINK', 'BAR', 'NONE', false, 520, 24),
  ('59773c00-17da-54a0-afbc-684f2a32cbeb'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Johannisbeerschorle 0,3 l', 'Johannisbeerschorle 0,3 l', 390, null, 'DRINK', 'BAR', 'NONE', false, 390, 25),
  ('6b717ddb-d5a1-520f-9a0d-5c4a6259b22f'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Johannisbeerschorle 0,45 l', 'Johannisbeerschorle 0,45 l', 520, null, 'DRINK', 'BAR', 'NONE', false, 520, 26),
  ('5c5ce97e-9e76-5da3-abe5-65f0d1045b32'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Lychee Saft 0,3 l', 'Lychee Saft 0,3 l', 490, null, 'DRINK', 'BAR', 'NONE', false, 490, 27),
  ('e7452654-f6f0-5453-938d-885f746d9ac1'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Lychee Saft 0,45 l', 'Lychee Saft 0,45 l', 690, null, 'DRINK', 'BAR', 'NONE', false, 690, 28),
  ('c4a19d39-ca89-5d67-bb47-ec62a595377b'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Rhabarber Saft 0,3 l', 'Rhabarber Saft 0,3 l', 490, null, 'DRINK', 'BAR', 'NONE', false, 490, 29),
  ('2ec95266-9b00-584c-a195-802210ee7ea5'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Rhabarber Saft 0,45 l', 'Rhabarber Saft 0,45 l', 690, null, 'DRINK', 'BAR', 'NONE', false, 690, 30),
  ('483abfe3-e693-5378-a658-9b5c57db8e58'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Apfel Saft 0,3 l', 'Apfel Saft 0,3 l', 490, null, 'DRINK', 'BAR', 'NONE', false, 490, 31),
  ('d58cc5c2-0c83-5946-b5f6-ed9835fbb0b3'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Apfel Saft 0,45 l', 'Apfel Saft 0,45 l', 690, null, 'DRINK', 'BAR', 'NONE', false, 690, 32),
  ('700e332b-18cd-5caf-9125-c4ec89a6e4e9'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Maracuja Saft 0,3 l', 'Maracuja Saft 0,3 l', 490, null, 'DRINK', 'BAR', 'NONE', false, 490, 33),
  ('8163f1d5-7544-518b-a8e4-b91c86e44109'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Maracuja Saft 0,45 l', 'Maracuja Saft 0,45 l', 690, null, 'DRINK', 'BAR', 'NONE', false, 690, 34),
  ('037addcc-c042-513d-aa84-e5147991ffe0'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Mango Saft 0,3 l', 'Mango Saft 0,3 l', 490, null, 'DRINK', 'BAR', 'NONE', false, 490, 35),
  ('58105b1e-862e-5fc1-8389-80812b7d6735'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Mango Saft 0,45 l', 'Mango Saft 0,45 l', 690, null, 'DRINK', 'BAR', 'NONE', false, 690, 36),
  ('acee13c3-b205-5c17-af86-17d8c299dadf'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Johannisbeere Saft 0,3 l', 'Johannisbeere Saft 0,3 l', 490, null, 'DRINK', 'BAR', 'NONE', false, 490, 37),
  ('09a9cb9d-7f85-53be-8d32-aa2735cc6b7a'::uuid, 'bf61680e-ff0a-5b57-a9a1-ec43424677d6'::uuid, 'Johannisbeere Saft 0,45 l', 'Johannisbeere Saft 0,45 l', 690, null, 'DRINK', 'BAR', 'NONE', false, 690, 38),
  ('979028a4-91cb-5bf8-89c8-d0d92d3cbbd3'::uuid, '04fd1585-e871-54c5-bbc8-e7112d4db3f9'::uuid, 'Sakura Lemonade 0,45 l', 'Sakura Lemonade 0,45 l', 790, null, 'DRINK', 'BAR', 'NONE', false, 790, 1),
  ('25b5ac68-30cc-5868-911b-305cacb8c6a8'::uuid, '04fd1585-e871-54c5-bbc8-e7112d4db3f9'::uuid, 'Yuzu Butterfly Lemonade 0,45 l', 'Yuzu Butterfly Lemonade 0,45 l', 790, null, 'DRINK', 'BAR', 'NONE', false, 790, 2),
  ('4c8caacd-12e1-5b85-85ce-b96791a70213'::uuid, '04fd1585-e871-54c5-bbc8-e7112d4db3f9'::uuid, 'Lemongrass Pandan Fizz 0,45 l', 'Lemongrass Pandan Fizz 0,45 l', 790, null, 'DRINK', 'BAR', 'NONE', false, 790, 3),
  ('ea4b9327-bbff-561f-b816-af5cdc8defdf'::uuid, '04fd1585-e871-54c5-bbc8-e7112d4db3f9'::uuid, 'Lychee Rainbow Soda 0,45 l', 'Lychee Rainbow Soda 0,45 l', 790, null, 'DRINK', 'BAR', 'NONE', false, 790, 4),
  ('6d9edbae-8313-54f4-af7c-09f9fbb71ad5'::uuid, '04fd1585-e871-54c5-bbc8-e7112d4db3f9'::uuid, 'Lemongrass Ginger Lemonade 0,4 l', 'Lemongrass Ginger Lemonade 0,4 l', 690, null, 'DRINK', 'BAR', 'NONE', false, 690, 5),
  ('606e1454-f290-5eee-9da7-110ead9e918a'::uuid, '04fd1585-e871-54c5-bbc8-e7112d4db3f9'::uuid, 'Asian Garden', 'Asian Garden', 690, null, 'DRINK', 'BAR', 'NONE', false, 690, 6),
  ('40fb338e-ba22-58ae-b535-38e0932fdee0'::uuid, '04fd1585-e871-54c5-bbc8-e7112d4db3f9'::uuid, 'Chai Lemon Soda', 'Chai Lemon Soda', 650, null, 'DRINK', 'BAR', 'NONE', false, 650, 7),
  ('4edd5da7-8ecc-5b78-8e86-a623d2f15432'::uuid, '04fd1585-e871-54c5-bbc8-e7112d4db3f9'::uuid, 'Lychee Rose', 'Lychee Rose', 750, null, 'DRINK', 'BAR', 'NONE', false, 750, 8),
  ('6c6f4ff7-b062-5927-957c-34c8e52ad7a2'::uuid, '04fd1585-e871-54c5-bbc8-e7112d4db3f9'::uuid, 'Berry Mojito', 'Berry Mojito', 650, null, 'DRINK', 'BAR', 'NONE', false, 650, 9),
  ('0cc341d7-6ba5-5a64-96cb-77fc5e1cb7f1'::uuid, '01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Pandan Spritz', 'Pandan Spritz', 990, null, 'DRINK', 'BAR', 'NONE', false, 990, 1),
  ('afcc320a-7020-5904-9345-96121ed46409'::uuid, '01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Yuzu Spritz', 'Yuzu Spritz', 990, null, 'DRINK', 'BAR', 'NONE', false, 990, 2),
  ('f5e66923-4f12-532e-8218-14630ebb4373'::uuid, '01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Sakura Spritz', 'Sakura Spritz', 990, null, 'DRINK', 'BAR', 'NONE', false, 990, 3),
  ('6f8d9ab9-f8fd-555d-9679-69a166e78889'::uuid, '01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Lychee Spritz', 'Lychee Spritz', 990, null, 'DRINK', 'BAR', 'NONE', false, 990, 4),
  ('7d64ce5b-5b29-5cd2-9e5c-18beed16e52f'::uuid, '01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Aperol Spritz', 'Aperol Spritz', 890, null, 'DRINK', 'BAR', 'NONE', false, 890, 5),
  ('acfcbb1f-c139-5b68-a971-27b2c3ee2dad'::uuid, '01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Hugo', 'Hugo', 890, null, 'DRINK', 'BAR', 'NONE', false, 890, 6),
  ('d7e559f2-3d8e-585b-bbac-ec9ad4492fc2'::uuid, '01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Lillet Wild Berry', 'Lillet Wild Berry', 950, null, 'DRINK', 'BAR', 'NONE', false, 950, 7),
  ('a5878ede-f7fb-59ce-b34f-449b91bf7717'::uuid, '01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Limoncello Spritz', 'Limoncello Spritz', 950, null, 'DRINK', 'BAR', 'NONE', false, 950, 8),
  ('20a36636-beb4-5285-a733-7110f0044c57'::uuid, '01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Campari Spritz', 'Campari Spritz', 890, null, 'DRINK', 'BAR', 'NONE', false, 890, 9),
  ('d6aa24e6-d192-56e2-83a3-42526fccd846'::uuid, '01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Pandan Zero Spritz', 'Pandan Zero Spritz', 790, null, 'DRINK', 'BAR', 'NONE', false, 790, 10),
  ('c7a8b5be-8101-5ad3-868a-6c5373f3be41'::uuid, '01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Hugo Zero', 'Hugo Zero', 750, null, 'DRINK', 'BAR', 'NONE', false, 750, 11),
  ('05bd393f-5499-59d3-b299-7fd7711b8bbc'::uuid, '01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Bitter Zero Spritz', 'Bitter Zero Spritz', 750, null, 'DRINK', 'BAR', 'NONE', false, 750, 12),
  ('e7e91fda-ce45-5145-8700-0ded6b40fa4a'::uuid, '01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Chai Whisky Highball', 'Chai Whisky Highball', 990, null, 'DRINK', 'BAR', 'NONE', false, 990, 13),
  ('37a2896f-ced9-501c-9ecd-e38003a0d1ec'::uuid, '01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Saigon Mule', 'Saigon Mule', 990, null, 'DRINK', 'BAR', 'NONE', false, 990, 14),
  ('557a7767-7fee-52c8-a1d4-2b527cf77eec'::uuid, '01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Lychee Martini', 'Lychee Martini', 1050, null, 'DRINK', 'BAR', 'NONE', false, 1050, 15),
  ('48e71224-a936-539e-b2af-09c5901d5828'::uuid, '01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Passion Thai', 'Passion Thai', 1050, null, 'DRINK', 'BAR', 'NONE', false, 1050, 16),
  ('36a1dd13-d646-59cd-8d14-24e15aa3954b'::uuid, '01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Espresso Martini', 'Espresso Martini', 1050, null, 'DRINK', 'BAR', 'NONE', false, 1050, 17),
  ('e68c34dd-e66d-5509-b710-0c57124ecc0e'::uuid, '01ff3276-fe3e-5d5f-a1fd-1b65e580cc01'::uuid, 'Sake Mojito', 'Sake Mojito', 1050, null, 'DRINK', 'BAR', 'NONE', false, 1050, 18),
  ('0a8c5731-e497-550d-bb0c-0069dfb390d9'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Suntory Toki 4 cl', 'Suntory Toki 4 cl', 950, null, 'DRINK', 'BAR', 'NONE', false, 950, 1),
  ('76c9c198-f091-5182-9b97-fd9795b8aad1'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Nikka 4 cl', 'Nikka 4 cl', 1150, null, 'DRINK', 'BAR', 'NONE', false, 1150, 2),
  ('f5ff34b9-653f-5739-ab36-acf6e9b2b8be'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Hibiki 4 cl', 'Hibiki 4 cl', 1650, null, 'DRINK', 'BAR', 'NONE', false, 1650, 3),
  ('3a6d1d58-d849-54ff-857c-79d241177e5e'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Gin & Tonic', 'Gin & Tonic', 950, null, 'DRINK', 'BAR', 'NONE', false, 950, 4),
  ('16ee3f1a-9daf-5567-b8b8-1fa54ce044f2'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Vodka Lemon', 'Vodka Lemon', 950, null, 'DRINK', 'BAR', 'NONE', false, 950, 5),
  ('ec26c7f3-adb9-5c67-82e5-66add8b67d77'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Vodka 7UP', 'Vodka 7UP', 950, null, 'DRINK', 'BAR', 'NONE', false, 950, 6),
  ('16d284eb-f24d-5524-9d31-26f61852c5e9'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Whisky Cola', 'Whisky Cola', 950, null, 'DRINK', 'BAR', 'NONE', false, 950, 7),
  ('8e30ece8-007f-5a48-9dab-0a367a3f313b'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Cuba Libre', 'Cuba Libre', 990, null, 'DRINK', 'BAR', 'NONE', false, 990, 8),
  ('664ca012-6d3b-53c5-b79a-5119dcf32408'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Moscow Mule', 'Moscow Mule', 990, null, 'DRINK', 'BAR', 'NONE', false, 990, 9),
  ('5b26c61f-e8b0-5a4b-9b64-9d2c4d1d451a'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Gin Wild Berry', 'Gin Wild Berry', 990, null, 'DRINK', 'BAR', 'NONE', false, 990, 10),
  ('e505141c-81c6-553b-a963-ffda2b4b5c4e'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Jack Daniel’s & Cola', 'Jack Daniel’s & Cola', 1050, null, 'DRINK', 'BAR', 'NONE', false, 1050, 11),
  ('19d95594-0ab1-5c5f-88cd-131979bd6fd2'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Roku Gin & Tonic', 'Roku Gin & Tonic', 1150, null, 'DRINK', 'BAR', 'NONE', false, 1150, 12),
  ('557fdf4a-af98-5cbb-906c-b0f86c8b5098'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Tanqueray Gin 4 cl', 'Tanqueray Gin 4 cl', 750, null, 'DRINK', 'BAR', 'NONE', false, 750, 13),
  ('d9927bf7-2e0f-506a-a7fd-bdae5d51c140'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Roku Japanese Gin 4 cl', 'Roku Japanese Gin 4 cl', 950, null, 'DRINK', 'BAR', 'NONE', false, 950, 14),
  ('834f55c3-2e04-54e5-b620-e50375c2aa69'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Hendrick’s Gin 4 cl', 'Hendrick’s Gin 4 cl', 950, null, 'DRINK', 'BAR', 'NONE', false, 950, 15),
  ('10d147ab-edeb-584f-989a-4fe2dce00489'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Absolut Vodka 4 cl', 'Absolut Vodka 4 cl', 700, null, 'DRINK', 'BAR', 'NONE', false, 700, 16),
  ('9f275539-e409-5fee-97ba-bccd7cb9da4a'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Grey Goose 4 cl', 'Grey Goose 4 cl', 1050, null, 'DRINK', 'BAR', 'NONE', false, 1050, 17),
  ('14370bd0-226a-55dd-95c5-180539ef8695'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Havana Club 3 Años 4 cl', 'Havana Club 3 Años 4 cl', 750, null, 'DRINK', 'BAR', 'NONE', false, 750, 18),
  ('c459b3ae-15eb-5dd9-9cd3-de4c30a3d603'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Planteray Original Dark 4 cl', 'Planteray Original Dark 4 cl', 850, null, 'DRINK', 'BAR', 'NONE', false, 850, 19),
  ('ec48da3f-4c2e-523f-b49e-c34bb4628f5f'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Jack Daniel’s 4 cl', 'Jack Daniel’s 4 cl', 750, null, 'DRINK', 'BAR', 'NONE', false, 750, 20),
  ('54f8bdf5-b977-576f-82e1-e4d44e703911'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Johnnie Walker Black Label 4 cl', 'Johnnie Walker Black Label 4 cl', 850, null, 'DRINK', 'BAR', 'NONE', false, 850, 21),
  ('be6c9f01-8938-5661-af8d-3d2e9d7e2110'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Olmeca Altos Plata 4 cl', 'Olmeca Altos Plata 4 cl', 750, null, 'DRINK', 'BAR', 'NONE', false, 750, 22),
  ('b97f6eaf-56c4-5bc1-ba06-cf10dbdbf597'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Olmeca Altos Reposado 4 cl', 'Olmeca Altos Reposado 4 cl', 850, null, 'DRINK', 'BAR', 'NONE', false, 850, 23),
  ('7375b82c-b0ba-57a3-a04a-762fd7b3ca75'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Mixer: Tonic / Bitter Lemon / Ginger Beer / Wild Berry', 'Mixer: Tonic / Bitter Lemon / Ginger Beer / Wild Berry', 300, null, 'DRINK', 'BAR', 'NONE', false, 300, 24),
  ('cb087455-d1a7-5ad5-92b8-4f3a7feb6f23'::uuid, 'cf00404a-6e92-5960-b0ed-12b21800cd24'::uuid, 'Mixer: Pepsi / Pepsi Max / 7UP', 'Mixer: Pepsi / Pepsi Max / 7UP', 250, null, 'DRINK', 'BAR', 'NONE', false, 250, 25),
  ('c6b6a5bd-4c90-5996-8331-49f3472d6665'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Radeberger Pilsner 0,3 l', 'Radeberger Pilsner 0,3 l', 420, null, 'DRINK', 'BAR', 'NONE', false, 420, 1),
  ('f3dc7932-8726-56f3-8755-e34278523515'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Radeberger Pilsner 0,5 l', 'Radeberger Pilsner 0,5 l', 580, null, 'DRINK', 'BAR', 'NONE', false, 580, 2),
  ('7d61e3b3-48b5-5b8f-9f5f-d8af3e6fd76d'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Radler 0,3 l', 'Radler 0,3 l', 420, null, 'DRINK', 'BAR', 'NONE', false, 420, 3),
  ('3a7a1ead-9325-5da8-ba86-5e643be28465'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Radler 0,5 l', 'Radler 0,5 l', 580, null, 'DRINK', 'BAR', 'NONE', false, 580, 4),
  ('f3056f77-41fb-5faf-837c-e0cf40b9d24a'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Oberdorfer Helles 0,5 l', 'Oberdorfer Helles 0,5 l', 550, null, 'DRINK', 'BAR', 'NONE', false, 550, 5),
  ('7394ed02-8207-5f09-b327-5923d6c46e76'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Schöfferhofer Weizen Naturtrüb 0,5 l', 'Schöfferhofer Weizen Naturtrüb 0,5 l', 550, null, 'DRINK', 'BAR', 'NONE', false, 550, 6),
  ('f2275b51-c114-5d19-8b4c-41e16aca37e2'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Radeberger Alkoholfrei 0,33 l', 'Radeberger Alkoholfrei 0,33 l', 450, null, 'DRINK', 'BAR', 'NONE', false, 450, 7),
  ('6249764e-f8ac-5f49-8396-a39c32dc530d'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Schöfferhofer Weizen 0,0 % 0,5 l', 'Schöfferhofer Weizen 0,0 % 0,5 l', 550, null, 'DRINK', 'BAR', 'NONE', false, 550, 8),
  ('8dbc86b6-5b60-5a44-afda-2336a7150bb8'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Oberdorfer Helles 0,0 % 0,5 l', 'Oberdorfer Helles 0,0 % 0,5 l', 550, null, 'DRINK', 'BAR', 'NONE', false, 550, 9),
  ('bf0795ec-56c5-56ee-a8bc-f79aac0cd907'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Asahi Super Dry 0,33 l', 'Asahi Super Dry 0,33 l', 490, null, 'DRINK', 'BAR', 'NONE', false, 490, 10),
  ('f5018fd3-6cc6-5c95-8fe1-32416a5ff93c'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Kirin Ichiban 0,33 l', 'Kirin Ichiban 0,33 l', 490, null, 'DRINK', 'BAR', 'NONE', false, 490, 11),
  ('84ca9a6d-b651-53a8-bcf3-81907496d1a1'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Singha 0,33 l', 'Singha 0,33 l', 490, null, 'DRINK', 'BAR', 'NONE', false, 490, 12),
  ('0f8a98e7-845f-59bd-b91d-2935bb61b66a'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Saigon Beer 0,33 l', 'Saigon Beer 0,33 l', 490, null, 'DRINK', 'BAR', 'NONE', false, 490, 13),
  ('8b5dc0eb-5b9f-584f-857c-f8bb251bf104'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Riesling trocken 0,2 l', 'Riesling trocken 0,2 l', 750, null, 'DRINK', 'BAR', 'NONE', false, 750, 14),
  ('c9a64014-c647-5826-99ac-e34b6105a36a'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Riesling trocken 0,75 l', 'Riesling trocken 0,75 l', 2600, null, 'DRINK', 'BAR', 'NONE', false, 2600, 15),
  ('196096d1-9f9a-5cb3-b282-4d89b3c7240c'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Grauburgunder 0,2 l', 'Grauburgunder 0,2 l', 750, null, 'DRINK', 'BAR', 'NONE', false, 750, 16),
  ('04613cc6-93a2-5774-84b1-26b984f7de33'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Grauburgunder 0,75 l', 'Grauburgunder 0,75 l', 2600, null, 'DRINK', 'BAR', 'NONE', false, 2600, 17),
  ('ec82cffe-f12f-56f2-99e1-4bce521536f6'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Sauvignon Blanc 0,2 l', 'Sauvignon Blanc 0,2 l', 820, null, 'DRINK', 'BAR', 'NONE', false, 820, 18),
  ('1f88d46b-8739-5c58-98c6-20105e75bdb7'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Sauvignon Blanc 0,75 l', 'Sauvignon Blanc 0,75 l', 2900, null, 'DRINK', 'BAR', 'NONE', false, 2900, 19),
  ('90cdc2d4-4bbd-53d0-b4e3-85e2385ab00b'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Rosé trocken 0,2 l', 'Rosé trocken 0,2 l', 750, null, 'DRINK', 'BAR', 'NONE', false, 750, 20),
  ('ff5d0919-cce5-58af-9501-0ab6cbb4642f'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Rosé trocken 0,75 l', 'Rosé trocken 0,75 l', 2600, null, 'DRINK', 'BAR', 'NONE', false, 2600, 21),
  ('c6e67e5a-dfd3-594f-b02e-fbeadbb1c817'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Primitivo 0,2 l', 'Primitivo 0,2 l', 820, null, 'DRINK', 'BAR', 'NONE', false, 820, 22),
  ('25629eb9-8b0b-5426-b6c7-1bc68546f9d5'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Primitivo 0,75 l', 'Primitivo 0,75 l', 2900, null, 'DRINK', 'BAR', 'NONE', false, 2900, 23),
  ('a299c478-89ac-5418-82f7-3ee21ef1293a'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Spätburgunder 0,2 l', 'Spätburgunder 0,2 l', 820, null, 'DRINK', 'BAR', 'NONE', false, 820, 24),
  ('56f77b7d-3204-55e3-8802-0bc42152fd72'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Spätburgunder 0,75 l', 'Spätburgunder 0,75 l', 2900, null, 'DRINK', 'BAR', 'NONE', false, 2900, 25),
  ('6130be88-560a-5042-b624-12b4d1846fe3'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Prosecco 0,1 l', 'Prosecco 0,1 l', 650, null, 'DRINK', 'BAR', 'NONE', false, 650, 26),
  ('c52121f5-bd3c-5bb0-9d6b-c37b202feac0'::uuid, '6b149c8a-36a3-5f51-b132-13ebf806ac50'::uuid, 'Prosecco 0,75 l', 'Prosecco 0,75 l', 3200, null, 'DRINK', 'BAR', 'NONE', false, 3200, 27),
  ('00497303-975f-5a35-ae0d-edf0f1de7f4b'::uuid, '56d71129-29d5-5405-804a-8e5f5bd2745b'::uuid, 'Junmai Sake 0,1 l', 'Junmai Sake 0,1 l', 750, null, 'DRINK', 'BAR', 'NONE', false, 750, 1),
  ('1e50ab7d-54ce-5cb7-8213-eae8221195a0'::uuid, '56d71129-29d5-5405-804a-8e5f5bd2745b'::uuid, 'Junmai Sake 0,3 l', 'Junmai Sake 0,3 l', 1950, null, 'DRINK', 'BAR', 'NONE', false, 1950, 2),
  ('7f5370ce-bd78-5625-b302-43130466c16a'::uuid, '56d71129-29d5-5405-804a-8e5f5bd2745b'::uuid, 'Junmai Ginjo 0,1 l', 'Junmai Ginjo 0,1 l', 950, null, 'DRINK', 'BAR', 'NONE', false, 950, 3),
  ('405ec50b-bd13-5355-94ce-f03854ff8d02'::uuid, '56d71129-29d5-5405-804a-8e5f5bd2745b'::uuid, 'Junmai Ginjo 0,3 l', 'Junmai Ginjo 0,3 l', 2500, null, 'DRINK', 'BAR', 'NONE', false, 2500, 4),
  ('4a74ebc1-9d84-50e2-be98-eb0db81d33e5'::uuid, '56d71129-29d5-5405-804a-8e5f5bd2745b'::uuid, 'Umeshu 0,1 l', 'Umeshu 0,1 l', 750, null, 'DRINK', 'BAR', 'NONE', false, 750, 5),
  ('8c30540b-919b-5793-b1d6-0f4a63a37e5c'::uuid, '56d71129-29d5-5405-804a-8e5f5bd2745b'::uuid, 'Hot Hibiscus Tea', 'Hot Hibiscus Tea', 550, null, 'DRINK', 'BAR', 'NONE', false, 550, 6),
  ('7f8291a3-6369-5cf6-8855-12c865bf2a96'::uuid, '56d71129-29d5-5405-804a-8e5f5bd2745b'::uuid, 'Hot Jasmine Tea', 'Hot Jasmine Tea', 450, null, 'DRINK', 'BAR', 'NONE', false, 450, 7),
  ('d5bcda78-a881-519e-b632-e700456efec1'::uuid, '56d71129-29d5-5405-804a-8e5f5bd2745b'::uuid, 'Hot Mint', 'Hot Mint', 450, null, 'DRINK', 'BAR', 'NONE', false, 450, 8),
  ('9b1cc338-6fb2-52f7-ba1b-7f5ae42d4ead'::uuid, '56d71129-29d5-5405-804a-8e5f5bd2745b'::uuid, 'Hot Ginger', 'Hot Ginger', 550, null, 'DRINK', 'BAR', 'NONE', false, 550, 9),
  ('5ea67277-a844-57e5-bb61-a6c83c1ce25d'::uuid, '56d71129-29d5-5405-804a-8e5f5bd2745b'::uuid, 'Espresso', 'Espresso', 290, null, 'DRINK', 'BAR', 'NONE', false, 290, 10),
  ('70fcac60-03ae-52f6-9915-e2b87f3ef1f7'::uuid, '56d71129-29d5-5405-804a-8e5f5bd2745b'::uuid, 'Espresso Doppio', 'Espresso Doppio', 420, null, 'DRINK', 'BAR', 'NONE', false, 420, 11),
  ('9817f644-d06c-54fa-a8cb-702d4520a41e'::uuid, '56d71129-29d5-5405-804a-8e5f5bd2745b'::uuid, 'Café Crème', 'Café Crème', 350, null, 'DRINK', 'BAR', 'NONE', false, 350, 12),
  ('858ecfca-bd39-527f-a2eb-d3f2e18ca2af'::uuid, '56d71129-29d5-5405-804a-8e5f5bd2745b'::uuid, 'Cappuccino', 'Cappuccino', 420, null, 'DRINK', 'BAR', 'NONE', false, 420, 13),
  ('e2d43b40-d8a5-5e0a-b596-11909bca6430'::uuid, '56d71129-29d5-5405-804a-8e5f5bd2745b'::uuid, 'Latte Macchiato', 'Latte Macchiato', 450, null, 'DRINK', 'BAR', 'NONE', false, 450, 14);

-- Keep historical orders readable after severing their menu references.
update public.order_items oi set
  custom_name = coalesce(nullif(btrim(oi.custom_name), ''), m.name),
  custom_name_de = coalesce(nullif(btrim(oi.custom_name_de), ''), nullif(btrim(m.name_de), ''), m.name),
  custom_item_type = coalesce(nullif(btrim(oi.custom_item_type), ''), m.item_type),
  custom_kitchen_category = coalesce(nullif(btrim(oi.custom_kitchen_category), ''), m.kitchen_category),
  menu_item_id = null
from public.menu_items m
where oi.menu_item_id = m.id
  and not exists (select 1 from public.app_settings where key = 'ba_bao_menu_import_20260925')
  and not exists (select 1 from ba_bao_items fresh where fresh.id = m.id);
update public.invoice_items ii set menu_item_id = null
where not exists (select 1 from public.app_settings where key = 'ba_bao_menu_import_20260925')
  and exists (select 1 from public.menu_items m where m.id = ii.menu_item_id
    and not exists (select 1 from ba_bao_items fresh where fresh.id = m.id));

-- Buffet assignments cascade from menu_items; orders and invoices are retained.
delete from public.menu_items m
where not exists (select 1 from public.app_settings where key = 'ba_bao_menu_import_20260925')
  and not exists (select 1 from ba_bao_items fresh where fresh.id = m.id);
delete from public.categories c
where not exists (select 1 from public.app_settings where key = 'ba_bao_menu_import_20260925')
  and not exists (select 1 from ba_bao_categories fresh where fresh.id = c.id)
  and not exists (select 1 from public.menu_items m where m.category_id = c.id);

insert into public.categories (id, name, name_de, sort_order, archived_at)
select id, name, name_de, sort_order, null from ba_bao_categories
where not exists (select 1 from public.app_settings where key = 'ba_bao_menu_import_20260925')
on conflict (id) do update set name = excluded.name, name_de = excluded.name_de,
  sort_order = excluded.sort_order, archived_at = null;

insert into public.menu_items (id, category_id, name, name_de, price, description_de,
  item_type, kitchen_category, buffet_availability, included_in_buffet, extra_price,
  sort_order, is_available, archived_at)
select id, category_id, name, name_de, price, description_de,
  item_type, kitchen_category, buffet_availability, included_in_buffet, extra_price,
  sort_order, true, null from ba_bao_items
where not exists (select 1 from public.app_settings where key = 'ba_bao_menu_import_20260925')
on conflict (id) do update set category_id = excluded.category_id, name = excluded.name,
  name_de = excluded.name_de, price = excluded.price, description_de = excluded.description_de,
  item_type = excluded.item_type, kitchen_category = excluded.kitchen_category,
  buffet_availability = excluded.buffet_availability,
  included_in_buffet = excluded.included_in_buffet, extra_price = excluded.extra_price,
  sort_order = excluded.sort_order, is_available = true, archived_at = null;

create or replace function public.get_tablet_state(p_device_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  tablet_row public.ordering_tablets;
  table_row public.restaurant_tables;
  session_row public.dining_sessions;
  result jsonb;
  item_rows jsonb;
  guest_rows jsonb;
  state_name text;
begin
  if p_device_token is null or p_device_token !~ '^[0-9a-f]{64}$' then raise exception 'TABLET_NOT_AUTHORIZED'; end if;
  select * into tablet_row from public.ordering_tablets
    where token_hash = encode(sha256(convert_to(p_device_token, 'UTF8')), 'hex') and is_active;
  if tablet_row.id is null then raise exception 'TABLET_NOT_AUTHORIZED'; end if;
  select * into table_row from public.restaurant_tables where id = tablet_row.table_id;
  result := jsonb_build_object('table_id', table_row.id,
    'table_number', coalesce(nullif(table_row.label, ''), table_row.number),
    'table_status', table_row.status, 'device_name', tablet_row.name, 'server_time', now());
  select * into session_row from public.dining_sessions
    where table_id = table_row.id and closed_at is null order by opened_at desc limit 1;
  if session_row.id is null or table_row.status in ('available', 'cleaning') then
    return result || jsonb_build_object('state', 'not_open', 'items', '[]'::jsonb);
  end if;
  state_name := case
    when session_row.status = 'payment_pending' or table_row.status = 'paying' then 'payment_pending'
    when session_row.ordering_locked_at is not null or now() >= session_row.expires_at then 'ordering_locked'
    else 'open' end;

  select
    coalesce(jsonb_agg(jsonb_build_object(
      'id', item.id,
      'name_vi', coalesce(nullif(btrim(item.custom_name), ''), menu.name),
      'name_de', coalesce(nullif(btrim(item.custom_name_de), ''), nullif(btrim(menu.name_de), ''), nullif(btrim(item.custom_name), ''), menu.name),
      'quantity', item.quantity, 'note', item.note, 'unit_price', item.unit_price,
      'status', item.status, 'submitted_at', coalesce(item.submitted_at, batch.submitted_at, item.updated_at)
    ) order by coalesce(item.submitted_at, batch.submitted_at, item.updated_at) desc, item.id)
      filter (where coalesce(item.custom_item_type, '') <> 'BUFFET'), '[]'::jsonb),
    coalesce(jsonb_agg(jsonb_build_object(
      'name_vi', replace(item.custom_name, 'Buffet · ', ''),
      'name_de', replace(coalesce(item.custom_name_de, item.custom_name), 'Buffet · ', ''),
      'quantity', item.quantity, 'unit_price', item.unit_price
    ) order by item.id) filter (where item.custom_item_type = 'BUFFET' and item.status <> 'cancelled'), '[]'::jsonb)
    into item_rows, guest_rows
  from public.orders o join public.order_items item on item.order_id = o.id
    left join public.menu_items menu on menu.id = item.menu_item_id
    left join public.order_submission_batches batch on batch.id = item.submission_batch_id
  where o.session_id = session_row.id;

  return result || jsonb_build_object(
    'state', state_name, 'session_id', session_row.id, 'session_nonce', session_row.session_nonce,
    'guest_count', session_row.guest_count, 'items_per_guest', session_row.round_items_per_guest,
    'round_item_limit', session_row.guest_count * session_row.round_items_per_guest,
    'expires_at', session_row.expires_at,
    'next_round_at', coalesce(session_row.last_round_submitted_at + make_interval(mins => session_row.round_cooldown_minutes), now()),
    'ordering_locked_reason', coalesce(session_row.ordering_locked_reason, case when now() >= session_row.expires_at then 'session_expired' end),
    'is_buffet', session_row.is_buffet, 'buffet_time_slot_name', session_row.buffet_time_slot_name,
    'buffet_time_slot_name_de', session_row.buffet_time_slot_name_de, 'buffet_time_slot_id', session_row.buffet_time_slot_id, 'buffet_guests', guest_rows, 'items', item_rows
  );
end;
$$;

create or replace function public.get_guest_menu()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'categories', coalesce((select jsonb_agg(jsonb_build_object(
      'id', id, 'name', name, 'name_de', name_de, 'sort_order', sort_order
    ) order by sort_order, id) from public.categories where archived_at is null), '[]'::jsonb),
    'buffetGuestTypes', coalesce((select jsonb_agg(jsonb_build_object(
      'id', id, 'name_vi', name_vi, 'name_de', name_de, 'sort_order', sort_order
    ) order by sort_order, id) from public.buffet_guest_types where is_active), '[]'::jsonb),
    'menu', coalesce((select jsonb_agg(jsonb_build_object(
      'id', m.id, 'category_id', m.category_id, 'name', m.name, 'name_de', m.name_de,
      'price', m.price, 'description', m.description, 'description_de', m.description_de,
      'image_url', m.image_url, 'is_available', m.is_available, 'item_type', m.item_type,
      'included_in_buffet', m.included_in_buffet, 'extra_price', m.extra_price, 'buffet_availability', m.buffet_availability,
      'buffet_guest_type_ids', coalesce((select jsonb_agg(a.guest_type_id order by a.guest_type_id)
        from public.buffet_guest_type_menu_items a join public.buffet_guest_types g on g.id = a.guest_type_id
        where a.menu_item_id = m.id and g.is_active), '[]'::jsonb)
    ) order by m.sort_order, m.name, m.id) from public.menu_items m where m.is_available and m.archived_at is null), '[]'::jsonb)
  );
$$;

create or replace function public.enforce_buffet_menu_time_slot()
returns trigger language plpgsql security definer set search_path = '' as $$
declare menu_row public.menu_items; session_row public.dining_sessions;
begin
  if new.menu_item_id is null then return new; end if;
  select * into menu_row from public.menu_items where id = new.menu_item_id;
  select s.* into session_row from public.orders o
    join public.dining_sessions s on s.id = o.session_id where o.id = new.order_id;
  if session_row.is_buffet and menu_row.buffet_availability = 'DINNER'
    and session_row.buffet_time_slot_id is distinct from 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4'::uuid then
    raise exception 'This item is available for dinner buffet only';
  end if;
  return new;
end;
$$;
drop trigger if exists enforce_buffet_menu_time_slot on public.order_items;
create trigger enforce_buffet_menu_time_slot before insert or update of menu_item_id, order_id
on public.order_items for each row execute function public.enforce_buffet_menu_time_slot();

do $$
begin
  if not exists (select 1 from public.app_settings where key = 'ba_bao_menu_import_20260925')
    and (select count(*) from public.menu_items where archived_at is null) <> 310 then
    raise exception 'BA BAO menu count mismatch';
  end if;
end;
$$;

insert into public.app_settings(key, value)
values ('ba_bao_menu_import_20260925', '{"source":"BA_BAO_MENU.docx","item_count":310,"category_count":14}'::jsonb)
on conflict (key) do nothing;

commit;
notify pgrst, 'reload schema';
