import { addDays } from '../../data/dates';

interface SeasonCopy {
  title: string;
  titleAr: string;
  /** Depends on the moon sighting. */
  approximate?: boolean;
  weekly?: boolean;
  theme: string;
  themeAr: string;
  output: string;
  outputAr: string;
}

export interface Season extends SeasonCopy {
  id: string;
  start: string; // YYYY-MM-DD
  end: string;
}

/** Content for an event is made this many days ahead: the length of the rolling queue. */
export const LEAD_DAYS = 7;

const RAMADAN: SeasonCopy = {
  title: 'Ramadan', titleAr: 'رمضان', approximate: true,
  theme: 'The day moves to iftar and suhoor. Show how you handle the rush after iftar, with Ramadan hours and offers.',
  themeAr: 'اليوم كله بيتنقل للفطار والسحور. ورّي الناس بتتعامل إزاي مع زحمة ما بعد الفطار، مع مواعيد وعروض رمضان.',
  output: 'short videos timed for after iftar, posts with Ramadan hours', outputAr: 'فيديوهات قصيرة تنزل بعد الفطار، وبوستات بمواعيد رمضان',
};
const EID_FITR: SeasonCopy = {
  title: 'Eid al-Fitr', titleAr: 'عيد الفطر', approximate: true,
  theme: 'Families and friends go out together. Greetings first, then holiday hours and group orders.',
  themeAr: 'خروجات العائلات والصحاب. ابدأ بالمعايدة وبعدها مواعيد العيد وطلبات المجموعات.',
  output: 'a greeting image, holiday hours, one short video', outputAr: 'صورة معايدة، مواعيد العيد، وفيديو قصير',
};
const EID_ADHA: SeasonCopy = {
  title: 'Eid al-Adha', titleAr: 'عيد الأضحى', approximate: true,
  theme: 'A long holiday when many people leave Cairo. Greetings, holiday hours, and who is still open.',
  themeAr: 'إجازة طويلة وناس كتير بتسافر. معايدة ومواعيد الإجازة ومين فاتح.',
  output: 'a greeting image, posts with holiday hours', outputAr: 'صورة معايدة وبوستات بمواعيد الإجازة',
};

/** Astronomical estimates. Extend the list each year. */
const LUNAR: [string, string, string, SeasonCopy][] = [
  ['ramadan', '2027-02-08', '2027-03-09', RAMADAN],
  ['eid-fitr', '2027-03-10', '2027-03-12', EID_FITR],
  ['eid-adha', '2027-05-16', '2027-05-19', EID_ADHA],
  ['ramadan', '2028-01-28', '2028-02-25', RAMADAN],
  ['eid-fitr', '2028-02-26', '2028-02-28', EID_FITR],
  ['eid-adha', '2028-05-05', '2028-05-08', EID_ADHA],
];

const YEARLY: [string, string, string, SeasonCopy][] = [
  ['new-year', '12-31', '12-31', {
    title: 'New Year’s Eve', titleAr: 'ليلة رأس السنة',
    theme: 'One very busy night. Bookings, late hours and a look back at the year.',
    themeAr: 'ليلة زحمة أوي. حجوزات ومواعيد متأخرة ولمحة عن السنة اللي فاتت.',
    output: 'one short video, a post with the night’s hours', outputAr: 'فيديو قصير وبوست بمواعيد الليلة',
  }],
  ['sahel', '06-01', '09-15', {
    title: 'Sahel season', titleAr: 'موسم الساحل',
    theme: 'Customers move to the North Coast for the summer. Outdoor service, beach venues and seasonal openings.',
    themeAr: 'الزباين بتنقل الساحل طول الصيف. خدمة في الهوا الطلق وأماكن على البحر وافتتاحات الموسم.',
    output: 'short videos shot outdoors, until mid September', outputAr: 'فيديوهات قصيرة في أماكن مفتوحة لحد نص سبتمبر',
  }],
];

const WEEKEND: SeasonCopy = {
  title: 'Thursday and Friday rush', titleAr: 'زحمة الخميس والجمعة', weekly: true,
  theme: 'The two busiest nights of the week. Real footage of the rush and how it is handled.',
  themeAr: 'أزحم ليلتين في الأسبوع. تصوير حقيقي للزحمة وبتتعاملوا معاها إزاي.',
  output: 'one short video for Thursday evening', outputAr: 'فيديو قصير لمساء الخميس',
};

/** Whole days between two YYYY-MM-DD dates. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** Everything running now or starting in the next 12 months, soonest first. */
export function upcomingSeasons(today: string): Season[] {
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay(); // 4 = Thursday
  const thursday = addDays(today, weekday === 5 ? -1 : (4 - weekday + 7) % 7);
  const year = Number(today.slice(0, 4));
  const all: Season[] = [
    { ...WEEKEND, id: 'weekend', start: thursday, end: addDays(thursday, 1) },
    ...LUNAR.map(([id, start, end, copy]) => ({ ...copy, id: `${id}-${start}`, start, end })),
    ...[year, year + 1].flatMap((y) => YEARLY.map(([id, start, end, copy]) => ({ ...copy, id: `${id}-${y}`, start: `${y}-${start}`, end: `${y}-${end}` }))),
  ];
  const limit = addDays(today, 365);
  return all.filter((s) => s.end >= today && s.start <= limit).sort((a, b) => a.start.localeCompare(b.start));
}
