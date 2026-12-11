import type { UploadFolder } from '../lib/media'
import { LEVELS, SCHOOLS } from '../lib/utils'

export type FieldType = 'text' | 'textarea' | 'number' | 'date' | 'time' | 'bool' | 'select' | 'image' | 'file' | 'tags' | 'json'
export interface Field {
  name: string
  label: string
  type: FieldType
  required?: boolean
  options?: { value: string; label: string }[]
  folder?: UploadFolder
  placeholder?: string
  default?: unknown
  wide?: boolean
}
export interface Collection {
  table: string
  label: string
  icon: string
  order: string
  ascending?: boolean
  title: (row: Record<string, any>) => string
  subtitle?: (row: Record<string, any>) => string
  image?: string
  fields: Field[]
  /** Query keys to invalidate after changes so students see updates. */
  invalidate: string[]
}

const opts = (xs: string[]) => xs.map((x) => ({ value: x, label: x }))
const schools = SCHOOLS.map((s) => ({ value: s.key, label: s.name }))
const levels = opts(LEVELS)

export const COLLECTIONS: Collection[] = [
  {
    table: 'news', label: 'News', icon: 'newspaper', order: 'created_at', ascending: false, image: 'image_url', invalidate: ['news'],
    title: (r) => r.title, subtitle: (r) => `${r.category} • ${r.published ? 'published' : 'draft'}${r.pinned ? ' • pinned' : ''}`,
    fields: [
      { name: 'title', label: 'Title', type: 'text', required: true, wide: true },
      { name: 'category', label: 'Category', type: 'select', options: opts(['Announcement', 'Academic', 'Event', 'Sports', 'Welfare', 'Achievement']), default: 'Announcement' },
      { name: 'image_url', label: 'Cover image', type: 'image', folder: 'news' },
      { name: 'body', label: 'Body', type: 'textarea', wide: true },
      { name: 'published', label: 'Published (notifies all students)', type: 'bool', default: true },
      { name: 'pinned', label: 'Pinned to top', type: 'bool', default: false },
    ],
  },
  {
    table: 'events', label: 'Events', icon: 'event', order: 'starts_on', ascending: false, image: 'image_url', invalidate: ['events'],
    title: (r) => r.title, subtitle: (r) => `${r.starts_on} • ${r.type}${r.rsvp_enabled ? ` • ${r.rsvp_count} RSVPs` : ''}${r.published === false ? ' • unpublished' : ''}`,
    fields: [
      { name: 'title', label: 'Title', type: 'text', required: true, wide: true },
      { name: 'type', label: 'Type', type: 'select', options: opts(['semester', 'registration', 'examination', 'holiday', 'src', 'social', 'sports', 'academic']), default: 'src' },
      { name: 'location', label: 'Location', type: 'text' },
      { name: 'starts_on', label: 'Starts on', type: 'date', required: true },
      { name: 'ends_on', label: 'Ends on', type: 'date' },
      { name: 'start_time', label: 'Start time', type: 'time' },
      { name: 'capacity', label: 'Capacity (blank = unlimited)', type: 'number' },
      { name: 'image_url', label: 'Image', type: 'image', folder: 'events' },
      { name: 'description', label: 'Description', type: 'textarea', wide: true },
      { name: 'rsvp_enabled', label: 'Allow RSVPs', type: 'bool', default: false },
      { name: 'published', label: 'Published (visible to students)', type: 'bool', default: true },
    ],
  },
  {
    table: 'executives', label: 'Executives', icon: 'groups', order: 'sort_order', image: 'image_url', invalidate: ['executives'],
    title: (r) => r.name, subtitle: (r) => `${r.position}${r.active ? '' : ' • inactive'}`,
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true },
      { name: 'position', label: 'Position', type: 'text', required: true },
      { name: 'caption', label: 'Caption / motto', type: 'text', wide: true },
      { name: 'image_url', label: 'Photo', type: 'image', folder: 'executives' },
      { name: 'email', label: 'Email', type: 'text' }, { name: 'phone', label: 'Phone', type: 'text' },
      { name: 'whatsapp', label: 'WhatsApp', type: 'text' }, { name: 'office', label: 'Office', type: 'text' },
      { name: 'department', label: 'Department', type: 'text' }, { name: 'level', label: 'Level', type: 'text' },
      { name: 'instagram', label: 'Instagram URL', type: 'text' }, { name: 'twitter', label: 'X / Twitter URL', type: 'text' },
      { name: 'linkedin', label: 'LinkedIn URL', type: 'text' },
      { name: 'sort_order', label: 'Sort order', type: 'number', default: 0 },
      { name: 'active', label: 'Active', type: 'bool', default: true },
    ],
  },
  {
    table: 'hostels', label: 'Hostels', icon: 'home_work', order: 'name', image: 'image_url', invalidate: ['hostels'],
    title: (r) => r.name, subtitle: (r) => `${r.gender} • GH₵${r.price_min} • ${r.availability}${r.featured ? ' • featured' : ''}${r.published === false ? ' • unpublished' : ''}`,
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true },
      { name: 'gender', label: 'Gender', type: 'select', options: opts(['mixed', 'male', 'female']), default: 'mixed' },
      { name: 'price_min', label: 'Price from (GH₵/yr)', type: 'number', required: true },
      { name: 'price_max', label: 'Price to (GH₵/yr)', type: 'number' },
      { name: 'location', label: 'Location', type: 'text' }, { name: 'distance', label: 'Distance (e.g. 5 min walk)', type: 'text' },
      { name: 'availability', label: 'Availability', type: 'select', options: opts(['available', 'filling_fast', 'fully_booked']), default: 'available' },
      { name: 'highlight', label: 'Highlight', type: 'text' }, { name: 'highlight_icon', label: 'Highlight icon name (e.g. star, wifi, bolt)', type: 'text' },
      { name: 'amenities', label: 'Amenities (comma separated)', type: 'tags', wide: true },
      { name: 'image_url', label: 'Image', type: 'image', folder: 'hostels' },
      { name: 'contact_phone', label: 'Contact phone', type: 'text' }, { name: 'contact_whatsapp', label: 'WhatsApp', type: 'text' },
      { name: 'description', label: 'Description', type: 'textarea', wide: true },
      { name: 'near_campus', label: 'Near campus', type: 'bool', default: false },
      { name: 'featured', label: 'Featured', type: 'bool', default: false },
      { name: 'published', label: 'Published (visible to students)', type: 'bool', default: true },
    ],
  },
  {
    table: 'documents', label: 'SRC Documents', icon: 'description', order: 'doc_date', ascending: false, invalidate: ['documents'],
    title: (r) => r.title, subtitle: (r) => `${r.category} • ${r.file_url ? r.file_type : 'no file yet'}${r.published === false ? ' • unpublished' : ''}`,
    fields: [
      { name: 'title', label: 'Title', type: 'text', required: true, wide: true },
      { name: 'category', label: 'Category', type: 'select', options: opts(['constitution', 'forms', 'policies', 'minutes', 'reports']), required: true, default: 'forms' },
      { name: 'icon', label: 'Icon name (e.g. description, gavel)', type: 'text', default: 'description' },
      { name: 'doc_date', label: 'Date', type: 'date' },
      { name: 'file_url', label: 'File (PDF/DOC, max 10 MB)', type: 'file', folder: 'documents', wide: true },
      { name: 'file_type', label: 'File type', type: 'text', default: 'pdf' }, { name: 'file_size', label: 'File size label', type: 'text' },
      { name: 'description', label: 'Description', type: 'textarea', wide: true },
      { name: 'published', label: 'Published (visible to students)', type: 'bool', default: true },
    ],
  },
  {
    table: 'resources', label: 'Past Qs & Materials', icon: 'menu_book', order: 'created_at', ascending: false, invalidate: ['resources'],
    title: (r) => `${r.course_code} — ${r.title}`, subtitle: (r) => `${r.kind === 'past_question' ? 'Past question' : 'Material'} • ${r.faculty}${r.level ? ` • L${r.level}` : ''}`,
    fields: [
      { name: 'kind', label: 'Kind', type: 'select', options: [{ value: 'past_question', label: 'Past question' }, { value: 'material', label: 'Course material' }], required: true, default: 'past_question' },
      { name: 'category', label: 'Category', type: 'select', options: opts(['past_questions', 'lecture_notes', 'slides', 'textbooks', 'assignments']), default: 'past_questions' },
      { name: 'title', label: 'Title', type: 'text', required: true, wide: true },
      { name: 'course_code', label: 'Course code', type: 'text', required: true }, { name: 'course_name', label: 'Course name', type: 'text', required: true },
      { name: 'faculty', label: 'School', type: 'select', options: schools, required: true },
      { name: 'department', label: 'Department', type: 'text' },
      { name: 'level', label: 'Level', type: 'select', options: levels }, { name: 'semester', label: 'Semester', type: 'select', options: opts(['1', '2']) },
      { name: 'year', label: 'Year', type: 'number' },
      { name: 'file_url', label: 'File (max 10 MB)', type: 'file', folder: 'resources', wide: true },
      { name: 'file_type', label: 'File type', type: 'text', default: 'pdf' }, { name: 'file_size', label: 'File size label', type: 'text' },
    ],
  },
  {
    table: 'timetables', label: 'Timetables', icon: 'calendar_month', order: 'department_name', invalidate: ['timetables'],
    title: (r) => `${r.department_name} — ${r.level}`, subtitle: (r) => `${r.kind} timetable • ${r.school}`,
    fields: [
      { name: 'kind', label: 'Kind', type: 'select', options: opts(['class', 'exam']), required: true, default: 'class' },
      { name: 'school', label: 'School', type: 'select', options: schools, required: true },
      { name: 'department_name', label: 'Department name (must match profile department)', type: 'text', required: true, wide: true },
      { name: 'department_key', label: 'Department key (e.g. computer_science)', type: 'text', required: true },
      { name: 'level', label: 'Level (100…400, or HND I, BTECH II…)', type: 'text', required: true },
      { name: 'data', label: 'Timetable JSON', type: 'json', required: true, wide: true, default: { timetable: { monday: [{ time: '8:00 - 10:00 AM', subject: 'CSC 101', room: 'LT1', lecturer: 'Dr. X' }] }, subjects: { 'CSC 101': 'Introduction to Computing' } } },
    ],
  },
  {
    table: 'clubs', label: 'Clubs', icon: 'diversity_3', order: 'name', image: 'image_url', invalidate: ['clubs'],
    title: (r) => r.name, subtitle: (r) => `${r.category} • ${r.member_count} members${r.active ? '' : ' • inactive'}`,
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true },
      { name: 'category', label: 'Category', type: 'select', options: opts(['Academic', 'Tech', 'Sports', 'Arts & Culture', 'Religious', 'Social', 'Service']), default: 'Academic' },
      { name: 'image_url', label: 'Logo', type: 'image', folder: 'clubs' },
      { name: 'contact', label: 'Contact', type: 'text' }, { name: 'meeting_info', label: 'Meeting info', type: 'text' },
      { name: 'description', label: 'Description', type: 'textarea', wide: true },
      { name: 'active', label: 'Active', type: 'bool', default: true },
    ],
  },
  {
    table: 'campus_contacts', label: 'Directory', icon: 'contact_phone', order: 'sort_order', invalidate: ['campus_contacts'],
    title: (r) => r.name, subtitle: (r) => `${r.category}${r.phone ? ` • ${r.phone}` : ''}`,
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true },
      { name: 'category', label: 'Category', type: 'select', options: opts(['Emergency', 'Health', 'Security', 'Academic', 'Welfare', 'Administration', 'Transport', 'Other']), default: 'Other' },
      { name: 'phone', label: 'Phone', type: 'text' }, { name: 'email', label: 'Email', type: 'text' },
      { name: 'location', label: 'Location', type: 'text' }, { name: 'hours', label: 'Hours', type: 'text' },
      { name: 'sort_order', label: 'Sort order', type: 'number', default: 0 },
    ],
  },
]
