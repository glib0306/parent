export const SHOW_DEMO_ACCOUNTS = process.env.NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS === 'true';

export const DEMO_PASSWORD = 'Demo@12345';

export const DEMO_ACCOUNTS: { email: string; role: string }[] = [
  { email: 'superadmin@slppcs.local', role: 'Super admin' },
  { email: 'admin@demo.school', role: 'School admin' },
  { email: 'principal@demo.school', role: 'Principal' },
  { email: 'teacher1@demo.school', role: 'Teacher' },
  { email: 'teacher2@demo.school', role: 'Teacher' },
  { email: 'parent1@demo.school', role: 'Parent' },
  { email: 'parent2@demo.school', role: 'Parent' },
  { email: 'student1@demo.school', role: 'Student' },
];
