export type Role = 'student' | 'admin' | 'super_admin'

export interface Profile {
  id: string
  full_name: string
  student_id: string | null
  email: string | null
  phone: string | null
  avatar_url: string | null
  school: string | null
  department: string | null
  level: string | null
  bio: string | null
  role: Role
  is_suspended: boolean
  notifications_seen_at: string
  created_at: string
  verification_status: VerificationStatus
  verified_at: string | null
  verification_note: string | null
  verification_requested_at: string | null
  id_photo_public_id: string | null
  pending_student_id: string | null
  notify_prefs: Record<string, boolean>
}

export type VerificationStatus = 'unverified' | 'verified' | 'rejected'

export interface Banner {
  id: string; title: string; subtitle: string | null; image_url: string | null; alt_text: string | null
  link_url: string | null; cta_label: string | null; starts_at: string | null; ends_at: string | null
  sort_order: number; active: boolean; created_at: string
}

export const CARD_LINK_KINDS = ['website', 'portfolio', 'instagram', 'tiktok', 'x', 'linkedin', 'whatsapp', 'facebook', 'youtube', 'github', 'snapchat', 'telegram', 'other'] as const
export type CardLinkKind = (typeof CARD_LINK_KINDS)[number]
export interface CardLink { kind: CardLinkKind; url: string; label?: string }

export interface MyCard {
  user_id: string; code: string; mode: 'page' | 'link'; target_url: string | null; links: CardLink[]
  show_phone: boolean; show_whatsapp: boolean; whatsapp: string | null; links_disabled: boolean
  disabled_reason: string | null; active: boolean
}

/** What /c/:code shows (from the card_lookup RPC). */
export interface CardLookup {
  status: 'active' | 'pending' | 'not_found'
  viewer?: 'public' | 'staff'
  full_name?: string; avatar_url?: string | null; department?: string | null; level?: string | null; school?: string | null
  mode?: 'page' | 'link'; target_url?: string | null; links?: CardLink[]; phone?: string | null; whatsapp?: string | null
  links_disabled?: boolean
  // staff view only
  student_id?: string | null; verification_status?: VerificationStatus; role?: Role; suspended?: boolean
  card_active?: boolean; member_since?: string; verified_at?: string | null
}

export interface PublicProfile {
  id: string
  full_name: string
  avatar_url: string | null
  department: string | null
  level: string | null
  role: Role
}

export interface News {
  id: string; title: string; body: string; category: string; image_url: string | null
  pinned: boolean; published: boolean; created_at: string
}

export interface EventItem {
  id: string; title: string; description: string; type: string; starts_on: string; ends_on: string | null
  start_time: string | null; location: string | null; image_url: string | null; rsvp_enabled: boolean
  rsvp_count: number; capacity: number | null; reminder_days: number
}

export interface Executive {
  id: string; name: string; position: string; caption: string; email: string | null; phone: string | null
  office: string | null; department: string | null; level: string | null; image_url: string | null
  whatsapp: string | null; instagram: string | null; twitter: string | null; linkedin: string | null
  sort_order: number; active: boolean
}

export interface Post {
  id: string; author_id: string; content: string; image_url: string | null; hashtags: string[]
  poll_options: string[] | null; poll_counts: number[] | null; likes_count: number; comments_count: number
  is_hidden: boolean; is_announcement: boolean; created_at: string
  author?: PublicProfile | null
}

export interface Comment { id: string; post_id: string; author_id: string; content: string; created_at: string; author?: PublicProfile | null }

export interface LostFoundItem {
  id: string; reporter_id: string; type: 'lost' | 'found'; title: string; category: string; description: string
  location: string; item_date: string; contact: string | null; image_url: string | null; status: 'open' | 'resolved'
  is_hidden: boolean; created_at: string
}

export interface Listing {
  id: string; seller_id: string; title: string; description: string; price: number; category: string
  condition: string; image_url: string | null; contact: string | null; status: 'available' | 'sold'; is_hidden: boolean; created_at: string
  seller?: PublicProfile | null
}

export interface Hostel {
  id: string; name: string; description: string; gender: 'male' | 'female' | 'mixed'; price_min: number; price_max: number | null
  location: string | null; distance: string | null; near_campus: boolean; highlight: string | null; highlight_icon: string | null
  amenities: string[]; image_url: string | null; availability: 'available' | 'filling_fast' | 'fully_booked'; featured: boolean
  contact_phone: string | null; contact_whatsapp: string | null
}

export interface Booking {
  id: string; hostel_id: string; user_id: string; room_type: string | null; message: string | null; phone: string | null
  status: 'pending' | 'approved' | 'declined' | 'cancelled' | 'waitlisted'; admin_note: string | null; created_at: string
  hostel?: { name: string } | null
}

export interface DocumentItem {
  id: string; title: string; description: string; category: string; icon: string; file_url: string | null
  file_type: string; file_size: string | null; doc_date: string | null
}

export interface Resource {
  id: string; kind: 'material' | 'past_question'; title: string; course_code: string; course_name: string; faculty: string
  department: string | null; level: string | null; semester: string | null; category: string; file_url: string | null
  file_type: string; file_size: string | null; year: number | null
}

export interface Timetable {
  id: string; kind: 'class' | 'exam'; school: string; department_key: string; department_name: string; level: string
  data: ClassTimetableData | ExamTimetableData
}
export interface ClassSlot { time: string; lecturer?: string; room?: string; subject?: string }
export interface ClassTimetableData {
  subjects?: Record<string, string>; lecturers?: Record<string, string>; rooms?: Record<string, string>
  timetable: Partial<Record<string, ClassSlot[]>>
}
export interface ExamTimetableData { courses: { code: string; day: string; time: string; date?: string; venue?: string }[] }

export interface Task { id: string; title: string; course: string | null; deadline: string | null; priority: 'low' | 'medium' | 'high'; completed: boolean; created_at: string }

export interface Feedback {
  id: string; category: string; subject: string; message: string; anonymous: boolean
  status: 'open' | 'in_review' | 'resolved' | 'closed'; admin_response: string | null; created_at: string; updated_at: string
}

export interface Notification { id: string; user_id: string | null; title: string; body: string; link: string | null; icon: string; created_at: string }

export interface Club { id: string; name: string; category: string; description: string; image_url: string | null; contact: string | null; meeting_info: string | null; member_count: number; active: boolean }

export interface Contact { id: string; name: string; category: string; phone: string | null; email: string | null; location: string | null; hours: string | null; sort_order: number }
