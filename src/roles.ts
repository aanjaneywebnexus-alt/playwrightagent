export const roles = {
  candidate: 'CANDIDATE',
  superAdmin: 'SUPER_ADMIN',
  jobCompanyAdmin: 'JOB_COMPANY_ADMIN',
  jobCompanyRecruiter: 'JOB_COMPANY_RECRUITER',
  jobCompanyReviewer: 'JOB_COMPANY_REVIEWER',
  verifierCompany: 'VERIFIER_COMPANY',
  reviewerCompany: 'REVIEWER_COMPANY'
} as const;
export type Role = keyof typeof roles;
export function credentialsFor(role: Role) {
  const prefix = roles[role];
  const email = process.env[`${prefix}_EMAIL`]?.trim();
  const password = process.env[`${prefix}_PASSWORD`];
  return email && password ? { email, password } : undefined;
}
