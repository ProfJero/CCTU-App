-- Extra FKs to profiles so PostgREST can embed author/seller details in one request
alter table public.posts add constraint posts_author_profile_fk foreign key (author_id) references public.profiles (id) on delete cascade;
alter table public.comments add constraint comments_author_profile_fk foreign key (author_id) references public.profiles (id) on delete cascade;
alter table public.marketplace add constraint marketplace_seller_profile_fk foreign key (seller_id) references public.profiles (id) on delete cascade;
alter table public.hostel_bookings add constraint bookings_user_profile_fk foreign key (user_id) references public.profiles (id) on delete cascade;
