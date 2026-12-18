/** Built-in form templates (spec 053). Each is a complete, valid definition with sensible settings. */
import type { FormDefinition } from '@loomwork-cms/forms';
import type { FormSettings } from './settings.js';

export interface FormTemplate {
  key: string;
  name: string;
  description: string;
  definition: FormDefinition;
  settings: FormSettings & { pipeline?: { steps: Array<Record<string, unknown> & { type: string }> } };
}

const name = { key: 'name', type: 'short_text', label: 'Your name', required: true, width: 'half' } as const;
const email = { key: 'email', type: 'email', label: 'Email', required: true, width: 'half' } as const;
const phone = { key: 'phone', type: 'phone', label: 'Phone', width: 'half' } as const;
const consent = { key: 'consent', type: 'consent', label: 'I agree that you may store my answers to reply to me.', required: true } as const;
const utm = { key: 'utm_source', type: 'hidden', source: 'query' } as const;
const autoreply = (subject: string, body: string): FormSettings['autoreply'] => ({ enabled: true, email_field: 'email', subject, body });

export const FORM_TEMPLATES: FormTemplate[] = [
  {
    key: 'contact',
    name: 'Contact',
    description: 'Name, email and a message, on one page.',
    definition: {
      version: 1,
      layout: 'single',
      fields: [name, email, { key: 'message', type: 'long_text', label: 'Message', required: true, validation: { max_length: 5000 } }, utm],
      endings: [{ id: 'thanks', title: 'Thanks, {name}!', message: 'We read every message and reply within two working days.' }],
    },
    settings: { spam: { min_seconds: 3 } },
  },
  {
    key: 'quote-request',
    name: 'Quote request',
    description: 'What the customer needs, when, and their budget, with a lead score.',
    definition: {
      version: 1,
      layout: 'steps',
      fields: [
        { key: 'service', type: 'single_choice', label: 'What do you need?', required: true, options: [
          { value: 'design', label: 'Design', score: 10 },
          { value: 'build', label: 'Build', score: 20 },
          { value: 'support', label: 'Ongoing support', score: 15 },
          { value: 'other', label: 'Something else', score: 0 },
        ] },
        { key: 'details', type: 'long_text', label: 'Tell us about the project', required: true },
        { key: 'budget', type: 'dropdown', label: 'Budget', required: true, options: [
          { value: 'under_5k', label: 'Under 5,000', score: 0 },
          { value: '5k_20k', label: '5,000 to 20,000', score: 20 },
          { value: 'over_20k', label: 'Over 20,000', score: 40 },
        ] },
        { key: 'deadline', type: 'date', label: 'When do you need it?' },
        name,
        email,
        { key: 'company', type: 'short_text', label: 'Company', width: 'half' },
        phone,
        utm,
      ],
      steps: [
        { id: 'need', title: 'Your project', fields: ['service', 'details'] },
        { id: 'budget', title: 'Budget and timing', fields: ['budget', 'deadline'] },
        { id: 'contact', title: 'How to reach you', fields: ['name', 'email', 'company', 'phone'] },
      ],
      endings: [{ id: 'thanks', title: 'Thank you!', message: 'We will send a quote within three working days.' }],
    },
    settings: {
      pipeline: {
        steps: [
          { id: 'notify', name: 'Notify sales', type: 'notify', config: { to: [], subject: 'Quote request: {service} ({budget})', body: '{all_fields}\n\nLead score: {score}' } },
          { id: 'hot', name: 'Tag hot leads', type: 'update', when: { field: '$score', op: 'gte', value: 50 }, config: { tags_add: ['hot'], due_in_hours: 24 } },
        ],
      },
    },
  },
  {
    key: 'event-inquiry',
    name: 'Catering or event inquiry',
    description: 'Date, guests and budget, with an estimate and routing for large events.',
    definition: {
      version: 1,
      layout: 'steps',
      fields: [
        { key: 'event_type', type: 'single_choice', label: 'What are you planning?', required: true, options: [
          { value: 'private_dinner', label: 'Private dinner' },
          { value: 'wedding', label: 'Wedding' },
          { value: 'corporate', label: 'Corporate event' },
          { value: 'other', label: 'Something else' },
        ] },
        { key: 'event_date', type: 'date', label: 'Date', required: true, width: 'half' },
        { key: 'guests', type: 'number', label: 'Number of guests', required: true, validation: { min: 1, max: 1000 }, width: 'half' },
        { key: 'per_person', type: 'number', label: 'Budget per person', validation: { min: 0 }, width: 'half' },
        { key: 'estimate', type: 'calculation', label: 'Estimated total', formula: 'round({guests} * {per_person}, 0)', decimals: 0 },
        { key: 'details', type: 'long_text', label: 'Anything else we should know?' },
        name,
        email,
        phone,
      ],
      steps: [
        { id: 'event', title: 'Your event', fields: ['event_type', 'event_date', 'guests', 'per_person', 'estimate', 'details'] },
        { id: 'contact', title: 'How to reach you', fields: ['name', 'email', 'phone'] },
      ],
      endings: [{ id: 'thanks', title: 'Thank you, {name}!', message: 'Our events team replies within one working day.' }],
    },
    settings: {
      pipeline: {
        steps: [
          { id: 'route', name: 'Large events', type: 'branch', config: { paths: [{ name: '50 guests or more', when: { field: 'guests', op: 'gte', value: 50 }, goto: 'large' }], otherwise: 'notify' } },
          { id: 'large', name: 'Tag large event', type: 'update', config: { tags_add: ['large-event'], due_in_hours: 24 } },
          { id: 'notify', name: 'Notify the events team', type: 'notify', config: { to: [], subject: 'Event inquiry: {event_type} for {guests} on {event_date}' } },
        ],
      },
    },
  },
  {
    key: 'event-registration',
    name: 'Event registration',
    description: 'Registration with ticket type, dietary needs and a confirmation email.',
    definition: {
      version: 1,
      layout: 'single',
      fields: [
        name,
        email,
        { key: 'ticket', type: 'single_choice', label: 'Ticket', required: true, options: [
          { value: 'standard', label: 'Standard' },
          { value: 'student', label: 'Student' },
          { value: 'speaker', label: 'Speaker' },
        ] },
        { key: 'dietary', type: 'multi_choice', label: 'Dietary needs', options: [
          { value: 'vegetarian', label: 'Vegetarian' },
          { value: 'vegan', label: 'Vegan' },
          { value: 'gluten_free', label: 'Gluten free' },
        ] },
        { key: 'company', type: 'short_text', label: 'Company or school' },
        consent,
      ],
      endings: [{ id: 'registered', title: "You're registered", message: 'A confirmation is on its way to {email}.' }],
    },
    settings: {
      autoreply: autoreply('You are registered', 'Hi {name},\n\nThanks for registering ({ticket}). We look forward to seeing you.'),
      limits: { one_per_email: true, closed_message: 'Registration is closed.' },
    },
  },
  {
    key: 'newsletter',
    name: 'Newsletter sign-up',
    description: 'Email and interests, one entry per address.',
    definition: {
      version: 1,
      layout: 'single',
      fields: [
        { key: 'email', type: 'email', label: 'Email', required: true },
        { key: 'first_name', type: 'short_text', label: 'First name' },
        { key: 'interests', type: 'multi_choice', label: 'What would you like to hear about?', options: [
          { value: 'news', label: 'News' },
          { value: 'offers', label: 'Offers' },
          { value: 'events', label: 'Events' },
        ] },
        { key: 'consent', type: 'consent', label: 'Send me the newsletter. I can unsubscribe at any time.', required: true },
        utm,
      ],
      endings: [{ id: 'subscribed', title: 'Subscribed', message: 'Thanks! Look out for the next issue.' }],
    },
    settings: { notify: { enabled: false }, limits: { one_per_email: true } },
  },
  {
    key: 'nps-survey',
    name: 'NPS survey',
    description: 'How likely people are to recommend you, and why, with follow-up for low scores.',
    definition: {
      version: 1,
      layout: 'steps',
      fields: [
        { key: 'score', type: 'nps', label: 'How likely are you to recommend us to a friend or colleague?', required: true, labels: { min: 'Not at all likely', max: 'Extremely likely' } },
        { key: 'reason', type: 'long_text', label: 'What is the main reason for your score?' },
        { key: 'improve', type: 'long_text', label: 'What could we do better?', show_if: { all: [{ field: 'score', op: 'lte', value: 6 }] } },
        { key: 'email', type: 'email', label: 'Email (if you would like a reply)' },
        { key: 'customer_id', type: 'hidden', source: 'query' },
      ],
      endings: [{ id: 'thanks', title: 'Thank you', message: 'Your feedback helps us improve.' }],
    },
    settings: {
      pipeline: {
        steps: [
          { id: 'detractor', name: 'Follow up on low scores', type: 'update', when: { field: 'score', op: 'lte', value: 6 }, config: { tags_add: ['detractor'], status: 'in_progress', due_in_hours: 48 } },
          { id: 'notify', name: 'Notify', type: 'notify', when: { field: 'score', op: 'lte', value: 6 }, config: { to: [], subject: 'Low NPS score ({score}) from {email}' } },
        ],
      },
    },
  },
  {
    key: 'customer-feedback',
    name: 'Customer feedback',
    description: 'Ratings, what went well and what did not.',
    definition: {
      version: 1,
      layout: 'steps',
      fields: [
        { key: 'overall', type: 'rating', label: 'Overall, how was your experience?', required: true, max: 5 },
        { key: 'areas', type: 'multi_choice', label: 'What stood out?', options: [
          { value: 'quality', label: 'Quality' },
          { value: 'service', label: 'Service' },
          { value: 'price', label: 'Price' },
          { value: 'speed', label: 'Speed' },
        ] },
        { key: 'ease', type: 'scale', label: 'How easy was it to work with us?', min: 1, max: 7, labels: { min: 'Hard', max: 'Easy' } },
        { key: 'comments', type: 'long_text', label: 'Anything else?' },
        { key: 'email', type: 'email', label: 'Email (optional)' },
      ],
      endings: [{ id: 'thanks', title: 'Thank you!', message: 'We read every response.' }],
    },
    settings: {},
  },
  {
    key: 'job-application',
    name: 'Job application',
    description: 'Contact details, role, CV upload and a review step.',
    definition: {
      version: 1,
      layout: 'steps',
      fields: [
        { key: 'applicant', type: 'name', label: 'Your name', required: true },
        email,
        phone,
        { key: 'role', type: 'dropdown', label: 'Role', required: true, options: [
          { value: 'designer', label: 'Designer' },
          { value: 'developer', label: 'Developer' },
          { value: 'producer', label: 'Producer' },
        ] },
        { key: 'portfolio', type: 'url', label: 'Portfolio or LinkedIn' },
        { key: 'cv', type: 'file', label: 'CV (PDF)', required: true, accept: ['application/pdf'] },
        { key: 'cover', type: 'long_text', label: 'Why this role?', validation: { max_length: 3000 } },
        { key: 'right_to_work', type: 'yes_no', label: 'Do you have the right to work here?', required: true },
        consent,
        { key: 'interview_notes', type: 'long_text', label: 'Interview notes', admin_only: true },
      ],
      steps: [
        { id: 'you', title: 'About you', fields: ['applicant', 'email', 'phone'] },
        { id: 'role', title: 'The role', fields: ['role', 'portfolio', 'cv', 'cover', 'right_to_work', 'consent', 'interview_notes'] },
      ],
      endings: [{ id: 'thanks', title: 'Application received', message: 'Thank you. We reply to every application within two weeks.' }],
    },
    settings: {
      autoreply: autoreply('We received your application', 'Thank you for applying. We reply to every application within two weeks.'),
      workflow: { statuses: ['new', 'screening', 'interview', 'offer', 'done'], dispositions: ['hired', 'declined', 'withdrawn'] },
    },
  },
  {
    key: 'support-request',
    name: 'Support request',
    description: 'Topic, urgency and details, routed by topic.',
    definition: {
      version: 1,
      layout: 'single',
      fields: [
        name,
        email,
        { key: 'topic', type: 'single_choice', label: 'Topic', required: true, options: [
          { value: 'billing', label: 'Billing' },
          { value: 'technical', label: 'Technical problem' },
          { value: 'account', label: 'Account' },
          { value: 'other', label: 'Something else' },
        ] },
        { key: 'urgency', type: 'single_choice', label: 'How urgent is it?', required: true, options: [
          { value: 'low', label: 'Low' },
          { value: 'normal', label: 'Normal' },
          { value: 'high', label: 'High', score: 10 },
        ] },
        { key: 'details', type: 'long_text', label: 'What happened?', required: true },
        { key: 'screenshot', type: 'file', label: 'Screenshot', accept: ['image/png', 'image/jpeg'] },
      ],
      endings: [{ id: 'thanks', title: 'We are on it', message: 'Thanks, {name}. Our support team will reply soon.' }],
    },
    settings: {
      pipeline: {
        steps: [
          { id: 'route', name: 'Route by topic', type: 'branch', config: { paths: [
            { name: 'Billing', when: { field: 'topic', op: 'eq', value: 'billing' }, goto: 'billing' },
            { name: 'Technical', when: { field: 'topic', op: 'eq', value: 'technical' }, goto: 'technical' },
          ], otherwise: 'general' } },
          { id: 'billing', name: 'Billing team', type: 'update', config: { tags_add: ['billing'] }, next: 'urgent' },
          { id: 'technical', name: 'Technical team', type: 'update', config: { tags_add: ['technical'] }, next: 'urgent' },
          { id: 'general', name: 'General', type: 'update', config: { tags_add: ['general'] } },
          { id: 'urgent', name: 'Urgent', type: 'update', when: { field: 'urgency', op: 'eq', value: 'high' }, config: { tags_add: ['urgent'], due_in_hours: 4 } },
          { id: 'notify', name: 'Notify support', type: 'notify', config: { to: [], subject: '[{topic}] {urgency} from {name}' } },
          { id: 'reply', name: 'Confirm to the customer', type: 'autoreply', config: { email_field: 'email', subject: 'We received your request', body: 'Hi {name},\n\nThanks for getting in touch about {topic}. We will reply soon.' } },
        ],
      },
    },
  },
];

export const templateByKey = (key: string) => FORM_TEMPLATES.find((t) => t.key === key);
