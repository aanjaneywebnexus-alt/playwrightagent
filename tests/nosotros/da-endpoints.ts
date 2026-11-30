// Catalog of API endpoints as seen by the District Admin (abcAdmin, district ABC), captured from
// the live site on 2026-11-24. `da` is 'allow' when the DA gets a 2xx, 'deny' otherwise.
// The DA is scoped to its ASSIGNED SCHOOLS: users there are readable/manageable; users elsewhere
// are hidden (404). "ABC SCHOOL wsd fdcv ed" (our test accounts) was assigned to abcAdmin on
// 2026-11-24 so the cross-role flows can run.
// Two entries are special and flagged by the tests: account-expiry (500 bug) and reading another
// district's org record (scope leak). Every endpoint rejects a request with no token (401).
import type { DaIds } from './helpers.js';

export type DaEndpoint = {
  name: string;
  method: string;
  path: (ids: DaIds) => string;
  da: 'allow' | 'deny';
  readable?: boolean; // returns a body worth contract-checking
  note?: string;
};

export const DA_ENDPOINTS: DaEndpoint[] = [
  { name: 'admin dashboard overview', method: 'GET', path: () => `/admin-dashboard/overview`, da: 'allow', readable: true },
  { name: 'admin dashboard filters', method: 'GET', path: () => `/admin-dashboard/filters`, da: 'allow', readable: true },
  { name: 'list districts', method: 'GET', path: () => `/organizations/districts?page=1&page_size=10&status=Active&source=2`, da: 'allow', readable: true },
  { name: "own district record", method: 'GET', path: i => `/organizations/districts/${i.orgId}?source=2`, da: 'allow', readable: true },
  { name: 'list ABC teachers', method: 'GET', path: i => `/users?org_id=${i.orgId}&source=2&role=teacher&page=1&page_size=10`, da: 'allow', readable: true },
  { name: 'list ABC students', method: 'GET', path: i => `/users?org_id=${i.orgId}&source=2&role=student&page=1&page_size=10`, da: 'allow', readable: true },
  { name: 'list ABC parents', method: 'GET', path: i => `/users?org_id=${i.orgId}&source=2&role=parent&page=1&page_size=10`, da: 'allow', readable: true },
  { name: 'teacher assigned activities', method: 'GET', path: i => `/activities/assigned/teacher?classId=${i.classId}&timezone=UTC`, da: 'allow', readable: true },
  { name: 'student assigned activities', method: 'GET', path: i => `/activities/assigned/student?classId=${i.classId}`, da: 'allow', readable: true },
  { name: 'notifications', method: 'GET', path: i => `/notifications?limit=10&classId=${i.classId}`, da: 'allow', readable: true },
  { name: 'feedback', method: 'GET', path: () => `/feedback`, da: 'allow', readable: true },
  { name: 'book settings', method: 'GET', path: () => `/book-settings`, da: 'allow', readable: true },
  { name: 'one book', method: 'GET', path: i => `/books/${i.book}`, da: 'allow', readable: true },
  { name: 'standards catalog', method: 'GET', path: () => `/standards/catalog`, da: 'allow', readable: true },
  { name: 'login announcements', method: 'GET', path: () => `/login-announcements`, da: 'allow', readable: true },
  // Users in the DA's assigned schools are readable by id (school-scoped)
  { name: 'read an in-scope teacher by id', method: 'GET', path: i => `/users/${i.teacherId}`, da: 'allow', readable: true },
  { name: 'read an in-scope student by id', method: 'GET', path: i => `/users/${i.studentId}`, da: 'allow', readable: true },
  { name: "an in-scope teacher's classes", method: 'GET', path: i => `/users/${i.teacherId}/classes?view=list`, da: 'allow', readable: true },
  { name: "an in-scope teacher's students", method: 'GET', path: i => `/users/teacher/${i.teacherId}/students`, da: 'allow', readable: true },
  // ...but users outside its schools are hidden (404)
  { name: 'read an out-of-scope teacher by id', method: 'GET', path: i => `/users/${i.oosTeacherId}`, da: 'deny', note: '404 — outside assigned schools' },
  { name: "an out-of-scope teacher's classes", method: 'GET', path: i => `/users/${i.oosTeacherId}/classes?view=list`, da: 'deny', note: '404' },
  // Denied by role even in scope
  { name: 'a class gradebook', method: 'GET', path: i => `/classes/${i.classId}/gradebook/init?limit=1`, da: 'deny', note: '403' },
  { name: 'class feature-permissions', method: 'GET', path: i => `/classes/${i.classId}/feature-permissions`, da: 'deny', note: '403' },
  { name: 'class teachers', method: 'GET', path: i => `/classes/${i.classId}/teachers`, da: 'deny', note: '403' },
  { name: "another district's user list", method: 'GET', path: i => `/users?org_id=${i.otherOrg}&source=2&role=teacher&page=1&page_size=10`, da: 'deny', note: '403 — cross-district users blocked' }
];
