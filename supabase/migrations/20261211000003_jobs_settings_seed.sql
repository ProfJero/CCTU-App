-- =====================================================================
-- Retention jobs, default settings and starter content
-- (starter content mirrors the original design; admins should review it)
-- =====================================================================
create extension if not exists pg_cron;

-- Nightly clean-up keeps the free-tier database small
select cron.schedule('cctu-retention', '17 2 * * *', $$
  delete from public.client_errors where created_at < now() - interval '30 days';
  delete from public.notifications where created_at < now() - interval '90 days';
  delete from public.daily_stats where day < current_date - 400;
  delete from public.audit_log where created_at < now() - interval '180 days';
  delete from public.lost_found where status = 'resolved' and created_at < now() - interval '120 days';
  delete from public.marketplace where status = 'sold' and created_at < now() - interval '60 days';
  delete from public.reports where status <> 'open' and created_at < now() - interval '90 days';
  delete from public.tasks where completed and created_at < now() - interval '180 days';
  delete from cron.job_run_details where end_time < now() - interval '14 days';
$$);

insert into public.app_settings (key, value, is_public) values
  ('banner', '{"enabled": true, "title": "Celebrating 40 Years of Academic Excellence", "subtitle": "1984 - 2024"}', true),
  ('maintenance', '{"enabled": false, "message": "The SRC app is undergoing maintenance. Please check back shortly."}', true),
  ('features', '{"marketplace": true, "social": true, "lost_found": true, "hostel_booking": true, "clubs": true}', true),
  ('student_portal_url', '"https://sip.cctu.edu.gh/"', true),
  ('gpa_scale', '[{"grade":"A","min":80,"point":4.0},{"grade":"B+","min":75,"point":3.5},{"grade":"B","min":70,"point":3.0},{"grade":"C+","min":65,"point":2.5},{"grade":"C","min":60,"point":2.0},{"grade":"D+","min":55,"point":1.5},{"grade":"D","min":50,"point":1.0},{"grade":"F","min":0,"point":0.0}]', true),
  ('support_contact', '{"phone": "", "email": "src@cctu.edu.gh", "whatsapp": ""}', true)
on conflict (key) do nothing;

insert into public.executives (name, position, caption, email, phone, office, department, level, image_url, whatsapp, sort_order) values
 ('Kwesi Mensah','SRC President','Leading with integrity and vision. Committed to student welfare and academic excellence.','president@cctu.edu.gh','+233 24 123 4567','SRC Presidential Office, Main Admin Block','Computer Science','Level 400','https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=400&h=400&fit=crop','https://wa.me/233241234567',1),
 ('Abena Osei','Vice President','Empowering students through advocacy and inclusive leadership.','vicepresident@cctu.edu.gh','+233 24 234 5678','SRC VP Office','Business Administration','Level 400','https://images.unsplash.com/photo-1573497019940-1c28c88b4f3e?w=400&h=400&fit=crop','https://wa.me/233242345678',2),
 ('Michael Asare','General Secretary','Ensuring efficient documentation and smooth SRC operations.','secretary@cctu.edu.gh','+233 24 345 6789','SRC Secretariat','Engineering','Level 400','https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=400&h=400&fit=crop','https://wa.me/233243456789',3),
 ('Felicia Appiah','Financial Secretary','Transparent financial management for student welfare.','finance@cctu.edu.gh','+233 24 456 7890','SRC Finance Office','Accounting','Level 400','https://images.unsplash.com/photo-1580489944761-15a19d654956?w=400&h=400&fit=crop','https://wa.me/233244567890',4),
 ('Daniel Tetteh','Organizer','Creating memorable events and experiences for all students.','organizer@cctu.edu.gh','+233 24 567 8901','SRC Events Office','Event Management','Level 400','https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=400&h=400&fit=crop','https://wa.me/233245678901',5),
 ('Grace Mensah','Women''s Commissioner','Advocating for gender equality and women''s empowerment.','womenscomm@cctu.edu.gh','+233 24 678 9012','Women''s Commission Office','Sociology','Level 400','https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=400&h=400&fit=crop','https://wa.me/233246789012',6),
 ('Samuel Kofi','Public Relations Officer','Connecting students with administration through effective communication.','pro@cctu.edu.gh','+233 24 789 0123','SRC PRO Office','Communication Studies','Level 400','https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=400&h=400&fit=crop','https://wa.me/233247890123',7),
 ('Jennifer Adjei','Academic Affairs Chair','Dedicated to improving academic standards and student success.','academics@cctu.edu.gh','+233 24 890 1234','Academic Affairs Office','Education','Level 400','https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=400&h=400&fit=crop',null,8);

insert into public.news (title, body, category, image_url, pinned) values
 ('SRC Scholarship Applications Now Open','The SRC scholarship scheme is open to all continuing students. Visit the SRC office or download the Student Welfare Fund form under SRC Docs to apply.','Announcement','/images/news-1.webp', true),
 ('Tech Innovation Challenge this Friday at Main Lab','Show off your projects and compete for prizes. Teams of up to four students are welcome. Registration at the SRC Events Office.','Events','/images/news-4.webp', false),
 ('Graduation Ceremony','Details on gowns, guest passes and rehearsal schedules will be shared here. Congratulations to all graduating students!','Announcement','/images/news-2.webp', false),
 ('Library Now Open 24/7 During Exams','The main library will remain open around the clock throughout the examination period. Remember to carry your student ID.','Update','/images/news-3.webp', false);
-- starter news should not ping everyone
delete from public.notifications;

insert into public.events (title, description, type, starts_on, reminder_days, location, rsvp_enabled) values
 ('Second Semester Begins','Start of Second Semester','semester','2027-01-11',3,null,false),
 ('Course Registration Deadline','Last day for course registration (with penalty after)','registration','2027-01-29',3,null,false),
 ('Add/Drop Deadline','Last day to add or drop courses','registration','2027-02-05',2,null,false),
 ('Independence Day','National Holiday','holiday','2027-03-06',2,null,false),
 ('SRC Week Celebration','Annual SRC Week Activities','src','2027-03-15',7,'Great Hall',true),
 ('SRC General Assembly','Second Semester General Assembly','src','2027-02-26',2,'Great Hall',true),
 ('Mid-Semester Exams','Mid-Semester Examinations (Week 8)','examination','2027-03-01',5,null,false),
 ('Good Friday','Public Holiday','holiday','2027-03-26',2,null,false),
 ('Easter Monday','Public Holiday','holiday','2027-03-29',2,null,false),
 ('Second Semester Exams','Second Semester Final Examinations','examination','2027-04-19',7,null,false),
 ('May Day','Workers'' Day - No Classes','holiday','2027-05-01',2,null,false),
 ('Christmas Break','Christmas Holidays Begin','holiday','2026-12-21',3,null,false);

insert into public.hostels (name, description, gender, price_min, price_max, distance, highlight, highlight_icon, amenities, availability, featured, near_campus) values
 ('Atlantic Shores Residency','Premium accommodation with exclusive amenities. Contact the SRC housing office for details.','mixed',2800,null,'2 mins walk from Main Gate','Most Popular','star',array['Wi-Fi','Security','Water','Study room'],'available',true,true),
 ('University Gardens','Spacious rooms in a quiet environment.','mixed',1500,2200,'5 mins walk','Free Fiber Wi-Fi','wifi',array['Wi-Fi','Kitchen'],'available',false,true),
 ('Adinkra Heights','Female-only hostel with shuttle to campus.','female',3000,null,'Shuttle to campus','Shuttle Service','airport_shuttle',array['Shuttle','Security'],'filling_fast',false,false),
 ('Heritage Hall Annex','Affordable rooms close to lecture halls.','mixed',1200,null,'On campus','24/7 Security','security',array['Security'],'fully_booked',false,true),
 ('Independence Hall','Male hall with a common room and TV.','male',1800,null,'On campus','Common Room & TV','sports_esports',array['Common room','TV'],'available',false,true),
 ('Queen''s Court','Female hostel with shared kitchen access.','female',2500,null,'10 mins walk','Kitchen Access','kitchen',array['Kitchen','Wi-Fi'],'available',false,true),
 ('Unity Lodge','Mixed hostel with on-site laundry service.','mixed',1950,null,'8 mins walk','Laundry Service','laundry',array['Laundry','Water'],'available',false,true);

insert into public.documents (title, description, category, icon, file_size, doc_date) values
 ('SRC Constitution','Revised edition including all amendments','constitution','description','2.4 MB','2024-10-12'),
 ('Student Welfare Fund Form','Application for financial assistance','forms','request_quote','850 KB','2024-01-05'),
 ('Academic Grievance Form','Appeal against academic decisions','forms','gavel','1.2 MB','2024-02-14'),
 ('Hostel Complaint Form','Report hostel maintenance issues','forms','apartment','920 KB','2024-03-22'),
 ('Campus Election Guidelines','Rules and regulations for SRC elections','policies','how_to_vote',null,'2023-12-01'),
 ('Disciplinary Code of Conduct','Student code of conduct and disciplinary procedures','policies','policy',null,null),
 ('SRC General Assembly','Minutes from the general assembly meeting','minutes','groups',null,null),
 ('Executive Council Briefing','Weekly executive council meeting highlights','minutes','summarize',null,null);

insert into public.resources (kind, title, course_code, course_name, faculty, category, file_size, year, level) values
 ('past_question','2023 End of Sem','ENG 302','Advanced Engineering Math','engineering','past_questions','1.2 MB',2023,'300'),
 ('past_question','2022 Mid-Sem','ENG 302','Advanced Engineering Math','engineering','past_questions','850 KB',2022,'300'),
 ('past_question','2021 End of Sem','ENG 302','Advanced Engineering Math','engineering','past_questions','1.5 MB',2021,'300'),
 ('past_question','2021 End of Sem','COMP 201','Data Structures & Algorithms','applied_sciences','past_questions','2.4 MB',2021,'200'),
 ('past_question','2020 End of Sem','COMP 201','Data Structures & Algorithms','applied_sciences','past_questions','1.8 MB',2020,'200'),
 ('past_question','2023 End of Sem','MKT 201','Principles of Marketing','business','past_questions','1.1 MB',2023,'200'),
 ('past_question','2022 End of Sem','CHEM 203','Organic Chemistry','applied_sciences','past_questions','1.6 MB',2022,'200'),
 ('material','Lecture Notes','CSC 101','Introduction to Programming','applied_sciences','lecture_notes',null,null,'100'),
 ('material','Lecture Notes','CSC 103','Digital Literacy','applied_sciences','lecture_notes',null,null,'100'),
 ('material','Slides','COMP 201','Data Structures & Algorithms','applied_sciences','slides',null,null,'200'),
 ('material','Lecture Notes','CSC 205','Database Management','applied_sciences','lecture_notes',null,null,'200'),
 ('material','Textbook','ENG 101','Engineering Mathematics I','engineering','textbooks',null,null,'100'),
 ('material','Slides','MEC 203','Thermodynamics','engineering','slides',null,null,'200'),
 ('material','Lecture Notes','MGT 101','Principles of Management','business','lecture_notes',null,null,'100'),
 ('material','Slides','MKT 205','Marketing Management','business','slides',null,null,'200');

insert into public.clubs (name, category, description, meeting_info) values
 ('CCTU Tech Society','Tech','Coding, robotics and innovation challenges for all students.','Fridays, 4 PM — Main Lab'),
 ('Debate & Public Speaking Club','Academic','Sharpen your voice and represent CCTU at inter-university debates.','Wednesdays, 5 PM'),
 ('Red Cross Society','Social','First aid training and community outreach.','Saturdays, 9 AM'),
 ('CCTU Sports Union','Sports','Football, basketball, athletics and inter-departmental games.','Daily at the sports complex'),
 ('Fashion & Design Guild','Arts & Culture','Showcases, exhibitions and collaborations for creatives.','Thursdays, 3 PM');

insert into public.campus_contacts (name, category, phone, location, hours, sort_order) values
 ('National Emergency','Emergency','112',null,'24/7',1),
 ('Police','Emergency','191',null,'24/7',2),
 ('Fire Service','Emergency','192',null,'24/7',3),
 ('Ambulance','Emergency','193',null,'24/7',4),
 ('Campus Security','Security',null,'Main Gate','24/7',10),
 ('University Clinic','Health',null,'Clinic Block','Mon–Sat',11),
 ('SRC Secretariat','Welfare',null,'SRC Office, Main Admin Block','Mon–Fri, 8 AM – 5 PM',12),
 ('Counselling Unit','Welfare',null,'Student Affairs','Mon–Fri',13),
 ('Academic Affairs','Academic',null,'Admin Block','Mon–Fri',14);
