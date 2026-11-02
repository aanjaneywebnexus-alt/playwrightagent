// Read-only API calls (with the exact query strings) each role's pages make, recorded from the live app
// (see "Load testing" in README). Each journey is one page visit: the set
// of GETs the browser fires when that page loads. Only GETs, so running
// these under load never creates or changes data.

export const JOURNEYS = {
  candidate: {
    dashboard: [
      '/auth/me',
      '/candidate/profile',
      '/candidate/documents?page=1&pageSize=20&sort=recent',
      '/notifications/unread-count?excludeDocumentChat=true',
      '/country-master',
      '/candidate/assessments/mine',
      '/candidate/jobs?page=1&pageSize=3',
      '/candidate/applications?page=1&pageSize=8'
    ],
    findJobs: [
      '/auth/me',
      '/candidate/profile',
      '/notifications/unread-count?excludeDocumentChat=true',
      '/candidate/saved-jobs',
      '/candidate/saved-jobs/ids',
      '/candidate/applications?page=1&pageSize=8',
      '/candidate/jobs?includeUndisclosed=true&pageSize=12&page=1',
      '/lookups?entity=job&categories=employment_type,work_mode',
      '/candidate/skills/suggestions?limit=50'
    ],
    documents: [
      '/auth/me',
      '/notifications/unread-count?excludeDocumentChat=true',
      '/candidate/documents?category=all&sort=recent&page=1&pageSize=10'
    ],
    assessments: [
      '/auth/me',
      '/notifications/unread-count?excludeDocumentChat=true',
      '/candidate/assessments/mine',
      '/candidate/assessments/mine/list?status=all&sort=recent&page=1&pageSize=10',
      '/candidate/assessments/browse?origin=all&status=all&page=1&pageSize=10'
    ],
    notifications: [
      '/auth/me',
      '/notifications/unread-count?excludeDocumentChat=true',
      '/notifications?page=1&pageSize=100&excludeDocumentChat=true'
    ]
  },
  superAdmin: {
    dashboard: [
      '/auth/me',
      '/notifications/unread-count?excludeDocumentChat=true',
      '/super-admin/profile',
      '/super-admin/dashboard?range=7d',
      '/super-admin/support-tickets/counts'
    ],
    verificationRequests: [
      '/auth/me',
      '/notifications/unread-count?excludeDocumentChat=true',
      '/super-admin/verification-requests?status=awaiting&page=1&pageSize=1'
    ],
    verificationCases: [
      '/auth/me',
      '/notifications/unread-count?excludeDocumentChat=true',
      '/super-admin/verification-cases?status=all&page=1&pageSize=1',
      '/super-admin/verification-cases/message-threads'
    ],
    assessments: [
      '/auth/me',
      '/notifications/unread-count?excludeDocumentChat=true',
      '/super-admin/assessments?page=1&pageSize=1&status=all',
      '/super-admin/reviewers?page=1&pageSize=1&status=all'
    ],
    companies: [
      '/auth/me',
      '/notifications/unread-count?excludeDocumentChat=true',
      '/super-admin/job-companies?page=1&pageSize=1&status=all',
      '/super-admin/verifier-companies?page=1&pageSize=1&status=all'
    ]
  },
  jobCompanyAdmin: {
    dashboard: [
      '/auth/me',
      '/notifications/unread-count?excludeDocumentChat=true',
      '/job-company/me',
      '/company/profile',
      '/job-company/dashboard'
    ]
  },
  verifierCompany: {
    dashboard: [
      '/auth/me',
      '/notifications/unread-count?excludeDocumentChat=true',
      '/verifier-company/me',
      '/company/profile',
      '/verifier-company/verifications/counts'
    ],
    verifications: [
      '/auth/me',
      '/notifications/unread-count?excludeDocumentChat=true',
      '/verifier-company/verifications?queue=all&status=all&type=all&priority=all&assignedTo=all&page=1&pageSize=10',
      '/verifier-company/verifications/message-threads'
    ]
  },
  reviewerCompany: {
    assignments: [
      '/auth/me',
      '/notifications/unread-count?excludeDocumentChat=true',
      '/reviewer/assignments?sort=newest&page=1&pageSize=10',
      '/lookups?entity=review-form&categories=review_form_framework,review_form_type'
    ],
    reviews: [
      '/auth/me',
      '/notifications/unread-count?excludeDocumentChat=true',
      '/reviewer/reviews?status=all&source=all&sort=newest&page=1&pageSize=10',
      '/reviewer/forms?type=all&framework=all&status=all&sort=newest&page=1&pageSize=10'
    ],
    reporting: ['/auth/me', '/notifications/unread-count?excludeDocumentChat=true', '/reviewer/reporting']
  }
};

// Metrics are grouped by path without the query string.
export const endpointName = p => `GET ${p.split('?')[0]}`;

// LOAD_ROLE_MIX="candidate:70,superAdmin:10,..." -> weighted role picker.
export function roleMix(available) {
  const raw = __ENV.LOAD_ROLE_MIX || 'candidate:70,superAdmin:10,jobCompanyAdmin:8,verifierCompany:6,reviewerCompany:6';
  const entries = raw
    .split(',')
    .map(p => p.split(':'))
    .map(([r, w]) => [r.trim(), Number(w)])
    .filter(([r, w]) => available.includes(r) && JOURNEYS[r] && w > 0);
  if (!entries.length)
    throw new Error(`No usable roles in LOAD_ROLE_MIX for the logged-in roles (${available.join(', ') || 'none'}).`);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  return () => {
    let x = Math.random() * total;
    for (const [r, w] of entries) if ((x -= w) < 0) return r;
    return entries[0][0];
  };
}
