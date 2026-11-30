// Shared catalog of Nosotros API endpoints with the access each role has, captured from the live
// site (dev.nosotrosonline.com) on 2026-11-23. `allow` is true when that role gets a 2xx. Several
// suites drive off this catalog. Every endpoint requires a token (no-token is always 401).

import type { NosotrosIds } from './helpers.js';

export type AuthedRole = 'student' | 'teacher2' | 'teacher' | 'admin';

export type Endpoint = {
  name: string;
  method: string;
  path: (ids: NosotrosIds) => string;
  allow: Record<AuthedRole, boolean>;
};

const A = (student: boolean, teacher2: boolean, teacher: boolean, admin: boolean): Record<AuthedRole, boolean> => ({
  student,
  teacher2,
  teacher,
  admin
});

export const ENDPOINTS: Endpoint[] = [
  { name: 'admin dashboard overview', method: 'GET', path: () => `/admin-dashboard/overview`, allow: A(false, false, false, true) },
  { name: 'admin dashboard filters', method: 'GET', path: () => `/admin-dashboard/filters`, allow: A(false, false, false, true) },
  { name: 'admin dashboard account-expiry', method: 'GET', path: () => `/admin-dashboard/account-expiry`, allow: A(false, false, false, true) },
  { name: 'list districts', method: 'GET', path: () => `/organizations/districts?page=1&page_size=10&status=Active&source=2`, allow: A(true, true, true, true) },
  { name: 'one district', method: 'GET', path: i => `/organizations/districts/${i.orgId}?source=2`, allow: A(true, true, true, true) },
  { name: 'list users', method: 'GET', path: i => `/users?org_id=${i.orgId}&source=2&role=teacher&page=1&page_size=10`, allow: A(false, true, true, true) },
  { name: 'read a teacher user record', method: 'GET', path: i => `/users/${i.teacherId}`, allow: A(true, true, true, true) },
  { name: 'read a student user record', method: 'GET', path: i => `/users/${i.studentId}`, allow: A(true, true, true, true) },
  { name: 'feedback list', method: 'GET', path: () => `/feedback`, allow: A(true, true, true, true) },
  { name: 'how-to-video requests', method: 'GET', path: () => `/how-to-videos/requests`, allow: A(true, true, true, true) },
  { name: 'prohibited words (common)', method: 'GET', path: () => `/inappropriate/prohibited-words/common`, allow: A(true, true, true, true) },
  { name: 'a teacher\'s classes', method: 'GET', path: i => `/users/${i.teacherId}/classes?view=list`, allow: A(false, false, true, true) },
  { name: 'the student\'s classes', method: 'GET', path: i => `/users/${i.studentId}/classes?view=list`, allow: A(true, false, true, true) },
  { name: 'a teacher\'s students', method: 'GET', path: i => `/users/teacher/${i.teacherId}/students`, allow: A(false, false, true, true) },
  { name: 'gradebook init', method: 'GET', path: i => `/classes/${i.classId}/gradebook/init?limit=1`, allow: A(false, false, true, false) },
  { name: 'gradebook averages', method: 'GET', path: i => `/classes/${i.classId}/gradebook/averages?limit=1`, allow: A(false, false, true, false) },
  { name: 'gradebook columns', method: 'GET', path: i => `/classes/${i.classId}/gradebook/columns?limit=1`, allow: A(false, false, true, false) },
  { name: 'class feature-permissions', method: 'GET', path: i => `/classes/${i.classId}/feature-permissions`, allow: A(true, false, true, false) },
  { name: 'class teachers', method: 'GET', path: i => `/classes/${i.classId}/teachers`, allow: A(true, false, true, false) },
  { name: 'teacher assigned activities', method: 'GET', path: i => `/activities/assigned/teacher?classId=${i.classId}&timezone=UTC`, allow: A(true, true, true, true) },
  { name: 'student assigned activities', method: 'GET', path: i => `/activities/assigned/student?classId=${i.classId}`, allow: A(true, true, true, true) },
  { name: 'notifications', method: 'GET', path: i => `/notifications?limit=10&classId=${i.classId}`, allow: A(true, true, true, true) },
  { name: 'chat unread counts', method: 'GET', path: i => `/chat/unread-counts?classId=${i.classId}`, allow: A(true, true, true, true) },
  { name: 'chat policy', method: 'GET', path: i => `/chat/policy?classId=${i.classId}`, allow: A(true, false, true, true) },
  { name: 'student reminders', method: 'GET', path: i => `/reminders/student?classId=${i.classId}`, allow: A(true, false, false, false) },
  { name: 'student activity for a class', method: 'GET', path: i => `/student-activity/class/${i.classId}`, allow: A(true, true, true, true) },
  { name: 'instruction by class', method: 'GET', path: i => `/instruction/by-class/${i.classId}`, allow: A(true, true, true, true) },
  { name: 'bookmarks by class', method: 'GET', path: i => `/bookmarks/getByClass/${i.classId}`, allow: A(true, true, true, true) },
  { name: 'book settings', method: 'GET', path: () => `/book-settings`, allow: A(true, true, true, true) },
  { name: 'one book', method: 'GET', path: i => `/books/${i.book}`, allow: A(true, true, true, true) },
  { name: 'standards catalog', method: 'GET', path: () => `/standards/catalog`, allow: A(true, true, true, true) },
  { name: 'login announcements', method: 'GET', path: () => `/login-announcements`, allow: A(true, true, true, true) }
];

/** Endpoints where at least one role is allowed, with the preferred role to call them as. */
export const READABLE: { ep: Endpoint; role: AuthedRole }[] = ENDPOINTS.map(ep => {
  const role = (['admin', 'teacher', 'student', 'teacher2'] as AuthedRole[]).find(r => ep.allow[r]);
  return role ? { ep, role } : null;
}).filter((x): x is { ep: Endpoint; role: AuthedRole } => x !== null);
